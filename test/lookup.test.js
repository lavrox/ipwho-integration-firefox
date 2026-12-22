import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  countryLabel, errorMessage, hostFromUrl, isFresh, isIpLiteral, isReservedIp,
  lookupIp, parseIPv6, pickAddress, toDisplay, isPlausibleKey, expiredKeys, normaliseTypedIp, CACHE_TTL_MS,
} from "../extension/lib/lookup.js";

const KEY = "sk.test-key-1234567890";

const FULL = {
  success: true,
  data: {
    geoLocation: { country: "Australia", countryCode: "AU", region: "Victoria", city: "Melbourne", postal_Code: "3000", latitude: -37.8, longitude: 144.9 },
    connection: { asn_number: 13335, asn_org: "Cloudflare, Inc.", isp: "Cloudflare", org: "Cloudflare", connection_type: "Corporate", domain: null },
    security: { isVpn: false, isTor: false, isThreat: "low" },
  },
};

const okFetch = (body, status = 200) => async (url, init) => {
  okFetch.last = { url, init };
  return { ok: status >= 200 && status < 300, status, json: async () => body };
};

test("hostFromUrl accepts only http(s) and unwraps IPv6 brackets", () => {
  assert.equal(hostFromUrl("https://www.example.com/a?b=c#d"), "www.example.com");
  assert.equal(hostFromUrl("http://[2606:4700::1111]:8080/"), "2606:4700::1111");
  assert.equal(hostFromUrl("http://10.0.0.1/"), "10.0.0.1");
  for (const u of ["about:blank", "moz-extension://x/y.html", "file:///etc/hosts", "view-source:https://a.b", "not a url", "", null, undefined]) {
    assert.equal(hostFromUrl(u), null, String(u));
  }
});

