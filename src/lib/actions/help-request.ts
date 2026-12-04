"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getProfile, getUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { runRecruiter } from "@/lib/recruiter";

/** Client submits a question. The recruiter agent fires right after the response. */
export async function submitHelpRequest(formData: FormData) {
  const need = String(formData.get("need_text") || "").trim();
  const contact = String(formData.get("requester_contact") || "").trim();
  const name = String(formData.get("requester_name") || "").trim() || null;
  const category = String(formData.get("category") || "").trim() || null;
  if (need.length < 10) throw new Error("Tell us a bit more about what you need.");
  if (!contact) throw new Error("Add an email or phone so a pro can reach you.");

  const user = await getUser();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("help_requests")
    .insert({
      need_text: need.slice(0, 4000),
      requester_contact: contact.slice(0, 200),
      requester_name: name?.slice(0, 120) ?? null,
      category_slug: category,
      requester_id: user?.id ?? null,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not save your request.");

  after(() => runRecruiter(data.id, "new"));
  redirect(`/request/${data.id}`);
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
