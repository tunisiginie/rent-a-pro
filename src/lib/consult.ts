import { randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { FROM_EMAIL } from "@/lib/email-from";
import { sendSms } from "@/lib/sms";
import { nearness, parseLabel } from "@/lib/geo";
import { claimUrl } from "@/lib/claim";

// "Contact a pro" flow:
//   client asks -> the chosen pro is offered the job instantly (email + text)
//   -> first pro to Accept gets the client's contact details
//   -> nobody accepts within ESCALATE_AFTER_MS -> offer goes out to more pros.

export const ESCALATE_AFTER_MS = Number(process.env.CONSULT_ESCALATE_MS || 75_000); // 1:15
const WAVE_SIZE = 8;
const SITE = "https://rentapro.dev";
const OPERATOR = () => process.env.DEMAND_NOTIFICATION_EMAIL || "mbyazidi@gmail.com";

export const CONTACT_METHODS = {
  call: "Phone call",
  text: "Text message",
  facetime: "FaceTime",
  email: "Email",
  video: "Video chat",
} as const;
export type ContactMethod = keyof typeof CONTACT_METHODS;

export type Consult = {
  id: string;
  need_text: string;
  client_name: string | null;
  client_contact: string;
  preferred: ContactMethod;
  category_slug: string | null;
  status: "reaching" | "accepted" | "cancelled" | "done";
  accepted_offer_id: string | null;
  accepted_at: string | null;
  escalated_at: string | null;
  help_request_id: string | null;
  sms_consent?: boolean;
  client_token: string | null;
  client_location?: string | null;
  created_at: string;
};

export type Offer = {
  id: string;
  consult_id: string;
  directory_expert_id: string | null;
  expert_id: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  token: string;
  wave: number;
  status: "sent" | "accepted" | "later" | "passed" | "taken" | "failed";
  message: string | null;
  sent_at: string;
  responded_at: string | null;
};

type Target = {
  near?: number;
  directory_expert_id?: string | null;
  expert_id?: string | null;
  name: string;
  email: string | null;
  phone: string | null;
};

async function sendEmail(to: string, subject: string, text: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key || !to.includes("@")) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM_EMAIL, to, subject, text, reply_to: OPERATOR() }),
  }).catch(() => null);
  return Boolean(res?.ok);
}

export const respondUrl = (o: Pick<Offer, "id" | "token">) => `${SITE}/respond/${o.id}?t=${o.token}`;
export const statusUrl = (consultId: string) => `${SITE}/consult/${consultId}`;
const isEmail = (s: string) => s.includes("@");

/** Offer the job to a set of pros and notify each one (email + text). */
async function offerTo(consult: Consult, targets: Target[], wave: number) {
  const admin = createAdminClient();
  let reached = 0;
  for (const t of targets) {
    if (!t.email && !t.phone) continue;
    const token = randomBytes(16).toString("hex");
    const { data: offer } = await admin
      .from("consult_offers")
      .insert({
        consult_id: consult.id,
        directory_expert_id: t.directory_expert_id ?? null,
        expert_id: t.expert_id ?? null,
        name: t.name,
        email: t.email,
        phone: t.phone,
        token,
        wave,
      })
      .select("*")
      .single<Offer>();
    if (!offer) continue;

    const link = respondUrl(offer);
    const brief = consult.need_text.slice(0, 600);
    const emailed = t.email
      ? await sendEmail(
          t.email,
          `New client needs help now: ${consult.need_text.slice(0, 60)}`,
          [
            `Hi ${t.name.split(/\s+/)[0]},`,
            "",
            "Someone near you needs help right now:",
            `"${brief}"`,
            "",
            `They'd like a ${CONTACT_METHODS[consult.preferred].toLowerCase()}. You set your own rate.`,
            "",
            `Accept, reply later, or pass: ${link}`,
            "",
            "First pro to accept gets the client. Accept and we'll show you their contact info right away.",
            "",
            "New to Rent a Pro? We bring you free local customers, more visibility, and clients who stay yours for life. No signup fees; we take a small % when you get paid.",
            t.directory_expert_id ? `Get these first, enroll in 1 click: ${claimUrl(t.directory_expert_id, t.email)}` : "",
            "",
            "Manet | Rent a Pro",
            "rentapro.dev",
          ].join("\n"),
        )
      : false;
    // Only text pros who signed up with us; listings we found never opted in to texts.
    const texted = t.expert_id && t.phone ? await sendSms(
      t.phone,
      `${consult.client_name?.split(/\s+/)[0] || "Someone"} wants help with: "${consult.need_text.slice(0, 140)}". Open to a call? ${link}\n- Manet at Rent a Pro`,
    ) : false;
    if (!emailed && !texted) {
      await admin.from("consult_offers").update({ status: "failed" }).eq("id", offer.id);
    } else reached++;
  }
  return reached;
}

