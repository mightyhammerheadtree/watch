// The Scramjet transport for the static build: Wisp, Wisp over Pulsar, or
// Pulsar direct, chosen from Settings > Proxy > Network (see
// src/lib/static-net.ts for the fetch chain the data APIs use; both share the
// libcurl configuration helpers there so they cannot disagree).
//
// The Scramjet controller is built once with one transport client and keeps it
// for the life of the page (breeze's existing rule for Epoxy vs libcurl), so
// "auto" probes here, once: the first public Wisp relay that opens a websocket
// wins (through the visitor's chosen Epoxy/libcurl Wisp transport, unchanged
// from upstream); if none answers, libcurl-over-Pulsar direct is used. The
// explicit modes skip the probe. Changing the setting reloads the page to
// apply, like the Wisp server and Transport settings already do.

import { asset } from "../../lib/asset";
import { wispForTransport } from "../../lib/browser-url";
import { claimLibcurlBackend } from "../../lib/libcurl-config";
import type { Transport } from "../../lib/settings";
import { configureLibcurlForPulsar, firstReachableWisp } from "../../lib/static-net";

export type ProxyBackendKind = "wisp" | "wisp-pulsar" | "pulsar";

export interface ResolvedBackend {
  kind: ProxyBackendKind;
  /** The Wisp relay URL (for "pulsar" the synthetic tunnel-local base). */
  wisp: string;
}

type TransportClient = {
  init(): Promise<void>;
  meta(): Promise<unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  request(...args: any[]): Promise<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  connect(...args: any[]): any;
};

function wispCandidatesForEngine(override: string, configured: string, pool?: string[]): string[] {
  if (override) return [override];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const url of [configured, ...(pool ?? [])]) {
    if (!url || seen.has(url)) continue;
    // Never probe a same-origin /wind/ relay on a static host: there is no
    // server there, and the failed handshake is pure console noise (it is
    // how resolveWispServer's old fallback used to leak in here).
    try {
      const parsed = new URL(url);
      if (parsed.host === location.host && parsed.pathname.endsWith("/wind/")) continue;
    } catch {
      continue;
    }
    seen.add(url);
    out.push(url);
  }
  return out;
}

/**
 * Pick the proxy backend for this page load. `configuredWisp` is the
 * loader-aware configured server (settings override already applied by the
 * caller); the probe list is that server plus the static public pool.
 */
export async function resolveProxyBackend({
  mode,
  wispServer,
  configured,
  pool,
}: {
  mode: string;
  wispServer: string;
  configured: string;
  pool?: string[];
}): Promise<ResolvedBackend> {
  const candidates = wispCandidatesForEngine(wispServer, configured, pool);
  const firstCandidate = candidates[0] ?? configured;
  if (mode === "pulsar") {
    return { kind: "pulsar", wisp: "wss://pulsar-tunnel.local/" };
  }
  if (mode === "wisp-pulsar") {
    return { kind: "wisp-pulsar", wisp: firstCandidate };
  }
  if (mode === "wisp") {
    return { kind: "wisp", wisp: firstCandidate };
  }
  // auto: a reachable Wisp relay is the fast path; Pulsar is the fallback
  // when WebSockets to every relay are blocked or down.
  const reachable = candidates.length
    ? await firstReachableWisp(candidates)
    : null;
  if (reachable) return { kind: "wisp", wisp: reachable };
  return { kind: "pulsar", wisp: "wss://pulsar-tunnel.local/" };
}

// The vendored module behind each Wisp Transport setting (upstream's mapping).
const WISP_TRANSPORT_MODULES: Record<Transport, string> = {
  epoxy: "assets/vendor/epoxy-transport.mjs",
  libcurl: "assets/vendor/libcurl-transport.mjs",
};

/**
 * A Scramjet transport client backed by the patched libcurl module over
 * Pulsar. Delegates request()/connect() to a real LibcurlClient built on the
 * configured singleton, so proxied HTTP, websockets and UDP all ride the
 * tunnel exactly as a Wisp libcurl client would ride its relay.
 */
export class PulsarTransportClient {
  private inner: TransportClient | null = null;

  constructor(
    private readonly backend: "wisp-pulsar" | "pulsar",
    private readonly wispUrl: string,
  ) {}

  async init(): Promise<void> {
    // configureLibcurlForPulsar (static-net) is the one place that claims the
    // libcurl singleton, connects the Pulsar tunnel and sets its transport /
    // websocket factory / websocket URL. The LibcurlClient below then adopts
    // that same configuration for Scramjet: its init re-sets transport and
    // websocket URL from its options, so it is handed the very transport
    // function configure created, not a bare wisp url. One tunnel, one
    // configuration, shared with the static fetch chain.
    const configured = await configureLibcurlForPulsar(
      this.backend,
      this.wispUrl,
      new AbortController().signal,
    );
    if (!configured) {
      throw new Error(
        "libcurl was already claimed for another backend this page load; reload the page to switch",
      );
    }
    const mod = await import(/* @vite-ignore */ asset("assets/vendor/libcurl-transport.mjs"));
    const Client = mod.default as new (opts: {
      wisp: string;
      transport?: unknown;
    }) => TransportClient;
    this.inner = new Client({ wisp: this.wispUrl, transport: configured.transport });
    await this.inner.init();
  }

  async meta(): Promise<unknown> {
    return this.inner?.meta();
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async request(...args: any[]): Promise<any> {
    if (!this.inner) throw new Error("pulsar transport is not initialised");
    return this.inner.request(...args);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  connect(...args: any[]): any {
    if (!this.inner) throw new Error("pulsar transport is not initialised");
    return this.inner.connect(...args);
  }
}

/** Build the transport client for a resolved backend (engine.ts's seam). */
export async function createProxyTransport(
  backend: ResolvedBackend,
  transportChoice: Transport,
): Promise<TransportClient> {
  if (backend.kind === "wisp") {
    const { default: TransportClient } = await import(
      /* @vite-ignore */ asset(WISP_TRANSPORT_MODULES[transportChoice])
    );
    const client = new TransportClient({
      wisp: wispForTransport(backend.wisp, transportChoice),
    }) as TransportClient;
    if (transportChoice === "libcurl") claimLibcurlBackend("libcurl-wisp");
    await client.init();
    return client;
  }
  const client = new PulsarTransportClient(backend.kind, backend.wisp);
  await client.init();
  return client;
}
