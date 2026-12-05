import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordEvent, reopen, type Consult, type Offer } from "@/lib/consult";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

/** Client check-in: "Did the pro reach you?" Buttons only (email scanners open links). */
export default async function CheckinPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ t?: string; r?: string }>;
}) {
  const { id } = await params;
  const { t = "", r } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = createAdminClient();
  const { data: c } = await admin.from("consults").select("*").eq("id", id).single<Consult>();
  if (!c || !c.client_token || c.client_token !== t) notFound();
  const { data: offer } = c.accepted_offer_id
    ? await admin.from("consult_offers").select("*").eq("id", c.accepted_offer_id).single<Offer>()
    : { data: null };

  async function answer(formData: FormData) {
    "use server";
    const { redirect } = await import("next/navigation");
    const yes = formData.get("a") === "yes";
    await recordEvent(c!, offer ?? null, yes ? "client_yes" : "client_no");
    if (!yes) await reopen(c!.id);
    redirect(`/checkin/${id}?t=${t}&r=${yes ? "yes" : "no"}`);
  }

  if (r) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <h1 className="text-xl font-semibold">{r === "yes" ? "Great, thanks!" : "Sorry about that"}</h1>
        <p className="mt-2 text-muted-foreground">
          {r === "yes"
            ? "Glad you got help."
            : "We're reaching other pros for you right now."}
        </p>
        {r === "no" ? (
          <Button className="mt-6" render={<a href={`/consult/${id}`} />}>
            Watch for your new pro
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-xl font-semibold">Did {offer?.name ?? "your pro"} reach you?</h1>
      <p className="mt-2 text-sm text-muted-foreground">&ldquo;{c.need_text.slice(0, 160)}&rdquo;</p>
      <form action={answer} className="mt-6 grid grid-cols-2 gap-3">
        <Button type="submit" name="a" value="yes" size="lg">
          Yes
        </Button>
        <Button type="submit" name="a" value="no" size="lg" variant="outline">
          No, find me someone
        </Button>
      </form>
    </div>
  );
}