/**
 * The 12h search found pros for a help request: offer them the job with the same
 * one-tap Accept / Later / Pass page, instead of asking them to reply by email.
 * One consult per help request; its 1:15 fan-out is skipped because the recruiter
 * already runs its own search waves.
 */
export async function offerHelpRequest(
  req: { id: string; need_text: string; requester_name: string | null; requester_contact: string; category_slug: string | null; client_location?: string | null; sms_consent?: boolean },
  targets: Target[],
  wave: number,
) {
  const admin = createAdminClient();
  let { data: consult } = await admin
    .from("consults")
    .select("*")
    .eq("help_request_id", req.id)
    .maybeSingle<Consult>();
  if (!consult) {
    const now = new Date().toISOString();
    const { data: created } = await admin
      .from("consults")
      .insert({
        need_text: req.need_text.slice(0, 4000),
        client_name: req.requester_name?.slice(0, 120) || null,
        client_contact: req.requester_contact.slice(0, 200),
        preferred: isEmail(req.requester_contact) ? "email" : "call",
        category_slug: req.category_slug,
        client_token: randomBytes(12).toString("hex"),
        client_location: req.client_location ?? null,
        help_request_id: req.id,
        escalated_at: now,
        sms_consent: Boolean(req.sms_consent),
      })
      .select("*")
      .single<Consult>();
    consult = created;
  }
  if (!consult || consult.status !== "reaching") return 0;
  return offerTo(consult, targets, wave);
}

