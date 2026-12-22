// End-to-end run in real headless Firefox, driven by geckodriver over the W3C WebDriver protocol.
//   MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 FIREFOX_BIN=/path/to/firefox GECKODRIVER=/path/to/geckodriver IPWHO_KEY_FILE=/path/to/key \
//   node scripts/firefox-e2e.mjs [outDir]
// What it does: installs the add-on as a temporary add-on, types the key into the real options page,
// then opens popup.html for several sites and reads what the popup shows.
// Honest limits: a toolbar click cannot be scripted, so popup.html is opened as a tab and the test copy of the
// extension differs from the shipped one in three ways: (1) the popup gets the page URL from ?u=..., (2) it asks
// an ordinary open tab for the Cloudflare location instead of the active tab (the real activeTabColo is not run),
// and (3) the test manifest gains host permissions for www.ipwho.org and example.com so that tab can be scripted.
// The code that runs inside the tab (coloFromTab -> traceInPage) and the popup drawing are the shipped code.
// What this does NOT prove: that the activeTab grant from a real toolbar click lets scripting.executeScript run
// without a host permission. That needs one manual click on an unmodified build (LDIST-400).
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const { FIREFOX_BIN, GECKODRIVER, IPWHO_KEY_FILE } = process.env;
const outDir = resolve(process.argv[2] ?? "e2e-out");
const KEY = readFileSync(IPWHO_KEY_FILE, "utf8").trim();
const UUID = "6f5a1d7e-2c1b-4f0e-9a64-0c1d2e3f4a5b";
const ID = "ipwho-integration-firefox@ipwho.org";
const PORT = 4455;
mkdirSync(outDir, { recursive: true });

// --- test copy of the extension: swap only the active-tab line
const work = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "ipwho-ff-"));
const extCopy = join(work, "extension");
cpSync("extension", extCopy, { recursive: true });
const popupPath = join(extCopy, "popup/popup.js");
const src = readFileSync(popupPath, "utf8");
const LAST = `if (typeof browser !== "undefined" && browser.storage) {
  main().catch(() => message(SOMETHING_WRONG, { error: true }));
}`;
if (!src.includes(LAST)) throw new Error("popup.js entry block changed; update the e2e swap");
// Cloudflare location: the popup normally asks the ACTIVE tab (activeTab grant from a toolbar click, which
// cannot be scripted). Here it asks an ordinary tab that is already open on the site, which needs a host
// permission, so the test copy's manifest gets one for the two Cloudflare sites tested. The code that runs
// in the tab (coloFromTab -> traceInPage) is the real one.
const SWAP = `main(async () => new URLSearchParams(location.search).get("u"), async (host) => { const tabs = await browser.tabs.query({ url: "https://" + host + "/*" }); return tabs.length ? coloFromTab(tabs[0].id) : null; }).catch(() => message(SOMETHING_WRONG, { error: true }));`;
writeFileSync(popupPath, src.replace(LAST, SWAP));
const mf = JSON.parse(readFileSync(join(extCopy, "manifest.json"), "utf8"));
mf.host_permissions.push("https://www.ipwho.org/*", "https://example.com/*");
writeFileSync(join(extCopy, "manifest.json"), JSON.stringify(mf, null, 2));
// This run's own public IP, as Cloudflare sees it, only to prove it never reaches the popup or storage.
const EGRESS = (/^ip=(.+)$/m.exec(await (await fetch("https://www.ipwho.org/cdn-cgi/trace")).text()) ?? [])[1];
if (!EGRESS) throw new Error("could not read this host's own IP for the leak check");

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  -> " + detail : ""}`); };

