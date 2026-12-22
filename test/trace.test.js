import test from "node:test";
import assert from "node:assert/strict";
import { COLO_CITY } from "../extension/lib/colo-table.js";
import { coloFromTab, coloLine, parseColo, traceInPage } from "../extension/lib/trace.js";

const SAMPLE = "fl=930f52\nh=www.example.org\nip=203.0.113.77\nts=1797910998.000\nvisit_scheme=https\nuag=Mozilla\ncolo=SYD\nsliver=none\nhttp=http/2\nloc=AU\ntls=TLSv1.3\n";

test("parseColo keeps only the three-letter code", () => {
  assert.equal(parseColo(SAMPLE), "SYD");
  assert.equal(parseColo("colo=fra"), null, "lower case is not a code");
  assert.equal(parseColo("colo=SYDX"), null);
  assert.equal(parseColo("xcolo=SYD"), null, "must be a whole line");
  assert.equal(parseColo("<html>colo=SYD</html>"), null);
  assert.equal(parseColo(""), null);
  assert.equal(parseColo(undefined), null);
});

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
    assert.match(v, /^[^\n<>]{2,60}$/, k);
  }
  for (const [k, v] of [["SYD", "Sydney"], ["MEL", "Melbourne"], ["LAX", "Los Angeles"], ["LHR", "London"], ["FRA", "Frankfurt"], ["SIN", "Singapore"]]) assert.equal(COLO_CITY[k], v);
});

test("traceInPage: reads colo, drops everything else, same-origin, no cookies, no redirects", async () => {
  const calls = [];
  globalThis.location = { origin: "https://www.example.org" };
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, text: async () => SAMPLE }; };
  const out = await traceInPage();
  assert.equal(out, "SYD");
  assert.equal(typeof out, "string");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://www.example.org/cdn-cgi/trace");
  assert.equal(calls[0].init.credentials, "omit");
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[0].init.referrerPolicy, "no-referrer");
  assert.ok(calls[0].init.signal);
});

test("traceInPage: a failure of any kind is null", async () => {
  globalThis.location = { origin: "https://www.example.org" };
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
  assert.deepEqual(Object.keys(seen).sort(), ["func", "target"]);
  assert.deepEqual(seen.target, { tabId: 7 });
  assert.equal(seen.func, traceInPage);
  for (const r of [[{ result: "ip=203.0.113.77" }], [{ result: null }], [], null, [{ result: 5 }], [{ result: "syd" }]]) {
    assert.equal(await coloFromTab(7, async () => r), null, JSON.stringify(r));
  }
  assert.equal(await coloFromTab(7, async () => { throw new Error("no permission"); }), null);
});
