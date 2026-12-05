"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUser } from "@/lib/auth";
import { sendLeadEmail } from "@/lib/email";
import type { DirectoryExpert } from "@/lib/types";
import { FROM_EMAIL } from "@/lib/email-from";

/**
 * Capture a booking lead for an unclaimed (directory) expert and ping the
 * operator so they can broker the deal. Insert goes through normal RLS (anyone
 * may insert a lead). No-ops the email gracefully without RESEND_API_KEY.
 */
export async function submitLead(formData: FormData) {
  const directoryExpertId =
    String(formData.get("directory_expert_id") || "").trim() || null;
  const needText = String(formData.get("need_text") || "").trim() || null;
  const requesterContact =
    String(formData.get("requester_contact") || "").trim() || null;
  const user = await getUser();

  const supabase = await createClient();
  const { error } = await supabase.from("leads").insert({
    directory_expert_id: directoryExpertId,
    requester_id: user?.id ?? null,
    requester_contact: requesterContact,
    need_text: needText,
  });
  if (error) throw new Error(error.message);

  // Look up the listing for the operator ping (best-effort).
  let listing: DirectoryExpert | null = null;
  if (directoryExpertId) {
    const { data } = await supabase
      .from("directory_experts")
      .select("*")
      .eq("id", directoryExpertId)
      .maybeSingle();
    listing = (data as DirectoryExpert) ?? null;
  }

  await sendLeadEmail({
    expertName: listing?.display_name ?? "an expert",
    needText,
    requesterContact,
    expertContact:
      listing?.public_email ||
      listing?.public_phone ||
      listing?.booking_url ||
      listing?.website_url ||
      null,
    sourceUrl: listing?.source_url ?? null,
  });
}

/**
 * "Remove me" request for a directory listing. Listings are never removed by
 * visitors: this only alerts the operator, who reviews it from the admin page.
 */
export async function requestListingRemoval(formData: FormData) {
  const id = String(formData.get("directory_expert_id") || "").trim();
  const contact = String(formData.get("contact") || "").trim().slice(0, 200);
  if (!id) return;
  const admin = createAdminClient();
  const { data: listing } = await admin
    .from("directory_experts")
    .select("display_name, website_url")
    .eq("id", id)
    .single();
  const key = process.env.RESEND_API_KEY;
  if (!key) return;
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to: process.env.DEMAND_NOTIFICATION_EMAIL || "mbyazidi@gmail.com",
      subject: `[Rent a Pro] Removal request: ${listing?.display_name ?? id}`,
      text: [
        `Someone asked to remove the listing "${listing?.display_name ?? id}".`,
        listing?.website_url ? `Website: ${listing.website_url}` : null,
        contact ? `Their contact: ${contact}` : "No contact left.",
        `Listing: https://rentapro.dev/directory/${id}`,
        "Nothing was removed. Review it and hide it from the admin page if it's legit.",
      ]
        .filter(Boolean)
        .join("\n"),
    }),
  }).catch(() => {});
}
