// Runs the real popup.js in Node against a tiny DOM and a fake `browser`, to test what the
// popup shows and sends when lookups overlap. Real Firefox is covered by scripts/firefox-e2e.mjs.
import test from "node:test";
import assert from "node:assert/strict";

class El {
  constructor(tag) { this.tag = tag; this.children = []; this.listeners = {}; this.className = ""; this._text = ""; this.hidden = false; this.value = ""; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(" | "); }
  append(...n) { this.children.push(...n); }
  replaceChildren(...n) { this._text = ""; this.children = n; }
  addEventListener(t, f) { (this.listeners[t] ??= []).push(f); }
  find(pred) { return pred(this) ? [this] : this.children.flatMap((c) => c.find(pred)); }
  fire(type) { for (const f of this.listeners[type] ?? []) f({ preventDefault() {} }); }
}

const els = Object.fromEntries(["app", "settings", "manual", "ip", "getkey"].map((id) => [id, new El("x")]));
const state = {};
const KEY = "sk.unit-test-key-123456";
const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const defer = () => { let resolve; const promise = new Promise((r) => (resolve = r)); return { promise, resolve }; };
const body = (asn, country = null, org = "Net") => ({ success: true, data: { geoLocation: { country, countryCode: country ? "XX" : null, region: null, city: null }, connection: { asn_number: asn, asn_org: org } } });

globalThis.document = { getElementById: (id) => els[id], createElement: (t) => new El(t) };
globalThis.window = { close() {} };
globalThis.browser = {
  storage: {
    local: { get: async () => ({ apiKey: state.key }) },
    session: {
      get: async () => ({ ...state.session }),
      set: async (o) => { Object.assign(state.session, o); },
      remove: async (ks) => { for (const k of ks) delete state.session[k]; },
    },
  },
  dns: { resolve: async (h) => state.dns(h) },
  tabs: { query: async () => [{ url: "https://example.org/" }] },
  runtime: { openOptionsPage() {} },
};
globalThis.fetch = async (url, init) => { state.calls.push({ url, init }); return state.fetch(url, init); };

function reset(over = {}) {
  Object.assign(state, { key: KEY, session: {}, calls: [], dns: async () => ({ addresses: ["93.184.216.34"] }), fetch: async () => reply(body(64500, "Australia")) }, over);
  els.app.replaceChildren(); els.getkey.hidden = true; els.ip.value = "";
}
const shown = () => els.app.textContent;

reset({ key: null });
const popup = await import("../extension/popup/popup.js");
await new Promise((r) => setTimeout(r, 20)); // the import's own start-up run

test("a typed lookup during a slow tab lookup wins; the tab's address is never sent", async () => {
  const dns = defer();
  reset({ dns: () => dns.promise, fetch: async (u) => reply(body(64500, "Australia")) });
  const tab = popup.main(async () => "https://slow.example/");
  await popup.lookupTyped("9.9.9.9");
  assert.match(shown(), /^9\.9\.9\.9/);
  dns.resolve({ addresses: ["93.184.216.34"] });
  await tab;
  assert.match(shown(), /^9\.9\.9\.9/, "result was overwritten by the older lookup");
  assert.equal(state.calls.length, 1);
  assert.match(state.calls[0].url, /\/ip\/9\.9\.9\.9\?/);
});

test("a slow tab lookup error never overwrites a typed result", async () => {
  const dns = defer();
  reset({ dns: () => dns.promise });
  const tab = popup.main(async () => "https://slow.example/");
  await popup.lookupTyped("9.9.9.9");
  dns.resolve({ addresses: [] });
  await tab;
  assert.doesNotMatch(shown(), /Could not work out/);
  assert.match(shown(), /^9\.9\.9\.9/);
});

test("two typed lookups finishing out of order: the newer one stays", async () => {
  const slow = defer();
  reset({ fetch: async (u) => (u.includes("/5.5.5.5") ? slow.promise : reply(body(64500, "Canada"))) });
  const first = popup.lookupTyped("5.5.5.5");
  await new Promise((r) => setTimeout(r, 5));
  await popup.lookupTyped("9.9.9.9");
  slow.resolve(reply(body(64500, "Australia")));
  await first;
  assert.match(shown(), /^9\.9\.9\.9/);
  assert.match(shown(), /Canada/);
});

