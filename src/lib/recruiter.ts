import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/url";
import { FROM_EMAIL } from "@/lib/email-from";
import { backfillLogos, collectLogo } from "@/lib/logos";
import { introCampaignStarted, sendIntroBatch } from "@/lib/intro";
import { askDigest } from "@/lib/ask-log";

// Recruiter agent.
// Fires when a client submits a help request (and again from the hourly cron).
// 1. Notifies every approved pro who fits the request.
// 2. If fewer than MIN_PROS fit, searches the web with Claude for real
//    professionals who could answer, logs them, and invites them by email.
// 3. Escalates to the operator if the 12h answer deadline is getting close.

export const MIN_PROS = Number(process.env.RECRUIT_MIN_PROS || 10);
const MAX_FIND_PER_RUN = 8;
const HOUR = 60 * 60 * 1000;
const SLA_MS = 12 * HOUR;
const RERUN_IN_SLA_MS = 1 * HOUR; // a new search wave every hour inside the 12h window
const RERUN_AFTER_SLA_MS = 6 * HOUR; // then every 6h until matched/closed
const MAX_WAVES = Number(process.env.RECRUIT_MAX_WAVES || 20); // bounds API spend per request
const ESCALATE_AFTER_MS = 9 * HOUR; // operator alert at 9h of 12h
const ACTIVE_STATUSES = ["open", "recruiting", "escalated"];

// Each wave searches a different pool so repeated runs keep surfacing new people.
const WAVES = [
  "specialists who work in exactly this field and offer consultations",
  "pros in adjacent fields, plus remote or virtual consultants anywhere in the US",
  "trade associations, guilds, expert directories, clubs, and instructors/teachers who teach this subject",
  "independent creators, authors, bloggers and YouTubers who demonstrably know this topic, plus retired or semi-retired pros",
  "small local businesses and shops that sell or service things related to this problem (their staff often consult)",
];
// Radius widens wave by wave: their city, then the metro, then the state, then anywhere (remote).
const RADIUS = [
  (loc: string) => `based in or right around ${loc} (same city)`,
  (loc: string) => `within about 30 miles of ${loc} (the wider metro area)`,
  (loc: string) => `anywhere in the same state as ${loc}`,
  () => "anywhere in the US, as long as they offer remote/phone consults",
];
const waveFocus = (n: number, loc: string | null) => {
  const pool = WAVES[n % WAVES.length];
  const where = loc ? RADIUS[Math.min(n, RADIUS.length - 1)](loc) : "anywhere, preferring remote consults";
  return `${pool}; location: ${where}` + (n >= WAVES.length ? " (use different search terms than before)" : "");
};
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
  client_location?: string | null;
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

type Note = { body: string; source: string; created_at: string };

async function getNotes(requestId: string): Promise<Note[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("help_request_notes")
    .select("body, source, created_at")
    .eq("request_id", requestId)
    .order("created_at");
  return (data as Note[]) ?? [];
}

/** The client's question plus everything they added afterwards. */
export function fullNeed(needText: string, notes: Note[]) {
  if (!notes.length) return needText;
  return `${needText}\n\nMore details from the client:\n${notes.map((n) => `- ${n.body}`).join("\n")}`;
}

const operatorEmail = () =>
  process.env.DEMAND_NOTIFICATION_EMAIL || "mbyazidi@gmail.com";

async function sendEmail(to: string, subject: string, text: string, replyTo?: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  const from = FROM_EMAIL;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, subject, text, reply_to: replyTo || operatorEmail() }),
  });
  return res.ok;
}

