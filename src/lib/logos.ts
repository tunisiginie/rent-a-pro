import { createAdminClient } from "@/lib/supabase/admin";

// Finds a pro's logo on their own website and saves a copy to Supabase Storage,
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

/** Find, store and save a logo for one listing. Returns the public URL, or null. */
export async function collectLogo(id: string, websiteUrl: string | null): Promise<string | null> {
  const admin = createAdminClient();
  let saved: string | null = null;

  if (websiteUrl && /^https?:\/\//i.test(websiteUrl)) {
    try {
      const page = await fetchWithTimeout(websiteUrl, 8000);
      const html = page.ok ? (await page.text()).slice(0, 400_000) : "";
      const base = page.url || websiteUrl;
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

  await admin.from("directory_experts").update({ photo_url: saved ?? "" }).eq("id", id);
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