/** Client asked a specific pro. Creates the consult and offers it to that pro instantly. */
export async function startConsult(input: {
  need: string;
  name: string | null;
  contact: string;
  preferred: ContactMethod;
  directoryExpertId?: string | null;
  expertId?: string | null;
  location?: string | null;
  smsConsent?: boolean;
}) {
  const admin = createAdminClient();

  // Who was asked first.
  let target: Target | null = null;
  let category: string | null = null;
  if (input.directoryExpertId) {
    const { data: d } = await admin
      .from("directory_experts")
      .select("id, display_name, public_email, public_phone, category_slugs")
      .eq("id", input.directoryExpertId)
      .single();
    if (d) {
      target = { directory_expert_id: d.id, name: d.display_name, email: d.public_email, phone: d.public_phone };
      category = d.category_slugs?.[0] ?? null;
    }
  } else if (input.expertId) {
    const { data: e } = await admin
      .from("expert_profiles")
      .select("id, user_id, display_name, category_slugs")
      .eq("id", input.expertId)
      .single();
    if (e) {
      const { data: p } = await admin.from("profiles").select("email").eq("id", e.user_id).single();
      target = { expert_id: e.id, name: e.display_name, email: p?.email ?? null, phone: null };
      category = e.category_slugs?.[0] ?? null;
    }
  }

  const { data: consult, error } = await admin
    .from("consults")
    .insert({
      need_text: input.need.slice(0, 4000),
      client_name: input.name?.slice(0, 120) || null,
      client_contact: input.contact.slice(0, 200),
      preferred: input.preferred,
      category_slug: category,
      first_directory_expert_id: input.directoryExpertId ?? null,
      first_expert_id: input.expertId ?? null,
      client_token: randomBytes(12).toString("hex"),
      client_location: input.location ?? null,
      sms_consent: Boolean(input.smsConsent),
    })
    .select("*")
    .single<Consult>();
  if (error || !consult) throw new Error(error?.message || "Couldn't start the request.");

  const reached = target ? await offerTo(consult, [target], 0) : 0;
  // Their pro can't be reached at all: go wide right away instead of waiting.
  if (!reached) await escalate(consult.id, "pro unreachable");

  await sendEmail(
    OPERATOR(),
    `[Rent a Pro] Contact request${target ? ` for ${target.name}` : ""}: ${consult.need_text.slice(0, 50)}`,
    [
      `"${consult.need_text}"`,
      `Client: ${consult.client_name ?? "-"} / ${consult.client_contact} (wants ${CONTACT_METHODS[consult.preferred]})`,
      target ? `Asked: ${target.name} (${target.email ?? "no email"}${target.phone ? `, ${target.phone}` : ""})` : null,
      reached ? "Offer sent." : "Couldn't reach that pro, offered to others.",
      `Live status: ${statusUrl(consult.id)}`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  return consult;
}

/** Fan the job out to more pros in the same field. Safe to call repeatedly. */
export async function escalate(consultId: string, _reason = "no answer in 1:15") { // eslint-disable-line @typescript-eslint/no-unused-vars
  const admin = createAdminClient();
  // Claim the escalation atomically so concurrent pollers don't double-send.
  const { data: claimed } = await admin
    .from("consults")
    .update({ escalated_at: new Date().toISOString() })
    .eq("id", consultId)
    .eq("status", "reaching")
    .is("escalated_at", null)
    .select("*")
    .single<Consult>();
  if (!claimed) return 0;

  const { data: prior } = await admin
    .from("consult_offers")
    .select("directory_expert_id, expert_id, email")
    .eq("consult_id", consultId);
  const seenDir = new Set((prior ?? []).map((p) => p.directory_expert_id).filter(Boolean));
  const seenExp = new Set((prior ?? []).map((p) => p.expert_id).filter(Boolean));
  const seenEmail = new Set((prior ?? []).map((p) => (p.email ?? "").toLowerCase()).filter(Boolean));

  const targets: Target[] = [];
  // Approved pros on the platform first.
  let expQ = admin.from("expert_profiles").select("id, user_id, display_name").eq("status", "approved");
  if (claimed.category_slug) expQ = expQ.contains("category_slugs", [claimed.category_slug]);
  const { data: exps } = await expQ.limit(20);
  if (exps?.length) {
    const { data: profs } = await admin.from("profiles").select("id, email").in("id", exps.map((e) => e.user_id));
    const emailOf = new Map((profs ?? []).map((p) => [p.id, p.email as string | null]));
    for (const e of exps) {
      if (seenExp.has(e.id)) continue;
      targets.push({ expert_id: e.id, name: e.display_name, email: emailOf.get(e.user_id) ?? null, phone: null });
    }
  }
  // Then listed pros with a way to reach them.
  let dirQ = admin
    .from("directory_experts")
    .select("id, display_name, public_email, public_phone, location")
    .eq("status", "listed");
  if (claimed.category_slug) dirQ = dirQ.contains("category_slugs", [claimed.category_slug]);
  const { data: dirs } = await dirQ.limit(60);
  for (const d of dirs ?? []) {
    if (seenDir.has(d.id)) continue;
    if (d.public_email && seenEmail.has(d.public_email.toLowerCase())) continue;
    if (!d.public_email && !d.public_phone) continue;
    targets.push({
      directory_expert_id: d.id,
      name: d.display_name,
      email: d.public_email,
      phone: d.public_phone,
      near: nearness(d.location, parseLabel(claimed.client_location)),
    });
  }
  // Optouts never get offers.
  const { data: optouts } = await admin.from("recruit_outreach").select("contact").eq("kind", "optout");
  const blocked = new Set((optouts ?? []).map((o) => String(o.contact ?? "").toLowerCase()));
  // Nearest pros first (same city, then same state), shuffled within each ring.
  const pick = targets
    .filter((t) => !t.email || !blocked.has(t.email.toLowerCase()))
    .map((t) => ({ t, r: Math.random() }))
    .sort((a, b) => (b.t.near ?? 0) - (a.t.near ?? 0) || a.r - b.r)
    .map((x) => x.t)
    .slice(0, WAVE_SIZE);

  const reached = await offerTo(claimed, pick, 1);

  // Also hand it to the 12h agent so it searches the web for more pros.
  if (!claimed.help_request_id) {
    const { data: hr } = await admin
      .from("help_requests")
      .insert({
        need_text: claimed.need_text,
        requester_name: claimed.client_name,
        requester_contact: claimed.client_contact,
        category_slug: claimed.category_slug,
        client_location: claimed.client_location ?? null,
      })
      .select("id")
      .single();
    if (hr) {
      await admin.from("consults").update({ help_request_id: hr.id }).eq("id", consultId);
      const { runRecruiter } = await import("@/lib/recruiter");
      await runRecruiter(hr.id, "new").catch(() => null);
    }
  }
  return reached;
}

/** Called by the client's status page while it polls: escalates when the clock runs out. */
export async function tick(consultId: string) {
  const admin = createAdminClient();
  const { data: c } = await admin.from("consults").select("*").eq("id", consultId).single<Consult>();
  if (!c) return null;
  if (c.status === "reaching" && !c.escalated_at && Date.now() - Date.parse(c.created_at) > ESCALATE_AFTER_MS) {
    await escalate(c.id);
  }
  return c;
}

/** Public view of a consult for the client's status page. */
export async function consultStatus(consultId: string) {
  const admin = createAdminClient();
  const c = await tick(consultId);
  if (!c) return null;
  const { data: offers } = await admin
    .from("consult_offers")
    .select("id, name, status, message, responded_at, wave")
    .eq("consult_id", consultId)
    .order("sent_at");
  const accepted = (offers ?? []).find((o) => o.id === c.accepted_offer_id) ?? null;
  return {
    id: c.id,
    need: c.need_text,
    preferred: c.preferred,
    status: c.status,
    created_at: c.created_at,
    accepted_at: c.accepted_at,
    escalated: Boolean(c.escalated_at),
    reachedCount: (offers ?? []).filter((o) => o.status !== "failed").length,
    acceptedBy: accepted?.name ?? null,
    messages: (offers ?? [])
      .filter((o) => o.message)
      .map((o) => ({ from: o.name, text: o.message as string, at: o.responded_at })),
  };
}

/** Load an offer for the pro, verifying the secret link. */
export async function loadOffer(offerId: string, token: string) {
  if (!/^[0-9a-f-]{36}$/i.test(offerId) || !token) return null;
  const admin = createAdminClient();
  const { data: offer } = await admin.from("consult_offers").select("*").eq("id", offerId).single<Offer>();
  if (!offer || offer.token !== token) return null;
  const { data: consult } = await admin.from("consults").select("*").eq("id", offer.consult_id).single<Consult>();
  if (!consult) return null;
  return { offer, consult };
}

/** Pro taps Accept. First one wins. */
export async function acceptOffer(offerId: string, token: string) {
  const loaded = await loadOffer(offerId, token);
  if (!loaded) return { ok: false as const, reason: "bad-link" };
  const { offer, consult } = loaded;
  const admin = createAdminClient();
  if (consult.accepted_offer_id === offer.id) return { ok: true as const };

  const { data: won } = await admin
    .from("consults")
    .update({ status: "accepted", accepted_offer_id: offer.id, accepted_at: new Date().toISOString() })
    .eq("id", consult.id)
    .eq("status", "reaching")
    .select("id")
    .single();
  if (!won) {
    await admin.from("consult_offers").update({ status: "taken" }).eq("id", offer.id);
    return { ok: false as const, reason: "taken" };
  }
  const now = new Date().toISOString();
  await admin.from("consult_offers").update({ status: "accepted", responded_at: now }).eq("id", offer.id);
  await admin
    .from("consult_offers")
    .update({ status: "taken" })
    .eq("consult_id", consult.id)
    .in("status", ["sent", "later"])
    .neq("id", offer.id);
  if (consult.help_request_id) {
    await admin.from("help_requests").update({ status: "matched" }).eq("id", consult.help_request_id);
  }

  // Tell the client.
  const msg = `${offer.name} accepted your request and will reach you ASAP by ${CONTACT_METHODS[consult.preferred].toLowerCase()}.`;
  if (isEmail(consult.client_contact)) {
    await sendEmail(
      consult.client_contact,
      `${offer.name} accepted your request`,
      [msg, "", `Your request: "${consult.need_text.slice(0, 400)}"`, "", `Status: ${statusUrl(consult.id)}`].join("\n"),
    );
  } else {
    if (consult.sms_consent) await sendSms(consult.client_contact, `Rent a Pro: ${msg} Status: ${statusUrl(consult.id)} Reply STOP to opt out.`);
  }
  await sendEmail(OPERATOR(), `[Rent a Pro] ${offer.name} accepted: ${consult.need_text.slice(0, 50)}`, [
    `"${consult.need_text}"`,
    `Client: ${consult.client_name ?? "-"} / ${consult.client_contact} (${CONTACT_METHODS[consult.preferred]})`,
    `Pro: ${offer.name} (${offer.email ?? ""} ${offer.phone ?? ""})`,
    `Accepted after ${Math.round((Date.now() - Date.parse(consult.created_at)) / 1000)}s`,
  ].join("\n"));
  return { ok: true as const };
}

/** Pro can't take it now but sends the client a message. The clock keeps running. */
export async function replyLater(offerId: string, token: string, message: string) {
  const loaded = await loadOffer(offerId, token);
  if (!loaded) return false;
  const { offer, consult } = loaded;
  const admin = createAdminClient();
  const text = message.trim().slice(0, 1500);
  await admin
    .from("consult_offers")
    .update({ status: "later", message: text || null, responded_at: new Date().toISOString() })
    .eq("id", offer.id);
  if (text) {
    const body = `${offer.name} replied: "${text}"`;
    if (isEmail(consult.client_contact)) {
      await sendEmail(consult.client_contact, `Message from ${offer.name}`, `${body}\n\nStatus: ${statusUrl(consult.id)}`);
    } else {
      if (consult.sms_consent) await sendSms(consult.client_contact, `Rent a Pro: ${body} Reply STOP to opt out.`);
    }
  }
  return true;
}

/** Pro passes. Go wide immediately rather than waiting out the clock. */
export async function passOffer(offerId: string, token: string) {
  const loaded = await loadOffer(offerId, token);
  if (!loaded) return false;
  const admin = createAdminClient();
  await admin
    .from("consult_offers")
    .update({ status: "passed", responded_at: new Date().toISOString() })
    .eq("id", loaded.offer.id);
  if (loaded.consult.status === "reaching") await escalate(loaded.consult.id, "pro passed");
  return true;
}

/** Sweep: escalate stale consults whose client closed the page before 1:15. */
export async function sweepConsults() {
  const admin = createAdminClient();
  const cutoff = new Date(Date.now() - ESCALATE_AFTER_MS).toISOString();
  const { data } = await admin
    .from("consults")
    .select("id")
    .eq("status", "reaching")
    .is("escalated_at", null)
    .lt("created_at", cutoff)
    .limit(20);
  for (const c of data ?? []) await escalate(c.id);
  return (data ?? []).length;
}


// ---------------------------------------------------------------------------
// Staying in the loop: tap tracking + check-ins
// ---------------------------------------------------------------------------

export type EventKind =
  | "tap_call"
  | "tap_text"
  | "tap_facetime"
  | "tap_email"
  | "checkin_sent"
  | "client_yes"
  | "client_no"
  | "pro_done"
  | "pro_no_answer";

const EVENT_LABEL: Record<EventKind, string> = {
  tap_call: "tapped CALL",
  tap_text: "tapped TEXT",
  tap_facetime: "tapped FACETIME",
  tap_email: "tapped EMAIL",
  checkin_sent: "check-in sent",
  client_yes: "CLIENT: pro reached me",
  client_no: "CLIENT: pro did NOT reach me",
  pro_done: "PRO: connected / done",
  pro_no_answer: "PRO: client didn't answer",
};

export async function recordEvent(consult: Consult, offer: Offer | null, kind: EventKind, notify = true) {
  const admin = createAdminClient();
  await admin.from("consult_events").insert({ consult_id: consult.id, offer_id: offer?.id ?? null, kind });
  if (!notify) return;
  const mins = Math.round((Date.now() - Date.parse(consult.created_at)) / 60000);
  await sendEmail(
    OPERATOR(),
    `[Rent a Pro] ${offer?.name ?? "Client"} ${EVENT_LABEL[kind]}: ${consult.need_text.slice(0, 40)}`,
    [
      `${offer?.name ?? "Client"} ${EVENT_LABEL[kind]} (${mins} min after the request).`,
      `Request: "${consult.need_text.slice(0, 300)}"`,
      `Client: ${consult.client_name ?? "-"} / ${consult.client_contact}`,
      `Status: ${statusUrl(consult.id)}`,
    ].join("\n"),
  );
}

/** Put an accepted request back out (pro never connected). The original pro is excluded. */
export async function reopen(consultId: string) {
  const admin = createAdminClient();
  const { data: c } = await admin
    .from("consults")
    .update({ status: "reaching", accepted_offer_id: null, accepted_at: null, escalated_at: null })
    .eq("id", consultId)
    .eq("status", "accepted")
    .select("accepted_offer_id")
    .maybeSingle();
  if (c === null) return false;
  await admin
    .from("consult_offers")
    .update({ status: "passed" })
    .eq("consult_id", consultId)
    .eq("status", "accepted");
  await escalate(consultId);
  return true;
}

export const checkinUrl = (c: Pick<Consult, "id" | "client_token">) =>
  `${SITE}/checkin/${c.id}?t=${c.client_token ?? ""}`;

/** ~45 min after a pro accepts, ask both sides whether they connected. */
export async function sendCheckins() {
  const admin = createAdminClient();
  const cutoff = new Date(Date.now() - 45 * 60 * 1000).toISOString();
  const { data: due } = await admin
    .from("consults")
    .select("*")
    .eq("status", "accepted")
    .lt("accepted_at", cutoff)
    .limit(30);
  let sent = 0;
  for (const c of (due ?? []) as Consult[]) {
    const { count } = await admin
      .from("consult_events")
      .select("id", { count: "exact", head: true })
      .eq("consult_id", c.id)
      .eq("kind", "checkin_sent");
    if (count) continue;
    const { data: offer } = await admin.from("consult_offers").select("*").eq("id", c.accepted_offer_id).single<Offer>();
    const pro = offer?.name ?? "your pro";
    const clientMsg = `Did ${pro} reach you about "${c.need_text.slice(0, 80)}"? Tap to tell us: ${checkinUrl(c)}`;
    if (isEmail(c.client_contact)) await sendEmail(c.client_contact, `Did ${pro} reach you?`, clientMsg);
    else if (c.sms_consent) await sendSms(c.client_contact, `Rent a Pro: ${clientMsg} Reply STOP to opt out.`);
    if (offer?.email) {
      await sendEmail(
        offer.email,
        `Did you connect with your Rent a Pro client?`,
        `Quick check-in on "${c.need_text.slice(0, 80)}". Tap Done or No answer: ${respondUrl(offer)}`,
      );
    }
    await recordEvent(c, offer ?? null, "checkin_sent", false);
    sent++;
  }
  return sent;
}
