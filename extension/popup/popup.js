import { cdnName } from "../lib/cdn.js";
import {
  CACHE_TTL_MS,
  FREE_KEY_LABEL,
  FREE_KEY_URL,
  countryLabel,
  hostFromUrl,
  isFresh,
  isIpLiteral,
  normaliseTypedIp,
  isReservedIp,
  expiredKeys,
  lookupIp,
  pickAddress,
} from "../lib/lookup.js";

const app = document.getElementById("app");

document.getElementById("settings").addEventListener("click", (e) => {
  e.preventDefault();
  browser.runtime.openOptionsPage();
  window.close();
});

function clear() {
  app.replaceChildren();
}

function message(text, { error = false, button } = {}) {
  clear();
  const p = document.createElement("p");
  p.className = error ? "error" : "muted";
  p.textContent = text;
  app.append(p);
  if (button) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = button.label;
    b.addEventListener("click", button.onClick);
    app.append(b);
  }
}

function row(dl, label, value, { mono = false } = {}) {
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  if (value) {
    dd.textContent = value;
    if (mono) dd.className = "ip";
  } else {
    dd.textContent = "Not available";
    dd.className = "null";
  }
  dl.append(dt, dd);
}

function note(text) {
  const p = document.createElement("p");
  p.className = "note";
  p.textContent = text;
  return p;
}

function show(heading, d, { site }) {
  clear();
  const cdn = cdnName(d.asnNumber);
  const h = document.createElement("h1");
  h.textContent = heading;
  app.append(h);
  if (cdn) {
    const banner = note(
      site
        ? `This site's address belongs to a CDN (${cdn}), so its origin server can't be shown. Showing the CDN address your browser resolves for it.`
        : `This address belongs to a CDN (${cdn}), not to a website's own server.`,
    );
    banner.className = "banner";
    app.append(banner);
  }
  const dl = document.createElement("dl");
  row(dl, "IP address", d.ip, { mono: true });
  if (cdn && !d.country && !d.city && !d.region) {
    row(dl, "Location", "Not available for this CDN address");
  } else {
    row(dl, "Country", countryLabel(d));
    if (d.region) row(dl, "Region", d.region);
    row(dl, "City", d.city);
  }
  row(dl, "ASN", d.asn);
  row(dl, "Network", d.network);
  app.append(dl);
  if (cdn) return;
  if (!d.country && !d.city && !d.region) {
    app.append(
      note("IPWho.org has no location for this address. That can happen when a network uses one address in many places at once, as many content delivery networks do."),
    );
  }
  if (site) {
    app.append(
      note("The address your browser resolves for this site now. If the site uses a content delivery network, this is the network's server, not the site's own. Sites that use many servers can also answer from a different one."),
    );
  }
}

async function cached(ip) {
  try {
    const got = await browser.storage.session.get(`ip:${ip}`);
    const entry = got[`ip:${ip}`];
    return isFresh(entry) ? entry.value : null;
  } catch {
    return null;
  }
}

async function purgeExpired() {
  try {
    const stale = expiredKeys(await browser.storage.session.get(null));
    if (stale.length) await browser.storage.session.remove(stale);
  } catch {
    /* the cache is optional */
  }
}

async function remember(ip, value) {
  try {
    await browser.storage.session.set({ [`ip:${ip}`]: { at: Date.now(), value } });
  } catch {
    /* the cache is optional */
  }
}

/** The tab the user opened the popup on. Overridable so tests can point it elsewhere. */
export async function activeTabUrl() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab && tab.url ? tab.url : null;
}

const NO_KEY_TEXT = "Add your IPWho.org API key to see where this site is hosted.";
const FREE_PLAN_TEXT = "No key yet? The Free plan has no credit card and allows commercial use.";

