# addons.mozilla.org listing texts (draft, not submitted)

Nothing here has been submitted. No Mozilla account exists yet.

## Name (max 50)
IPWho.org Server Location

## Add-on URL slug
ipwho-server-location

## Summary (max 250)
See the IP address, country, city, ASN and network of the server behind the website in your tab. Uses your own IPWho.org IP geolocation API key.

## Description
Where is this website's server? Click the toolbar button and see the IP address, country, city, ASN and network name for the site in your current tab, using the IPWho.org IP geolocation API.

It is a small add-on with one popup and one settings page:
- IP address, country, city, ASN and network name for the open site
- Says plainly when a site is behind a well-known CDN (Cloudflare, Akamai, Fastly and others), so its own server can't be shown
- For sites on Cloudflare, also shows which Cloudflare location you reached (for example Sydney), read from the site's own public Cloudflare trace page
- A "Look up any IP" box for any public IPv4 or IPv6 address
- Works with IPv4 and IPv6, and with sites opened by IP address
- Plain "Not available" when an address has no country or city, with a short explanation
- Nothing is sent until you click the button, and private or local addresses are never sent

Setup: get a free API key at https://www.ipwho.org/free-plan (the Free plan needs no credit card), open the add-on's Settings and paste it. The key is stored in your browser profile only and is sent only to api.ipwho.org.

What is sent: the site's IP address (or an address you type in the lookup box) and your API key, to api.ipwho.org, when you click the button or press Look up. Not sent: the page address, hostname, page content or history.

One more request, Cloudflare sites only: on the same click the add-on asks the site you are on for its public Cloudflare trace page, reads the one line that names the Cloudflare location, and discards the rest (the page also shows your own IP address; it is never shown, stored or sent). That request goes to the site you are already on, not to IPWho.org.

The IP shown is the address Firefox resolves for the site's hostname when you click. If the site uses a content delivery network, this is the network's server, not the site's own, and a site that uses many servers can answer from a different one.

Open source (MIT): https://github.com/lavrox/ipwho-integration-firefox

## Categories
Web Development. (Not Privacy & Security: the add-on does no detection of any kind.)

## Tags
ip address, geolocation, asn, server location, ip lookup

## Support
Support site: https://github.com/lavrox/ipwho-integration-firefox/issues
Homepage: https://ipwho.org
Privacy policy (listing field): https://lavrox.com/legal/privacy-policy, plus the repository's PRIVACY.md (text can be pasted into the listing's privacy field)

## Release notes 0.1.0
First release. Shows the IP address, country, city, ASN and network of the site in the current tab, using your own IPWho.org API key. Says plainly when a site is behind a well-known CDN, shows the Cloudflare location reached for Cloudflare sites, and has a "Look up any IP" box for any public IPv4 or IPv6 address.

## Notes to reviewer (Mozilla)
- Needs an IPWho.org API key to show results; a test key for review is to be supplied by IPWho.org at submission.
- Permissions: activeTab (current tab address, only on click), dns (resolve the site's hostname), scripting (Cloudflare sites only: run one small function in the tab the user clicked on, via activeTab, to read the site's own /cdn-cgi/trace page; no host permissions for other sites), storage (API key, 10 minute in-memory cache), host permission for https://api.ipwho.org/* only.
- No remote code, no declared content scripts, no background script (the only code run in a tab is the fixed `traceInPage` function in extension/lib/trace.js, injected on click for Cloudflare sites; it keeps one three-letter code and returns nothing else), no eval or inline scripts. The built zip is `npm run build` from the public repository tag v0.1.0; there is no minification or bundling, so the source is the code.
- Data sent: the looked-up IP address (the current site's, or one the user types) and the user's API key (X-API-Key header) to api.ipwho.org, on user click only. Declared as browsingActivity and authenticationInfo.
- Cloudflare sites only: one same-origin request, from the tab, to https://<site>/cdn-cgi/trace (https pages only; no cookies, no referrer, no redirects; visible to the site and Cloudflare like any page request, and the site's own scripts may notice it). Only the `colo=` line is read; the reply's other lines (which include the visitor's IP) are discarded in the tab. The code is mapped to a city with a built-in table made from Cloudflare's published list of locations (scripts/make-colo-table.mjs).
- Nothing new is sent to api.ipwho.org.
