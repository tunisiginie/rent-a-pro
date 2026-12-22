// Visitor location from Vercel's edge headers (IP-based, no permission prompt).
export type Geo = {
  city: string | null;
  region: string | null;
  country: string | null;
  label: string | null;
  lat?: number | null;
  lng?: number | null;
};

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
  const num = (v: string | null) => (v && Number.isFinite(Number(v)) ? Number(v) : null);
  return { city, region, country, label, lat: num(h.get("x-vercel-ip-latitude")), lng: num(h.get("x-vercel-ip-longitude")) };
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

// Rough center of each US state, so pros outside the visitor's state can be ordered by distance.
const STATE_CENTERS: Record<string, [number, number]> = {
  AL: [32.8, -86.8], AK: [61.4, -152.3], AZ: [34.2, -111.7], AR: [34.9, -92.4], CA: [37.2, -119.5], CO: [39.0, -105.5],
  CT: [41.6, -72.7], DE: [39.0, -75.5], DC: [38.9, -77.0], FL: [28.6, -82.4], GA: [32.7, -83.4], HI: [20.8, -156.3],
  ID: [44.4, -114.6], IL: [40.0, -89.2], IN: [39.9, -86.3], IA: [42.1, -93.5], KS: [38.5, -98.4], KY: [37.5, -85.3],
  LA: [31.1, -92.0], ME: [45.4, -69.2], MD: [39.0, -76.8], MA: [42.3, -71.8], MI: [44.3, -85.4], MN: [46.3, -94.3],
  MS: [32.7, -89.7], MO: [38.4, -92.5], MT: [47.0, -109.6], NE: [41.5, -99.8], NV: [39.3, -116.6], NH: [43.7, -71.6],
  NJ: [40.2, -74.7], NM: [34.4, -106.1], NY: [42.9, -75.5], NC: [35.6, -79.4], ND: [47.5, -100.5], OH: [40.3, -82.8],
  OK: [35.6, -97.5], OR: [43.9, -120.6], PA: [40.9, -77.8], RI: [41.7, -71.5], SC: [33.9, -80.9], SD: [44.4, -100.2],
  TN: [35.9, -86.4], TX: [31.5, -99.3], UT: [39.3, -111.7], VT: [44.1, -72.7], VA: [37.5, -78.9], WA: [47.4, -120.5],
  WV: [38.6, -80.6], WI: [44.6, -89.9], WY: [43.0, -107.6],
};

function stateOf(location: string): string | null {
  const m = location.toUpperCase().match(/(?:,|\s)([A-Z]{2})(?:\s+\d{5})?\s*(?:,\s*USA?)?\s*$/);
  return m && STATE_CENTERS[m[1]] ? m[1] : null;
}

function km(a: [number, number], b: [number, number]) {
  const r = Math.PI / 180;
  const x = (b[1] - a[1]) * r * Math.cos(((a[0] + b[0]) / 2) * r);
  const y = (b[0] - a[0]) * r;
  return Math.sqrt(x * x + y * y) * 6371;
}

/**
 * Sort key for "closest first, then widen the radius": same city, then same state,
 * then other states by distance from the visitor. Lower sorts first.
 */
export function closeness(proLocation: string | null | undefined, geo: Geo | null): number {
  const n = nearness(proLocation, geo);
  if (n === 2) return 0;
  if (n === 1) return 1;
  if (!proLocation || !geo) return 1e6;
  const st = stateOf(proLocation);
  if (!st) return 1e6;
  const from: [number, number] | null =
    geo.lat != null && geo.lng != null ? [geo.lat, geo.lng] : geo.region && STATE_CENTERS[geo.region] ? STATE_CENTERS[geo.region] : null;
  return from ? 2 + km(from, STATE_CENTERS[st]) : 1e6;
}

/** Order any list of pros closest-first; ties keep their original order. */
export function byCloseness<T extends { location?: string | null }>(list: T[], geo: Geo | null): T[] {
  return list
    .map((x, i) => ({ x, i, k: closeness(x.location, geo) }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map((r) => r.x);
}
