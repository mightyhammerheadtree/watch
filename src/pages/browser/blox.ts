// Playing Roblox from roblox.com inside the browser: a frame plugin catches the
// site's attempts to start the desktop app and opens /blox/ (the web client)
// on that place instead. Ported from Lucide (lucide-v2/src/proxy/webblox/plugin.ts).
//
// roblox.com launches in one of these ways, all covered here:
// - a protocol uri (roblox-player:…, roblox://…) set as a hidden iframe's src,
//   opened with window.open, or as a link's href;
// - window.open, a link, or a top-level navigation to /games/start?placeId=….
import { asset } from "../../lib/asset";
import { bloxUrl } from "../../lib/blox";
import { config } from "../../lib/globals";
import { settingsStore } from "../../stores/settings";
import { setRobloxGuide } from "../../stores/ui";
import { openInBrowser } from "./store";
import {
  FollowError,
  isProtocolUri,
  lookupFollow,
  parseFollowUri,
  parseGamesStart,
  parseLaunchUri,
  type BloxFollow,
  type BloxLaunch,
  type Fetcher,
} from "./blox-launch";

const SELF_TARGETS = ["_self", "_parent", "_top", "_unfencedtop"];
// Shown in the frame in place of /games/start while the game opens beside it.
const LAUNCHING_PAGE =
  '<!doctype html><meta charset="utf-8"><title>Launching</title><body style="margin:0;display:grid;place-items:center;height:100vh;font:15px system-ui;background:Canvas;color:CanvasText">Roblox is opening in a new window…';

const MESSAGES = {
  "popup-blocked": "Allow pop-ups for this site, then press Play again.",
  "not-playing": "Your friend isn't in a game you can join.",
  unreachable: "Couldn't reach Roblox to find your friend.",
  unsupported: "This kind of Roblox launch isn't supported here.",
} as const;

type ApplyContext = { args: unknown[]; this: unknown; return(value: unknown): void };
type SetContext = { set(value: unknown): void };
type ProxiedWindow = Window & typeof globalThis;
type ScramjetClient = {
  meta: { base: URL };
  unrewriteUrl(url: string): string;
  Proxy(path: string, handlers: { apply(context: ApplyContext): void }): void;
  RawTrap(target: object, property: string, handlers: { set(context: SetContext, value: unknown): void }): void;
};
type InitContext = { client: ScramjetClient; window: ProxiedWindow };
type FetchContext = {
  parsed: { isIframe: boolean; destination: string; url: URL };
  request: { initialHeaders: { constructor: { fromRawHeaders(raw: [string, string][]): unknown } } };
};
type FetchResult = { response?: { body: string; headers: unknown; status: number; statusText: string } };
type PluginHost = { hooks: { init: { post: unknown }; fetch: { intercept: unknown; response: unknown } } };
type PluginBase = { install(host: PluginHost): void; tap(hook: unknown, handler: (...args: never[]) => void): void };
export type ManagedPluginClass = new (name: string, dependencies: string[]) => PluginBase;

// A window most of the screen, as the desktop app would be.
function popupFeatures(): string {
  const width = Math.round(screen.availWidth * 0.9);
  const height = Math.round(screen.availHeight * 0.9);
  const left = Math.round((screen.availWidth - width) / 2);
  const top = Math.round((screen.availHeight - height) / 2);
  return `popup=yes,width=${width},height=${height},left=${left},top=${top}`;
}

// The host page reads the session the browser holds for roblox.com. The
// controller's IndexedDB copy can lag the live jar, so hand the live value over
// through this origin's localStorage right before every launch (webblox/host.js
// takes and removes it).
const HANDOFF_KEY = "blox.handoff";
const SESSION = ".ROBLOSECURITY";
let dumpCookies: (() => string) | null = null;

function liveSession(): string | null {
  let cookies: unknown;
  try {
    cookies = JSON.parse(dumpCookies?.() ?? "null");
  } catch {
    return null;
  }
  for (const cookie of Object.values(cookies ?? {}) as { name?: unknown; value?: unknown; domain?: unknown }[]) {
    if (cookie?.name !== SESSION || typeof cookie.value !== "string" || !cookie.value) continue;
    if (/^\.?(?:[^.]+\.)*roblox\.com$/i.test(String(cookie.domain))) return cookie.value;
  }
  return null;
}

function launchUrl(launch: BloxLaunch): string {
  const session = liveSession();
  try {
    if (session) localStorage.setItem(HANDOFF_KEY, session);
  } catch {}
  const { api, wisp, blox } = config();
  return bloxUrl(location, api, settingsStore.get().wispServer, wisp, launch, blox ? asset(blox) : undefined);
}

/** Opens /blox/ joining `launch`. Called from the click that pressed Play, so pop-ups are allowed. */
export function openBlox(launch: BloxLaunch): void {
  const popup = window.open(launchUrl(launch), "_blank", popupFeatures());
  if (!popup) window.alert(MESSAGES["popup-blocked"]);
}

const ROBLOX_HOME = "https://www.roblox.com/";

/** The island's roblox item: roblox.com in a new tab, on Scramjet 2 for this plugin, with how to sign in. */
export function openRoblox(): void {
  openInBrowser(ROBLOX_HOME, { modern: true });
  setRobloxGuide(true);
}

