import { submitHelpRequest } from "@/lib/actions/help-request";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SmsConsent } from "@/components/sms-consent";

export const maxDuration = 300; // the recruiter agent runs after the response

export const metadata = { title: "Ask a pro | Rent a Pro" };

export default async function RequestPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; ctx?: string; error?: string }>;
}) {
  const { q, ctx, error } = await searchParams;
  // Prefill: their own words from the voice orb beat the bare search term.
  const prefill = error ? q : ctx ? ctx.slice(0, 2000) : q ? `I need help with ${q}: ` : undefined;

  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-3xl font-bold tracking-tight">Ask a pro</h1>
      <p className="mt-2 text-muted-foreground">
        Describe your problem. A vetted professional answers within 12 hours.
      </p>

      {error ? (
        <p className="mt-6 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
          {error}
        </p>
      ) : null}

      <form action={submitHelpRequest} className="mt-8 space-y-5">
        <div className="space-y-1.5">
          <Label htmlFor="need_text">What do you need help with?</Label>
          <textarea
            id="need_text"
            name="need_text"
            rows={6}
            required
            minLength={10}
            defaultValue={prefill}
            placeholder="e.g. My water heater pilot keeps going out after about an hour. It's a 2016 Rheem 40 gal gas unit."
            className="w-full rounded-lg border border-input bg-input/30 px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>


        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="requester_name">Your name</Label>
            <Input id="requester_name" name="requester_name" className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="requester_contact">Email or phone</Label>
            <Input id="requester_contact" name="requester_contact" required className="h-10" />
          </div>
        </div>
        <SmsConsent />

        <Button type="submit" size="lg" className="w-full">
          Send to the pros
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Your contact details are shared only with the pro who takes your question.
        </p>
      </form>
    </div>
  );
}
