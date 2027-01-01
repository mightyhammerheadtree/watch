// Browser adapters for the ported stream extractors in this folder.
//
// The extractors came from the x8rr/movies service (the Docker companion the
// hosted Breeze fronts), which ran them under Bun: global fetch, Buffer, and
// pinned IPv4. Here every fetch goes through the static network chain
// (direct -> Wisp -> Wisp-over-Pulsar -> Pulsar, src/lib/static-net.ts) and
// Buffer's base64 helpers become the small codecs below — no Node, no server.

import { staticFetch } from "../static-net";

/** fetch() for the extractors: routed through the static network chain. */
export function __fetch(url: string, init?: RequestInit): Promise<Response> {
  return staticFetch(String(url), init ?? {});
}

export function b64ToBytes(value: string): Uint8Array {
  const binary = atob(value.replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function b64urlToBytes(value: string): Uint8Array {
  return b64ToBytes(value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "="));
}

export function b64urlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
