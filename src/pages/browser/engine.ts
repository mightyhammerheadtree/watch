// The proxy engine behind the browser (ported from assets/js/b.browser.js):
// the service worker, the wisp transport, the Scramjet controller, Sapphire
// with the bundled extensions, and the frame plugins every proxied page gets.
// Everything here is imperative and lazy: nothing starts until a page needs it.
import { handlePanicKey } from "../../app/useDocumentBehaviours";
import { asset } from "../../lib/asset";
import { fillHistoryUrl, resolveWispServer, wispForTransport } from "../../lib/browser-url";
import { ensureBundled } from "../../lib/extensions";
import { isAdUrl } from "../../lib/adblock";
import { config } from "../../lib/globals";
import { configuredWisp } from "../../lib/loader";
import type { Transport } from "../../lib/settings";
import { createStore } from "../../stores/createStore";
import { settingsStore } from "../../stores/settings";
import {
  activate,
  browserStore,
  closeTab,
  frameOf,
  getTab,
  go,
  openInBrowser,
  registerFrame,
  stopLoading,
  updateTab,
  type FrameEntry,
  type Tab,
} from "./store";
import { ensureLegacyEngine } from "./legacy";
import { createRewriteEngine } from "./rewrite";
import { createProxyTransport, resolveProxyBackend } from "./static-transport";
import { createBloxLaunchPlugin } from "./blox";
import { parseGamesStart } from "./blox-launch";

// How long a tab waits on extensions (first run unpacks uBlock) before it
// loads without them. The setup keeps going for later tabs.
const EXTENSIONS_WAIT = 15000;

// The vendor modules are untyped, so their objects are `any` here.
export type Frame = {
  go(url: string): void;
  back(): void;
  forward(): void;
  reload(): void;
  element?: HTMLIFrameElement | null;
};

export type ExtensionInfo = {
  id: string;
  name?: string;
  title?: string;
  enabled: boolean;
  hasPopup: boolean;
  iconUrl?: string;
  badgeText?: string;
  badgeColor?: string;
  badgeTextColor?: string;
};

export type Sapphire = {
  init(): Promise<void>;
  onChange(listener: () => void): void;
  getInstalledExtensions(tabId: number | null): ExtensionInfo[];
  installExtension(buffer: ArrayBuffer, filename: string): Promise<string>;
  createPlugin(tabId: number): unknown;
  clickAction(extId: string, tabId: number | null): void;
  mountExtensionPopup(frame: HTMLIFrameElement, extId: string, tabId: number | null): Promise<boolean>;
  unmountExtensionPopup(frame: HTMLIFrameElement): void;
};

export type Engine = {
  controller: any;
  readonly sapphire: Sapphire | null;
  createFrame(iframe: HTMLIFrameElement, tabId: string): Frame;
  proxyFrame(iframe: HTMLIFrameElement, url: string): Frame;
};

// ---- extension state the toolbar renders ----------------------------------

export type ExtensionsState = { sapphire: Sapphire | null; version: number; popupFor: string | null };
export const extensionsStore = createStore<ExtensionsState>({ sapphire: null, version: 0, popupFor: null });
export const useExtensions = <U,>(select: (state: ExtensionsState) => U): U => extensionsStore.use(select);

// Sapphire speaks chrome.tabs, whose tab ids are integers.
const tabNumber = (id: string | null | undefined): number | null => (id == null ? null : Number(id));
const activeTabNumber = () => tabNumber(browserStore.get().activeId);

export function installedExtensions(sapphire: Sapphire | null, activeId: string | null): ExtensionInfo[] {
  return sapphire ? sapphire.getInstalledExtensions(tabNumber(activeId)).filter((ext) => ext.enabled) : [];
}

export function openExtensionPopup(ext: ExtensionInfo): void {
  const { sapphire } = extensionsStore.get();
  if (!sapphire) return;
  // No popup page means the extension wants a plain click on its button.
  if (!ext.hasPopup) {
    sapphire.clickAction(ext.id, activeTabNumber());
    return;
  }
  extensionsStore.set((s) => ({ ...s, popupFor: ext.id }));
}

export function closeExtensionPopup(): void {
  extensionsStore.set((s) => (s.popupFor === null ? s : { ...s, popupFor: null }));
}

// ---- scramjet -------------------------------------------------------------

