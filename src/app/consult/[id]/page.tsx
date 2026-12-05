import { notFound } from "next/navigation";
import { consultStatus } from "@/lib/consult";
import { createAdminClient } from "@/lib/supabase/admin";
import { ConsultStatus } from "@/components/consult-status";

export const dynamic = "force-dynamic";

export default async function ConsultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await consultStatus(id);
  if (!s) notFound();
  const admin = createAdminClient();
  const { data: first } = await admin
    .from("consult_offers")
    .select("name")
    .eq("consult_id", id)
    .eq("wave", 0)
    .limit(1)
    .maybeSingle();
  return (
    <div className="mx-auto max-w-xl px-4 py-8">
      <h1 className="mb-4 text-2xl font-semibold">Getting you a pro</h1>
      <ConsultStatus initial={s} proName={first?.name ?? null} />
    </div>
  );
}