// The presence lookup is a network round trip, longer than a click keeps its
// permission to open windows: open the window first, point it at the game after.
async function openFollow(fetcher: Fetcher, follow: BloxFollow): Promise<void> {
  const popup = window.open("about:blank", "_blank", popupFeatures());
  if (!popup) {
    window.alert(MESSAGES["popup-blocked"]);
    return;
  }
  try {
    popup.location.replace(launchUrl(await lookupFollow(fetcher, follow)));
  } catch (error) {
    popup.close();
    window.alert(MESSAGES[error instanceof FollowError ? error.reason : "unreachable"]);
  }
}

// True when `value` was a Roblox protocol uri, launched or not: the page must
// never try to open it itself.
function handleProtocol(win: ProxiedWindow, value: unknown): boolean {
  if (typeof value !== "string" || !isProtocolUri(value)) return false;
  const launch = parseLaunchUri(value);
  if (launch) {
    openBlox(launch);
    return true;
  }
  const follow = parseFollowUri(value);
  if (follow) void openFollow(win.fetch.bind(win), follow);
  else window.alert(MESSAGES.unsupported);
  return true;
}

// A /games/start link in the page may be written as the real url or already
// rewritten to the proxy's.
function resolveGamesStart(client: ScramjetClient, raw: string): BloxLaunch | null {
  let absolute: string;
  try {
    absolute = new URL(raw, client.meta.base.href).href;
  } catch {
    return null;
  }
  const direct = parseGamesStart(absolute);
  if (direct) return direct;
  try {
    const original = client.unrewriteUrl(absolute);
    return original === absolute ? null : parseGamesStart(original);
  } catch {
    return null;
  }
}

function hookWindow({ client, window: win }: InitContext): void {
  client.Proxy("window.open", {
    apply(context) {
      const target = context.args[1] == null ? "_blank" : String(context.args[1]).toLowerCase();
      if (SELF_TARGETS.includes(target) && context.args[0] == null) return;
      const raw = context.args[0] == null ? "" : String(context.args[0]);
      if (handleProtocol(win, raw)) {
        context.return(null);
        return;
      }
      const launch = raw ? resolveGamesStart(client, raw) : null;
      if (!launch) return;
      context.return(null);
      openBlox(launch);
    },
  });
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || (event.button !== 0 && event.button !== 1)) return;
    const anchor = event
      .composedPath()
      .find((node): node is HTMLAnchorElement => node instanceof win.Element && node.matches("a[href], area[href]"));
    if (!anchor) return;
    const href = anchor.getAttribute("href") ?? "";
    if (handleProtocol(win, href)) {
      event.preventDefault();
      return;
    }
    const launch = resolveGamesStart(client, href) ?? resolveGamesStart(client, anchor.href);
    if (!launch) return;
    event.preventDefault();
    openBlox(launch);
  };
  win.addEventListener("click", onClick);
  win.addEventListener("auxclick", onClick);
  client.RawTrap(win.HTMLIFrameElement.prototype, "src", {
    set(context, value) {
      if (!handleProtocol(win, value)) context.set(value);
    },
  });
  client.Proxy("Element.prototype.setAttribute", {
    apply(context) {
      const [name, value] = context.args;
      if (typeof name !== "string" || name.toLowerCase() !== "src") return;
      if (typeof value !== "string" || !isProtocolUri(value)) return;
      if (!(context.this instanceof win.HTMLIFrameElement)) return;
      if (handleProtocol(win, value)) context.return(undefined);
    },
  });
}

// Accounts on Roblox's web client are sent to /games/start instead of a protocol uri.
function interceptNavigation(context: FetchContext, result: FetchResult): void {
  const { parsed } = context;
  if (parsed.isIframe) return;
  if (parsed.destination !== "document" && parsed.destination !== "iframe") return;
  const launch = parseGamesStart(parsed.url.href);
  if (!launch) return;
  const Headers = context.request.initialHeaders.constructor;
  result.response = {
    body: LAUNCHING_PAGE,
    headers: Headers.fromRawHeaders([
      ["content-type", "text/html; charset=utf-8"],
      ["cache-control", "no-store"],
    ]),
    status: 200,
    statusText: "OK",
  };
  openBlox(launch);
}

// On a Chromebook roblox.com marks the page `data-is-chrome-os="true"` (from the
// User-Agent) and its Play and Join buttons then go to the Android app through
// ro.blox.com, roblox:// and intent:// links, ending on the Play Store. Calling
// the page not ChromeOS sends it down the desktop path, which the hooks above
// turn into /blox/.
const CHROME_OS_META = /data-is-chrome-os="true"/g;

export function desktopDeviceMeta(context: Pick<FetchContext, "parsed">, result: FetchResult): void {
  const { parsed } = context;
  if (parsed.destination !== "document" && parsed.destination !== "iframe") return;
  if (!/(^|\.)roblox\.com$/i.test(parsed.url.hostname)) return;
  const response = result.response;
  if (response && typeof response.body === "string") response.body = response.body.replace(CHROME_OS_META, 'data-is-chrome-os="false"');
}

/** `cookies` dumps the controller's live cookie jar (the session handed to /blox/). */
export function createBloxLaunchPlugin(ManagedPlugin: ManagedPluginClass, cookies: () => string): PluginBase {
  dumpCookies = cookies;
  class BloxLaunchPlugin extends ManagedPlugin {
    constructor() {
      super("breeze-blox-launch", []);
    }

    install(host: PluginHost): void {
      super.install(host);
      this.tap(host.hooks.init.post, hookWindow);
      this.tap(host.hooks.fetch.intercept, interceptNavigation);
      this.tap(host.hooks.fetch.response, desktopDeviceMeta);
    }
  }
  return new BloxLaunchPlugin();
}
