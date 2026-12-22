// Well-known content delivery networks, matched by the ASN in the IPWho.org reply.
//
// Why a short list, and why only these: an ASN says whose network an address is on, not what the
// address is used for. These networks run (almost) only CDN or edge services, so an address on them
// serving a website means the visitor reached the CDN, not the site's own server.
//
// Left out on purpose: Amazon (AS16509, "AMAZON-02"), Google (AS15169) and Microsoft (AS8075,
// AS8068). Those ASNs also carry ordinary cloud hosting (EC2, Google Cloud, Azure VMs), so a match
// would wrongly call a plain cloud-hosted site "behind a CDN". CloudFront, Google Cloud CDN and
// Azure Front Door need a finer signal than the ASN. StackPath and Edgio/Limelight are left out
// because their ASNs could not be confirmed as current (AS22822 is not announced; the StackPath-era
// ASNs are now held by other names).
//
// Each ASN's holder was checked on 22 Dec 2026 against RIPEstat as-overview
// (https://stat.ripe.net/data/as-overview/data.json?resource=AS<number>):
//   13335  CLOUDFLARENET - Cloudflare, Inc.
//   209242 CLOUDFLARESPECTRUM Cloudflare London, LLC
//   20940  AKAMAI-ASN1 Akamai International B.V.
//   16625  AKAMAI-AS - Akamai Technologies, Inc.
//   35994  AKAMAI-AS - Akamai Technologies, Inc.
//   34164  AKAMAI-LON Akamai International B.V.
//   54113  FASTLY - Fastly, Inc.
//   200325 BunnyCDN BUNNYWAY, informacijske storitve d.o.o.
//   19551  INCAPSULA - Incapsula Inc (Imperva)
//   60068  CDN77 Datacamp Limited
const CDN_ASNS = [
  ["Cloudflare", [13335, 209242]],
  ["Akamai", [20940, 16625, 35994, 34164]],
  ["Fastly", [54113]],
  ["Bunny", [200325]],
  ["Imperva", [19551]],
  ["CDN77", [60068]],
];

const BY_ASN = new Map(CDN_ASNS.flatMap(([name, asns]) => asns.map((n) => [n, name])));

/** Name of the CDN that owns this ASN, or null for any other network. */
export function cdnName(asnNumber) {
  return Number.isInteger(asnNumber) ? (BY_ASN.get(asnNumber) ?? null) : null;
}
