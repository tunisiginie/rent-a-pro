import { createAdminClient } from "@/lib/supabase/admin";
import { validUnsubscribe } from "@/lib/intro";

/** Record an opt-out for a listing. Returns false for a bad link. */
export async function optOut(id: string, t: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !validUnsubscribe(id, t)) return false;
  const admin = createAdminClient();
  const { data: row } = await admin
    .from("directory_experts")
    .select("display_name, public_email")
    .eq("id", id)
    .single();
  await admin.from("recruit_outreach").insert({
    directory_expert_id: id,
    kind: "optout",
    name: row?.display_name ?? "unknown",
    contact: row?.public_email ?? null,
    status: "unsubscribed",
  });
  return true;
}
