"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { hasServiceRole } from "@/lib/supabase/env";
import { logAsk } from "@/lib/ask-log";
import { headers } from "next/headers";
import { geoFromHeaders } from "@/lib/geo";
import { runRecruiter } from "@/lib/recruiter";
import { BLOCKED_MESSAGE, isOffensive } from "@/lib/moderation";

/** Client submits a question. The recruiter agent fires right after the response. */
export async function submitHelpRequest(formData: FormData) {
  const need = String(formData.get("need_text") || "").trim();
  const contact = String(formData.get("requester_contact") || "").trim();
  const name = String(formData.get("requester_name") || "").trim() || null;
  const smsConsent = formData.get("sms_consent") === "yes";

  const back = (msg: string) =>
    redirect(`/request?${new URLSearchParams({ error: msg, q: need.slice(0, 500) })}`);
  if (need.length < 10) back("Tell us a bit more about what you need.");
  if (!contact) back("Add an email or phone so a pro can reach you.");
  if (await isOffensive(`${name ?? ""}\n${need}`)) back(BLOCKED_MESSAGE);

  // Works with just the public key (security-definer RPC); no service role needed.
  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("submit_help_request", {
    p_need: need,
    p_contact: contact,
    p_name: name,
    p_category: null,
  });
  if (error || !id) {
    console.error("submit_help_request failed", error);
    back("We couldn't save your request just now. Please try again in a minute.");
  }

  const geo = geoFromHeaders(await headers());
  if ((geo.label || smsConsent) && hasServiceRole()) {
    await createAdminClient()
      .from("help_requests")
      .update({ ...(geo.label ? { client_location: geo.label } : {}), sms_consent: smsConsent })
      .eq("id", id);
  }
  after(() => logAsk("request", need, { path: `/request/${id}` }));
  if (hasServiceRole()) after(() => runRecruiter(id as string, "new"));
  else console.warn("SUPABASE_SERVICE_ROLE_KEY missing: recruiter agent skipped");
  redirect(`/request/${id}`);
}

/** Operator posts the answer (from a pro, or their own). */
export async function answerHelpRequest(formData: FormData) {
  const profile = await getProfile();
  if (!profile?.is_admin) throw new Error("Not authorized.");
  const id = String(formData.get("request_id"));
  const answer = String(formData.get("answer_text") || "").trim();
  if (!answer) throw new Error("Write the answer first.");
  const admin = createAdminClient();
  const { error } = await admin
    .from("help_requests")
    .update({ answer_text: answer, status: "answered", answered_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
  revalidatePath(`/request/${id}`);
}

/** Client adds more details (spoken or typed). Kicks off a fresh search wave with them. */
export async function addRequestContext(formData: FormData) {
  const id = String(formData.get("request_id") || "");
  const body = String(formData.get("body") || "").trim();
  const source = formData.get("source") === "voice" ? "voice" : "text";
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Request not found.");
  if (body.length < 3) throw new Error("Add a few words first.");
  if (await isOffensive(body)) return { error: BLOCKED_MESSAGE };

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_help_request_note", {
    p_id: id,
    p_body: body,
    p_source: source,
  });
  if (error) throw new Error(error.message || "Couldn't add that. Try again.");

  after(() => logAsk("note", body, { path: `/request/${id}` }));
  if (hasServiceRole()) after(() => runRecruiter(id, "context"));
  revalidatePath(`/request/${id}`);
}

/** Operator stops (matched/closed) or restarts (recruiting) the search for a request. */
export async function setHelpRequestStatus(formData: FormData) {
  const profile = await getProfile();
  if (!profile?.is_admin) throw new Error("Not authorized.");
  const id = String(formData.get("request_id"));
  const status = String(formData.get("status"));
  if (!["matched", "closed", "recruiting"].includes(status)) throw new Error("Bad status.");
  const admin = createAdminClient();
  const { error } = await admin.from("help_requests").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
  revalidatePath(`/request/${id}`);
}

/** Admin: run another search wave for a request right now. */
export async function searchAgainNow(formData: FormData) {
  const profile = await getProfile();
  if (!profile?.is_admin) throw new Error("Not authorized.");
  const id = String(formData.get("request_id"));
  const admin = createAdminClient();
  await admin.from("help_requests").update({ status: "recruiting" }).eq("id", id).in("status", ["open", "recruiting", "escalated", "closed"]);
  after(() => runRecruiter(id, "context"));
  revalidatePath("/admin");
}
