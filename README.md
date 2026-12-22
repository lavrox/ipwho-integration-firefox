# IPWho.org Server Location for Firefox

A small Firefox add-on that answers one question: **where is the server behind this website?**
Click the toolbar button and it shows the IP address, country, city, ASN and network name for the site in your current tab, using the [IPWho.org](https://ipwho.org) IP geolocation API.

It is deliberately simple: one popup, one settings page, no background process, no page access.

| Shown | Example |
|---|---|
| IP address | `76.102.11.203` |
| Country | `United States (US)` |
| City | `Los Altos, California` |
| ASN | `AS7922` |
| Network | `Comcast Cable Communications, LLC` |

Location and network data only. The add-on asks the API for location and network fields, shows only those, and discards everything else in the reply (including the connection type that comes with the network fields). It requests no security information.
Country, region and city can be missing for some addresses; the popup then says "Not available" and explains why.

**CDN sites.** Many sites sit behind a content delivery network (CDN), so the address Firefox resolves is the CDN's, not the site's own server. When the address belongs to a well-known CDN (Cloudflare, Akamai, Fastly, Bunny, Imperva, CDN77; matched by ASN, list in `extension/lib/cdn.js`), the popup says so plainly, shows whatever location the API has for that address, or "Not available for this CDN address", plus the ASN and network. Amazon, Google and Microsoft are not on the list: their ASNs also carry ordinary cloud hosting, so an ASN match would be wrong for many sites.

**Look up any IP.** A small box in the popup looks up any public IPv4 or IPv6 address you type. Private and local addresses are refused without sending anything.

## Use it

1. [Get a free API key](https://www.ipwho.org/free-plan?utm_source=firefox-addon&utm_medium=extension) from IPWho.org. The Free plan needs no credit card.
2. Install the add-on, open its **Settings** page and paste your key.
3. Open any website, click the toolbar button.

Each time you open the popup, or use the lookup box, it makes at most one lookup, and none for an address you looked up in the last 10 minutes. Private and local addresses are never sent.

## What is sent, and where

See [PRIVACY.md](PRIVACY.md). In short: only the IP address (the site's, or the one you type), plus your own API key in the `X-API-Key` header, goes to `api.ipwho.org`, and only when you click the button or use the lookup box. For a site on Cloudflare the add-on also makes one request to that same site (its public `/cdn-cgi/trace` page, https only) to read the Cloudflare location code, and discards the rest of the reply.

## Permissions

| Permission | Why |
|---|---|
| `activeTab` | Read the address of the tab you clicked the button on, only at that moment. |
| `dns` | Ask Firefox for the IP address of that site's hostname. |
| `scripting` | Cloudflare sites only: run one small function in the tab you clicked on, to read the site's public Cloudflare trace page for the Cloudflare location. It works only on the tab you clicked, through `activeTab`; the add-on has no host permission for other sites. |
| `storage` | Keep your API key (and a 10 minute in-memory result cache). |
| `https://api.ipwho.org/*` | Call the IPWho.org API. |

No declared content scripts, no background page, no remote code.

## Known limits

- The IP shown is what Firefox resolves for the hostname when you click. A site that spreads traffic over many servers can serve your page from a different one. It is not read from the live connection.
- Firefox desktop 140 or newer. Not tested on Firefox for Android.
- If your browser reaches sites through a proxy that resolves names itself, the address Firefox resolves locally can differ from the one the proxy used, or the lookup can fail; the popup then says it could not work out an address.
- If a site uses a content delivery network, the address belongs to that network, not to the site's own host. The built-in CDN list is short and matched by ASN; a CDN that is not on it is shown like any other network.

## Develop

```sh
npm ci
npm run lint     # web-ext lint (Mozilla's add-on linter)
npm test         # unit tests, manifest and source policy checks
npm run build    # dist/*.zip
```

Try it in Firefox: `about:debugging` > This Firefox > Load Temporary Add-on > pick `extension/manifest.json`.

### Checks that use the real API and a real Firefox

```sh
# 5 lookups against the live API; the key is read from a file and never printed
IPWHO_KEY_FILE=path/to/keyfile node scripts/live-check.mjs

# headless Firefox, driven by geckodriver; installs the add-on, enters the key in the real
# settings page, opens the popup for several sites (needs MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1)
MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 FIREFOX_BIN=... GECKODRIVER=... IPWHO_KEY_FILE=... \
  node scripts/firefox-e2e.mjs out/
```

A toolbar click cannot be scripted, so the e2e script opens `popup.html` as a tab and swaps only the line that finds the page URL (it runs from a temporary copy for that).

## Licence

MIT. See [LICENSE](LICENSE).