// Per-build runtime paths. scripts/build.mjs rolls fresh nonce dir/file names
// every production build and bakes them here through vite `define`
// (__BREEZE_RUNTIME__), so the shipped proxy has no stable vendor path a
// network filter can match. When the define is absent — `npm run dev` and the
// vitest suite — this falls back to today's literals, so source and tests never
// see a nonce. All values are bare-relative; scramjetPaths resolves them
// against the service-worker scope, which keeps them correct at the server
// root, in the blob launcher and at a deep CDN folder alike.
declare const __BREEZE_RUNTIME__:
  | { proxyPrefix: string; scramjetPath: string; wasmPath: string; injectPath: string; swFile: string }
  | undefined;

const DEV_RUNTIME = {
  proxyPrefix: "~/sj/",
  scramjetPath: "scramjet/scramjet.js",
  wasmPath: "scramjet/scramjet.wasm",
  injectPath: "controller/controller.inject.js",
  swFile: "sw.js",
};

const runtime = typeof __BREEZE_RUNTIME__ !== "undefined" ? __BREEZE_RUNTIME__ : DEV_RUNTIME;

export function scramjetPaths(scope: string) {
  const path = (relative: string) => new URL(relative, scope).pathname;
  return {
    prefix: path(runtime.proxyPrefix),
    scramjetPath: path(runtime.scramjetPath),
    injectPath: path(runtime.injectPath),
    wasmPath: path(runtime.wasmPath),
  };
}

let plugins: any = null;
let controller: any = null;
let controllerPromise: Promise<any> | null = null;
let sapphireRef: Sapphire | null = null;
let sapphirePromise: Promise<Sapphire | null> | null = null;

// The transport client (Epoxy/libcurl over Wisp, or libcurl over Pulsar) is
// built by static-transport.ts from the Settings > Proxy > Network choice;
// see resolveProxyBackend there for how "auto" probes Wisp relays and falls
// back to Pulsar.

async function ensureController(): Promise<any> {
  if (controller) return controller;
  if (controllerPromise) return controllerPromise;

  controllerPromise = (async () => {
    if (!navigator.serviceWorker) {
      throw new Error("this browser has no service worker support");
    }
    if (!window.$scramjetController || !window.$scramjet) {
      throw new Error("scramjet failed to load — run ./scramjet.sh");
    }

    await navigator.serviceWorker.register(asset(runtime.swFile), { scope: "./" });
    // `.ready` never resolves if the worker fails to install (e.g. an
    // importScripts 404): race it so the caller can fall back to the
    // SW-free rewriting engine instead of hanging a tab forever.
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) =>
        window.setTimeout(() => reject(new Error("service worker did not become ready")), 30_000),
      ),
    ]);
    const serviceworker = navigator.serviceWorker.controller ?? registration.active;

    plugins = await import(/* @vite-ignore */ asset("assets/vendor/scramjet-utils.mjs"));

    // The Transport/Network settings are read once, here: the controller
    // keeps the transport it was built with for the life of the page.
    await config().ready;
    const { transport: choice, wispServer, networkBackend } = settingsStore.get();
    const configured = await configuredWisp(wispServer, config().wisp);
    const backend = await resolveProxyBackend({
      mode: networkBackend,
      wispServer,
      configured,
      pool: [...(config().wispPool ?? []), ...(config().pool ?? []).map((entry) => entry.wisp)],
    });
    const transport = await createProxyTransport(backend, choice);

    const instance = new window.$scramjetController.Controller({
      serviceworker,
      transport,
      scramjetConfig: window.$scramjet.defaultConfig,
      config: scramjetPaths(registration.scope),
    });
    await Promise.race([
      instance.wait(),
      new Promise<never>((_, reject) =>
        window.setTimeout(() => reject(new Error("scramjet controller did not boot")), 30_000),
      ),
    ]);
    controller = instance;
    return instance;
  })();

  try {
    return await controllerPromise;
  } catch (error) {
    controllerPromise = null;
    throw error;
  }
}

// ---- extensions -----------------------------------------------------------

// Sapphire runs Chrome extensions (uBlock Origin Lite) inside proxied tabs.
// It starts once the proxy is up; if it cannot, tabs load without it.
function tabInfo(tab: Tab) {
  const { tabs, activeId } = browserStore.get();
  return {
    id: Number(tab.id),
    windowId: 1,
    url: tab.url,
    title: tab.title,
    active: tab.id === activeId,
    index: tabs.indexOf(tab),
    favIconUrl: tab.favicon,
    status: "complete",
  };
}

