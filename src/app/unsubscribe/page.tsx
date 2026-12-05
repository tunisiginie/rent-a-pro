import { optOut } from "@/lib/unsubscribe";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

/**
 * Unsubscribe from Rent a Pro emails. Opening the link does nothing on its own
 * (email security scanners open every link); the person has to press the button.
 */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; t?: string; done?: string }>;
}) {
  const { id = "", t = "", done } = await searchParams;

  async function confirm() {
    "use server";
    const { redirect } = await import("next/navigation");
    const ok = await optOut(id, t);
    redirect(`/unsubscribe?done=${ok ? "1" : "0"}`);
  }

  if (done) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <h1 className="text-xl font-semibold">{done === "1" ? "You're unsubscribed" : "Link not valid"}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {done === "1"
            ? "You won't get any more emails from Rent a Pro."
            : "That link didn't work. Reply to any of our emails and we'll take you off the list."}
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="text-xl font-semibold">Unsubscribe from Rent a Pro emails?</h1>
      <form action={confirm} className="mt-6">
        <Button type="submit" size="lg">
          Unsubscribe
        </Button>
      </form>
    </div>
  );
}
