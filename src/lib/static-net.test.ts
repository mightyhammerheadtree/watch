import { afterEach, describe, expect, it, vi } from "vitest";
import {
  backendChainForMode,
  firstReachableWisp,
  probeWispServer,
  resetStaticNetForTests,
} from "./static-net";
import { claimLibcurlBackend, claimedLibcurlBackend, resetLibcurlClaim } from "./libcurl-config";
import { parsePulsarServer, pulsarDestination } from "./pulsar";
import { wispCandidates } from "./browser-url";

afterEach(() => {
  resetStaticNetForTests();
  resetLibcurlClaim();
  vi.restoreAllMocks();
});

describe("backendChainForMode", () => {
  it("auto tries direct, wisp, wisp-pulsar, then pulsar", () => {
    expect(backendChainForMode("auto")).toEqual(["direct", "wisp", "wisp-pulsar", "pulsar"]);
  });
  it("wisp stops at wisp", () => {
    expect(backendChainForMode("wisp")).toEqual(["direct", "wisp"]);
  });
  it("wisp-pulsar skips plain wisp websockets", () => {
    expect(backendChainForMode("wisp-pulsar")).toEqual(["direct", "wisp-pulsar", "pulsar"]);
  });
  it("pulsar leads with the tunnel", () => {
    expect(backendChainForMode("pulsar")).toEqual(["pulsar", "direct"]);
  });
});

class FakeSocket extends EventTarget {
  static instances: FakeSocket[] = [];
  closed = false;
  constructor(
    readonly url: string,
    private readonly behaviour: "open" | "error",
  ) {
    super();
    FakeSocket.instances.push(this);
    queueMicrotask(() => this.dispatchEvent(new Event(behaviour === "open" ? "open" : "error")));
  }
  close(): void {
    this.closed = true;
  }
}

describe("wisp probing", () => {
  it("resolves with the url when the socket opens", async () => {
    const Ctor = class extends FakeSocket {
      constructor(url: string) {
        super(url, "open");
      }
    } as unknown as typeof WebSocket;
    await expect(probeWispServer("wss://relay.example/", Ctor, 1000)).resolves.toBe("wss://relay.example/");
  });

  it("rejects when the socket errors", async () => {
    const Ctor = class extends FakeSocket {
      constructor(url: string) {
        super(url, "error");
      }
    } as unknown as typeof WebSocket;
    await expect(probeWispServer("wss://down.example/", Ctor, 1000)).rejects.toThrow(/down\.example/);
  });

  it("firstReachableWisp returns the first candidate that opens", async () => {
    const Ctor = class extends FakeSocket {
      constructor(url: string) {
        super(url, url.includes("good") ? "open" : "error");
      }
    } as unknown as typeof WebSocket;
    const found = await firstReachableWisp(["wss://bad.example/", "wss://good.example/"], Ctor, 1000);
    expect(found).toBe("wss://good.example/");
  });

  it("firstReachableWisp returns null when every candidate fails", async () => {
    const Ctor = class extends FakeSocket {
      constructor(url: string) {
        super(url, "error");
      }
    } as unknown as typeof WebSocket;
    await expect(firstReachableWisp(["wss://a.example/", "wss://b.example/"], Ctor, 1000)).resolves.toBeNull();
  });
});

describe("libcurl claim", () => {
  it("first backend wins; a different one is refused until reset", () => {
    expect(claimLibcurlBackend("wisp-pulsar")).toBe(true);
    expect(claimLibcurlBackend("wisp-pulsar")).toBe(true);
    expect(claimLibcurlBackend("pulsar")).toBe(false);
    expect(claimedLibcurlBackend()).toBe("wisp-pulsar");
    resetLibcurlClaim();
    expect(claimLibcurlBackend("pulsar")).toBe(true);
  });
});

describe("parsePulsarServer", () => {
  it("defaults to the public server", () => {
    expect(parsePulsarServer("")).toEqual({ host: "216.250.119.217", port: 4393 });
  });
  it("parses host:port and bare hosts", () => {
    expect(parsePulsarServer("relay.example:8443")).toEqual({ host: "relay.example", port: 8443 });
    expect(parsePulsarServer("relay.example")).toEqual({ host: "relay.example", port: 4393 });
  });
  it("config defaults apply under an explicit value's host", () => {
    expect(parsePulsarServer("relay.example", "fallback.example", 1234)).toEqual({
      host: "relay.example",
      port: 1234,
    });
  });
});

describe("pulsarDestination", () => {
  it("strips the wisp base path, keeping host:port", () => {
    expect(pulsarDestination("wss://relay.example:8443/wind/target.example:443", "wss://relay.example:8443/wind/")).toBe(
      "target.example:443",
    );
  });
  it("a url without an embedded destination yields empty (no socket)", () => {
    expect(pulsarDestination("wss://target.example/", "wss://relay.example/wind/")).toBe("");
    expect(pulsarDestination("wss://tunnel.local/target.example:443", "")).toBe("target.example:443");
  });
});

describe("wispCandidates", () => {
  const loc = { hostname: "static.example", host: "static.example", protocol: "https:" } as Location;

  it("an override is the only candidate", () => {
    expect(wispCandidates(loc, "wss://mine.example/wisp")).toEqual(["wss://mine.example/wisp"]);
  });
  it("configured server beats the pool, duplicates collapse", () => {
    const out = wispCandidates(loc, "", "wss://cfg.example/", ["wss://cfg.example/", "wss://pool.example/wind/"]);
    expect(out[0]).toBe("wss://cfg.example/");
    expect(out.filter((url) => url === "wss://cfg.example/")).toHaveLength(1);
    expect(out).toContain("wss://pool.example/wind/");
  });
  it("never probes same-origin /wind/ (a static host has no relay there)", () => {
    const out = wispCandidates(loc, "", "", []);
    expect(out).not.toContain("wss://static.example/wind/");
    expect(out[0]).toBe("wss://anura.pro/");
    expect(out.length).toBeGreaterThan(2);
  });
});