// Walks up from a proxied window (it may be a sub-frame) to the tab's iframe.
function tabIdForWindow(win: Window | null): number | null {
  let current = win;
  for (let hops = 0; current && hops < 8; hops++) {
    const owner = browserStore.get().tabs.find((tab) => {
      try {
        return frameOf(tab.id)?.iframe.contentWindow === current;
      } catch {
        return false;
      }
    });
    if (owner) return Number(owner.id);
    let parent: Window | null;
    try {
      parent = current.parent;
    } catch {
      return null;
    }
    if (!parent || parent === current) return null;
    current = parent;
  }
  return null;
}

const tabKey = (id: number | string | null | undefined) => (id == null ? null : String(id));

function sapphireHost() {
  return {
    getTabId: tabIdForWindow,
    getTab: (id: number) => {
      const tab = getTab(tabKey(id));
      return tab ? tabInfo(tab) : null;
    },
    getAllTabs: () => browserStore.get().tabs.map(tabInfo),
    getActiveTabId: activeTabNumber,
    getTabWindow: (id: number) => frameOf(tabKey(id))?.iframe.contentWindow ?? null,
    navigateTab: (id: number | null, url: string) => {
      const tab = getTab(tabKey(id));
      if (tab) go(tab.id, url);
      else openInBrowser(url);
    },
    createTab: (url: string) => Number(openInBrowser(url).id),
    closeTab: (id: number) => closeTab(String(id)),
    reloadTab: (id: number) => frameOf(tabKey(id))?.frame.reload(),
    activateTab: (id: number) => activate(String(id)),
    goBack: (id: number) => frameOf(tabKey(id))?.frame.back(),
    goForward: (id: number) => frameOf(tabKey(id))?.frame.forward(),
    openPopup: (extId: string) => {
      const ext = sapphireRef?.getInstalledExtensions(activeTabNumber()).find((entry) => entry.id === extId);
      if (!ext) return false;
      openExtensionPopup(ext);
      return true;
    },
    closePopup: () => closeExtensionPopup(),
  };
}

function ensureSapphire(instance: any): Promise<Sapphire | null> {
  if (!sapphirePromise) {
    sapphirePromise = (async () => {
      try {
        const { Sapphire } = await import(/* @vite-ignore */ asset("assets/vendor/sapphire.mjs"));
        const sapphire: Sapphire = new Sapphire({ host: sapphireHost(), controller: instance });
        await sapphire.init();
        const log = (globalThis as { log?: unknown }).log;
        await ensureBundled(sapphire, { log: typeof log === "function" ? (log as never) : undefined });
        sapphireRef = sapphire;
        sapphire.onChange(() => extensionsStore.set((s) => ({ ...s, version: s.version + 1 })));
        extensionsStore.set((s) => ({ ...s, sapphire, version: s.version + 1 }));
        return sapphire;
      } catch (error) {
        console.warn("[breeze] extensions unavailable:", error);
        return null;
      }
    })();
  }
  const giveUp = new Promise<null>((resolveWait) => setTimeout(() => resolveWait(null), EXTENSIONS_WAIT));
  return Promise.race([sapphirePromise, giveUp]);
}

// ---- frame plugins --------------------------------------------------------

// Works around a Scramjet bug where history calls without a url navigate to
// "/undefined" (see fillHistoryUrl). Patched per document, before page
// scripts run, on top of Scramjet's own history proxy.
function createHistoryUrlFix() {
  class HistoryUrlFix extends plugins.ManagedPlugin {
    constructor() {
      super("breeze-history-url-fix", []);
    }

    install(frame: any) {
      super.install(frame);
      this.tap(frame.hooks.init.post, ({ window: win }: { window: any }) => {
        const proto = win.History.prototype;
        for (const method of ["pushState", "replaceState"]) {
          const original = proto[method];
          proto[method] = function (this: unknown, ...args: unknown[]) {
            return original.apply(this, fillHistoryUrl(args, win.location.href));
          };
        }
      });
    }
  }
  return new HistoryUrlFix();
}