/** Outbound mail to people outside the account needs a verified sending domain. */
const canEmailOutsiders = () => Boolean(process.env.RESEND_API_KEY);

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
async function findProsOnWeb(
  req: Pick<HelpRequest, "category_slug" | "client_location">,
  need: string,
  howMany: number,
  wave: number,
  exclude: string[],
  related = false,
): Promise<Found[]> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || howMany <= 0) return [];
  const client = new Anthropic({ apiKey });

  const prompt = `You recruit professionals for Rent a Pro, a marketplace where clients get quick expert answers.

A client needs help with:
"""${need.slice(0, 2500)}"""
${req.category_slug ? `Category: ${req.category_slug}` : ""}

${req.client_location ? `The client is in ${req.client_location}. Local pros first, then widen.` : ""}
This is search wave ${wave + 1}. Focus this wave on: ${waveFocus(wave, req.client_location ?? null)}.
${exclude.length ? `Already contacted (do NOT return these again): ${exclude.slice(0, 80).join("; ")}` : ""}

Use web search to find ${howMany} real, currently active people or small businesses who could answer this, preferably ones who would do a short remote paid consultation.${related ? "\nInclude pros in closely related fields too (e.g. for a land-use lawyer: title officers, land-use consultants, surveyors), so we can answer this kind of question in future." : ""}
Rules:
- Only real people/businesses with a working public website or profile page. Never invent anyone.
- Collect the email and phone the professional publishes for enquiries: the business email and, if they list one, the owner's or practitioner's own email on their site or listing. Always include a phone if one is published. Only use contact details they publish themselves.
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

const callScript = (need: string) =>
  `"Hi, I'm with Rent a Pro. A client needs help with: ${need.slice(0, 200)}. Would you do a short paid consult? You set your own fee and the client pays it."`;

function nextWaveDue(req: HelpRequest) {
  if (!req.last_recruit_at) return true;
  const age = Date.now() - Date.parse(req.created_at);
  const gap = age < SLA_MS ? RERUN_IN_SLA_MS : RERUN_AFTER_SLA_MS;
  // small slack so an hourly cron doesn't skip a wave by a few seconds
  return Date.now() - Date.parse(req.last_recruit_at) > gap - 5 * 60 * 1000;
}

export async function runRecruiter(requestId: string, reason: "new" | "cron" | "context" = "new") {
  const admin = createAdminClient();
  const { data: req } = await admin
    .from("help_requests")
    .select("*")
    .eq("id", requestId)
    .single<HelpRequest>();
  if (!req) return;
  const searching = ACTIVE_STATUSES.includes(req.status);
  // A matched request still forwards new client details to the operator, without searching.
  if (!searching && !(reason === "context" && req.status === "matched")) return;

  const notes = await getNotes(req.id);
  const need = fullNeed(req.need_text, notes);
  const link = `${siteUrl()}/request/${req.id}`;
  const pros = await matchingApprovedPros(req.category_slug);

  // 1. Ping existing approved pros who fit (first run only).
  if (searching && req.recruit_runs === 0 && pros.length) {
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
              `"${need}"`,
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

  // 2. Keep searching in waves until the request is matched, answered or closed.
  //    New context from the client triggers a wave right away.
  const due = searching && (reason !== "cron" || nextWaveDue(req));
  let found: Found[] = [];
  const wave = req.recruit_runs;

  if (due && wave < MAX_WAVES) {
    await admin
      .from("help_requests")
      .update({
        status: req.status === "open" ? "recruiting" : req.status,
        recruiting_started_at: wave === 0 ? new Date().toISOString() : undefined,
        last_recruit_at: new Date().toISOString(),
        recruit_runs: wave + 1,
        pro_count_at_open: wave === 0 ? pros.length : undefined,
      })
      .eq("id", req.id);

    // Skip anyone this request already contacted.
    const { data: prior } = await admin
      .from("recruit_outreach")
      .select("name")
      .eq("request_id", req.id);
    const priorNames = (prior ?? []).map((r) => r.name as string);
    const seen = new Set(priorNames.map((n) => n.toLowerCase()));

    // Wave 1 tops up to MIN_PROS; later waves always bring in fresh people.
    const howMany = Math.min(MAX_FIND_PER_RUN, Math.max(MIN_PROS - pros.length, 4));
    try {
      found = (await findProsOnWeb(req, need, howMany, wave, priorNames)).filter(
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
      if (dir?.id) await collectLogo(dir.id, f.website_url ?? null).catch(() => null);

      let status = "found";
      const { count: optedOut } = f.public_email
        ? await admin
            .from("recruit_outreach")
            .select("id", { count: "exact", head: true })
            .eq("kind", "optout")
            .eq("contact", f.public_email)
        : { count: 0 };
      if ((f.public_email || f.public_phone) && !optedOut) {
        // One-tap Accept page: first pro to accept gets the client's contact right away.
        const { offerHelpRequest } = await import("@/lib/consult");
        const reached = await offerHelpRequest(
          req,
          [{ directory_expert_id: dir?.id ?? null, name: f.display_name, email: f.public_email ?? null, phone: f.public_phone ?? null }],
          wave + 1,
        ).catch(() => 0);
        status = reached ? "emailed" : f.public_email ? "queued" : "call";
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

  // 3. Tell the operator what happened (first wave and context updates; cron waves stay quiet
  //    unless they found someone).
  if (reason !== "cron" || found.length) {
    const head =
      reason === "context"
        ? `Client added details`
        : reason === "new"
          ? `New request, ${pros.length} pro(s) on file`
          : `Search wave ${wave + 1}`;
    await sendEmail(
      operatorEmail(),
      `[Rent a Pro] ${head}${found.length ? `, agent found ${found.length}` : ""}`,
      [
        `Request: "${need}"`,
        `Client: ${req.requester_name ?? "-"} / ${req.requester_contact}`,
        `Due: ${new Date(req.due_at).toLocaleString("en-US", { timeZone: "America/Los_Angeles" })} PT`,
        `Matching approved pros: ${pros.length} (target ${MIN_PROS}) · wave ${Math.min(wave + 1, MAX_WAVES)}/${MAX_WAVES}`,
        found.length
          ? `Recruited:\n${found.map((f) => `- ${f.display_name} | ${f.public_email || f.public_phone || f.website_url || "no contact"} | ${f.source_url}`).join("\n")}`
          : null,
        found.some((f) => !f.public_email && f.public_phone)
          ? `Call script for phone-only pros: ${callScript(need)}`
          : null,
        canEmailOutsiders() ? null : "Note: invites are queued, not sent. Set RESEND_API_KEY to auto-send.",
        `Admin: ${siteUrl()}/admin`,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
}

/** Hourly sweep: run the next search wave, follow up, and escalate near the deadline. */
export async function sweepRequests() {
  const admin = createAdminClient();
  const { data } = await admin
    .from("help_requests")
    .select("*")
    .in("status", ACTIVE_STATUSES)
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
          "No answer yet and the 12h deadline is under 3h away. The agent keeps searching.",
          `Answer it from ${siteUrl()}/admin`,
        ].join("\n"),
      );
      results.push({ id: req.id, action: "escalated" });
      req.status = "escalated";
    }
    await runRecruiter(req.id, "cron");
    results.push({ id: req.id, action: "wave-check" });
  }
  // Contact requests whose client left before the 1:15 escalation fired.
  const { sweepConsults, sendCheckins } = await import("@/lib/consult");
  const stale = await sweepConsults().catch(() => 0);
  if (stale) results.push({ id: "consults", action: `escalated ${stale}` });
  const checkins = await sendCheckins().catch(() => 0);
  if (checkins) results.push({ id: "checkins", action: `sent ${checkins}` });
  const { runProSequences, sendClientApologies } = await import("@/lib/sequences");
  const seq = await runProSequences().catch(() => 0);
  if (seq) results.push({ id: "pro-sequence", action: `sent ${seq}` });
  const sorry = await sendClientApologies().catch(() => 0);
  if (sorry) results.push({ id: "client-updates", action: `sent ${sorry}` });
  // Keep pulling logos for listings that don't have one yet.
  const logos = await backfillLogos(25, 90_000).catch(() => null);
  if (logos) results.push({ id: "logos", action: `found ${logos.found}/${logos.tried}, ${logos.remaining} left` });
  // Daily digest of everything people asked: the 7:00am PT Vercel cron sends it.
  const pt = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  if (pt.getHours() === 7 && pt.getMinutes() < 15) {
    const digest = await askDigest().catch(() => null);
    if (digest) {
      await sendEmail(operatorEmail(), `[Rent a Pro] ${digest.count} asks in the last 24h`, digest.text);
      results.push({ id: "digest", action: `sent ${digest.count}` });
    }
  }
  // Once the intro campaign has started, keep sending up to the daily cap.
  if (await introCampaignStarted().catch(() => false)) {
    const intro = await sendIntroBatch().catch(() => null);
    if (intro) results.push({ id: "intro", action: JSON.stringify(intro) });
  }
  return results;
}

/**
 * A search found no pros: find real pros in that field (and closely related ones) near
 * the searcher and add them to the directory as listed pros, so the next search matches
 * and the daily intro emails reach out to them. Capped per day; one run per query a week.
 */
export const PHONEBOOK_DAILY_CAP = Number(process.env.PHONEBOOK_DAILY_CAP || 10);

export async function buildPhonebook(query: string, location: string | null, category: string | null = null) {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 200);
  if (q.length < 3 || !process.env.ANTHROPIC_API_KEY) return { added: 0, skipped: "no query or key" };
  const admin = createAdminClient();

  const day = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const week = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const { count: today } = await admin
    .from("recruit_outreach")
    .select("id", { count: "exact", head: true })
    .eq("kind", "phonebook")
    .gte("created_at", day);
  if ((today ?? 0) >= PHONEBOOK_DAILY_CAP) return { added: 0, skipped: "daily cap" };
  const { count: recent } = await admin
    .from("recruit_outreach")
    .select("id", { count: "exact", head: true })
    .eq("kind", "phonebook")
    .eq("note", q)
    .gte("created_at", week);
  if (recent) return { added: 0, skipped: "ran this week" };

  // Claim the run first so two searches at once don't both pay for it.
  await admin.from("recruit_outreach").insert({ kind: "phonebook", name: q, note: q, status: "running", contact: location });

  const { data: known } = await admin.from("directory_experts").select("display_name").limit(2000);
  const exclude = (known ?? []).map((d) => d.display_name as string);
  let found: Found[] = [];
  try {
    found = await findProsOnWeb({ category_slug: category, client_location: location }, query, 8, 0, exclude, true);
  } catch (err) {
    console.error("phonebook web search failed", err);
  }

  const seen = new Set(exclude.map((n) => n.toLowerCase()));
  let added = 0;
  for (const f of found) {
    if (seen.has(f.display_name.toLowerCase())) continue;
    seen.add(f.display_name.toLowerCase());
    const { data: dir } = await admin
      .from("directory_experts")
      .insert({
        display_name: f.display_name,
        headline: f.headline ?? null,
        blurb: f.blurb ?? null,
        category_slugs: category ? [category] : [],
        specialties: f.specialties ?? [],
        location: f.location ?? null,
        website_url: f.website_url ?? null,
        public_email: f.public_email ?? null,
        public_phone: f.public_phone ?? null,
        source: "phonebook_agent",
        source_url: f.source_url,
        status: "listed",
      })
      .select("id")
      .single();
    if (dir?.id) {
      added++;
      await collectLogo(dir.id, f.website_url ?? null).catch(() => null);
    }
  }
  await admin.from("recruit_outreach").update({ status: added ? "done" : "none_found" }).eq("kind", "phonebook").eq("note", q).eq("status", "running");
  return { added };
}
