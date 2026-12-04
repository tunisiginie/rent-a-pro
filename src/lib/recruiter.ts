import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/url";

// Recruiter agent.
// Fires when a client submits a help request (and again from the hourly cron).
// 1. Notifies every approved pro who fits the request.
// 2. If fewer than MIN_PROS fit, searches the web with Claude for real
//    professionals who could answer, logs them, and invites them by email.
// 3. Escalates to the operator if the 12h answer deadline is getting close.

export const MIN_PROS = Number(process.env.RECRUIT_MIN_PROS || 10);
const MAX_FIND_PER_RUN = 8;
const RERUN_AFTER_MS = 3 * 60 * 60 * 1000; // re-recruit every 3h while short
const ESCALATE_AFTER_MS = 9 * 60 * 60 * 1000; // operator alert at 9h of 12h
const MODEL = process.env.RECRUITER_MODEL || "claude-opus-4-8";

type HelpRequest = {
  id: string;
  need_text: string;
  category_slug: string | null;
  requester_name: string | null;
  requester_contact: string;
  status: string;
  created_at: string;
  due_at: string;
  last_recruit_at: string | null;
  recruit_runs: number;
  escalated_at: string | null;
};

type Found = {
  display_name: string;
  headline?: string | null;
  blurb?: string | null;
  specialties?: string[];
  location?: string | null;
  website_url?: string | null;
  public_email?: string | null;
  public_phone?: string | null;
  source_url: string;
};

const operatorEmail = () =>
  process.env.DEMAND_NOTIFICATION_EMAIL || "mbyazidi@gmail.com";

async function sendEmail(to: string, subject: string, text: string, replyTo?: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  const from = process.env.RECRUIT_FROM_EMAIL || "Rent a Pro <onboarding@resend.dev>";
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, subject, text, reply_to: replyTo || operatorEmail() }),
  });
  return res.ok;
}

/** Outbound mail to people outside the account needs a verified sending domain. */
const canEmailOutsiders = () =>
  Boolean(process.env.RESEND_API_KEY && process.env.RECRUIT_FROM_EMAIL);

async function matchingApprovedPros(categorySlug: string | null) {
  const admin = createAdminClient();
  let q = admin
    .from("expert_profiles")
    .select("id, user_id, display_name, headline")
    .eq("status", "approved");
  if (categorySlug) q = q.contains("category_slugs", [categorySlug]);
  const { data } = await q.limit(200);
  return data ?? [];
}

/** Ask Claude (with live web search) for real pros who can answer this need. */
async function findProsOnWeb(req: HelpRequest, howMany: number): Promise<Found[]> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || howMany <= 0) return [];
  const client = new Anthropic({ apiKey });

  const prompt = `You recruit professionals for Rent a Pro, a marketplace where clients get quick expert answers.

A client needs help with:
"""${req.need_text.slice(0, 1500)}"""
${req.category_slug ? `Category: ${req.category_slug}` : ""}

Use web search to find ${howMany} real, currently practicing professionals or small businesses who could answer this, preferably ones who offer remote consultations.
Rules:
- Only real people/businesses with a working public website or profile page. Never invent anyone.
- Only use contact details the professional publishes for business enquiries (a business email, contact page, or business phone). No personal emails scraped from elsewhere.
- Write "blurb" yourself in one sentence; never copy text.
- "source_url" is the page where you found them.

Reply with ONLY a JSON array, no prose:
[{"display_name":"","headline":"","blurb":"","specialties":[],"location":"","website_url":"","public_email":null,"public_phone":null,"source_url":""}]`;

  const msg = await client.messages.create({
    model: MODEL,
    max_tokens: 4096,
    tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 8 }],
    messages: [{ role: "user", content: prompt }],
  });

  const text = msg.content
    .filter((b) => b.type === "text")
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("\n");
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) return [];
  try {
    const arr = JSON.parse(match[0]) as Found[];
    return arr
      .filter((f) => f && f.display_name && /^https:\/\//.test(f.source_url || ""))
      .slice(0, howMany);
  } catch {
    return [];
  }
}

