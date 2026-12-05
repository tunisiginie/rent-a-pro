import { createAdminClient } from "@/lib/supabase/admin";

// Finds a pro's logo and published contact details on their own website and saves a copy to Supabase Storage,
// so profiles keep their picture even if the site changes.
//
// photo_url on directory_experts: null = not tried yet, "" = tried, nothing usable.

const BUCKET = "pro-logos";
const UA =
  "Mozilla/5.0 (compatible; RentAProBot/1.0; +https://rentapro.dev) AppleWebKit/537.36 (KHTML, like Gecko)";
const MAX_BYTES = 2 * 1024 * 1024;

async function fetchWithTimeout(url: string, ms: number) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "user-agent": UA, accept: "text/html,image/*;q=0.9,*/*;q=0.8" },
    });
  } finally {
    clearTimeout(t);
  }
}

function attr(tag: string, name: string) {
  const m = tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, "i"));
  return m?.[1];
}

/** Candidate image URLs from a page, best first: logos/icons before banner photos. */
export function logoCandidates(html: string, pageUrl: string): string[] {
  const out: { url: string; score: number }[] = [];
  const add = (href: string | undefined, score: number) => {
    if (!href || href.startsWith("data:")) return;
    try {
      out.push({ url: new URL(href, pageUrl).href, score });
    } catch {
      /* bad url */
    }
  };

  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = (attr(tag, "rel") ?? "").toLowerCase();
    const href = attr(tag, "href");
    const size = parseInt((attr(tag, "sizes") ?? "").split("x")[0] || "0", 10);
    if (rel.includes("apple-touch-icon")) add(href, 90 + Math.min(size, 512) / 50);
    else if (rel.includes("icon")) {
      const svg = (href ?? "").toLowerCase().endsWith(".svg");
      add(href, (svg ? 70 : 40) + Math.min(size, 512) / 20);
    }
  }
  // <img> that looks like a logo (class, id, alt or file name says "logo").
  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    if (/logo/i.test(tag)) add(attr(tag, "src") ?? attr(tag, "data-src"), 80);
  }
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const p = (attr(tag, "property") ?? attr(tag, "name") ?? "").toLowerCase();
    if (p === "og:logo") add(attr(tag, "content"), 85);
    if (p === "og:image" || p === "twitter:image") add(attr(tag, "content"), 30);
  }
  add("/apple-touch-icon.png", 20);
  add("/favicon.ico", 5);

  const seen = new Set<string>();
  return out
    .sort((a, b) => b.score - a.score)
    .map((c) => c.url)
    .filter((u) => (seen.has(u) ? false : (seen.add(u), true)));
}

const JUNK_EMAIL = /(\.(png|jpe?g|gif|webp|svg)$)|(sentry|wixpress|example\.|domain\.com|email\.com|yoursite|godaddy|squarespace|wordpress)|^(no-?reply|donotreply)@/i;
const VALID_EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;
// Personal mailboxes small businesses use. Any other outside domain is usually the web designer.
const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|aol|icloud|me|mac|live|msn|comcast|att|sbcglobal|verizon|proton|protonmail)\./i;

