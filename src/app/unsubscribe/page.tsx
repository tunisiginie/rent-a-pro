import { createAdminClient } from "@/lib/supabase/admin";
import { validUnsubscribe } from "@/lib/intro";

export const dynamic = "force-dynamic";

/** One-click unsubscribe from Rent a Pro emails (link in every intro email). */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; t?: string }>;
}) {
  const { id, t } = await searchParams;
  let ok = false;
  if (id && t && /^[0-9a-f-]{36}$/i.test(id) && validUnsubscribe(id, t)) {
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
    ok = true;
  }
  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="text-xl font-semibold">{ok ? "You're unsubscribed" : "Link not valid"}</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {ok
          ? "You won't get any more emails from Rent a Pro."
          : "This unsubscribe link didn't work. Reply to any of our emails and we'll take you off the list."}
      </p>
    </div>
  );
}
