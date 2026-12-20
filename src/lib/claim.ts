import { createHmac } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// One-click claim: the link we email to a listed pro is signed for that listing +
// email. Pressing "Set me up" signs them in as that email and builds their profile
// from the listing. No form, no password. They can edit everything afterwards.

const SITE = "https://rentapro.dev";
const TTL_DAYS = 45;

function sign(id: string, email: string, exp: number) {
  return createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY || "dev")
    .update(`claim:${id}:${email.toLowerCase()}:${exp}`)
    .digest("hex")
    .slice(0, 32);
}

export function claimUrl(listingId: string | null, email: string | null | undefined) {
  if (!listingId || !email || !email.includes("@")) return `${SITE}/become-an-expert`;
  const exp = Math.floor(Date.now() / 1000) + TTL_DAYS * 86400;
  const q = new URLSearchParams({ e: email.toLowerCase(), x: String(exp), t: sign(listingId, email, exp) });
  return `${SITE}/claim/${listingId}?${q}`;
}

export function validClaim(id: string, email: string, exp: string, t: string) {
  const x = Number(exp);
  if (!x || x < Date.now() / 1000) return false;
  return sign(id, email, x) === t;
}

/** Sign the pro in as `email` (creating the account if needed) and build their profile. */
export async function claimListing(listingId: string, email: string) {
  const admin = createAdminClient();
  const { data: listing } = await admin.from("directory_experts").select("*").eq("id", listingId).single();
  if (!listing) throw new Error("Listing not found.");

  // 1. Account: create if new (already-confirmed: they proved the inbox by clicking our email).
  await admin.auth.admin.createUser({ email, email_confirm: true }).catch(() => null);
  const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (linkErr || !link?.properties?.hashed_token) throw new Error(linkErr?.message || "Couldn't sign you in.");

  // 2. Session cookies for this browser.
  const supabase = await createClient();
  const { data: auth, error: otpErr } = await supabase.auth.verifyOtp({
    token_hash: link.properties.hashed_token,
    type: "magiclink",
  });
  if (otpErr || !auth.user) throw new Error(otpErr?.message || "Couldn't sign you in.");
  const userId = auth.user.id;

  // 3. Profile from the listing (skip if they already have one).
  const { data: existing } = await admin.from("expert_profiles").select("id").eq("user_id", userId).maybeSingle();
  let expertId = existing?.id as string | undefined;
  if (!expertId) {
    const { data: created, error } = await admin
      .from("expert_profiles")
      .insert({
        user_id: userId,
        display_name: listing.display_name,
        headline: listing.headline,
        bio: listing.blurb,
        category_slugs: listing.category_slugs ?? [],
        specialties: listing.specialties ?? [],
        photo_url: listing.photo_url || null,
        status: "approved", // already a public listing; they can edit right away
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    expertId = created.id;
  }
  await admin
    .from("directory_experts")
    .update({ claimed: true, claimed_expert_id: expertId, status: "hidden" })
    .eq("id", listingId);
  await admin.from("profiles").update({ full_name: listing.display_name }).eq("id", userId).then(
    () => null,
    () => null,
  );
  return expertId;
}
