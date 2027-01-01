// The static build's network chain — no hosted Breeze backend involved.
//
// Every upstream request the static API handlers make (MangaDex, MangaPill,
// the music catalogue, TMDB, …) goes through staticFetch, which tries, in
// Settings > Proxy order:
//   direct        the browser's own fetch (fastest where CORS allows it)
//   wisp          Epoxy over a public Wisp websocket relay
//   wisp-pulsar   libcurl speaking Wisp, its websocket to the relay carried
//                 over a Pulsar WebRTC tunnel
//   pulsar        libcurl doing TLS over raw TCP through Pulsar
// Network failures fall through to the next route; an HTTP response (any
// status) is returned as-is, exactly as the old server routes passed upstream
// answers back. Ported from the previous app's net.js/net-routing.mjs (kept
// in "old source/"), adapted to Breeze's bundled libcurl and transports.

import { asset } from "./asset";
import { resolveWispServer, wispCandidates } from "./browser-url";
import { config } from "./globals";
import {
  claimLibcurlBackend,
  closeWispConnections,
  whenLibcurlReady,
} from "./libcurl-config";
import { PulsarTunnel, parsePulsarServer, pulsarDestination } from "./pulsar";
import type { NetworkBackend } from "./settings";
import { settingsStore } from "../stores/settings";
import { CarrierWebSocket } from "./wisp-carrier";

export type StaticBackend = "direct" | "wisp" | "wisp-pulsar" | "pulsar";

export interface StaticFetchInit extends RequestInit {
  /** Per-attempt timeout in milliseconds (default depends on the route). */
  timeoutMs?: number;
}

/** The route order for a Settings > Proxy > Network choice. */
export function backendChainForMode(mode: NetworkBackend): StaticBackend[] {
  switch (mode) {
    case "wisp":
      return ["direct", "wisp"];
    case "wisp-pulsar":
      return ["direct", "wisp-pulsar", "pulsar"];
    case "pulsar":
      return ["pulsar", "direct"];
    case "auto":
      return ["direct", "wisp", "wisp-pulsar", "pulsar"];
  }
}

function combineSignals(
  signal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timers: ReturnType<typeof setTimeout>[] = [];
  const listeners: [AbortSignal, () => void][] = [];
  const abort = (reason?: unknown) => {
    if (!controller.signal.aborted) controller.abort(reason);
  };
  if (signal) {
    if (signal.aborted) abort(signal.reason);
    else {
      const onAbort = () => abort(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      listeners.push([signal, onAbort]);
    }
  }
  if (timeoutMs > 0) {
    timers.push(setTimeout(() => abort(new Error("request timed out")), timeoutMs));
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      for (const timer of timers) clearTimeout(timer);
      for (const [source, onAbort] of listeners) source.removeEventListener("abort", onAbort);
    },
  };
}

function headersObject(headers: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  new Headers(headers).forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

// ---- Wisp probing -----------------------------------------------------------

type WebSocketConstructor = typeof WebSocket;

/** One websocket probe: resolves with the URL when it opens before timeout. */
export function probeWispServer(
  url: string,
  WebSocketImpl: WebSocketConstructor = WebSocket,
  timeoutMs = 3500,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (ok: boolean, error?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // already closed
      }
      if (ok) resolve(url);
      else reject(error instanceof Error ? error : new Error(`wisp probe failed for ${url}`));
    };
    let socket: InstanceType<WebSocketConstructor>;
    try {
      socket = new WebSocketImpl(url);
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const timer = setTimeout(() => finish(false, new Error(`wisp probe timed out for ${url}`)), timeoutMs);
    socket.addEventListener("open", () => finish(true), { once: true });
    socket.addEventListener("error", () => finish(false), { once: true });
    socket.addEventListener("close", () => finish(false), { once: true });
  });
}

let probedWisp: { at: number; url: string; key: string } | null = null;
let probingWisp: Promise<string | null> | null = null;

/**
 * The first Wisp server (in candidate order) that opens a websocket, raced so
 * a slow first candidate does not hold up a fast later one. The answer is
 * cached for a minute — networks change less often than requests happen.
 */
