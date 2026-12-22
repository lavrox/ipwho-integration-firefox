import {
  CACHE_TTL_MS,
  countryLabel,
  hostFromUrl,
  isFresh,
  isIpLiteral,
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

function show(host, d) {
  clear();
  const h = document.createElement("h1");
  h.textContent = host;
  const dl = document.createElement("dl");
  row(dl, "IP address", d.ip, { mono: true });
  row(dl, "Country", countryLabel(d));
  if (d.region) row(dl, "Region", d.region);
  row(dl, "City", d.city);
  row(dl, "ASN", d.asn);
  row(dl, "Network", d.network);
  app.append(h, dl);
  if (!d.country && !d.city && !d.region) {
    app.append(
      note("IPWho.org has no location for this address. That can happen when a network uses one address in many places at once, as many content delivery networks do."),
    );
  }
  if (host !== d.ip) {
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

export async function main(getUrl = activeTabUrl) {
  await purgeExpired();
  const { apiKey } = await browser.storage.local.get("apiKey");
  if (!apiKey || !String(apiKey).trim()) {
    message("Add your IPWho.org API key to see where this site is hosted.", {
      button: { label: "Open Settings", onClick: () => { browser.runtime.openOptionsPage(); window.close(); } },
    });
    return;
  }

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

  const hit = await cached(ip);
  if (hit) {
    show(host, hit);
    return;
  }

  try {
    const value = await lookupIp(ip, String(apiKey).trim());
    await remember(ip, value);
    show(host, value);
  } catch (err) {
    message(err && err.message ? err.message : "Something went wrong with the lookup.", { error: true });
  }
}

// Not reached by unit tests: they import lib/lookup.js, never this file.
if (typeof browser !== "undefined" && browser.storage) {
  main().catch(() => message("Something went wrong. Close the popup and try again.", { error: true }));
}
