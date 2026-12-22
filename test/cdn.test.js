import test from "node:test";
import assert from "node:assert/strict";
import { cdnName } from "../extension/lib/cdn.js";
import { toDisplay } from "../extension/lib/lookup.js";

test("known CDN networks are matched by ASN", () => {
  assert.equal(cdnName(13335), "Cloudflare");
  assert.equal(cdnName(209242), "Cloudflare");
  for (const n of [20940, 16625, 35994, 34164]) assert.equal(cdnName(n), "Akamai", String(n));
  assert.equal(cdnName(54113), "Fastly");
  assert.equal(cdnName(200325), "Bunny");
  assert.equal(cdnName(19551), "Imperva");
  assert.equal(cdnName(60068), "CDN77");
});

test("shared cloud and ordinary networks are NOT called CDNs", () => {
  // Amazon, Google, Microsoft ASNs also host ordinary servers; Comcast is an ISP.
  for (const n of [16509, 14618, 15169, 396982, 8075, 8068, 7922, 3356, 0, -1]) assert.equal(cdnName(n), null, String(n));
});

test("non-numbers never match", () => {
  for (const v of [null, undefined, "13335", "AS13335", 13335.5, NaN, {}, []]) assert.equal(cdnName(v), null, String(v));
});

test("a real API reply flows through to a CDN match", () => {
  const body = { success: true, data: { geoLocation: { country: null }, connection: { asn_number: 13335, asn_org: "Cloudflare, Inc." } } };
  assert.equal(cdnName(toDisplay("1.1.1.1", body).asnNumber), "Cloudflare");
  const comcast = { success: true, data: { geoLocation: {}, connection: { asn_number: 7922, asn_org: "Comcast Cable Communications, LLC" } } };
  assert.equal(cdnName(toDisplay("76.102.11.203", comcast).asnNumber), null);
});

import { FREE_KEY_URL, FREE_KEY_LABEL } from "../extension/lib/lookup.js";
import { readFileSync } from "node:fs";

test("free-key link: the live site's free sign-up with utm tags, never the paid /signup", () => {
  assert.equal(FREE_KEY_URL, "https://www.ipwho.org/free-plan?utm_source=firefox-addon&utm_medium=extension");
  assert.equal(FREE_KEY_LABEL, "Get a free API key");
  for (const f of ["extension/popup/popup.html", "extension/options/options.html"]) {
    const html = readFileSync(f, "utf8");
    assert.ok(html.includes("https://www.ipwho.org/free-plan?utm_source=firefox-addon&amp;utm_medium=extension"), f);
    assert.ok(!/ipwho\.org\/signup/.test(html), f);
  }
});
