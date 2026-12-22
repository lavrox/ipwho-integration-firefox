import test from "node:test";
import assert from "node:assert/strict";
import { COLO_CITY } from "../extension/lib/colo-table.js";
import { coloFromTab, coloLine, traceInPage } from "../extension/lib/trace.js";

const SAMPLE = "fl=930f52\nh=www.example.org\nip=203.0.113.77\nts=1797910998.000\nvisit_scheme=https\nuag=Mozilla\ncolo=SYD\nsliver=none\nhttp=http/2\nloc=AU\ntls=TLSv1.3\n";

test("coloLine names the city and code, or the bare code when unknown", () => {
  assert.equal(coloLine("SYD"), "Served from Cloudflare's Sydney (SYD) location. This is the CDN location you reached, not the site's own server.");
  assert.equal(coloLine("ZZZ"), "Served from Cloudflare's ZZZ location. This is the CDN location you reached, not the site's own server.");
  for (const bad of [null, undefined, "", "sy", "SYDN", "__proto__", "constructor", "toString"]) assert.equal(coloLine(bad), null, String(bad));
});

test("the built-in table: three-letter codes, real city names, no prototype keys", () => {
  const codes = Object.keys(COLO_CITY);
  assert.ok(codes.length > 300, `${codes.length} codes`);
  for (const [k, v] of Object.entries(COLO_CITY)) {
    assert.match(k, /^[A-Z]{3}$/);
    assert.match(v, /^[^\n<>"\u201c\u201d\s][^\n<>"\u201c\u201d]{1,58}[^\n<>"\u201c\u201d\s]$/, `${k}: ${JSON.stringify(v)}`);
  }
  for (const [k, v] of [["HKG", "Hong Kong"], ["TPE", "Taipei"], ["SYD", "Sydney"], ["MEL", "Melbourne"], ["LAX", "Los Angeles"], ["LHR", "London"], ["FRA", "Frankfurt"], ["SIN", "Singapore"]]) assert.equal(COLO_CITY[k], v);
});

const run = async (text, { protocol = "https:", init } = {}) => {
  globalThis.location = { origin: `${protocol}//www.example.org`, protocol };
  globalThis.fetch = async (url, i) => { if (init) init.push({ url, i }); return { ok: true, text: async () => text }; };
  return traceInPage();
};

test("traceInPage: reads colo, drops everything else, same-origin, no cookies, no redirects, no cache", async () => {
  const calls = [];
  const out = await run(SAMPLE, { init: calls });
  assert.equal(out, "SYD");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://www.example.org/cdn-cgi/trace");
  assert.equal(calls[0].i.credentials, "omit");
  assert.equal(calls[0].i.redirect, "error");
  assert.equal(calls[0].i.cache, "no-store");
  assert.equal(calls[0].i.referrerPolicy, "no-referrer");
  assert.ok(calls[0].i.signal instanceof AbortSignal);
});

test("traceInPage: only a whole `colo=XXX` line counts", async () => {
  for (const bad of ["colo=fra", "colo=SYDX", "colo=SY", "xcolo=SYD", " colo=SYD", "<html>colo=SYD</html>", "", "ip=203.0.113.77"]) assert.equal(await run(bad), null, JSON.stringify(bad));
  assert.equal(await run("a=1\ncolo=SYD\nb=2"), "SYD");
  assert.equal(await run("ip=203.0.113.77\ncolo=LHR\n"), "LHR");
});

test("traceInPage: plain http pages are never asked", async () => {
  const calls = [];
  assert.equal(await run(SAMPLE, { protocol: "http:", init: calls }), null);
  assert.equal(calls.length, 0);
});

test("traceInPage: nothing from the reply is logged", async () => {
  const seen = [];
  const keep = {};
  for (const m of ["log", "info", "warn", "error", "debug"]) { keep[m] = console[m]; console[m] = (...a) => seen.push(a.join(" ")); }
  try { await run(SAMPLE); await run("junk ip=203.0.113.77"); } finally { Object.assign(console, keep); }
  assert.deepEqual(seen, []);
});

test("traceInPage: a failure of any kind is null", async () => {
  globalThis.location = { origin: "https://www.example.org", protocol: "https:" };
  for (const f of [
    async () => ({ ok: false, text: async () => SAMPLE }),
    async () => ({ ok: true, text: async () => "<html>not a trace page</html>" }),
    async () => { throw new TypeError("redirect"); },
    async () => ({ ok: true, text: async () => { throw new Error("body"); } }),
  ]) {
    globalThis.fetch = f;
    assert.equal(await traceInPage(), null);
  }
});

test("traceInPage is self-contained (it is serialised into the tab)", () => {
  const src = traceInPage.toString();
  for (const name of ["COLO_CITY", "parseColo", "coloLine", "coloFromTab"]) assert.ok(!src.includes(name), name);
});

test("coloFromTab: runs only in the given tab, accepts only a code", async () => {
  let seen;
  assert.equal(await coloFromTab(7, async (o) => { seen = o; return [{ result: "SYD" }]; }), "SYD");
  assert.deepEqual(Object.keys(seen).sort(), ["func", "injectImmediately", "target"]);
  assert.deepEqual(seen.target, { tabId: 7 });
  assert.equal(seen.func, traceInPage);
  for (const r of [[{ result: "ip=203.0.113.77" }], [{ result: null }], [], null, [{ result: 5 }], [{ result: "syd" }]]) {
    assert.equal(await coloFromTab(7, async () => r), null, JSON.stringify(r));
  }
  assert.equal(await coloFromTab(7, async () => { throw new Error("no permission"); }), null);
});
