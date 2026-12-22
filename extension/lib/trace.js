// Cloudflare location ("PoP") for a site that sits behind Cloudflare.
//
// Cloudflare serves a public trace page on the sites it fronts: https://<site>/cdn-cgi/trace
// (listed on https://developers.cloudflare.com/fundamentals/reference/cdn-cgi-endpoint/ as the way to
// tell which Cloudflare location is serving your request; the page is a plain "key=value" list,
// checked live 22 Dec 2026). Its `colo=` line names the Cloudflare location that answered, as an
// airport-style code such as SYD. The same page also holds the visitor's own IP (`ip=`), so this code
// keeps ONLY the colo code: the fetch runs inside the tab (same origin, no cookies), the page text is
// reduced to the code there, and nothing else ever reaches the popup, storage, or any server.
import { COLO_CITY } from "./colo-table.js";

/** Pull the colo code out of trace text. Anything else in the text is ignored. */
export function parseColo(text) {
  const m = /^colo=([A-Z]{3})$/m.exec(String(text ?? "").slice(0, 4096));
  return m ? m[1] : null;
}

/** "Served from Cloudflare's Sydney (SYD) location..." For a code that is not in the table, the code itself. */
export function coloLine(code) {
  if (!/^[A-Z]{3}$/.test(String(code))) return null;
  const city = Object.hasOwn(COLO_CITY, code) ? COLO_CITY[code] : null;
  const where = city ? `${city} (${code})` : code;
  return `Served from Cloudflare's ${where} location. This is the CDN location you reached, not the site's own server.`;
}

/**
 * Runs INSIDE the tab (scripting.executeScript serialises this function), so it must not use anything
 * from this module. Same-origin request, no cookies, no redirects, 5 s limit; returns the colo code or
 * null. The reply's other lines, including the visitor's IP, never leave this function.
 */
export async function traceInPage() {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 5000);
    const res = await fetch(location.origin + "/cdn-cgi/trace", {
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: ctl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const text = (await res.text()).slice(0, 4096);
    const m = /^colo=([A-Z]{3})$/m.exec(text);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/** Colo code of the tab, or null on any failure. `exec` is injectable for tests. */
export async function coloFromTab(tabId, exec = (opts) => browser.scripting.executeScript(opts)) {
  try {
    const out = await exec({ target: { tabId }, func: traceInPage });
    const code = out && out[0] ? out[0].result : null;
    return typeof code === "string" && /^[A-Z]{3}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}