/** No key saved: one line, a "Get a free API key" button (new tab) and a small "I have a key" link. */
function noKeyMessage(text = NO_KEY_TEXT) {
  clear();
  const p = document.createElement("p");
  p.className = "muted";
  p.textContent = text;
  const free = document.createElement("p");
  free.className = "note";
  free.textContent = FREE_PLAN_TEXT;
  const cta = document.createElement("a");
  cta.className = "cta";
  cta.href = FREE_KEY_URL;
  cta.target = "_blank";
  cta.rel = "noopener";
  cta.textContent = FREE_KEY_LABEL;
  const have = document.createElement("a");
  have.className = "have";
  have.href = "#";
  have.textContent = "I have a key";
  have.addEventListener("click", (e) => {
    e.preventDefault();
    browser.runtime.openOptionsPage();
    window.close();
  });
  const actions = document.createElement("div");
  actions.className = "actions";
  actions.append(cta, have);
  app.append(p, free, actions);
  showQuietLink(false);
}

/** With a key saved, a quiet "Get a free API key" link sits in the footer; without one the button replaces it. */
function showQuietLink(hasKey) {
  document.getElementById("getkey").hidden = !hasKey;
}

async function savedKey() {
  const { apiKey } = await browser.storage.local.get("apiKey");
  return apiKey && String(apiKey).trim() ? String(apiKey).trim() : null;
}

/** Look one public IP up (cache first) and show it. `site` is true when the IP came from a tab's hostname. */
async function lookupAndShow(heading, ip, apiKey, site) {
  const hit = await cached(ip);
  if (hit) {
    show(heading, hit, { site });
    return;
  }
  try {
    const value = await lookupIp(ip, apiKey);
    await remember(ip, value);
    show(heading, value, { site });
  } catch (err) {
    message(err && err.message ? err.message : "Something went wrong with the lookup.", { error: true });
  }
}

export async function main(getUrl = activeTabUrl) {
  await purgeExpired();
  const apiKey = await savedKey();
  if (!apiKey) {
    noKeyMessage();
    return;
  }
  showQuietLink(true);

  const host = hostFromUrl(await getUrl());
  if (!host) {
    message("Open a website (http or https) in this tab to see where its server is.");
    return;
  }

  let ip;
  if (isIpLiteral(host)) {
    ip = host;
  } else {
    try {
      const res = await browser.dns.resolve(host);
      ip = pickAddress(res.addresses);
    } catch {
      ip = null;
    }
    if (!ip) {
      message(`Could not work out an IP address for ${host}.`, { error: true });
      return;
    }
  }

  if (isReservedIp(ip)) {
    const subject = host === ip ? ip : `${host} (${ip})`;
    message(`${subject} is a private or local address. Nothing was sent to IPWho.org.`);
    return;
  }

  await lookupAndShow(host, ip, apiKey, host !== ip);
}

/** The "Look up any IP" box: public IP addresses only, typed by the user. */
async function lookupTyped(raw) {
  const ip = normaliseTypedIp(raw);
  if (!ip) {
    message(raw.trim() ? "That is not an IP address. Type an IPv4 or IPv6 address." : "Type an IPv4 or IPv6 address.", { error: true });
    return;
  }
  if (isReservedIp(ip)) {
    message(`${ip} is a private or local address. Nothing was sent to IPWho.org.`);
    return;
  }
  const apiKey = await savedKey();
  if (!apiKey) {
    noKeyMessage("Add your IPWho.org API key to look up an address.");
    return;
  }
  showQuietLink(true);
  message("Looking up…");
  await lookupAndShow(ip, ip, apiKey, false);
}

document.getElementById("manual").addEventListener("submit", (e) => {
  e.preventDefault();
  lookupTyped(document.getElementById("ip").value).catch(() =>
    message("Something went wrong. Close the popup and try again.", { error: true }),
  );
});

// Not reached by unit tests: they import lib/lookup.js, never this file.
if (typeof browser !== "undefined" && browser.storage) {
  main().catch(() => message("Something went wrong. Close the popup and try again.", { error: true }));
}
