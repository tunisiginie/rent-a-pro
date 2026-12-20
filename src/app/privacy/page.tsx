import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy Policy | Rent a Pro" };

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-2xl space-y-4 px-4 py-10 text-sm leading-6">
      <h1 className="text-2xl font-semibold">Privacy Policy</h1>
      <p className="text-muted-foreground">Last updated: December 20, 2026</p>
      <p>
        Rent a Pro (rentapro.dev) connects people who need help with professionals who can give it. This policy
        explains what Rent a Pro collects and how it is used.
      </p>

      <h2 className="pt-2 text-lg font-semibold">What we collect</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>From customers: your name, email or phone number, the help you ask for (typed or spoken), and your approximate city.</li>
        <li>From professionals: your name, business details, email, phone number, profile information, and payout details handled by our payment provider (Stripe).</li>
        <li>Basic usage data, such as pages visited and searches made on the site.</li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">How we use it</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>To match your request with a professional and pass your contact details to the professional who accepts it.</li>
        <li>To send you messages about your request by email or SMS: when a pro accepts, updates, and a check-in afterwards.</li>
        <li>To tell professionals about new client requests by email or SMS.</li>
        <li>To run, secure and improve Rent a Pro.</li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">SMS messages</h2>
      <p>
        Rent a Pro sends text messages only about requests and jobs on Rent a Pro. Message frequency varies.
        Message and data rates may apply. Reply STOP to opt out at any time, or HELP for help.
      </p>
      <p className="font-medium">
        We do not sell or share your SMS opt-in data or personal information with third parties for marketing purposes.
      </p>

      <h2 className="pt-2 text-lg font-semibold">Who we share it with</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>The professional who accepts your request (your name, contact details and request).</li>
        <li>Service providers that help us run Rent a Pro, such as hosting, database, email, SMS (Twilio) and payments (Stripe), only to provide the service.</li>
        <li>Authorities, if the law requires it.</li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">Your choices</h2>
      <p>
        You can unsubscribe from emails with the link in any email, reply STOP to any text, or ask us to see or
        delete your information by emailing pros@rentapro.dev.
      </p>

      <h2 className="pt-2 text-lg font-semibold">Contact</h2>
      <p>
        Rent a Pro · 1261 Jackson St, San Francisco, CA 94109 · (707) 494-9005 · pros@rentapro.dev
      </p>
    </article>
  );
}