// Key presses inside a proxied frame never reach this document, so the panic
// key would be dead while you are actually using a site. Relay them.
function createKeyRelay() {
  class KeyRelay extends plugins.ManagedPlugin {
    constructor() {
      super("breeze-key-relay", []);
    }

    install(frame: any) {
      super.install(frame);
      this.tap(frame.hooks.init.post, ({ window: win }: { window: Window }) => {
        win.addEventListener("keydown", (event) => handlePanicKey(event), true);
      });
    }
  }
  return new KeyRelay();
}

// Served in place of a document that escaped the frame. A new tab or popup
// (one history entry) closes itself; a tab that was navigated away goes back.
const ESCAPED_PAGE =
  '<!doctype html><meta charset="utf-8"><title>Opened in breeze</title><script>history.length>1?history.back():window.close()</script><body style="font:15px system-ui;padding:2em">Opened in a breeze tab. You can close this one.';

type EscapeContext = {
  parsed: { destination: string; url: URL };
  request: { initialHeaders: { constructor: { fromRawHeaders(raw: [string, string][]): unknown } } };
};

function createEscapeCatcher() {
  class EscapeCatcher extends plugins.ManagedPlugin {
    constructor() {
      super("breeze-escape-catcher", []);
    }

    install(frame: any) {
      super.install(frame);
      this.tap(
        frame.hooks.fetch.intercept,
        (context: EscapeContext, result: { response?: unknown }) => {
          if (context.parsed.destination !== "document" || parseGamesStart(context.parsed.url.href)) return;
          // A popup ad (ad network document): serve the self-closing page in
          // the stray window instead of opening it as a breeze tab.
          if (settingsStore.get().blockAds && isAdUrl(context.parsed.url.href)) {
            result.response = {
              body: ESCAPED_PAGE,
              headers: context.request.initialHeaders.constructor.fromRawHeaders([
                ["content-type", "text/html; charset=utf-8"],
                ["cache-control", "no-store"],
              ]),
              status: 200,
              statusText: "OK",
            };
            return;
          }
          openInBrowser(context.parsed.url.href);
          result.response = {
            body: ESCAPED_PAGE,
            headers: context.request.initialHeaders.constructor.fromRawHeaders([
              ["content-type", "text/html; charset=utf-8"],
              ["cache-control", "no-store"],
            ]),
            status: 200,
            statusText: "OK",
          };
        },
        { after: ["scramjet-http-cache"] },
      );
    }
  }
  return new EscapeCatcher();
}

// Blocks ad/tracker requests inside proxied pages at the fetch layer, so
// ad banners, tag managers and beacon calls never reach the page — on top of
// Sapphire's uBlock, which arrives late (or not at all) on a first tab.
// Documents get a blank page (popup ads open to nothing); everything else
// gets an empty 204. Installed per frame when Settings > Proxy > Block ads
// is on, read at frame creation like catchPopups.
function createAdBlocker() {
  class AdBlocker extends plugins.ManagedPlugin {
    constructor() {
      super("breeze-ad-blocker", []);
    }

    install(frame: any) {
      super.install(frame);
      this.tap(
        frame.hooks.fetch.intercept,
        (context: EscapeContext, result: { response?: unknown }) => {
          if (!context.parsed?.url?.href || !isAdUrl(context.parsed.url.href)) return;
          let fromRawHeaders: EscapeContext["request"]["initialHeaders"]["constructor"]["fromRawHeaders"];
          try {
            fromRawHeaders = context.request.initialHeaders.constructor.fromRawHeaders;
          } catch {
            return;
          }
          if (context.parsed.destination === "document") {
            result.response = {
              body: '<!doctype html><meta charset="utf-8"><title></title>',
              headers: fromRawHeaders([
                ["content-type", "text/html; charset=utf-8"],
                ["cache-control", "no-store"],
              ]),
              status: 200,
              statusText: "OK",
            };
          } else {
            result.response = {
              body: "",
              headers: fromRawHeaders([]),
              status: 204,
              statusText: "No Content",
            };
          }
        },
      );
    }
  }
  return new AdBlocker();
}