export function firstReachableWisp(
  candidates: readonly string[],
  WebSocketImpl?: WebSocketConstructor,
  timeoutMs = 3500,
): Promise<string | null> {
  const key = candidates.join("\n");
  const cacheKey = `${key}|${timeoutMs}`;
  if (probedWisp && probedWisp.key === cacheKey && Date.now() - probedWisp.at < 60_000) {
    return Promise.resolve(probedWisp.url);
  }
  probingWisp ??= Promise.any(
    candidates.map((url) => probeWispServer(url, WebSocketImpl, timeoutMs)),
  )
    .then((url) => {
      probedWisp = { at: Date.now(), key: cacheKey, url };
      return url;
    })
    .catch(() => null)
    .finally(() => {
      probingWisp = null;
    });
  return probingWisp;
}

function wispCandidateList(): string[] {
  const settings = settingsStore.get();
  return wispCandidates(location, settings.wispServer, config().wisp, config().wispPool);
}

/** The Wisp server to use without probing (first candidate). */
export function defaultWispServer(): string {
  return wispCandidateList()[0] ?? resolveWispServer(location);
}

// ---- Epoxy over Wisp ----------------------------------------------------------

type EpoxyClient = {
  init(): Promise<void>;
  request(
    remote: URL,
    method: string,
    body: unknown,
    headers: [string, string][],
    signal: AbortSignal,
  ): Promise<{ body: unknown; headers: [string, string][]; status: number; statusText: string }>;
};

let epoxyModulePromise: Promise<{ default: new (opts: { wisp: string }) => EpoxyClient }> | null = null;

function loadEpoxyModule() {
  epoxyModulePromise ??= import(/* @vite-ignore */ asset("assets/vendor/epoxy-transport.mjs"));
  return epoxyModulePromise;
}

async function epoxyFetch(
  url: string,
  init: StaticFetchInit,
  signal: AbortSignal,
  wispUrl: string,
): Promise<Response> {
  const mod = await loadEpoxyModule();
  const client = new mod.default({ wisp: wispUrl });
  await client.init();
  const headers = Object.entries(headersObject(init.headers)) as [string, string][];
  const result = await client.request(
    new URL(url),
    init.method || "GET",
    init.body ?? undefined,
    headers,
    signal,
  );
  const body =
    result.status === 204 || result.status === 205 || result.status === 304
      ? null
      : (result.body as BodyInit);
  return new Response(body, {
    status: result.status,
    statusText: result.statusText,
    headers: result.headers,
  });
}

// ---- libcurl over Pulsar ------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Libcurl = any;

let libcurlModulePromise: Promise<{ libcurl?: Libcurl; default?: unknown }> | null = null;

function loadLibcurlModule() {
  libcurlModulePromise ??= import(/* @vite-ignore */ asset("assets/vendor/libcurl-transport.mjs"));
  return libcurlModulePromise;
}

let tunnel: PulsarTunnel | null = null;
let tunnelKey = "";
let tunnelFailedAt = 0;

async function ensureTunnel(host: string, port: number, signal: AbortSignal): Promise<PulsarTunnel> {
  const key = `${host}:${port}`;
  if (tunnel && tunnelKey !== key) {
    tunnel.close();
    tunnel = null;
    libcurlBackend = null;
    libcurlSession = null;
  }
  if (tunnelFailedAt && Date.now() - tunnelFailedAt < 60_000 && !tunnel?.alive) {
    throw new Error("pulsar tunnel unavailable (cooling down after a failure)");
  }
  tunnel ??= new PulsarTunnel(host, port);
  tunnelKey = key;
  const current = tunnel;
  try {
    await new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
        return;
      }
      const onAbort = () => reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
      signal.addEventListener("abort", onAbort, { once: true });
      current.ensure().then(
        () => {
          signal.removeEventListener("abort", onAbort);
          resolve();
        },
        (error) => {
          signal.removeEventListener("abort", onAbort);
          reject(error);
        },
      );
    });
    return current;
  } catch (error) {
    tunnelFailedAt = Date.now();
    throw error;
  }
}

/**
 * The libcurl custom transport for Wisp-over-Pulsar. libcurl's socket layer
 * calls `new transport(url)` with `<wisp base><host>:<port>`; the carrier
 * websocket's own connection (to the Wisp relay itself) must ride Pulsar as
 * raw TCP, while every other destination goes through libcurl's Wisp stack
 * (whose WispConnection now uses the Pulsar carrier via CarrierWebSocket).
 * Shared with the browser proxy transport so both agree on the dispatch.
 */