const gd = spawn(GECKODRIVER, ["--port", String(PORT), "--binary", FIREFOX_BIN], { stdio: ["ignore", "pipe", "pipe"], env: process.env });
let gdLog = "";
gd.stdout.on("data", (d) => (gdLog += d)); gd.stderr.on("data", (d) => (gdLog += d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (method, path, body) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (j.value && j.value.error) throw new Error(`${path}: ${j.value.error}: ${j.value.message}`);
  return j.value;
};
let sid;
const S = (p) => `/session/${sid}${p}`;
const E = "element-6066-11e4-a52e-4f735466cecf";

async function finish(code) {
  try { if (sid) await call("DELETE", `/session/${sid}`); } catch {}
  gd.kill();
  rmSync(work, { recursive: true, force: true });
  const text = JSON.stringify(results) + gdLog;
  if (EGRESS && JSON.stringify(results).includes(EGRESS)) { console.error("OWN IP FOUND IN OUTPUT"); process.exit(4); }
  if (text.includes(KEY)) { console.error("KEY FOUND IN OUTPUT"); process.exit(3); }
  writeFileSync(join(outDir, "e2e-results.json"), JSON.stringify(results, null, 2));
  process.exit(code);
}

try {
  for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${PORT}/status`); break; } catch { await sleep(200); } }
  const v = await call("POST", "/session", { capabilities: { alwaysMatch: {
    browserName: "firefox",
    "moz:firefoxOptions": {
      args: ["-headless"],
      prefs: { "extensions.webextensions.uuids": JSON.stringify({ [ID]: UUID }), "datareporting.policy.dataSubmissionEnabled": false },
    },
  } } });
  sid = v.sessionId;
  console.log("Firefox", v.capabilities.browserVersion);
  await call("POST", S("/window/rect"), { width: 420, height: 560 });
  await call("POST", S("/moz/addon/install"), { path: extCopy, temporary: true });
  check("add-on installs as a temporary add-on in Firefox " + v.capabilities.browserVersion, true);

  const base = `moz-extension://${UUID}`;
  // WebDriver refuses to navigate to moz-extension: URLs, so open them from chrome context.
  const seen = new Set(await call("GET", S("/window/handles")));
  const goExt = async (url) => {
    await call("POST", S("/moz/context"), { context: "chrome" });
    await call("POST", S("/execute/sync"), { script: "const t = window.gBrowser.addTab(arguments[0], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); window.gBrowser.selectedTab = t;", args: [url] });
    await call("POST", S("/moz/context"), { context: "content" });
    await sleep(300);
    const now = await call("GET", S("/window/handles"));
    const fresh = now.find((h) => !seen.has(h));
    if (!fresh) throw new Error("new tab did not appear for " + url);
    // close the previous extension tab(s) except the original
    seen.add(fresh);
    await call("POST", S("/window"), { handle: fresh });
  };

  const text = async () => call("POST", S("/execute/sync"), { script: "return document.getElementById('app')?.innerText ?? ''", args: [] });
  const waitText = async (notRe = /^Looking up/) => { for (let i = 0; i < 60; i++) { const t = await text(); if (t && !notRe.test(t)) return t; await sleep(250); } return await text(); };
  const open = async (u) => { await goExt(`${base}/popup/popup.html?u=${encodeURIComponent(u)}`); return waitText(); };
  const shot = async (name) => writeFileSync(join(outDir, name), Buffer.from(await call("GET", S("/screenshot")), "base64"));

  const evalJs = (script, ...args) => call("POST", S("/execute/sync"), { script, args });
  const typeLookup = async (value) => {
    const before = await text();
    const box = (await call("POST", S("/element"), { using: "css selector", value: "#ip" }))[E];
    await call("POST", S(`/element/${box}/clear`), {});
    if (value) await call("POST", S(`/element/${box}/value`), { text: value });
    const go = (await call("POST", S("/element"), { using: "css selector", value: "#manual button" }))[E];
    await call("POST", S(`/element/${go}/click`), {});
    for (let i = 0; i < 60; i++) { await sleep(250); const t = await text(); if (t && t !== before && !/^Looking up/.test(t)) return t; }
    return text();
  };
  const FREE = "https://www.ipwho.org/free-plan?utm_source=firefox-addon&utm_medium=extension";

  // 1. no key saved yet
  let t = await open("https://example.com/");
  check("no key: one line, free-plan line, 'Get a free API key' button and 'I have a key' link", /Add your IPWho\.org API key/.test(t) && /No key yet\? The Free plan needs no credit card\./.test(t) && /Get a free API key/.test(t) && /I have a key/.test(t), JSON.stringify(t));
  const cta = await evalJs("const a = document.querySelector('a.cta'); return a ? {href: a.href, target: a.target, rel: a.rel, label: a.textContent} : null");
  check("no key: button goes to the free sign-up in a new tab, with utm tags", cta && cta.href === FREE && cta.target === "_blank" && /noopener/.test(cta.rel) && cta.label === "Get a free API key", JSON.stringify(cta));
  check("no key: the quiet footer link is hidden", (await evalJs("return document.getElementById('getkey').hidden")) === true);
  await shot("popup-no-key.png");
  t = await typeLookup("76.102.11.203");
  await shot("popup-box-no-key.png");
  check("no key: the lookup box shows the same free-key button", /Add your IPWho\.org API key to look up an address\./.test(t) && /Get a free API key/.test(t), JSON.stringify(t));

  // 2. save the key through the real options page
  await goExt(`${base}/options/options.html`);
  const input = (await call("POST", S("/element"), { using: "css selector", value: "#key" }))[E];
  await call("POST", S(`/element/${input}/value`), { text: KEY });
  const save = (await call("POST", S("/element"), { using: "css selector", value: "#form button[type=submit]" }))[E];
  await call("POST", S(`/element/${save}/click`), {});
  await sleep(500);
  const status = await call("POST", S("/execute/sync"), { script: "return document.getElementById('status').textContent", args: [] });
  const stored = await call("POST", S("/execute/sync"), { script: "return browser.storage.local.get('apiKey').then(r => !!r.apiKey)", args: [] }).catch((e) => "n/a " + e.message);
  check("options page saves the key", status === "Saved.", `status=${JSON.stringify(status)} stored=${stored}`);
  const typeAttr = await call("GET", S(`/element/${input}/attribute/type`));
  check("key field is a password field", typeAttr === "password");

  // 3. the sites
  t = await open("http://76.102.11.203/");
  check("key saved: quiet 'Get a free API key' link is shown, no button, same target", (await evalJs("const a = document.querySelector('#getkey a'); return !document.getElementById('getkey').hidden && !document.querySelector('a.cta') && a.href + '|' + a.target")) === FREE + "|_blank");
  t = await open("http://76.102.11.203/");
  await shot("popup-ip-literal.png");
  check("IP literal: full location and network shown", /76\.102\.11\.203/.test(t) && /United States \(US\)/.test(t) && /Region\s+California/.test(t) && /City\s+Los Altos/.test(t) && /AS7922/.test(t) && /Comcast/.test(t) && !/resolves for this site/.test(t), JSON.stringify(t));

  t = await open("https://ipwho.org/");
  await shot("popup-hostname-nulls.png");
  check("CDN site: leads with the plain CDN note, no origin claim", /^ipwho\.org\n\nThis site's address belongs to a CDN \(Cloudflare\), so its origin server can't be shown\. Showing the CDN address your browser resolves for it\./.test(t) && /IP address\n\d+\.\d+\.\d+\.\d+/.test(t), JSON.stringify(t));
  check("CDN site: shows 'Location: Not available for this CDN address', ASN and network", /Location\nNot available for this CDN address\nASN\nAS13335\nNetwork\nCloudflare, Inc\./.test(t) && !/Country/.test(t) && !/no location for this address/.test(t), JSON.stringify(t));
  await shot("popup-cdn.png");

  // Cloudflare location (PoP): needs a real tab on the site, which stays open while the popup tab is read.
  await goExt("https://www.ipwho.org/");
  await sleep(4000);
  t = await open("https://www.ipwho.org/");
  await shot("popup-cloudflare-pop.png");
  const popLine = /Served from Cloudflare's (?:([\p{L} .'-]+) \(([A-Z]{3})\)|([A-Z]{3})) location\. This is the CDN location you reached, not the site's own server\./u.exec(t);
  check("Cloudflare site: one line names the Cloudflare location reached", !!popLine, JSON.stringify(popLine && popLine[0]));
  check("Cloudflare site: the line sits under the CDN note, above the rows", /belongs to a CDN \(Cloudflare\)[^\n]*\n\nServed from Cloudflare's [^\n]*\n\nIP address\n/.test(t), JSON.stringify(t));
  check("Cloudflare site: this host's own IP is not on screen", !t.includes(EGRESS) && !/colo=|ip=|loc=|uag=/.test(t));
  t = await open("https://example.com/");
  await shot("popup-cloudflare-pop-no-tab.png");
  check("a Cloudflare site with no open tab to ask: no extra line, nothing broken", /CDN \(Cloudflare\)/.test(t) && !/Served from/.test(t), JSON.stringify(t));

  t = await open("https://example.com/");
  check("second hostname resolved and shown as CDN", /example\.com/.test(t) && /CDN \(Cloudflare\)/.test(t) && /AS\d+/.test(t), JSON.stringify(t));

  // typed addresses
  t = await typeLookup("76.102.11.203");
  await shot("popup-box-result.png");
  check("box: a public IP gives full location, no CDN note, no 'resolves for this site' note", /^76\.102\.11\.203\n/.test(t) && /Country\nUnited States \(US\)/.test(t) && /ASN\nAS7922/.test(t) && !/CDN/.test(t) && !/resolves for this site/.test(t), JSON.stringify(t));
  t = await typeLookup("  2606:4700:4700::1111 ");
  await shot("popup-box-cdn.png");
  check("box: a Cloudflare IPv6 gets the CDN note for an address", /This address is on a CDN's network \(Cloudflare\)\. If a website uses it, the site's origin server can't be shown\./.test(t) && /Not available for this CDN address/.test(t), JSON.stringify(t));
  t = await typeLookup("10.1.2.3");
  check("box: private IP refused, nothing sent", /^10\.1\.2\.3 is a private or local address\. Nothing was sent to IPWho\.org\.$/.test(t), JSON.stringify(t));
  t = await typeLookup("example.com");
  check("box: a hostname is refused with a plain message", /^That is not an IP address\. Type an IPv4 or IPv6 address\.$/.test(t), JSON.stringify(t));
  t = await typeLookup("");
  check("box: empty input gets a plain message", /^Type an IPv4 or IPv6 address\.$/.test(t), JSON.stringify(t));

  const cache = await call("POST", S("/execute/sync"), { script: "return browser.storage.session.get(null).then(r => Object.keys(r))", args: [] }).catch((e) => "n/a " + e.message);
  check("results cached in storage.session only", Array.isArray(cache) && cache.length >= 3 && cache.every((k) => k.startsWith("ip:")), JSON.stringify(cache));
  const local = await call("POST", S("/execute/sync"), { script: "return browser.storage.local.get(null).then(r => Object.keys(r))", args: [] }).catch((e) => "n/a");
  const allStored = JSON.stringify([cache, await call("POST", S("/execute/sync"), { script: "return Promise.all([browser.storage.session.get(null), browser.storage.local.get(null)]).then(r => JSON.stringify(r))", args: [] })]);
  check("neither storage area holds this host's IP, a colo line or any trace text", !allStored.includes(EGRESS) && !/colo|cdn-cgi/i.test(allStored));
  check("storage.local holds only the key", JSON.stringify(local) === JSON.stringify(["apiKey"]), JSON.stringify(local));

  t = await open("http://192.168.1.10:8080/admin");
  check("private address: nothing sent, says so", /^192\.168\.1\.10 is a private or local address\. Nothing was sent/.test(t), JSON.stringify(t));
  t = await open("http://localhost/");
  check("localhost: handled without a lookup", /^localhost \(127\.0\.0\.1\) is a private or local address/.test(t), JSON.stringify(t));
  t = await open("https://no-such-host.invalid/");
  check("unresolvable host: plain error", /Could not work out an IP address/.test(t), JSON.stringify(t));
  t = await open("about:blank");
  check("non-website tab: plain message", /Open a website/.test(t), JSON.stringify(t));
  t = await open("moz-extension://x/y");
  check("extension page tab: plain message", /Open a website/.test(t), JSON.stringify(t));

  // 4. a bad key
  await goExt(`${base}/options/options.html`);
  await call("POST", S("/execute/sync"), { script: "return browser.storage.local.set({apiKey: 'sk.not-a-real-key'}).then(() => browser.storage.session.clear())", args: [] });
  t = await open("http://76.102.11.203/");
  await shot("popup-bad-key.png");
  check("bad key: plain message pointing to Settings", /did not accept your API key/.test(t), JSON.stringify(t));

  // 5. remove key
  await goExt(`${base}/options/options.html`);
  const rm = (await call("POST", S("/element"), { using: "css selector", value: "#clear" }))[E];
  await call("POST", S(`/element/${rm}/click`), {});
  await sleep(400);
  const gone = await call("POST", S("/execute/sync"), { script: "return browser.storage.local.get('apiKey').then(r => r.apiKey === undefined)", args: [] });
  check("Remove key clears storage", gone === true);
  await finish(results.every((r) => r.ok) ? 0 : 1);
} catch (e) {
  console.error("E2E ERROR:", e.message);
  check("run completed", false, e.message);
  await finish(1);
}