function createFrame(iframe: HTMLIFrameElement, tabId: string): Frame {
  // UrlWatcher catches pushState/replaceState and hash changes, which a
  // load listener alone would miss on any single-page app.
  const watcher = new plugins.UrlWatcherPlugin((next: string) => {
    stopLoading(tabId);
    updateTab(tabId, { url: next });
  });
  // Off by default (Settings > Proxy > Catch pop-ups): a proxied page that
  // opens a window (window.open, target=_blank, a form) gets a real browser tab.
  // On, that tab's document request lands here, opens as a breeze tab instead
  // and the stray one closes. Scramjet-utils' CatchEscapedLinksPlugin answers
  // with a redirect to about:blank, which Chrome refuses (ERR_UNSAFE_REDIRECT).
  const catchPopups = settingsStore.get().catchPopups;
  const blockAds = settingsStore.get().blockAds;

  const frame: Frame = controller.createFrame(iframe, {
    plugins: [
      createHistoryUrlFix(),
      createKeyRelay(),
      watcher,
      ...(blockAds ? [createAdBlocker()] : []),
      ...(catchPopups ? [createEscapeCatcher()] : []),
      // Play on roblox.com opens the game in /blox/ instead of the desktop app.
      // The static build has no /blox/ host page or engine to open (those need
      // the upstream server), so the plugin — and its redirect — stays off.
      ...(config().static
        ? []
        : [createBloxLaunchPlugin(plugins.ManagedPlugin, () => controller.cookieJar.dump())]),
      ...(sapphireRef ? [sapphireRef.createPlugin(Number(tabId))] : []),
    ],
  });
  const entry: FrameEntry = { frame, iframe };
  registerFrame(tabId, entry);
  return frame;
}

// Loads `url` in an existing iframe through Scramjet, for callers outside the
// tab strip (the game player). Needs a fresh iframe per call, as tabs do.
// The key relay is new here (legacy proxyFrame had none), so the panic key
// also works from inside a proxied game.
function proxyFrame(iframe: HTMLIFrameElement, url: string): Frame {
  const pluginsForFrame = [
    createHistoryUrlFix(),
    createKeyRelay(),
    ...(settingsStore.get().blockAds ? [createAdBlocker()] : []),
  ];
  const frame: Frame = controller.createFrame(iframe, { plugins: pluginsForFrame });
  frame.go(url);
  return frame;
}

const engine: Engine = {
  get controller() {
    return controller;
  },
  get sapphire() {
    return sapphireRef;
  },
  createFrame,
  proxyFrame,
};

// Starts (once) and returns the engine. Browser tabs also wait, up to
// EXTENSIONS_WAIT, for Sapphire so uBlock is installed before the first page
// is requested; the game player passes { extensions: false } and gets the
// bare proxy, as it always has.
//
// The "Scramjet 1.1.0" setting swaps in the 1.x engine (legacy.ts). The choice
// is read once, on first use, and kept for the life of the page: the two
// engines own different service workers and cannot hand a tab between them.
// A tab marked `modern` (roblox.com from the island) asks for 2.x regardless;
// the two workers have separate scopes (/ and assets/legacy/), so both run.
//
// When no service worker can be registered at all (Firefox private windows,
// an http:// origin, a host path the worker script can't be reached from),
// the SW-free rewrite engine takes over (rewrite.ts). In static mode that
// includes the normal failure: Scramjet's controller boot now throws instead
// of hanging (see ensureController), and ensureEngine falls back here.
let useLegacy: boolean | null = null;
let rewriteEngine: Engine | null = null;

export type EngineKind = "scramjet" | "legacy" | "rewrite";
let activeEngineKind: EngineKind | null = null;

/** Which engine is proxying right now (null until the browser first opens). */
export function engineKind(): EngineKind | null {
  return activeEngineKind;
}

export async function ensureEngine({ extensions = true, modern = false }: { extensions?: boolean; modern?: boolean } = {}): Promise<Engine> {
  useLegacy ??= settingsStore.get().legacyProxy;
  if (useLegacy && !modern) {
    try {
      const legacy = await ensureLegacyEngine();
      activeEngineKind = "legacy";
      return legacy;
    } catch (error) {
      console.warn("[breeze] legacy proxy engine unavailable, falling back to the rewriting engine", error);
      rewriteEngine ??= createRewriteEngine();
      activeEngineKind = "rewrite";
      return rewriteEngine;
    }
  }
  let instance: Awaited<ReturnType<typeof ensureController>>;
  try {
    instance = await ensureController();
  } catch (error) {
    console.warn("[breeze] service worker unavailable, falling back to the rewriting engine", error);
    rewriteEngine ??= createRewriteEngine();
    activeEngineKind = "rewrite";
    return rewriteEngine;
  }
  if (extensions) await ensureSapphire(instance);
  activeEngineKind = "scramjet";
  return engine;
}
