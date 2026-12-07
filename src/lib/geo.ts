// Visitor location from Vercel's edge headers (IP-based, no permission prompt).
export type Geo = { city: string | null; region: string | null; country: string | null; label: string | null };

const dec = (v: string | null) => {
  if (!v) return null;
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

export function geoFromHeaders(h: Headers): Geo {
  const city = dec(h.get("x-vercel-ip-city"));
  const region = h.get("x-vercel-ip-country-region"); // e.g. "CA"
  const country = h.get("x-vercel-ip-country"); // e.g. "US"
  const label = city ? `${city}${region ? `, ${region}` : ""}` : region && country ? `${region}, ${country}` : null;
  return { city, region, country, label };
}

/** 2 = same city, 1 = same state, 0 = elsewhere/unknown. Works on "Los Angeles, CA" style text. */
export function nearness(proLocation: string | null | undefined, geo: Pick<Geo, "city" | "region"> | null) {
  if (!proLocation || !geo) return 0;
  const loc = proLocation.toLowerCase();
  if (geo.city && loc.includes(geo.city.toLowerCase())) return 2;
  if (geo.region && new RegExp(`(,|\\s)${geo.region.toLowerCase()}(\\b|$)`).test(loc)) return 1;
  return 0;
}

/** Parse a stored "City, ST" label back into parts. */
export function parseLabel(label: string | null | undefined): Pick<Geo, "city" | "region"> | null {
  if (!label) return null;
  const [city, region] = label.split(",").map((s) => s.trim());
  return { city: city || null, region: region || null };
}
