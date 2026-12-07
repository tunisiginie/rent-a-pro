import { createAdminClient } from "@/lib/supabase/admin";
import { FROM_EMAIL } from "@/lib/email-from";
import { claimUrl } from "@/lib/claim";
import { greeting, PRO_VALUES, bullets } from "@/lib/pro-pitch";
import { respondUrl, type Offer } from "@/lib/consult";

// Follow-up sequence for pros we sent a real customer problem to (contact offers
// and the 12h agent's invites):
//   1. the offer itself (sent elsewhere)
//   2. ~3h, no response: "Don't want to help this customer?"
//   3. ~24h, no response: another pro took it (or it's still open) + enroll in 1 click
// Every claim is true at send time: we only say another pro took it when one accepted.

const H = 3600 * 1000;
const STEP2_AFTER = 3 * H;
const STEP3_AFTER = 24 * H;
const SIGN = ["", "Manet | (707) 494-9005", "Rent a Pro | rentapro.dev"].join("\n");
const OPERATOR = () => process.env.DEMAND_NOTIFICATION_EMAIL || "mbyazidi@gmail.com";

async function send(to: string, subject: string, text: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key || !to.includes("@")) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM_EMAIL, to, subject, text, reply_to: OPERATOR() }),
  }).catch(() => null);
  return Boolean(res?.ok);
}

async function optedOut(email: string) {
  const admin = createAdminClient();
  const { count } = await admin
    .from("recruit_outreach")
    .select("id", { count: "exact", head: true })
    .eq("kind", "optout")
    .ilike("contact", email);
  return Boolean(count);
}

const step2 = (name: string, need: string, link: string) => ({
  subject: `Don't want to help this customer?`,
  text: [
    greeting(name),
    "",
    "This customer is still waiting for someone to help:",
    `"${need.slice(0, 400)}"`,
    "",
    `If you can take it, it's yours. You set the rate: ${link}`,
    "",
    "If it's not your thing, no problem. Just tap Pass so we can send it to someone else.",
    SIGN,
  ].join("\n"),
});

const step3 = (name: string, need: string, taken: boolean, enroll: string) => ({
  subject: taken ? "Another pro took this job. Want first dibs next time?" : "Customers are looking for help like yours",
  text: [
    greeting(name),
    "",
    taken
      ? `Another expert picked up the customer who needed help with "${need.slice(0, 120)}". Next time it can be you.`
      : `We're still looking for someone to help with "${need.slice(0, 120)}", and requests like this come in all the time.`,
    "",
    "Enroll and these come straight to you first:",
    bullets(PRO_VALUES),
    "",
    `Enroll in 1 click: ${enroll}`,
    "",
    "Or hit my line with any questions: (707) 494-9005.",
    SIGN,
  ].join("\n"),
});

