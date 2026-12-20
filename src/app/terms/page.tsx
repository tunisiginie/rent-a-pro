import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms & Conditions | Rent a Pro" };

export default function TermsPage() {
  return (
    <article className="mx-auto max-w-2xl space-y-4 px-4 py-10 text-sm leading-6">
      <h1 className="text-2xl font-semibold">Terms &amp; Conditions</h1>
      <p className="text-muted-foreground">Last updated: December 20, 2026</p>
      <p>
        These terms apply to everyone who uses Rent a Pro (rentapro.dev). By using Rent a Pro you agree to them.
      </p>

      <h2 className="pt-2 text-lg font-semibold">What Rent a Pro does</h2>
      <p>
        Rent a Pro connects customers who need help with independent professionals. Professionals set their own
        rates and are responsible for the advice and work they provide. Rent a Pro is not a party to the work
        itself. Rent a Pro takes a percentage of payments made through the platform; there are no signup fees.
      </p>

      <h2 className="pt-2 text-lg font-semibold">Your responsibilities</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Give accurate contact details and a truthful description of what you need.</li>
        <li>Be respectful. Rude, hateful, sexual, harassing or illegal requests are not allowed and may be refused.</li>
        <li>Professionals must hold any licenses their work requires.</li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">SMS Terms</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Program: Rent a Pro request and job notifications.</li>
        <li>Customers receive texts about their own requests: when a pro accepts, updates, and a check-in afterwards. Professionals receive texts about new client requests they can accept.</li>
        <li>Message frequency varies.</li>
        <li>Message and data rates may apply.</li>
        <li>Reply STOP to unsubscribe at any time. Reply HELP for help, or contact pros@rentapro.dev or (707) 494-9005.</li>
        <li>Carriers are not liable for delayed or undelivered messages.</li>
        <li>See our <a className="underline" href="/privacy">Privacy Policy</a> for how we handle your information.</li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">Payments</h2>
      <p>Payments are processed by Stripe. Refunds and disputes are handled case by case; contact us first.</p>

      <h2 className="pt-2 text-lg font-semibold">Limits</h2>
      <p>
        Rent a Pro is provided as is. To the extent the law allows, Rent a Pro is not liable for the advice or work
        of professionals, or for indirect losses. We may change these terms; the date above shows the latest version.
      </p>

      <h2 className="pt-2 text-lg font-semibold">Contact</h2>
      <p>Rent a Pro · 1261 Jackson St, San Francisco, CA 94109 · (707) 494-9005 · pros@rentapro.dev</p>
    </article>
  );
}