export function makeWispPulsarTransport(
  lib: Libcurl,
  tunnel: PulsarTunnel,
  wispUrl: string,
): new (url: string) => unknown {
  let wispDest = "";
  try {
    const parsed = new URL(wispUrl);
    wispDest = `${parsed.hostname}:${parsed.port || (parsed.protocol === "ws:" ? 80 : 443)}`;
  } catch {
    wispDest = "";
  }
  return function WispPulsarTransport(url: string): unknown {
    const dest = pulsarDestination(url, wispUrl);
    if (wispDest && dest === wispDest) return tunnel.openSocket(dest);
    return new lib.wisp.WispWebSocket(url);
  } as unknown as new (url: string) => unknown;
}

/**
 * Configure the shared libcurl singleton for a Pulsar backend and return its
 * session. Claims the singleton (see libcurl-config.ts): returns null when
 * the browser proxy already claimed it for a different backend.
 */
export async function configureLibcurlForPulsar(
  backend: "wisp-pulsar" | "pulsar",
  wispUrl: string,
  signal: AbortSignal,
): Promise<{ lib: Libcurl; session: Libcurl; tunnel: PulsarTunnel; transport: unknown } | null> {
  if (!claimLibcurlBackend(backend)) return null;
  const settings = settingsStore.get();
  const { host, port } = parsePulsarServer(
    settings.pulsarServer,
    config().pulsar?.host,
    config().pulsar?.port,
  );
  const mod = await loadLibcurlModule();
  const lib = mod.libcurl as Libcurl;
  if (!lib?.wisp || typeof lib.wisp.setWebSocketFactory !== "function") {
    throw new Error(
      "the bundled libcurl module does not export the patched libcurl object " +
        "(assets/vendor/libcurl-transport.mjs needs the static-build patch)",
    );
  }
  await whenLibcurlReady(lib);
  const readyTunnel = await ensureTunnel(host, port, signal);
  if (libcurlBackend === backend && libcurlSession && libcurlTunnel === readyTunnel) {
    return { lib, session: libcurlSession, tunnel: readyTunnel, transport: lib.transport };
  }
  closeWispConnections(lib);
  let transport: unknown;
  if (backend === "wisp-pulsar") {
    lib.wisp.setWebSocketFactory(
      (relayUrl: string) => new CarrierWebSocket(lib, relayUrl),
    );
    transport = makeWispPulsarTransport(lib, readyTunnel, wispUrl);
    lib.set_websocket(wispUrl);
  } else {
    lib.wisp.setWebSocketFactory(null);
    transport = readyTunnel.makeLibcurlTransport();
    lib.set_websocket("wss://pulsar-tunnel.local/");
  }
  lib.transport = transport;
  libcurlSession = new lib.HTTPSession();
  libcurlBackend = backend;
  libcurlTunnel = readyTunnel;
  return { lib, session: libcurlSession, tunnel: readyTunnel, transport };
}

let libcurlBackend: string | null = null;
let libcurlSession: Libcurl = null;
let libcurlTunnel: PulsarTunnel | null = null;
let libcurlQueue: Promise<unknown> = Promise.resolve();

async function libcurlFetch(
  backend: "wisp-pulsar" | "pulsar",
  url: string,
  init: StaticFetchInit,
  signal: AbortSignal,
  wispUrl: string,
): Promise<Response> {
  // libcurl's transport/websocket are module globals with one active session
  // configuration, and a response body must be fully read before another
  // request reconfigures anything — serialize tunnel fetches (the previous
  // app's net.js did the same).
  let release: () => void = () => {};
  const turn = new Promise<void>((resolve) => {
    release = resolve;
  });
  const previous = libcurlQueue;
  libcurlQueue = previous.then(() => turn);
  try {
    await previous;
    const configured = await configureLibcurlForPulsar(backend, wispUrl, signal);
    if (!configured) {
      throw new Error(
        `the browser proxy already claimed libcurl for another backend; reload to switch`,
      );
    }
    const response = await configured.session.fetch(url, {
      method: init.method || "GET",
      headers: headersObject(init.headers),
      body: init.body ?? undefined,
      redirect: "follow",
      signal,
    });
    const buffer = await response.arrayBuffer();
    const headers = new Headers();
    try {
      response.headers?.forEach?.((value: string, key: string) => headers.append(key, value));
    } catch {
      // fall through to raw_headers below
    }
    if (![...headers.entries()].length && Array.isArray(response.raw_headers)) {
      for (const [key, value] of response.raw_headers as [string, string][]) {
        headers.append(key, value);
      }
    }
    const status = response.status || 200;
    return new Response([204, 205, 304].includes(status) ? null : buffer, {
      status,
      statusText: response.statusText || "",
      headers,
    });
  } finally {
    release();
  }
}

