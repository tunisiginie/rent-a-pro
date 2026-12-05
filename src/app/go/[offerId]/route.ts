import { loadOffer, recordEvent, type EventKind } from "@/lib/consult";

export const dynamic = "force-dynamic";

/**
 * The pro's Call/Text/FaceTime/Email buttons go through here: we log the tap
 * (and email the operator), then hand off to the phone's dialer / messages / mail.
 */
export async function GET(req: Request, { params }: { params: Promise<{ offerId: string }> }) {
  const { offerId } = await params;
  const url = new URL(req.url);
  const t = url.searchParams.get("t") ?? "";
  const m = url.searchParams.get("m") ?? "call";
  const loaded = await loadOffer(offerId, t);
  if (!loaded || loaded.consult.accepted_offer_id !== loaded.offer.id) {
    return new Response("Link not valid", { status: 404 });
  }
  const { consult, offer } = loaded;
  const kind = (`tap_${["call", "text", "facetime", "email"].includes(m) ? m : "call"}`) as EventKind;
  await recordEvent(consult, offer, kind);

  const c = consult.client_contact;
  const digits = c.replace(/\D/g, "");
  const target =
    m === "email" ? `mailto:${c}` : m === "text" ? `sms:${digits}` : m === "facetime" ? `facetime:${digits}` : `tel:${digits}`;
  const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connecting…</title>
<body style="font-family:system-ui;background:#0a0a0e;color:#fff;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center"><p>Opening your ${m === "email" ? "mail" : m === "text" ? "messages" : "phone"}…</p>
<p><a style="color:#7dd3fc" href="${target}">Tap here if nothing happens</a></p></div>
<script>location.href=${JSON.stringify(target)}</script></body>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
