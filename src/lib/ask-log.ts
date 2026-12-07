import { createAdminClient } from "@/lib/supabase/admin";
import { hasServiceRole } from "@/lib/supabase/env";
import { FROM_EMAIL } from "@/lib/email-from";

export type AskKind = "search" | "voice" | "request" | "note";

/** Record what someone asked. Never throws; call it inside after() so it doesn't slow the page. */
export async function logAsk(kind: AskKind, text: string, extra: { results?: number; path?: string; userId?: string | null } = {}) {
  const t = text.trim();
  if (!t || !hasServiceRole()) return;
  try {
    await createAdminClient()
      .from("ask_log")
      .insert({
        kind,
        text: t.slice(0, 2000),
        results: extra.results ?? null,
        path: extra.path?.slice(0, 300) ?? null,
        user_id: extra.userId ?? null,
      });
  } catch {
    /* logging must never break the app */
  }
  // While we're tracking traction: an email to the operator for every search and request.
  if ((kind === "search" || kind === "request") && process.env.RESEND_API_KEY && process.env.ASK_EMAILS !== "off") {
    const noMatch = kind === "search" && extra.results === 0;
    const subject =
      kind === "request"
        ? `[Rent a Pro] 12h request: ${t.slice(0, 60)}`
        : `[Rent a Pro] Search${noMatch ? " (no match)" : ` (${extra.results ?? "?"} pros)`}: ${t.slice(0, 60)}`;
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: process.env.DEMAND_NOTIFICATION_EMAIL || "mbyazidi@gmail.com",
        subject,
        text: [
          kind === "request" ? `New 12h request:` : `Someone searched:`,
          `"${t}"`,
          extra.path ? `Context: ${extra.path}` : null,
          kind === "search" ? `Pros shown: ${extra.results ?? "?"}` : null,
          `Time: ${new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles" })} PT`,
          "",
          "All asks: https://rentapro.dev/admin",
        ]
          .filter(Boolean)
          .join("\n"),
      }),
    }).catch(() => {});
  }
}

/** True when this render is a background link prefetch, not a real visit. */
export function isPrefetch(h: Headers) {
  return (
    h.get("next-router-prefetch") === "1" ||
    h.get("purpose") === "prefetch" ||
    (h.get("sec-purpose") ?? "").includes("prefetch")
  );
}

/** Last 24h of asks as a plain-text digest (for the daily email). */
export async function askDigest() {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data } = await createAdminClient()
    .from("ask_log")
    .select("kind, text, results, created_at")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(300);
  const rows = data ?? [];
  if (!rows.length) return null;
  const fmt = (d: string) =>
    new Date(d).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
  const unmet = rows.filter((r) => r.kind === "search" && r.results === 0).length;
  return {
    count: rows.length,
    text: [
      `${rows.length} asks in the last 24h (${unmet} searches with no match).`,
      "",
      ...rows.map(
        (r) => `${fmt(r.created_at)}  [${r.kind}${r.results === 0 ? ", no match" : r.results != null ? `, ${r.results}` : ""}]  ${r.text}`,
      ),
      "",
      "All asks: https://rentapro.dev/admin",
    ].join("\n"),
  };
}

/** Search engines, link previewers, uptime checkers and scripts. */
export function isBot(h: Headers) {
  const ua = h.get("user-agent") ?? "";
  return !ua || /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|quora|whatsapp|telegram|discord|curl|wget|python|axios|node-fetch|headless|lighthouse|monitor|vercel-screenshot/i.test(ua);
}
