import { notFound, redirect } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { claimListing, validClaim } from "@/lib/claim";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

/** One-click profile claim from our email. The button does the work (scanners only open links). */
export default async function ClaimPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ e?: string; x?: string; t?: string; err?: string }>;
}) {
  const { id } = await params;
  const { e = "", x = "", t = "", err } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = createAdminClient();
  const { data: listing } = await admin
    .from("directory_experts")
    .select("id, display_name, headline, location, photo_url, claimed")
    .eq("id", id)
    .single();
  if (!listing) notFound();
  const ok = validClaim(id, e, x, t);

  async function claim() {
    "use server";
    if (!validClaim(id, e, x, t)) redirect(`/claim/${id}?err=expired`);
    try {
      await claimListing(id, e);
    } catch {
      redirect(`/claim/${id}?${new URLSearchParams({ e, x, t, err: "failed" })}`);
    }
    redirect("/dashboard?claimed=1");
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12 text-center">
      <Avatar className="mx-auto size-20">
        {listing.photo_url ? <AvatarImage src={listing.photo_url} alt="" className="bg-white object-contain p-1.5" /> : null}
        <AvatarFallback className="text-xl">{listing.display_name.slice(0, 2).toUpperCase()}</AvatarFallback>
      </Avatar>
      <h1 className="mt-4 text-2xl font-semibold">{listing.display_name}</h1>
      {listing.headline ? <p className="text-muted-foreground">{listing.headline}</p> : null}
      {listing.location ? <p className="text-sm text-muted-foreground">{listing.location}</p> : null}

      {!ok ? (
        <p className="mt-8 rounded-xl border border-border p-4 text-sm">
          This link expired. Reply to our email or text (707) 494-9005 and we&rsquo;ll send a new one.
        </p>
      ) : (
        <>
          <ul className="mx-auto mt-8 max-w-xs space-y-2 text-left text-sm">
            {[
              "We build your profile from this listing",
              "Customer requests come straight to you",
              "Edit anything later: rate, photo, services",
            ].map((l) => (
              <li key={l} className="flex gap-2">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> {l}
              </li>
            ))}
          </ul>
          {err ? (
            <p className="mt-4 text-sm text-destructive">Something went wrong. Try again, or text (707) 494-9005.</p>
          ) : null}
          <form action={claim} className="mt-8">
            <Button type="submit" size="lg" className="w-full">
              Yes, this is me. Set me up
            </Button>
          </form>
          <p className="mt-3 text-xs text-muted-foreground">Signs you in as {e}. No password needed.</p>
        </>
      )}
    </div>
  );
}
