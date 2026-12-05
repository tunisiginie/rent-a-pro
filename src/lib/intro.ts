import { createHmac } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { FROM_EMAIL } from "@/lib/email-from";

// One-time intro email to every listed pro: what Rent a Pro is and why it's
// extra revenue + leads for them. Tracked in recruit_outreach (kind 'intro'),
// opt-outs as kind 'optout'. Capped per day to stay inside Resend's free tier.
export const INTRO_DAILY_CAP = Number(process.env.INTRO_DAILY_CAP || 60);
const SITE = "https://rentapro.dev";

function sign(id: string) {
  return createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY || "dev")
    .update(`unsub:${id}`)
    .digest("hex")
    .slice(0, 24);
}
export const unsubscribeUrl = (id: string) => `${SITE}/unsubscribe?id=${id}&t=${sign(id)}`;
export const validUnsubscribe = (id: string, t: string) => sign(id) === t;

// Signature details (public business info).
const SENDER_NAME = "Manet from Rent a Pro";
const BUSINESS_ADDRESS = process.env.INTRO_MAILING_ADDRESS || "1261 Jackson St, San Francisco, CA 94109";
const BUSINESS_PHONE = process.env.INTRO_PHONE || "(707) 494-9005";

export function introEmail(name: string, id: string) {
  const first = name.split(/\s+/)[0];
  return {
    subject: `New clients for ${name}, on your terms`,
    text: [
      `Hi ${first},`,
      "",
      "I run Rent a Pro (rentapro.dev). People come to us with a problem, and we connect them with a pro who can help, usually in minutes.",
      "",
      `${name} is already listed with us, so clients in your area can find you. Here's what that means for you:`,
      "• Extra revenue: clients pay for quick paid consults (calls, video, or written answers). You set your own rate.",
      "• Free leads: when someone needs hands-on work, we send them your way.",
      "• No cost to you, and no commitment. Take the jobs you want.",
      "",
      `Own your profile in 5 clicks. Sign up quick here: ${SITE}/become-an-expert?listing=${id}`,
      "",
      "Happy to chat and show you how it works. Just reply to this email.",
      "",
      BUSINESS_PHONE ? `Manet | ${BUSINESS_PHONE}` : "Manet",
      `Rent a Pro | ${SITE.replace("https://", "")}`,
      BUSINESS_ADDRESS,
      "",
      `Don't want emails from us? Unsubscribe: ${unsubscribeUrl(id)}`,
    ]
      .filter((l) => l !== null)
      .join("\n"),
  };
}

/** Send the next batch of intro emails. Returns counts. */
export async function sendIntroBatch(limit = INTRO_DAILY_CAP) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { sent: 0, skipped: "missing RESEND_API_KEY" };
  const admin = createAdminClient();

  // Daily cap across runs.
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count: today } = await admin
    .from("recruit_outreach")
    .select("id", { count: "exact", head: true })
    .eq("kind", "intro")
    .gte("created_at", since);
  const room = Math.max(0, Math.min(limit, INTRO_DAILY_CAP - (today ?? 0)));
  if (!room) return { sent: 0, skipped: "daily cap reached" };

  const { data: done } = await admin
    .from("recruit_outreach")
    .select("directory_expert_id, contact")
    .in("kind", ["intro", "optout"]);
  const skip = new Set((done ?? []).map((r) => r.directory_expert_id as string));
  // One email per address, even if a business has several listings.
  const usedEmails = new Set((done ?? []).map((r) => String(r.contact ?? "").toLowerCase()).filter(Boolean));

  const { data: pros } = await admin
    .from("directory_experts")
    .select("id, display_name, public_email")
    .eq("status", "listed")
    .eq("claimed", false)
    .not("public_email", "is", null)
    .neq("public_email", "")
    .limit(1000);
  const fresh = (pros ?? []).filter((p) => {
    const e = String(p.public_email).toLowerCase();
    if (skip.has(p.id) || usedEmails.has(e)) return false;
    usedEmails.add(e);
    return true;
  });
  const queue = fresh.slice(0, room);

  let sent = 0;
  for (const p of queue) {
    const { subject, text } = introEmail(p.display_name, p.id);
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM_EMAIL.replace(/^[^<]*</, `${SENDER_NAME} <`),
        to: p.public_email,
        subject,
        text,
        reply_to: process.env.DEMAND_NOTIFICATION_EMAIL || "mbyazidi@gmail.com",
        headers: {
          "List-Unsubscribe": `<${unsubscribeUrl(p.id).replace("/unsubscribe?", "/api/unsubscribe?")}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
    }).catch(() => null);
    const ok = Boolean(res?.ok);
    await admin.from("recruit_outreach").insert({
      directory_expert_id: p.id,
      kind: "intro",
      name: p.display_name,
      contact: p.public_email,
      status: ok ? "emailed" : "failed",
    });
    if (ok) sent++;
    await new Promise((r) => setTimeout(r, 600)); // stay under Resend's rate limit
  }
  const remaining = fresh.length - queue.length;
  return { sent, remaining };
}

/** Is an intro campaign under way (at least one intro sent)? The sweep keeps it going. */
export async function introCampaignStarted() {
  const admin = createAdminClient();
  const { count } = await admin
    .from("recruit_outreach")
    .select("id", { count: "exact", head: true })
    .eq("kind", "intro");
  return (count ?? 0) > 0;
}