test("IP literal and reserved-range detection", () => {
  assert.ok(isIpLiteral("1.2.3.4"));
  assert.ok(isIpLiteral("2606:4700:4700::1111"));
  assert.ok(!isIpLiteral("example.com"));
  assert.ok(!isIpLiteral("999.1.1.1"));
  for (const ip of ["10.1.2.3", "127.0.0.1", "192.168.0.9", "172.16.0.1", "172.31.255.255", "169.254.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "203.0.113.5", "::1", "::", "fe80::1", "fd12:3456::1", "ff02::1", "2001:db8::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:192.168.1.1", "2001:2::1", "2001:10::1", "2001:20::1", "2001:0:1::1", "192.88.99.1", "fec0::1", "::10.0.0.1", "::7f00:1", "64:ff9b::a00:1", "64:ff9b::7f00:1", "64:ff9b:1::a00:1", "2002:a00:1::1", "2002:c0a8:1::1", "100::1", "3fff::1", "3fff:fff::1", "4000::1", "1::1"]) {
    assert.ok(isReservedIp(ip), ip);
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "100.63.255.255", "2606:4700:4700::1111", "2a00:1450:4001::200e", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:808:808::1", "3fff:1000::1", "2001:4860:4860::8888"]) {
    assert.ok(!isReservedIp(ip), ip);
  }
  assert.equal(parseIPv6("1:2:3:4:5:6:7:8").length, 8);
  assert.equal(parseIPv6("1::2::3"), null);
  assert.equal(parseIPv6("12345::1"), null);
});

test("pickAddress prefers IPv4 and ignores junk", () => {
  assert.equal(pickAddress(["2606:4700::1", "1.2.3.4"]), "1.2.3.4");
  assert.equal(pickAddress(["2606:4700::1"]), "2606:4700::1");
  assert.equal(pickAddress([]), null);
  assert.equal(pickAddress(undefined), null);
  assert.equal(pickAddress(["nope"]), null);
});

test("toDisplay keeps only location and network, and drops everything else", () => {
  const d = toDisplay("1.2.3.4", FULL);
  assert.deepEqual(d, { ip: "1.2.3.4", country: "Australia", countryCode: "AU", region: "Victoria", city: "Melbourne", asnNumber: 13335, asn: "AS13335", network: "Cloudflare, Inc." });
  const text = JSON.stringify(d);
  for (const banned of ["Corporate", "isVpn", "isTor", "isThreat", "connection_type", "3000", "latitude"]) {
    assert.ok(!text.includes(banned), banned);
  }
});

test("toDisplay copes with nulls and empty bodies", () => {
  const nulls = { success: true, data: { geoLocation: { country: null, countryCode: null, region: null, city: null }, connection: { asn_number: 13335, asn_org: null, isp: "Cloudflare", org: "Cloudflare" } } };
  const d = toDisplay("1.1.1.1", nulls);
  assert.equal(d.country, null);
  assert.equal(d.city, null);
  assert.equal(d.network, "Cloudflare");
  assert.equal(countryLabel(d), null);
  assert.deepEqual(toDisplay("9.9.9.9", {}), { ip: "9.9.9.9", country: null, countryCode: null, region: null, city: null, asnNumber: null, asn: null, network: null });
  assert.deepEqual(toDisplay("9.9.9.9", null).asn, null);
  // a region must never be passed off as a city
  const regionOnly = toDisplay("1.1.1.1", { success: true, data: { geoLocation: { country: "Australia", countryCode: "AU", region: "Victoria", city: null }, connection: {} } });
  assert.equal(regionOnly.city, null);
  assert.equal(regionOnly.region, "Victoria");
  assert.equal(countryLabel({ country: "Australia", countryCode: null }), "Australia");
  assert.equal(toDisplay("1.1.1.1", { data: { connection: { asn_number: "13335" } } }).asn, null);
});

test("lookupIp sends the key in X-API-Key only, asks only for location and network", async () => {
  const f = okFetch(FULL);
  const d = await lookupIp("8.8.4.4", KEY, f);
  assert.equal(d.asn, "AS13335");
  const { url, init } = okFetch.last;
  assert.equal(url, "https://api.ipwho.org/ip/8.8.4.4?get=geoLocation,connection");
  assert.equal(init.headers["X-API-Key"], KEY);
  assert.ok(!url.includes(KEY) && !url.toLowerCase().includes("apikey"));
  assert.equal(init.credentials, "omit");
  assert.equal(init.referrerPolicy, "no-referrer");
  assert.equal(init.redirect, "error"); // the key must never follow a redirect
  assert.ok(!url.includes("security"));
});

test("lookupIp encodes IPv6 addresses", async () => {
  await lookupIp("2606:4700:4700::1111", KEY, okFetch(FULL));
  assert.match(okFetch.last.url, /\/ip\/2606%3A4700%3A4700%3A%3A1111\?get=/);
});

test("lookupIp turns failures into plain messages that never contain the key", async () => {
  for (const [status, re] of [[401, /did not accept your API key/], [403, /refused/], [404, /no data/], [429, /request limit/], [500, /error \(500\)/]]) {
    await assert.rejects(lookupIp("1.1.1.1", KEY, okFetch({ error: "x" }, status)), (e) => {
      assert.match(e.message, re);
      assert.ok(!e.message.includes(KEY));
      assert.equal(e.status, status);
      return true;
    });
  }
  await assert.rejects(lookupIp("1.1.1.1", KEY, async () => { throw new TypeError("NetworkError"); }), /Could not reach api\.ipwho\.org/);
  await assert.rejects(lookupIp("1.1.1.1", KEY, okFetch({ success: false, message: "Reserved range/Invalid IP address" })), /no data/);
  await assert.rejects(lookupIp("1.1.1.1", KEY, async () => ({ ok: true, status: 200, json: async () => { throw new Error("bad json"); } })), /could not read/);
  const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
  await assert.rejects(lookupIp("1.1.1.1", KEY, async () => ({ ok: true, status: 200, json: async () => { throw timeout; } })), /Could not reach api\.ipwho\.org/);
  for (const odd of [{ error: "x" }, { success: true }, [], "text", null, { success: true, data: null }]) {
    await assert.rejects(lookupIp("1.1.1.1", KEY, okFetch(odd)), /could not read/, JSON.stringify(odd));
  }
  assert.match(errorMessage("other"), /went wrong/);
});

test("isFresh honours the ten minute window", () => {
  const now = 1_000_000;
  assert.ok(isFresh({ at: now - 1000, value: {} }, now));
  assert.ok(!isFresh({ at: now - CACHE_TTL_MS - 1, value: {} }, now));
  assert.ok(!isFresh(undefined, now));
  assert.ok(!isFresh({ at: now, value: null }, now));
});

test("manifest: Manifest V3, minimal permissions, no remote code", () => {
  const m = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
  assert.equal(m.manifest_version, 3);
  assert.deepEqual([...m.permissions].sort(), ["activeTab", "dns", "scripting", "storage"]);
  assert.deepEqual(m.host_permissions, ["https://api.ipwho.org/*"]);
  assert.ok(!m.content_scripts && !m.background && !m.web_accessible_resources);
  assert.ok(!m.content_security_policy);
  assert.ok(m.browser_specific_settings.gecko.id);
  assert.ok(parseFloat(m.browser_specific_settings.gecko.strict_min_version) >= 140);
  assert.deepEqual(m.browser_specific_settings.gecko.data_collection_permissions.required.sort(), ["authenticationInfo", "browsingActivity"]);
});

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

test("source: no remote code, no inline scripts, no eval, no security wording", () => {
  for (const f of walk("extension")) {
    const text = readFileSync(f, "utf8");
    if (f.endsWith(".html")) {
      for (const m of text.matchAll(/<script\b[^>]*>/g)) {
        assert.match(m[0], /src="[^":]+\.js"/, `${f}: ${m[0]}`);
      }
      assert.ok(!/\son\w+=/.test(text), `${f}: inline handler`);
      assert.ok(!/(src|href)="https?:\/\/[^"]*\.(js|css)"/.test(text), `${f}: remote asset`);
    }
    if (/\.(js|html|json)$/.test(f)) {
      assert.ok(!/\beval\(|new Function\(|innerHTML|document\.write|importScripts/.test(text), `${f}: unsafe construct`);
    }
    assert.ok(!/threat|fraud|datacenter|data center|\bVPN\b|\bTor\b|\bproxy\b/i.test(text), `${f}: banned wording`);
    assert.ok(!/isVpn|isTor|isThreat|connection_type/.test(text), `${f}: security field name`);
    assert.ok(!/apiKey=|\?key=/i.test(text), `${f}: key in URL`);
  }
});

test("isPlausibleKey rejects keys that fetch() could not send", () => {
  assert.ok(isPlausibleKey("sk.abcDEF1234567890"));
  assert.ok(!isPlausibleKey("sk.abc\ndef12345"));
  assert.ok(!isPlausibleKey("sk.abc def12345"));
  assert.ok(!isPlausibleKey("sk.abc\u2026def12345"));
  assert.ok(!isPlausibleKey("short"));
  assert.ok(!isPlausibleKey(""));
  assert.ok(!isPlausibleKey(undefined));
});

test("expiredKeys picks only stale ip: entries", () => {
  const now = 10_000_000;
  const all = { "ip:1.1.1.1": { at: now - CACHE_TTL_MS - 5, value: {} }, "ip:8.8.8.8": { at: now - 1000, value: {} }, other: { at: 0 } };
  assert.deepEqual(expiredKeys(all, now), ["ip:1.1.1.1"]);
});

test("normaliseTypedIp accepts IP addresses only, with tolerance for spaces and brackets", () => {
  assert.equal(normaliseTypedIp("  76.102.11.203 "), "76.102.11.203");
  assert.equal(normaliseTypedIp("2606:4700:4700::1111"), "2606:4700:4700::1111");
  assert.equal(normaliseTypedIp("[2606:4700:4700::1111]"), "2606:4700:4700::1111");
  for (const bad of ["", "   ", "example.com", "http://1.2.3.4/", "1.2.3.4/24", "1.2.3", "999.1.1.1", "1.2.3.4 5.6.7.8", "1.2.3.4,5.6.7.8", "::g", null, undefined, 5]) {
    assert.equal(normaliseTypedIp(bad), null, String(bad));
  }
  // private addresses parse as IPs; the popup refuses to send them
  assert.equal(normaliseTypedIp("10.0.0.1"), "10.0.0.1");
  assert.ok(isReservedIp("10.0.0.1"));
});

test("IPv4 with leading zeros is refused (octal ambiguity)", () => {
  for (const bad of ["012.1.1.1", "08.8.8.8", "1.01.1.1", "1.1.1.001", "00.1.1.1"]) {
    assert.equal(normaliseTypedIp(bad), null, bad);
    assert.ok(!isIpLiteral(bad), bad);
  }
  assert.equal(normaliseTypedIp("10.0.0.1"), "10.0.0.1");
  assert.equal(normaliseTypedIp("0.0.0.0"), "0.0.0.0");
});
