// Live check against api.ipwho.org using the shipped lookup module.
// Usage: IPWHO_KEY_FILE=~/.config/lavrox/ipwho-free.key node scripts/live-check.mjs
// The key is read into memory and never printed. Spends 5 lookups.
import { readFileSync } from "node:fs";
import { lookupIp, LookupError } from "../extension/lib/lookup.js";

const key = readFileSync(process.env.IPWHO_KEY_FILE, "utf8").trim();
const out = [];
const log = (...a) => out.push(a.join(" "));

for (const ip of ["76.102.11.203", "1.1.1.1", "2606:4700:4700::1111"]) {
  try {
    log("OK  ", ip, JSON.stringify(await lookupIp(ip, key)));
  } catch (e) {
    log("FAIL", ip, e.message);
  }
}
try { await lookupIp("76.102.11.203", "sk.not-a-real-key"); log("UNEXPECTED success with bad key"); }
catch (e) { log("bad key ->", e instanceof LookupError ? `${e.status} "${e.message}"` : e); }
try { await lookupIp("192.168.1.1", key); log("UNEXPECTED success for private IP"); }
catch (e) { log("private ip (if it were sent) ->", `${e.status} "${e.message}"`); }

// CORS as a browser extension sees it: preflight and GET from a moz-extension origin.
const pre = await fetch("https://api.ipwho.org/ip/1.1.1.1", {
  method: "OPTIONS",
  headers: { Origin: "moz-extension://test", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "x-api-key" },
});
log("preflight", pre.status, "allow-origin:", pre.headers.get("access-control-allow-origin"), "allow-headers:", pre.headers.get("access-control-allow-headers"));

const text = out.join("\n");
if (text.includes(key)) { console.error("KEY LEAK IN OUTPUT - not printing"); process.exit(2); }
console.log(text);
