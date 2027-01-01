// URL and endpoint resolution for the browser overlay. Pure functions only, so
// they stay testable under vitest.

import type { Transport } from "./settings";

export const PROTOCOL = "breeze://";
export const INTERNAL_HOME = PROTOCOL + "home";

// Bookmarks and saved tabs written while the app carried an older name still
// use these. Read-only: nothing writes them again.
export const LEGACY_PROTOCOLS: string[] = ["whirl://", "swift://"];

export const SEARCH_ENGINES: Record<string, string> = {
  Google: "https://www.google.com/search?q=%s",
  DuckDuckGo: "https://duckduckgo.com/?q=%s",
  Bing: "https://www.bing.com/search?q=%s",
  Brave: "https://search.brave.com/search?q=%s",
};

export const DEFAULT_SEARCH_ENGINE = "Google";

// Development has no wisp server of its own, so it borrows a public one.
export const DEV_WISP_SERVER = "wss://anura.pro/";

// Public Wisp websocket endpoints the static build tries, in order, when
// Settings names no wisp server of its own. Any of them may be down or slow on
// a given network, which is why "auto" probes the list and why Pulsar exists
// as the fallback. The mathematics.* hosts are the upstream pool's relays
// (backends.json); they are community endpoints, not this deployment's server.
// Best practice for a self-hosted static copy: put your own wisp server in
// Settings > Proxy > Wisp server.
export const DEFAULT_WISP_SERVERS: string[] = [
  DEV_WISP_SERVER,
  "wss://truffled.lol/wisp/",
  "wss://mathematics.kristenblackburnvolleyballcamps.com/wind/",
  "wss://mathematics.southpadreislandkiteboarding.com/wind/",
  "wss://mathematics.bananadogstore.com/wind/",
  "wss://mathematics.aplusmartialarts-templehills.com/wind/",
  "wss://mathematics.actingoutdoor.com/wind/",
  "wss://mathematics.restorecounselingcenter.org/wind/",
];
const DEV_HOSTNAMES: string[] = ["localhost", "127.0.0.1", "[::1]", "::1"];

const DOMAIN_PATTERN = /^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/;
const LOCALHOST_PATTERN = /^localhost(:\d+)?(\/.*)?$/;

export function normalizeUrl(url: string): string {
  for (const legacy of LEGACY_PROTOCOLS) {
    if (url.startsWith(legacy)) return PROTOCOL + url.slice(legacy.length);
  }
  return url;
}

export function isInternal(url: string): boolean {
  return url.startsWith(PROTOCOL);
}

export function getInternalPath(url: string): string {
  return url.slice(PROTOCOL.length).replace(/\/+$/, "");
}

export function resolveUrl(input: unknown, searchEngine: string = DEFAULT_SEARCH_ENGINE): string {
  const trimmed = normalizeUrl(String(input).trim());
  if (!trimmed) return "";
  if (isInternal(trimmed)) return trimmed;
  if (trimmed === "home") return INTERNAL_HOME;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;

  const looksLikeDomain =
    DOMAIN_PATTERN.test(trimmed) || LOCALHOST_PATTERN.test(trimmed);
  if (looksLikeDomain && !trimmed.includes(" ")) return `https://${trimmed}`;

  const engine = SEARCH_ENGINES[searchEngine] ?? SEARCH_ENGINES[DEFAULT_SEARCH_ENGINE]!;
  return engine.replace("%s", encodeURIComponent(trimmed));
}

export function hostnameOf(url: string): string {
  if (isInternal(url)) return url;
  try {
    const parsed = new URL(url.startsWith("http") ? url : `https://${url}`);
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function getFavicon(url: string): string {
  const hostname = hostnameOf(url);
  if (!hostname || isInternal(url) || !hostname.includes(".")) return "";
  return `https://icons.duckduckgo.com/ip3/${hostname}.ico`;
}

export type FullscreenTarget = { requestFullscreen?: () => Promise<void> | void };
export type FullscreenDoc = { fullscreenElement: unknown; exitFullscreen?: () => Promise<void> | void };

export function getFullscreenTarget<T = FullscreenTarget>(
  tab: { frame?: { element?: T | null } | null } | null | undefined,
): T | null {
  return tab?.frame?.element ?? null;
}

export async function toggleFullscreen(doc: FullscreenDoc, target: FullscreenTarget | null | undefined): Promise<void> {
  if (doc.fullscreenElement) return void (await doc.exitFullscreen?.());
  return void (await target?.requestFullscreen?.());
}

// history.pushState/replaceState treat a missing or null url as "stay on the
// current document". Scramjet 2.0.67-alpha.2 instead ran String(url) and
// navigated to "/undefined" — which React Router hit on every first load. 2.1.0
// fixed that upstream; spelling out the current url, which the spec says is
// equivalent, stays as a guard in case it regresses.
export function fillHistoryUrl(args: unknown[], currentHref: string): [unknown, unknown, unknown] {
  const [state, title = "", url] = args;
  if (url !== undefined && url !== null) return [state, title, url];
  return [state, title, currentHref];
}

function isWebSocketUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const { protocol } = new URL(value.trim());
    return protocol === "ws:" || protocol === "wss:";
  } catch {
    return false;
  }
}

// An override from settings wins when it is a real websocket url; anything
// else falls through to the environment default instead of breaking the proxy.
export function resolveWispServer(
  location: { protocol: string; hostname: string; host: string },
  override?: unknown,
  configured?: unknown,
): string {
  if (isWebSocketUrl(override)) return override.trim();
  if (isWebSocketUrl(configured)) return configured.trim();
  if (DEV_HOSTNAMES.includes(location.hostname)) return DEV_WISP_SERVER;
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${location.host}/wind/`;
}

// The Wisp servers worth probing for the static build, in preference order:
// the Settings override on its own when one is set (the visitor asked for
// exactly that server), else the configured server (a backend pool entry, or
// the static pool's first entry from b.config.js), then the public defaults.
// A same-origin /wind/ answer from resolveWispServer is only offered when it
// is not one of the public defaults and no static pool was supplied, so a
// server-backed deployment still probes its own relay first.
export function wispCandidates(
  location: { protocol: string; hostname: string; host: string },
  override?: unknown,
  configured?: unknown,
  pool?: readonly string[],
): string[] {
  if (isWebSocketUrl(override)) return [override.trim()];
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (value: unknown) => {
    if (!isWebSocketUrl(value)) return;
    const url = value.trim();
    if (!seen.has(url)) {
      seen.add(url);
      out.push(url);
    }
  };
  add(configured);
  for (const url of pool ?? []) add(url);
  for (const url of DEFAULT_WISP_SERVERS) add(url);
  add(resolveWispServer(location));
  return out;
}

// libcurl-transport refuses a wisp url without a trailing slash (its
// constructor throws), and a settings override may lack one. Epoxy takes the
// url as typed, so it is left alone.
export function wispForTransport(wisp: string, transport: Transport): string {
  return transport === "libcurl" && !wisp.endsWith("/") ? `${wisp}/` : wisp;
}