export async function runRecruiter(requestId: string, reason: "new" | "cron" = "new") {
  const admin = createAdminClient();
  const { data: req } = await admin
    .from("help_requests")
    .select("*")
    .eq("id", requestId)
    .single<HelpRequest>();
  if (!req || ["answered", "closed"].includes(req.status)) return;

  const link = `${siteUrl()}/request/${req.id}`;
  const pros = await matchingApprovedPros(req.category_slug);

  // 1. Ping existing approved pros who fit (first run only).
  if (req.recruit_runs === 0 && pros.length) {
    const ids = pros.map((p) => p.user_id);
    const { data: profiles } = await admin.from("profiles").select("id, email").in("id", ids);
    const emailById = new Map((profiles ?? []).map((p) => [p.id, p.email as string | null]));
    const rows = [];
    for (const p of pros.slice(0, 25)) {
      const to = emailById.get(p.user_id);
      const sent = to
        ? await sendEmail(
            to,
            `New client question (answer within 12h): ${req.need_text.slice(0, 60)}`,
            [
              `Hi ${p.display_name},`,
              "",
              "A client on Rent a Pro needs an answer in your area:",
              `"${req.need_text}"`,
              "",
              `Reply to this email with your answer or to take the client, and we'll connect you. Request: ${link}`,
            ].join("\n"),
          )
        : false;
      rows.push({
        request_id: req.id,
        expert_id: p.id,
        kind: "notify",
        name: p.display_name,
        contact: to ?? null,
        status: sent ? "emailed" : "queued",
      });
    }
    if (rows.length) await admin.from("recruit_outreach").insert(rows);
  }

  // 2. Short of MIN_PROS? Recruit.
  const short = MIN_PROS - pros.length;
  const lastRun = req.last_recruit_at ? Date.parse(req.last_recruit_at) : 0;
  const dueForRun = reason === "new" || Date.now() - lastRun > RERUN_AFTER_MS;
  let found: Found[] = [];

  if (short > 0 && dueForRun && req.recruit_runs < 4) {
    await admin
      .from("help_requests")
      .update({
        status: req.status === "open" ? "recruiting" : req.status,
        recruiting_started_at: req.recruit_runs === 0 ? new Date().toISOString() : undefined,
        last_recruit_at: new Date().toISOString(),
        recruit_runs: req.recruit_runs + 1,
        pro_count_at_open: req.recruit_runs === 0 ? pros.length : undefined,
      })
      .eq("id", req.id);

    // Skip anyone this request already contacted.
    const { data: prior } = await admin
      .from("recruit_outreach")
      .select("name")
      .eq("request_id", req.id);
    const seen = new Set((prior ?? []).map((r) => r.name.toLowerCase()));

    try {
      found = (await findProsOnWeb(req, Math.min(short, MAX_FIND_PER_RUN))).filter(
        (f) => !seen.has(f.display_name.toLowerCase()),
      );
    } catch (err) {
      console.error("recruiter web search failed", err);
    }

    for (const f of found) {
      const { data: dir } = await admin
        .from("directory_experts")
        .insert({
          display_name: f.display_name,
          headline: f.headline ?? null,
          blurb: f.blurb ?? null,
          category_slugs: req.category_slug ? [req.category_slug] : [],
          specialties: f.specialties ?? [],
          location: f.location ?? null,
          website_url: f.website_url ?? null,
          public_email: f.public_email ?? null,
          public_phone: f.public_phone ?? null,
          source: "recruiter_agent",
          source_url: f.source_url,
          status: "hidden", // operator reviews before it goes public
        })
        .select("id")
        .single();

      let status = "found";
      if (f.public_email && canEmailOutsiders()) {
        const ok = await sendEmail(
          f.public_email,
          `Paid consult request: your rate, answer within 12h`,
          [
            `Hi ${f.display_name},`,
            "",
            "I run Rent a Pro, a marketplace where clients pay professionals for quick answers.",
            "A client has a question that fits your expertise and needs an answer within 12 hours:",
            `"${req.need_text.slice(0, 600)}"`,
            "",
            "Would you take a short paid consult on it? You name your own fee, and the client pays it.",
            "Just reply with your rate and when you could talk, and I'll set it up.",
            "",
            "If you like it, you can keep getting clients like this by joining as a pro:",
            `${siteUrl()}/signup`,
            "",
            "Not interested? Reply \"no\" and we won't contact you again.",
          ].join("\n"),
        );
        status = ok ? "emailed" : "queued";
      } else if (f.public_email || f.public_phone) {
        status = "queued";
      }

      await admin.from("recruit_outreach").insert({
        request_id: req.id,
        directory_expert_id: dir?.id ?? null,
        kind: "recruit",
        name: f.display_name,
        contact: f.public_email || f.public_phone || f.website_url || null,
        source_url: f.source_url,
        status,
      });
    }
  }

  // 3. Tell the operator what happened.
  if (reason === "new") {
    await sendEmail(
      operatorEmail(),
      `[Rent a Pro] New request, ${pros.length} pro(s) on file${found.length ? `, agent found ${found.length}` : ""}`,
      [
        `Request: "${req.need_text}"`,
        `Client: ${req.requester_name ?? "-"} / ${req.requester_contact}`,
        `Due: ${new Date(req.due_at).toLocaleString("en-US", { timeZone: "America/Los_Angeles" })} PT`,
        `Matching approved pros: ${pros.length} (target ${MIN_PROS})`,
        found.length
          ? `Recruited:\n${found.map((f) => `- ${f.display_name} | ${f.public_email || f.public_phone || f.website_url || "no contact"} | ${f.source_url}`).join("\n")}`
          : null,
        found.some((f) => !f.public_email && f.public_phone)
          ? `Call script for phone-only pros: "Hi, I'm with Rent a Pro. A client needs help with: ${req.need_text.slice(0, 140)}. Would you do a short paid consult? You set your own fee and the client pays it. We need an answer within 12 hours."`
          : null,
        canEmailOutsiders() ? null : "Note: invites are queued, not sent. Set RECRUIT_FROM_EMAIL (verified Resend domain) to auto-send.",
        `Admin: ${siteUrl()}/admin`,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
}

/** Hourly sweep: re-recruit open requests and escalate ones near the deadline. */
export async function sweepRequests() {
  const admin = createAdminClient();
  const { data } = await admin
    .from("help_requests")
    .select("*")
    .in("status", ["open", "recruiting", "matched"])
    .order("created_at")
    .limit(50);
  const results: { id: string; action: string }[] = [];

  for (const req of (data ?? []) as HelpRequest[]) {
    const age = Date.now() - Date.parse(req.created_at);
    if (age > ESCALATE_AFTER_MS && !req.escalated_at) {
      await admin
        .from("help_requests")
        .update({ escalated_at: new Date().toISOString(), status: "escalated" })
        .eq("id", req.id);
      await sendEmail(
        operatorEmail(),
        `[Rent a Pro] URGENT: unanswered request due ${new Date(req.due_at).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles" })} PT`,
        [
          `"${req.need_text}"`,
          `Client: ${req.requester_name ?? "-"} / ${req.requester_contact}`,
          "No answer yet and the 12h deadline is under 3h away.",
          `Answer it from ${siteUrl()}/admin`,
        ].join("\n"),
      );
      results.push({ id: req.id, action: "escalated" });
      continue;
    }
    if (req.status !== "matched") {
      await runRecruiter(req.id, "cron");
      results.push({ id: req.id, action: "recruit-check" });
    }
  }
  return results;
}