test("double submit sends one request", async () => {
  const gate = defer();
  reset({ fetch: async () => gate.promise });
  const a = popup.lookupTyped("9.9.9.9");
  const b = popup.lookupTyped("9.9.9.9");
  await new Promise((r) => setTimeout(r, 5));
  gate.resolve(reply(body(64500, "Australia")));
  await Promise.all([a, b]);
  assert.equal(state.calls.length, 1);
});

test("a typed IP equal to the tab's address shares the in-flight request", async () => {
  const gate = defer();
  reset({ dns: async () => ({ addresses: ["9.9.9.9"] }), fetch: async () => gate.promise });
  const tab = popup.main(async () => "https://example.org/");
  await new Promise((r) => setTimeout(r, 5));
  const typed = popup.lookupTyped("9.9.9.9");
  await new Promise((r) => setTimeout(r, 5));
  gate.resolve(reply(body(64500, "Australia")));
  await Promise.all([tab, typed]);
  assert.equal(state.calls.length, 1);
});

test("no key: every box outcome keeps the free-key button, and nothing is sent", async () => {
  for (const typed of ["abc", "", "10.0.0.1", "9.9.9.9"]) {
    reset({ key: null });
    els.getkey.hidden = false;
    await popup.lookupTyped(typed);
    const cta = els.app.find((e) => e.className === "cta");
    assert.equal(cta.length, 1, `button missing for ${JSON.stringify(typed)}`);
    assert.equal(cta[0].href, "https://www.ipwho.org/free-plan?utm_source=firefox-addon&utm_medium=extension");
    assert.equal(cta[0].target, "_blank");
    assert.equal(els.app.find((e) => e.className === "have").length, 1);
    assert.equal(els.getkey.hidden, true);
    assert.equal(state.calls.length, 0);
  }
  reset({ key: null });
  await popup.lookupTyped("10.0.0.1");
  assert.match(shown(), /10\.0\.0\.1 is a private or local address/);
});

test("with a key: private and invalid entries send nothing, and the quiet link shows", async () => {
  reset();
  await popup.lookupTyped("192.168.0.5");
  assert.match(shown(), /private or local address\. Nothing was sent/);
  await popup.lookupTyped("example.com");
  assert.match(shown(), /not an IP address/);
  await popup.lookupTyped("012.1.1.1");
  assert.match(shown(), /not an IP address/);
  assert.equal(state.calls.length, 0);
  assert.equal(els.getkey.hidden, false);
  assert.equal(els.app.find((e) => e.className === "cta").length, 0);
});

test("CDN wording: tab site vs typed address; unknown and cloud networks are shown as before", async () => {
  reset({ fetch: async () => reply(body(13335)) });
  await popup.main(async () => "https://example.org/");
  assert.match(shown(), /This site's address belongs to a CDN \(Cloudflare\), so its origin server can't be shown\. Showing the CDN address your browser resolves for it\./);
  assert.match(shown(), /Location \| Not available for this CDN address/);
  reset({ fetch: async () => reply(body(13335)) });
  await popup.lookupTyped("1.1.1.1");
  assert.match(shown(), /This address is on a CDN's network \(Cloudflare\)\. If a website uses it, the site's origin server can't be shown\./);
  reset({ fetch: async () => reply(body(13335, "Australia")) });
  await popup.lookupTyped("1.1.1.1");
  assert.match(shown(), /Country \| Australia/); // location kept when the API has it
  for (const asn of [16509, 15169, 8075, 7922]) {
    reset({ fetch: async () => reply(body(asn)) });
    await popup.main(async () => "https://example.org/");
    assert.doesNotMatch(shown(), /CDN \(/, String(asn));
  }
});

test("the API key never appears on screen", async () => {
  reset();
  await popup.main(async () => "https://example.org/");
  await popup.lookupTyped("9.9.9.9");
  reset({ fetch: async () => reply({ error: "invalid_api_key" }, 401) });
  await popup.lookupTyped("9.9.9.9");
  assert.doesNotMatch(shown(), new RegExp(KEY));
  assert.match(shown(), /did not accept your API key/);
});

test("submitting the form runs a lookup", async () => {
  reset();
  els.ip.value = " 9.9.9.9 ";
  els.manual.fire("submit");
  await new Promise((r) => setTimeout(r, 30));
  assert.match(shown(), /^9\.9\.9\.9/);
});
