"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import {
  acceptOffer,
  loadOffer,
  passOffer,
  recordEvent,
  reopen,
  replyLater,
  startConsult,
  CONTACT_METHODS,
  type ContactMethod,
} from "@/lib/consult";
import { logAsk } from "@/lib/ask-log";
import { BLOCKED_MESSAGE, isOffensive } from "@/lib/moderation";
import { headers } from "next/headers";
import { geoFromHeaders } from "@/lib/geo";

/** Client taps Contact. */
export async function contactPro(formData: FormData) {
  const need = String(formData.get("need") || "").trim();
  const contact = String(formData.get("contact") || "").trim();
  const name = String(formData.get("name") || "").trim() || null;
  const preferredRaw = String(formData.get("preferred") || "call");
  const preferred = (preferredRaw in CONTACT_METHODS ? preferredRaw : "call") as ContactMethod;
  const directoryExpertId = String(formData.get("directory_expert_id") || "") || null;
  const expertId = String(formData.get("expert_id") || "") || null;
  const back = String(formData.get("back") || "/");
  const smsConsent = formData.get("sms_consent") === "yes";

  const fail = (msg: string) =>
    redirect(`${back}${back.includes("?") ? "&" : "?"}${new URLSearchParams({ contactError: msg })}#contact`);
  if (need.length < 5) fail("Tell the pro a bit more about the problem.");
  if (contact.length < 7) fail("Add an email or phone so the pro can reach you.");
  if (preferred === "email" && !contact.includes("@")) fail("You picked email: add your email address.");
  if ((preferred === "call" || preferred === "text" || preferred === "facetime") && contact.replace(/\D/g, "").length < 10)
    fail("Add a phone number so they can call or text you.");
  if (await isOffensive(`${name ?? ""}\n${need}`)) fail(BLOCKED_MESSAGE);

  const location = geoFromHeaders(await headers()).label;
  const consult = await startConsult({ need, name, contact, preferred, directoryExpertId, expertId, location, smsConsent });
  after(() => logAsk("request", `[contact] ${need}`, { path: `/consult/${consult.id}` }));
  redirect(`/consult/${consult.id}`);
}

/** Pro taps Accept / Reply later / Pass on their response page. */
export async function respondToOffer(formData: FormData) {
  const offerId = String(formData.get("offer_id") || "");
  const token = String(formData.get("t") || "");
  const action = String(formData.get("action") || "");
  const message = String(formData.get("message") || "");
  const base = `/respond/${offerId}?t=${token}`;
  if (action === "accept") {
    const r = await acceptOffer(offerId, token);
    redirect(`${base}&r=${r.ok ? "accepted" : r.reason}`);
  }
  if (action === "later") {
    await replyLater(offerId, token, message);
    redirect(`${base}&r=later`);
  }
  if (action === "done" || action === "no_answer") {
    const loaded = await loadOffer(offerId, token);
    if (loaded && loaded.consult.accepted_offer_id === loaded.offer.id) {
      await recordEvent(loaded.consult, loaded.offer, action === "done" ? "pro_done" : "pro_no_answer");
      if (action === "no_answer") await reopen(loaded.consult.id);
    }
    redirect(`${base}&r=${action}`);
  }
  if (action === "pass") {
    await passOffer(offerId, token);
    redirect(`${base}&r=passed`);
  }
  redirect(base);
}
