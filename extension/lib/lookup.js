// Pure helpers for the IPWho.org Server Location add-on. No browser APIs in here,
// so the same code is unit-tested in Node and run unchanged inside the add-on.

export const API_BASE = "https://api.ipwho.org";
// Ask the API for location and network only. The security block is never requested.
export const FIELD_FILTER = "geoLocation,connection";
export const CACHE_TTL_MS = 10 * 60 * 1000;

/** Hostname of an http(s) page URL, or null for anything else (about:, moz-extension:, file: ...). */
export function hostFromUrl(urlString) {
  let url;
  try {
    url = new URL(urlString);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  let host = url.hostname;
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  return host || null;
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function parseIPv4(text) {
  const m = IPV4.exec(text);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

/** Expand an IPv6 literal to eight 16-bit groups, or null if it is not valid. */
export function parseIPv6(text) {
  if (!text.includes(":")) return null;
  let t = text;
  const tail = t.lastIndexOf(":");
  const v4 = parseIPv4(t.slice(tail + 1));
  if (v4) {
    t = t.slice(0, tail + 1) + ((v4[0] << 8) | v4[1]).toString(16) + ":" + ((v4[2] << 8) | v4[3]).toString(16);
  }
  const halves = t.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null;
  const groups = halves.length === 1 ? head : [...head, ...Array(missing).fill("0"), ...rest];
  const out = groups.map((g) => (/^[0-9a-f]{1,4}$/i.test(g) ? parseInt(g, 16) : NaN));
  return out.length === 8 && out.every((n) => !Number.isNaN(n)) ? out : null;
}

export function isIpLiteral(text) {
  return parseIPv4(text) !== null || parseIPv6(text) !== null;
}

function isReservedV4([a, b, c]) {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}

/** True for private, loopback, link-local, documentation and other non-public addresses. */
export function isReservedIp(text) {
  const v4 = parseIPv4(text);
  if (v4) return isReservedV4(v4);
  const g = parseIPv6(text);
  if (!g) return false;
  if (g.every((n) => n === 0) || (g.slice(0, 7).every((n) => n === 0) && g[7] === 1)) return true;
  if (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) {
    return isReservedV4([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]); // IPv4-mapped
  }
  return (
    (g[0] & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (g[0] & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (g[0] & 0xff00) === 0xff00 || // multicast
    (g[0] === 0x2001 && g[1] === 0x0db8) // documentation
  );
}

/** Pick the one address to look up from what the browser's resolver returned. IPv4 first. */
export function pickAddress(addresses) {
  if (!Array.isArray(addresses)) return null;
  return addresses.find((a) => parseIPv4(a)) ?? addresses.find((a) => parseIPv6(a)) ?? null;
}

const clean = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/**
 * Keep only what the popup shows. Everything else in the response is dropped here on
 * purpose, so a field we never show can never end up in the page or the cache.
 * region, city, country and the network names can all be null.
 */
export function toDisplay(ip, body) {
  const data = body && typeof body === "object" ? body.data : null;
  const geo = (data && data.geoLocation) || {};
  const net = (data && data.connection) || {};
  const asn = Number.isInteger(net.asn_number) ? net.asn_number : null;
  return {
    ip,
    country: clean(geo.country),
    countryCode: clean(geo.countryCode),
    region: clean(geo.region),
    city: clean(geo.city),
    asn: asn === null ? null : `AS${asn}`,
    network: clean(net.asn_org) ?? clean(net.isp) ?? clean(net.org),
  };
}

export function placeLabel(d) {
  const place = [d.city, d.region].filter(Boolean).join(", ");
  return place || null;
}

export function countryLabel(d) {
  if (d.country && d.countryCode) return `${d.country} (${d.countryCode})`;
  return d.country ?? d.countryCode ?? null;
}

/** Plain-language message for a failed lookup. */
export function errorMessage(kind, status) {
  switch (kind) {
    case "network":
      return "Could not reach api.ipwho.org. Check your connection and try again.";
    case "http":
      if (status === 401) return "IPWho.org did not accept your API key. Check it in Settings.";
      if (status === 403) return "IPWho.org refused this request. Check your API key and plan in Settings.";
      if (status === 404) return "IPWho.org has no data for this address.";
      if (status === 429) return "You have reached your IPWho.org request limit. Try again later.";
      return `IPWho.org returned an error (${status}). Try again later.`;
    default:
      return "Something went wrong with the lookup.";
  }
}

export class LookupError extends Error {
  constructor(kind, status) {
    super(errorMessage(kind, status));
    this.kind = kind;
    this.status = status ?? null;
  }
}

/** One lookup against the IPWho.org API. The key goes in the X-API-Key header only. */
export async function lookupIp(ip, apiKey, fetchFn = fetch, timeoutMs = 10000) {
  const url = `${API_BASE}/ip/${encodeURIComponent(ip)}?get=${FIELD_FILTER}`;
  let res;
  try {
    res = await fetchFn(url, {
      method: "GET",
      headers: { "X-API-Key": apiKey, Accept: "application/json" },
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new LookupError("network");
  }
  if (!res.ok) throw new LookupError("http", res.status);
  let body;
  try {
    body = await res.json();
  } catch {
    throw new LookupError("http", res.status);
  }
  if (!body || body.success === false) throw new LookupError("http", 404);
  return toDisplay(ip, body);
}

export function isFresh(entry, now = Date.now()) {
  return !!entry && typeof entry.at === "number" && now - entry.at < CACHE_TTL_MS && !!entry.value;
}
