// The Scramjet 1.1.0 engine, picked by the "Scramjet 1.1.0" switch under
// Settings > Proxy. It has the same shape as the 2.x engine in engine.ts so
// tabs and the game player use either without knowing which one runs.
//
// The startup itself (the scoped service worker, bare-mux + the transport from
// the Transport setting, the 1.x controller) lives in assets/legacy/boot.mjs,
// outside the app bundle: the production build scrubs vendor names out of the
// bundle, and boot.mjs has to call the 1.x globals by name. 1.x has no plugin
// system, so this engine runs without extensions; tab urls follow its
// urlchange event, and the panic key is relayed from each page the frame loads.
import { handlePanicKey } from "../../app/useDocumentBehaviours";
import { asset } from "../../lib/asset";
import { wispCandidates, wispForTransport } from "../../lib/browser-url";
import { config } from "../../lib/globals";
import { configuredWisp, loaderWorker } from "../../lib/loader";
import { settingsStore } from "../../stores/settings";
import type { Engine, Frame } from "./engine";
import { registerFrame, stopLoading, updateTab, type FrameEntry } from "./store";

// The vendor module is untyped, so its objects are `any` here.
type LegacyFrame = Frame & EventTarget & { frame: HTMLIFrameElement };

// Proxied pages are same-origin (they are served by the legacy worker), so the
// key listener can be attached directly. Every load is a new window.
function relayKeys(iframe: HTMLIFrameElement): void {
  iframe.addEventListener("load", () => {
    try {
      iframe.contentWindow?.addEventListener("keydown", (event) => handlePanicKey(event), true);
    } catch {
      // a page that escaped the proxy is cross-origin: nothing to relay
    }
  });
}

function wrap(controller: any, iframe: HTMLIFrameElement): LegacyFrame {
  const frame: LegacyFrame = controller.createFrame(iframe);
  relayKeys(iframe);
  return frame;
}

function legacyEngine(controller: any): Engine {
  return {
    controller,
    sapphire: null,
    createFrame(iframe, tabId) {
      const frame = wrap(controller, iframe);
      frame.addEventListener("urlchange", (event) => {
        const url = (event as Event & { url?: string }).url;
        stopLoading(tabId);
        if (url) updateTab(tabId, { url });
      });
      const entry: FrameEntry = { frame, iframe };
      registerFrame(tabId, entry);
      return frame;
    },
    proxyFrame(iframe, url) {
      const frame = wrap(controller, iframe);
      frame.go(url);
      return frame;
    },
  };
}

let enginePromise: Promise<Engine> | null = null;

export function ensureLegacyEngine(): Promise<Engine> {
  enginePromise ??= (async () => {
    await config().ready;
    const { transport, wispServer } = settingsStore.get();
    // First static candidate (override → configured → public pool), never a
    // same-origin /wind/ guess: the static build has no relay there.
    const candidates = wispCandidates(
      location,
      wispServer,
      await configuredWisp(wispServer, config().wisp),
      [...(config().wispPool ?? []), ...(config().pool ?? []).map((entry) => entry.wisp)],
    );
    const wisp = wispForTransport(candidates[0] ?? "", transport);
    const { start } = await import(/* @vite-ignore */ asset("assets/legacy/boot.mjs"));
    // On a loader copy the loader's worker carries the 1.x worker (boot.mjs).
    return legacyEngine(await start({ wisp, transport, embedded: loaderWorker() !== null }));
  })();
  enginePromise.catch(() => {
    enginePromise = null;
  });
  return enginePromise;
}
