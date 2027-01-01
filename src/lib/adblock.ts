// The ad/tracker blocklist shared by every browsing surface: the Scramjet
// fetch-intercept plugin (engine.ts), the SW-free rewriting engine
// (rewrite.ts, parent-side bridge + an injected copy for its in-frame
// runtime), and popup filtering in both.
//
// Deliberately host-based. Path heuristics ("*/ads/*" and friends) break
// real content often enough — games especially — that they are not worth
// it; the well-known ad networks and popup mills cover the vast majority of
// what actually shows up in proxied pages. Suffix match: an entry blocks
// itself and every subdomain. On top of the explicit list, the first-label
// heuristic (ads.*, ad.*) and a short substring list catch the long tail of
// regional ad servers whose exact domains rotate too fast to enumerate.

/** Domain suffixes that are ad networks, trackers, or popup mills. */
export const AD_HOSTS: string[] = [
  // Google / Amazon / Meta ad stacks
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "googletagmanager.com",
  "googletagservices.com",
  "google-analytics.com",
  "amazon-adsystem.com",
  "connect.facebook.net",
  // SSPs / exchanges / native
  "criteo.com",
  "criteo.net",
  "taboola.com",
  "outbrain.com",
  "adnxs.com",
  "adsrvr.org",
  "pubmatic.com",
  "openx.net",
  "rubiconproject.com",
  "casalemedia.com",
  "smartadserver.com",
  "yieldmo.com",
  "moatads.com",
  "scorecardresearch.com",
  "quantserve.com",
  "mgid.com",
  "revcontent.com",
  "bidswitch.net",
  "smartyads.com",
  // Popup-ads / popunder networks (the "your flash player is outdated" crowd)
  "popcash.net",
  "popads.net",
  "propellerads.com",
  "adsterra.com",
  "exoclick.com",
  "trafficjunky.net",
  "juicyads.com",
  "plugrush.com",
  "hilltopads.com",
  "monetag.com",
  "adcash.com",
  "clickadu.com",
  "popunder.net",
  "popmyads.com",
  "fancapitalize.com",
  "onclkds.com",
  "galaksion.com",
  "evadav.com",
  "richads.com",
  "themoneytizer.com",
  "ad-maven.com",
  "admaven.com",
  "effectivecpmnetwork.com",
  "highperformanceformat.com",
  // Tracker/analytics staples
  "hotjar.com",
  "clarity.ms",
];

/**
 * Hostname fragments that are effectively always ad infrastructure wherever
 * they appear. Kept specific (full words, not "ad") so real product domains
 * like "adobe.com" or "loadbalancer.example" don't match.
 */
export const AD_HOST_SUBSTRINGS: string[] = [
  "doubleclick",
  "googlesyndication",
  "adsystem",
  "adservice",
  "adnxs",
  "taboola",
  "outbrain",
  "criteo",
  "pubmatic",
  "propellerads",
  "adsterra",
  "exoclick",
  "trafficjunky",
  "monetag",
  "popcash",
  "popads",
  "fancapital",
  "popunder",
  "onclick",
  "onclkds",
  "galaksion",
  "evadav",
  "richads",
  "themoneytizer",
  "admaven",
  "ad-maven",
];

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

// Hostname verdicts repeat constantly (every subresource on a page), so
// memoize them; the lists never change at runtime, so entries never stale.
const hostCache = new Map<string, boolean>();

/** Is this hostname (already lowercased, no port) an ad/tracker host? */
export function isAdHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return false;
  const cached = hostCache.get(host);
  if (cached !== undefined) return cached;
  let verdict = false;
  for (const suffix of AD_HOSTS) {
    if (host === suffix || host.endsWith(`.${suffix}`)) {
      verdict = true;
      break;
    }
  }
  if (!verdict) {
    for (const fragment of AD_HOST_SUBSTRINGS) {
      if (host.includes(fragment)) {
        verdict = true;
        break;
      }
    }
  }
  if (!verdict) {
    // ads.example.com / ad.example.com: the classic dedicated ad-server label.
    const firstLabel = host.split(".")[0];
    verdict = firstLabel === "ads" || firstLabel === "ad";
  }
  if (hostCache.size > 8192) hostCache.clear();
  hostCache.set(host, verdict);
  return verdict;
}

/** Is this URL served by an ad/tracker host? Unparseable URLs pass. */
export function isAdUrl(url: string): boolean {
  return isAdHost(hostOf(url));
}
