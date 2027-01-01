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
];

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** Is this hostname (already lowercased, no port) an ad/tracker host? */
export function isAdHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return false;
  for (const suffix of AD_HOSTS) {
    if (host === suffix || host.endsWith(`.${suffix}`)) return true;
  }
  for (const fragment of AD_HOST_SUBSTRINGS) {
    if (host.includes(fragment)) return true;
  }
  // ads.example.com / ad.example.com: the classic dedicated ad-server label.
  const firstLabel = host.split(".")[0];
  return firstLabel === "ads" || firstLabel === "ad";
}

/** Is this URL served by an ad/tracker host? Unparseable URLs pass. */
export function isAdUrl(url: string): boolean {
  return isAdHost(hostOf(url));
}
