# Privacy note: IPWho.org Server Location (Firefox add-on)

*Version 0.1.0 (updated 22 December 2026).*

## What the add-on does with data

When, and only when, you click the toolbar button or use the "Look up any IP" box:

1. For the toolbar button, it reads the address of the tab you are on (using `activeTab`). That address stays inside your browser. It is not sent to IPWho.org or anywhere else (apart from the Cloudflare request in step 5, which goes to that same site).
2. If the site is a name rather than an IP address, it asks Firefox to resolve the hostname (`browser.dns.resolve`), a name lookup like the one Firefox makes when it loads a page. It uses your browser's DNS settings, including DNS over HTTPS if you use it.
3. It sends **one request to `https://api.ipwho.org/ip/<ip address>`** containing:
   - the IP address (the site's, or the one you type in the lookup box),
   - your IPWho.org API key, in the `X-API-Key` header.
   No cookies are sent, and no referrer. The page address, hostname, page content, tab title and browsing history are **not** sent.
4. It shows the location and network fields from the reply (IP, country, region, city, ASN, network name). It asks the API for location and network data only. If the ASN in the reply belongs to a well-known CDN (a short list built into the add-on, no extra request), the popup says so.
5. **Cloudflare sites only: one extra request, to the site you are on.** If that ASN is Cloudflare's, the add-on also asks the site you clicked on for its public Cloudflare trace page (`https://<the site>/cdn-cgi/trace`). It does this from inside the tab, on the same click, with no cookies and no referrer, and it follows no redirects. It is made only on `https` pages. It reads **one line, `colo=`**, a three-letter code for the Cloudflare location that answered (for example `SYD`), looks the code up in a short list built into the add-on (Cloudflare's own published list of locations, no request), and throws the rest of the page away. That page also shows your own IP address, your browser's user agent and your country; the add-on never shows, stores or sends any of it. The site and Cloudflare can see this request as they see any page request from you, and the site's own scripts may notice it (it is an ordinary request from the tab). A site's security rules can also block it, in which case nothing extra is shown. Nothing from it goes to IPWho.org. It is not made for other CDNs, for sites that are not on Cloudflare, or for addresses typed in the lookup box. If it fails, nothing extra is shown.

**"Look up any IP" box.** Whatever public IP address you type is sent to `api.ipwho.org` in the same way, with your key. Anything that is not an IP address is refused, and private, local and reserved addresses are never sent. Nothing is sent as you type, only when you press "Look up".

**"Get a free API key" links.** They open `https://www.ipwho.org/free-plan` in a new tab, only when you click them. The link carries `utm_source=firefox-addon&utm_medium=extension` so IPWho.org can count visits that came from this add-on. The add-on itself sends nothing.

Private, local, loopback and reserved addresses are never sent.

## What is stored

- **Your API key**, in Firefox's `storage.local` for this add-on, in your browser profile on your computer. It is not encrypted and not synced. The settings page has a **Remove key** button.
- **Recent results** (IP, country, region, city, ASN, network name) in `storage.session`, in memory only, and reused for up to 10 minutes (expired entries are deleted the next time the popup opens). They are cleared when you close Firefox, change the key or remove it.
- The Cloudflare location code is **not stored**. It is read again on each click.

The add-on has no analytics, no telemetry, no accounts of its own and no server of its own.

## Who receives the data

The IP addresses you look up and your API key go to the IPWho.org API, run by Lavrox. The Cloudflare trace request in step 5 goes to the site you are on, not to IPWho.org. How IPWho.org handles API requests, usage records and logs is set out in the [Lavrox privacy policy](https://lavrox.com/legal/privacy-policy). Because every lookup is tied to your API key, IPWho.org can see which addresses your key looked up.

## Mozilla data-collection declaration

The manifest declares two required categories under `data_collection_permissions`:

- `browsingActivity`: the IP addresses of sites you look up (and any address you type) are sent to IPWho.org. (The Cloudflare trace request in step 5 goes only to the site you are already on.)
- `authenticationInfo`: your IPWho.org API key is sent to IPWho.org to authorise the request.

## Contact

Questions about this add-on: open an issue on this repository.
