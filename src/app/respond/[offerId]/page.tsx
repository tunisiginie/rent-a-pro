import { notFound } from "next/navigation";
import { Clock, Mail, MessageSquare, Phone, Video } from "lucide-react";
import { loadOffer, CONTACT_METHODS } from "@/lib/consult";
import { respondToOffer } from "@/lib/actions/consult";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

/**
 * The pro's page for one job offer. Nothing happens on page load (email scanners
 * open links); the pro must press a button.
 */
export default async function RespondPage({
  params,
  searchParams,
}: {
  params: Promise<{ offerId: string }>;
  searchParams: Promise<{ t?: string; r?: string }>;
}) {
  const { offerId } = await params;
  const { t = "", r } = await searchParams;
  const loaded = await loadOffer(offerId, t);
  if (!loaded) notFound();
  const { offer, consult } = loaded;
  const mine = consult.accepted_offer_id === offer.id;
  const taken = consult.status !== "reaching" && !mine;
  const askedAt = new Date(consult.created_at).toLocaleTimeString("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
  });
  const contact = consult.client_contact;
  const hasPhone = contact.replace(/\D/g, "").length >= 10 && !contact.includes("@");
  // Every contact button goes through /go so the operator knows it happened.
  const go = (m: string) => `/go/${offer.id}?t=${t}&m=${m}`;

  return (
    <div className="mx-auto max-w-xl px-4 py-8">
      <p className="text-sm text-muted-foreground">Rent a Pro · for {offer.name}</p>
      <h1 className="mt-1 text-2xl font-semibold">A client needs help</h1>
      <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
        <Clock className="size-3.5" /> Asked at {askedAt} PT · wants{" "}
        {CONTACT_METHODS[consult.preferred].toLowerCase()}
      </p>

      <div className="mt-5 rounded-xl border border-border p-4">
        <p className="whitespace-pre-wrap text-lg">{consult.need_text}</p>
      </div>

      {mine ? (
        <div className="mt-6 space-y-3 rounded-xl border border-success/40 bg-success/10 p-5">
          <p className="font-semibold">It&rsquo;s yours. Call them now:</p>
          <p className="text-sm">
            {consult.client_name ? `${consult.client_name} · ` : ""}
            {contact}
          </p>
          {hasPhone ? (
            <Button size="lg" className="w-full" render={<a href={go("call")} />}>
              <Phone /> Call {consult.client_name?.split(/\s+/)[0] ?? "client"}
            </Button>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            {hasPhone ? (
              <Button variant="outline" render={<a href={go("text")} />}>
                <MessageSquare /> Text
              </Button>
            ) : null}
            {hasPhone ? (
              <Button variant="outline" render={<a href={go("facetime")} />}>
                <Video /> FaceTime
              </Button>
            ) : null}
            {!hasPhone ? (
              <Button className="col-span-2" size="lg" render={<a href={go("email")} />}>
                <Mail /> Email them
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            They asked for {CONTACT_METHODS[consult.preferred].toLowerCase()}. You set your own rate.
          </p>
          <div className="border-t border-border pt-3">
            <p className="mb-2 text-sm font-medium">After you reach out:</p>
            <div className="grid grid-cols-2 gap-2">
              <form action={respondToOffer}>
                <input type="hidden" name="offer_id" value={offer.id} />
                <input type="hidden" name="t" value={t} />
                <input type="hidden" name="action" value="done" />
                <Button type="submit" variant="outline" className="w-full">
                  {r === "done" ? "Marked connected ✓" : "Connected"}
                </Button>
              </form>
              <form action={respondToOffer}>
                <input type="hidden" name="offer_id" value={offer.id} />
                <input type="hidden" name="t" value={t} />
                <input type="hidden" name="action" value="no_answer" />
                <Button type="submit" variant="ghost" className="w-full">
                  No answer
                </Button>
              </form>
            </div>
          </div>
        </div>
      ) : taken || r === "taken" ? (
        <p className="mt-6 rounded-xl border border-border p-5 text-center">
          Another pro already took this one. We&rsquo;ll send you the next one.
        </p>
      ) : r === "no_answer" ? (
        <p className="mt-6 rounded-xl border border-border p-5 text-center">
          Thanks. We&rsquo;ll find the client someone else.
        </p>
      ) : r === "passed" ? (
        <p className="mt-6 rounded-xl border border-border p-5 text-center">Got it, you passed on this one.</p>
      ) : (
        <div className="mt-6 space-y-4">
          {r === "later" ? (
            <p className="rounded-lg bg-muted/50 p-3 text-sm">
              Sent to the client. You can still accept below if you free up.
            </p>
          ) : null}
          <form action={respondToOffer}>
            <input type="hidden" name="offer_id" value={offer.id} />
            <input type="hidden" name="t" value={t} />
            <input type="hidden" name="action" value="accept" />
            <Button type="submit" size="lg" className="w-full">
              Accept: show me their contact info
            </Button>
          </form>
          <form action={respondToOffer} className="space-y-2 rounded-xl border border-border p-4">
            <input type="hidden" name="offer_id" value={offer.id} />
            <input type="hidden" name="t" value={t} />
            <input type="hidden" name="action" value="later" />
            <p className="text-sm font-medium">Busy right now? Message the client</p>
            <textarea
              name="message"
              rows={3}
              required
              placeholder="e.g. I can call you after 3pm, or: it sounds like your pilot light, try…"
              className="w-full rounded-lg border border-input bg-input/30 px-3 py-2 text-base outline-none"
            />
            <Button type="submit" variant="outline" className="w-full">
              Send message (reply later)
            </Button>
          </form>
          <form action={respondToOffer}>
            <input type="hidden" name="offer_id" value={offer.id} />
            <input type="hidden" name="t" value={t} />
            <input type="hidden" name="action" value="pass" />
            <Button type="submit" variant="ghost" className="w-full text-muted-foreground">
              Pass on this one
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}
