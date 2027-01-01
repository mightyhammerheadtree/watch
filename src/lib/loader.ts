// A copy of the loader mirror (README, "Publishing"). Its page is served by the
// loader worker (scripts/loader/sw.js), which runs this build's own worker as a
// payload, finds newer builds by itself and says so. A one-file copy shows the
// app framed from a host that has the worker (scripts/loader/page.js); the page
// around that frame is the tab, so it is told what only a tab can do.
import { asset } from "./asset";
import { config } from "./globals";
import { isValidWispUrl } from "./settings";

/** The name page.js gives the frame of a one-file copy. */
export const LOADER_FRAME = "ld-frame";

/**
 * The loader worker's file name when it is what serves this page, else null.
 * A build of a loader profile also sits whole under b/ on the mirror, where
 * its own worker serves it instead.
 */
export function loaderWorker(): string | null {
  const name = config().loader;
  const script = navigator.serviceWorker?.controller?.scriptURL;
  if (!name || !script) return null;
  return new URL(script).pathname.endsWith(`/${name}`) ? name : null;
}

/** True inside the frame a one-file copy shows the app in. */
export function inLoaderFrame(): boolean {
  try {
    return window.name === LOADER_FRAME && window.parent !== window;
  } catch {
    return false;
  }
}

/** Sends the whole tab to `url`: a frame from another site cannot move it by itself. */
export function leaveLoaderFrame(url: string): void {
  window.parent.postMessage({ ld: "leave", url }, "*");
}

/**
 * Inside a one-file copy the tab shows the copy's title and icon, so this
 * build's own (the cloak, the glyph swapper's) are handed to it whenever they
 * change. Returns the stop.
 */
export function mirrorTitleToLoader(): () => void {
  let sent = "";
  const send = () => {
    const title = document.title;
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href ?? "";
    const key = `${title}\n${icon}`;
    if (key === sent) return;
    sent = key;
    window.parent.postMessage({ ld: "title", title, icon }, "*");
  };
  send();
  const observer = new MutationObserver(send);
  observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["href"] });
  return () => observer.disconnect();
}

// How long the proxy may wait on the prober. Past this the pool's own pairing is used.
const PROBE_WAIT_MS = 8000;
let probing: Promise<string[]> | null = null;

/**
 * The wisp servers that carry a request from this device, in the profile's
 * order. A loader copy's worker file, started as a SharedWorker, is a prober
 * (scripts/loader/shared.js) that asks each in turn, because a server that
 * works on one network is dropped on the next. Each answer is passed on to the
 * loader worker too, so the copy's own updates go through the same servers.
 *
 * Resolves as soon as one works, or with [] when none does, this is not a
 * loader copy, or the prober is not there in time.
 */
export function workingWisps(): Promise<string[]> {
  probing ??= new Promise((resolve) => {
    const file = loaderWorker();
    if (typeof SharedWorker !== "function" || !file) return resolve([]);
    let port: MessagePort;
    try {
      // The same name as the loader's page uses, so both reach the one prober.
      port = new SharedWorker(asset(file), { name: "ld" }).port;
    } catch {
      return resolve([]);
    }
    const timer = window.setTimeout(() => resolve([]), PROBE_WAIT_MS);
    port.onmessage = (event: MessageEvent) => {
      const data: unknown = event.data;
      if (!data || typeof data !== "object" || !("ld" in data) || data.ld !== "wisps" || !("ok" in data) || !Array.isArray(data.ok)) return;
      const ok = data.ok.filter((url): url is string => typeof url === "string");
      if (ok.length) navigator.serviceWorker?.controller?.postMessage({ ld: "wisps", ok });
      if (ok.length || ("done" in data && data.done)) {
        window.clearTimeout(timer);
        resolve(ok);
      }
    };
    port.postMessage({ ld: "probe" });
  });
  return probing;
}

/**
 * The wisp server to hand resolveWispServer as the configured one. The
 * address typed into Settings always wins there, so the prober is not waited
 * on then; otherwise, on a loader copy, the first server the prober found
 * working beats the pool's pairing, which is a guess.
 */
export async function configuredWisp(typed: string, configured: string): Promise<string> {
  if (isValidWispUrl(typed)) return configured;
  return (await workingWisps())[0] || configured;
}

const ASKED_KEY = "breeze.update-asked";

/**
 * On a loader copy: offers a reload when the worker has taken a newer build
 * (a reload is all it takes, the worker answers the next navigation with it),
 * once per tab, and tells the worker the wisp server typed into Settings, so it
 * can fetch an update through a server the user knows works when the built-in
 * ones do not. Returns the stop.
 */
export function startLoaderLink({
  wisp,
  onSettingsChange,
  ask = (message: string) => window.confirm(message),
}: {
  wisp: () => string;
  onSettingsChange: (listener: () => void) => () => void;
  ask?: (message: string) => boolean;
}): () => void {
  const sw = navigator.serviceWorker;
  if (!sw || !loaderWorker()) return () => {};
  const onMessage = (event: MessageEvent) => {
    const data: unknown = event.data;
    if (!data || typeof data !== "object" || !("ld" in data) || data.ld !== "update") return;
    try {
      if (sessionStorage.getItem(ASKED_KEY)) return;
      sessionStorage.setItem(ASKED_KEY, "1");
    } catch {
      // storage is off: asking again on the next update is the worst of it
    }
    if (ask("A new version of breeze is ready. Reload to use it?")) location.reload();
  };
  sw.addEventListener("message", onMessage);
  // The worker may have taken a newer build while this page was loading, when
  // it could not be told yet; it answers this with "update" then.
  sw.controller?.postMessage({ ld: "hello" });
  let told = "";
  const tell = () => {
    const url = wisp().trim();
    if (!isValidWispUrl(url) || url === told || !sw.controller) return;
    told = url;
    sw.controller.postMessage({ ld: "wisp", url });
  };
  tell();
  const stop = onSettingsChange(tell);
  return () => {
    sw.removeEventListener("message", onMessage);
    stop();
  };
}

export function resetForTests(): void {
  probing = null;
}