/** Emails and phone numbers a business publishes on its own page. */
export function contactsFrom(html: string, siteHost: string) {
  const emails = new Set<string>();
  for (const m of html.matchAll(/mailto:([^"'?\s>]+)/gi)) {
    try {
      emails.add(decodeURIComponent(m[1]).toLowerCase().trim());
    } catch {
      /* bad encoding */
    }
  }
  for (const m of html.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) emails.add(m[0].toLowerCase());
  const host = siteHost.replace(/^www\./, "").toLowerCase();
  const root = host.split(".").slice(-2).join(".");
  const ownDomain = (e: string) => {
    const d = e.split("@")[1] ?? "";
    return d === host || d.endsWith("." + root) || d === root;
  };
  const goodEmails = [...emails]
    .filter((e) => VALID_EMAIL.test(e) && !JUNK_EMAIL.test(e) && e.length < 80)
    .filter((e) => ownDomain(e) || FREE_MAIL.test(e))
    // Own domain first, then named people over info@/support@.
    .sort((a, b) => {
      const own = (e: string) => (ownDomain(e) ? 0 : 1);
      const generic = (e: string) => (/^(info|support|hello|contact|office|admin|sales)@/.test(e) ? 1 : 0);
      return own(a) - own(b) || generic(a) - generic(b);
    });

  const phones = new Set<string>();
  for (const m of html.matchAll(/tel:([+\d().\s-]{7,20})/gi)) phones.add(m[1].trim());
  if (!phones.size) {
    const text = html.replace(/<[^>]+>/g, " ");
    for (const m of text.matchAll(/(?:\+1[\s.-]?)?\(?\b[2-9]\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g)) phones.add(m[0].trim());
  }
  const goodPhones = [...phones].map((p) => p.replace(/\s+/g, " ")).filter((p) => p.replace(/\D/g, "").length >= 10);
  return { emails: goodEmails.slice(0, 3), phones: goodPhones.slice(0, 2) };
}

async function downloadImage(url: string) {
  const res = await fetchWithTimeout(url, 6000);
  if (!res.ok) return null;
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
  if (!type.startsWith("image/")) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength < 200 || buf.byteLength > MAX_BYTES) return null; // skip blank pixels / huge photos
  return { buf, type };
}

const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/gif": "gif",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
  "image/avif": "avif",
};

let bucketReady: Promise<void> | null = null;
function ensureBucket() {
  bucketReady ??= (async () => {
    const admin = createAdminClient();
    const { data } = await admin.storage.getBucket(BUCKET);
    if (!data) await admin.storage.createBucket(BUCKET, { public: true });
  })().catch((e) => {
    bucketReady = null;
    throw e;
  });
  return bucketReady;
}

/**
 * Enrich one listing from its own website: logo (stored in Supabase Storage) plus the
 * business email and phone it publishes (home page, then /contact). Existing contact
 * details are kept; only blanks are filled. Returns the logo URL, or null.
 */
export async function collectLogo(id: string, websiteUrl: string | null): Promise<string | null> {
  const admin = createAdminClient();
  let saved: string | null = null;
  const contact: { public_email?: string; public_phone?: string } = {};

  if (websiteUrl && /^https?:\/\//i.test(websiteUrl)) {
    try {
      const page = await fetchWithTimeout(websiteUrl, 8000);
      const html = page.ok ? (await page.text()).slice(0, 400_000) : "";
      const base = page.url || websiteUrl;
      const host = new URL(base).hostname;

      let found = contactsFrom(html, host);
      if (!found.emails.length || !found.phones.length) {
        for (const path of ["/contact", "/contact-us", "/about"]) {
          const extra = await fetchWithTimeout(new URL(path, base).href, 6000).catch(() => null);
          if (!extra?.ok) continue;
          const more = contactsFrom((await extra.text()).slice(0, 300_000), host);
          found = {
            emails: found.emails.length ? found.emails : more.emails,
            phones: found.phones.length ? found.phones : more.phones,
          };
          if (found.emails.length && found.phones.length) break;
        }
      }
      if (found.emails[0]) contact.public_email = found.emails[0];
      if (found.phones[0]) contact.public_phone = found.phones[0];

      for (const candidate of logoCandidates(html, base).slice(0, 6)) {
        const img = await downloadImage(candidate).catch(() => null);
        if (!img) continue;
        await ensureBucket();
        const path = `${id}.${EXT[img.type] ?? "img"}`;
        const up = await admin.storage
          .from(BUCKET)
          .upload(path, img.buf, { contentType: img.type, upsert: true, cacheControl: "604800" });
        if (up.error) continue;
        saved = admin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
        break;
      }
    } catch {
      /* site down / blocked: mark as tried below */
    }
  }

  // Only fill blanks: never overwrite contact details we already have.
  const { data: cur } = await admin
    .from("directory_experts")
    .select("public_email, public_phone")
    .eq("id", id)
    .single();
  const update: Record<string, string> = { photo_url: saved ?? "" };
  if (!cur?.public_email && contact.public_email) update.public_email = contact.public_email;
  if (!cur?.public_phone && contact.public_phone) update.public_phone = contact.public_phone;
  await admin.from("directory_experts").update(update).eq("id", id);
  return saved;
}

/** Fill in logos for listings that haven't been tried yet. Bounded so a cron run stays short. */
export async function backfillLogos(limit = 25, budgetMs = 120_000) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("directory_experts")
    .select("id, website_url, booking_url")
    .is("photo_url", null)
    .in("status", ["listed", "hidden"])
    .limit(limit);
  const started = Date.now();
  let found = 0;
  let tried = 0;
  const rows = data ?? [];
  // A few at a time: fast, but polite to the sites.
  for (let i = 0; i < rows.length; i += 5) {
    if (Date.now() - started > budgetMs) break;
    const batch = rows.slice(i, i + 5);
    const res = await Promise.all(
      batch.map((r) => collectLogo(r.id, r.website_url || r.booking_url).catch(() => null)),
    );
    tried += batch.length;
    found += res.filter(Boolean).length;
  }
  const { count } = await admin
    .from("directory_experts")
    .select("id", { count: "exact", head: true })
    .is("photo_url", null);
  return { tried, found, remaining: count ?? 0 };
}
