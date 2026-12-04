import { getCategories } from "@/lib/queries";
import { submitHelpRequest } from "@/lib/actions/help-request";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const maxDuration = 300; // the recruiter agent runs after the response

export const metadata = { title: "Ask a pro | Rent a Pro" };

export default async function RequestPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string }>;
}) {
  const { q, category } = await searchParams;
  const categories = await getCategories();
  const prefillCategory = categories.some((c) => c.slug === category) ? category : "";

  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-3xl font-bold tracking-tight">Ask a pro</h1>
      <p className="mt-2 text-muted-foreground">
        Describe your problem. A vetted professional answers within 12 hours.
      </p>

      <form action={submitHelpRequest} className="mt-8 space-y-5">
        <div className="space-y-1.5">
          <Label htmlFor="need_text">What do you need help with?</Label>
          <textarea
            id="need_text"
            name="need_text"
            rows={6}
            required
            minLength={10}
            defaultValue={q ? `I need help with ${q}: ` : undefined}
            placeholder="e.g. My water heater pilot keeps going out after about an hour. It's a 2016 Rheem 40 gal gas unit."
            className="w-full rounded-lg border border-input bg-input/30 px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="category">Category</Label>
          <select
            id="category"
            name="category"
            defaultValue={prefillCategory}
            className="h-10 w-full rounded-lg border border-input bg-input/30 px-2 text-base"
          >
            <option value="">Not sure</option>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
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