// ---- the chain ----------------------------------------------------------------

// Hosts whose direct fetch cannot work from a browser: no CORS headers (or a
// Referer gate), so the direct hop only ever logs a console CORS error and
// burns a timeout before the chain falls through. Seeded with the data APIs'
// upstreams; learned at runtime (below) for everything else. TMDB is absent
// on purpose — it sends Access-Control-Allow-Origin and direct is fastest.
const NO_DIRECT_HOSTS = [
  "mangadex.org",
  "mangapill.com",
  "readdetectiveconan.com",
  "tracks.monochrome.st",
  "rest.opensubtitles.org",
];
const directBlockedHosts = new Set<string>(NO_DIRECT_HOSTS);

function directBlockedFor(url: string): boolean {
  const host = hostOf(url).toLowerCase();
  for (const blocked of directBlockedHosts) {
    if (host === blocked || host.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

/** Test hook: is the direct hop currently skipped for this host? */
export function isDirectBlocked(url: string): boolean {
  return directBlockedFor(url);
}

const ATTEMPT_TIMEOUT_MS: Record<StaticBackend, number> = {
  direct: 12_000,
  wisp: 20_000,
  "wisp-pulsar": 30_000,
  pulsar: 30_000,
};

/**
 * Fetch `url` through the static network chain for the current
 * Settings > Proxy > Network choice. Throws only when every route fails.
 */
export async function staticFetch(url: string, init: StaticFetchInit = {}): Promise<Response> {
  const settings = settingsStore.get();
  const chain = backendChainForMode(settings.networkBackend);
  const candidates = wispCandidateList();
  let wispUrl: string | null = null;
  const attempts: { backend: StaticBackend; message: string }[] = [];
  let lastError: unknown = null;

  for (const backend of chain) {
    // A host that already failed direct (CORS/blocked) is not retried direct:
    // every retry is a console CORS error and a wasted timeout, multiplied
    // by however many pages a list check fetches.
    if (backend === "direct" && directBlockedFor(url)) continue;
    const { signal, cleanup } = combineSignals(
      init.signal ?? undefined,
      init.timeoutMs ?? ATTEMPT_TIMEOUT_MS[backend],
    );
    try {
      let response: Response;
      if (backend === "direct") {
        response = await fetch(url, { ...init, signal });
      } else if (backend === "wisp") {
        wispUrl ??=
          (await firstReachableWisp(candidates)) ?? candidates[0] ?? defaultWispServer();
        response = await epoxyFetch(url, init, signal, wispUrl);
      } else {
        wispUrl ??= candidates[0] ?? defaultWispServer();
        response = await libcurlFetch(backend, url, init, signal, wispUrl);
      }
      cleanup();
      return response;
    } catch (error) {
      cleanup();
      lastError = error;
      attempts.push({ backend, message: error instanceof Error ? error.message : String(error) });
      // A network-level direct failure (CORS, blocked, DNS) will fail the
      // same way next time; remember the host for this page load. Caller
      // aborts (AbortError with our signal aborted) don't count.
      if (
        backend === "direct" &&
        error instanceof TypeError &&
        !init.signal?.aborted
      ) {
        directBlockedHosts.add(hostOf(url).toLowerCase());
      }
      if (init.signal?.aborted) break;
    }
  }
  if (attempts.length > 1) {
    const detail = attempts.map(({ backend, message }) => `${backend}: ${message}`).join(" | ");
    throw new Error(`All static network routes failed for ${hostOf(url)} — ${detail}`, {
      cause: lastError,
    });
  }
  throw lastError instanceof Error ? lastError : new Error("all static network routes failed");
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** Test hook: forget cached clients/tunnels (claims are reset by the caller). */
export function resetStaticNetForTests(): void {
  epoxyModulePromise = null;
  libcurlModulePromise = null;
  probedWisp = null;
  probingWisp = null;
  if (tunnel) tunnel.close();
  tunnel = null;
  tunnelKey = "";
  tunnelFailedAt = 0;
  libcurlBackend = null;
  libcurlSession = null;
  libcurlTunnel = null;
  libcurlQueue = Promise.resolve();
  directBlockedHosts.clear();
  for (const host of NO_DIRECT_HOSTS) directBlockedHosts.add(host);
}