/** Run steps 2 and 3 for contact offers and agent invites. Called from the sweep. */
export async function runProSequences() {
  const admin = createAdminClient();
  let sent = 0;

  // Contact-request offers.
  const { data: offers } = await admin
    .from("consult_offers")
    .select("*")
    .in("status", ["sent"])
    .lt("followup_step", 3)
    .lt("sent_at", new Date(Date.now() - STEP2_AFTER).toISOString())
    .limit(50);
  for (const o of (offers ?? []) as (Offer & { followup_step: number })[]) {
    if (!o.email || (await optedOut(o.email))) continue;
    const age = Date.now() - Date.parse(o.sent_at);
    const { data: c } = await admin.from("consults").select("need_text, status").eq("id", o.consult_id).single();
    if (!c) continue;
    const enroll = o.directory_expert_id ? claimUrl(o.directory_expert_id, o.email) : "https://rentapro.dev/become-an-expert";
    if (o.followup_step === 1 && c.status === "reaching" && age < STEP3_AFTER) {
      const m = step2(o.name, c.need_text, respondUrl(o));
      if (await send(o.email, m.subject, m.text)) sent++;
      await admin.from("consult_offers").update({ followup_step: 2 }).eq("id", o.id);
    } else if (age >= STEP3_AFTER || c.status !== "reaching") {
      if (age < STEP3_AFTER) continue; // job gone early: wait for the day mark before step 3
      const m = step3(o.name, c.need_text, c.status === "accepted" || c.status === "done", enroll);
      if (await send(o.email, m.subject, m.text)) sent++;
      await admin.from("consult_offers").update({ followup_step: 3 }).eq("id", o.id);
    }
  }

  // 12h agent invites (people we found on the web).
  const { data: invites } = await admin
    .from("recruit_outreach")
    .select("id, request_id, directory_expert_id, name, contact, followup_step, created_at")
    .eq("kind", "recruit")
    .in("status", ["emailed", "followed_up"])
    .lt("followup_step", 3)
    .lt("created_at", new Date(Date.now() - STEP2_AFTER).toISOString())
    .limit(50);
  for (const r of invites ?? []) {
    const email = String(r.contact ?? "");
    if (!email.includes("@") || (await optedOut(email))) continue;
    const age = Date.now() - Date.parse(r.created_at);
    const { data: req } = await admin.from("help_requests").select("need_text, status").eq("id", r.request_id).single();
    if (!req) continue;
    const open = ["open", "recruiting", "escalated"].includes(req.status);
    const enroll = r.directory_expert_id ? claimUrl(r.directory_expert_id, email) : "https://rentapro.dev/become-an-expert";
    if (r.followup_step === 1 && open && age < STEP3_AFTER) {
      const m = step2(r.name, req.need_text, `reply to this email with your rate and when you can call them`);
      if (await send(email, m.subject, m.text.replace("it's yours. You set the rate: ", "it's yours. Just "))) sent++;
      await admin.from("recruit_outreach").update({ followup_step: 2, status: "followed_up" }).eq("id", r.id);
    } else if (age >= STEP3_AFTER) {
      const m = step3(r.name, req.need_text, ["matched", "answered"].includes(req.status), enroll);
      if (await send(email, m.subject, m.text)) sent++;
      await admin.from("recruit_outreach").update({ followup_step: 3 }).eq("id", r.id);
    }
  }
  return sent;
}

/** 12h passed with no pro: apologise to the client, tell them the progress, search again. */
export async function sendClientApologies() {
  const admin = createAdminClient();
  const { data: late } = await admin
    .from("help_requests")
    .select("id, need_text, requester_name, requester_contact, status")
    .in("status", ["open", "recruiting", "escalated"])
    .is("apology_sent_at", null)
    .lt("due_at", new Date().toISOString())
    .limit(20);
  let sent = 0;
  for (const r of late ?? []) {
    const { count } = await admin
      .from("recruit_outreach")
      .select("id", { count: "exact", head: true })
      .eq("request_id", r.id)
      .in("status", ["emailed", "followed_up", "queued"]);
    const reached = count ?? 0;
    const first = r.requester_name?.split(/\s+/)[0];
    const text = [
      `Hi${first ? ` ${first}` : ""},`,
      "",
      `I'm sorry we haven't matched you with a pro yet for "${r.need_text.slice(0, 160)}".`,
      "",
      "Here's where things stand:",
      `• We've reached out to ${reached} pro${reached === 1 ? "" : "s"} so far and are waiting on responses.`,
      "• We're reaching out to more pros for you today, starting with ones closest to you.",
      "• You'll hear from us the moment someone says yes.",
      "",
      "If you can add any detail (what you've tried, timing, budget), just reply. It helps us find the right person faster.",
      "",
      `Your request: https://rentapro.dev/request/${r.id}`,
      "",
      "Manet | Rent a Pro",
      "(707) 494-9005",
    ].join("\n");
    const ok = r.requester_contact.includes("@")
      ? await send(r.requester_contact, "Update on your Rent a Pro request", text)
      : false;
    await admin.from("help_requests").update({ apology_sent_at: new Date().toISOString() }).eq("id", r.id);
    const { runRecruiter } = await import("@/lib/recruiter");
    await runRecruiter(r.id, "context").catch(() => null); // fresh wave right now
    if (ok) sent++;
  }
  return sent;
}
