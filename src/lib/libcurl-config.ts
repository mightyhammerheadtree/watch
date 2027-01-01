// Ownership of the one libcurl singleton.
//
// Breeze bundles a single libcurl.js module (assets/vendor/libcurl-transport.mjs,
// patched to also export its `libcurl` object and a Wisp websocket factory).
// Both the browser proxy transport (src/pages/browser/static-transport.ts) and
// the static API fetch chain (src/lib/static-net.ts) need it — but libcurl's
// transport and websocket URL are module globals, so two owners configuring
// different backends at once would corrupt each other's sessions. The first
// owner claims its backend for the life of the page (changing backend already
// requires a reload everywhere in Settings); later would-be owners with a
// different backend skip their libcurl attempt instead of reconfiguring under
// the first. Reloading the page is the way to switch.

let claimed: string | null = null;

/** The libcurl backend claimed for this page load, if any. */
export function claimedLibcurlBackend(): string | null {
  return claimed;
}

/** Claim `backend`; returns false when a different backend already claimed it. */
export function claimLibcurlBackend(backend: string): boolean {
  if (claimed && claimed !== backend) return false;
  claimed = backend;
  return true;
}

/** Test hook: forget the claim (a real page switch is a reload). */
export function resetLibcurlClaim(): void {
  claimed = null;
}

/**
 * Resolves once the patched libcurl module's WASM is ready. The bundled
 * LibcurlClient waits on `libcurl.onload` the same way; checking `ready`
 * first covers the module having finished loading between import and here.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function whenLibcurlReady(lib: any): Promise<void> {
  if (lib.ready) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("libcurl WASM load timed out")), 30_000);
    lib.onload = () => {
      clearTimeout(timer);
      resolve();
    };
  });
}

/** Close every live Wisp connection inside libcurl (backend switches). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function closeWispConnections(lib: any): void {
  try {
    for (const [key, connection] of Object.entries(lib.wisp.wisp_connections)) {
      try {
        (connection as { ws?: { close?: () => void } })?.ws?.close?.();
      } catch {
        // already closed
      }
      delete lib.wisp.wisp_connections[key];
    }
  } catch {
    // no wisp table yet: nothing to close
  }
}
