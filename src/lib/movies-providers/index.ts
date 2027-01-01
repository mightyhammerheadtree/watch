// In-browser stream scraping for the static build.
//
// Ported from x8rr/movies (the Docker service the hosted Breeze called):
// the fetch-only extractors, run in parallel through the static network
// chain, verified with the same liveness checks, first-alive grace window
// and per-provider timeouts. Extractors that need a Node VM / happy-dom
// sandbox (CineSrc, VidFast, Hexa, VidLink, XPass, VidRock) are skipped —
// they cannot run in a page; the remaining providers cover the catalogue.
//
// IP pinning note: the server pinned scrapes and playback to IPv4 because
// stream hosts bind tokens to the client IP seen by the scraper. In the
// browser every request leaves from the visitor's own connection (or the
// same Wisp/Pulsar exit), so scrape and playback share an IP by construction.

import { autoembedExtract } from "./autoembed";
import { videasyExtract } from "./videasy";
import { vidnestExtract } from "./vidnest";
import { vidprimeExtract } from "./vidprime";
import { vidzenExtract } from "./vidzen";
import { vidzeeExtract } from "./vidzee";
import { vixsrcExtract } from "./vixsrc";
import { twoembedExtract } from "./twoembed";
import { b64ToBytes, __fetch } from "./net";

export interface ScrapedStream {
  url: string;
  type: "hls" | "file";
  quality?: string | number;
  provider?: string;
  providerName: string;
  headers?: Record<string, string>;
}

type Extractor = (
  type: string,
  tmdbId: string,
  season?: string,
  episode?: string,
) => Promise<ScrapedStream[]>;

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// ---- VidSrc (the providers.js extractor) -------------------------------------

async function getWasmModule(vs: { wasm_url?: string; wasm?: string; w?: string }) {
  if (vs.wasm_url) {
    const buffer = await (await __fetch(vs.wasm_url, { credentials: "omit" })).arrayBuffer();
    return WebAssembly.compile(buffer);
  }
  if (vs.wasm) {
    return WebAssembly.compile(b64ToBytes(vs.wasm).buffer as ArrayBuffer);
  }
  return null;
}

async function decryptStreamUrls(encB64: string, vs: { wasm_url?: string; wasm?: string; w?: string }) {
  const mod = await getWasmModule(vs);
  if (!mod) return null;
  const inst = await WebAssembly.instantiate(mod, {});
  const { alloc, decrypt, memory } = inst.exports as {
    alloc: (n: number) => number;
    decrypt: (ptr: number, len: number) => number;
    memory: WebAssembly.Memory;
  };
  const enc = b64ToBytes(encB64);
  const ptr = alloc(enc.length);
  new Uint8Array(memory.buffer, ptr, enc.length).set(enc);
  const outLen = decrypt(ptr, enc.length);
  const text = new TextDecoder().decode(new Uint8Array(memory.buffer, ptr + 12, outLen));
  return text.split("\n").filter(Boolean);
}

async function vidsrcFetch(url: string, referer: string) {
  return __fetch(url, { headers: { "User-Agent": UA, Referer: referer } });
}

async function vidsrcExtract(
  type: string,
  tmdbId: string,
  season?: string,
  episode?: string,
): Promise<ScrapedStream[]> {
  try {
    const isTV = type !== "movie";
    const srcPath = isTV ? `${tmdbId}/${season}/${episode}` : String(tmdbId);

    const apiResp = await vidsrcFetch(
      `https://vidsrc.sh/vs_src.php?type=${isTV ? "tv" : "movie"}&id=${srcPath}`,
      "https://vidsrc.sh/",
    );
    const srcText = await apiResp.text();
    let src: string | undefined;
    try {
      ({ src } = JSON.parse(srcText));
    } catch {
      throw new Error(`vs_src ${apiResp.status} returned non-JSON`);
    }
    if (!src) return [];

    const landResp = await vidsrcFetch(src, "https://vidsrc.sh/");
    const landHtml = await landResp.text();
    const cfgMatch = landHtml.match(/window\.CFG\s*=\s*(\{[^}]+\})/);
    if (!cfgMatch) return [];
    const cfg = JSON.parse(cfgMatch[1]!);
    const origin = new URL(src).origin;

    const playerResp = await vidsrcFetch(origin + cfg.playerUrl, origin + "/");
    const playerHtml = await playerResp.text();
    const configMatch = playerHtml.match(/window\.CONFIG\s*=\s*(\{.*?\});/s);
    if (!configMatch) return [];
    const config = JSON.parse(configMatch[1]!);
    if (config.rateLimited) throw new Error("rate limited");
    if (!config.apiToken) return [];

    const streamApiUrl = isTV
      ? `https://data.vidsrc.sh/api.php?type=tv&tmdb=${tmdbId}&season=${season}&episode=${episode}&stream_urls&api_token=${encodeURIComponent(config.apiToken)}`
      : `https://data.vidsrc.sh/api.php?type=movie&tmdb=${tmdbId}&stream_urls&api_token=${encodeURIComponent(config.apiToken)}`;

    const streamResp = await vidsrcFetch(streamApiUrl, origin + "/");
    const json = await streamResp.json();
    if (String(json.status_code) !== "200" || !json.data) return [];

    let urls: string[];
    if (typeof json.data.stream_urls === "string" && json.vs) {
      const decrypted = await decryptStreamUrls(json.data.stream_urls, json.vs);
      if (!decrypted) return [];
      urls = decrypted;
    } else if (Array.isArray(json.data.stream_urls)) {
      urls = json.data.stream_urls;
    } else {
      return [];
    }

    // Each stream host mints an IP-bound segment token; proven by forwarding
    // the api_token the grant was issued under.
    const hostTokens = new Map<string, Promise<string>>();
    for (const u of urls) {
      const host = new URL(u).origin;
      if (!hostTokens.has(host)) {
        hostTokens.set(
          host,
          __fetch(`${host}/generate.php?api_token=${encodeURIComponent(config.apiToken)}`, {
            headers: { "User-Agent": UA, Accept: "application/json", Origin: origin, Referer: origin + "/" },
          })
            .then((r) => (r.ok ? r.text() : ""))
            .then((t) => {
              try {
                const j = JSON.parse(t);
                return typeof j === "string" ? j : j.token || j.data || j.string || j.result || "";
              } catch {
                return t.trim();
              }
            })
            .catch(() => ""),
        );
      }
    }

    const results: ScrapedStream[] = [];
    for (const rawUrl of urls) {
      const host = new URL(rawUrl).origin;
      const token = await hostTokens.get(host);
      let url = rawUrl;
      if (token && url.includes("__TOKEN__")) url = url.split("__TOKEN__").join(token);
      else if (token) url += (url.includes("?") ? "&" : "?") + "token=" + token;
      results.push({
        url,
        type: /\.(mp4|mkv)(\?|$)/i.test(rawUrl) ? "file" : "hls",
        provider: "vidsrc",
        providerName: "VidSrc",
        headers: { Referer: origin + "/", Origin: origin },
      });
    }
    return results;
  } catch (error) {
    console.log("[vidsrc] error:", error instanceof Error ? error.message : error);
    return [];
  }
}

// ---- shared proxy helpers (also used by the static movies proxy) ------------

/** Absolute URL for a playlist entry, carrying the master's token over. */
export function childUrl(ref: string, base: string, token?: string | null): string {
  let abs = new URL(ref, base).href;
  if (token && !abs.includes("token=")) abs += (abs.includes("?") ? "&" : "?") + "token=" + token;
  return abs;
}

/** Headers for a request to a stream host; a null value drops the header. */
export function upstreamHeaders(url: string, extra: Record<string, string | null> = {}): Record<string, string> {
  const out: Record<string, string> = { "User-Agent": UA, Referer: new URL(url).origin + "/" };
  for (const [key, value] of Object.entries(extra)) {
    for (const have of Object.keys(out)) if (have.toLowerCase() === key.toLowerCase()) delete out[have];
    if (value !== null) out[key] = value;
  }
  return out;
}

export async function fetchUpstream(url: string, init: RequestInit): Promise<Response> {
  const response = await __fetch(url, init);
  if (response.status !== 403 && response.status !== 429) return response;
  await response.body?.cancel().catch(() => {});
  const retryAfter = Math.min(Number(response.headers.get("retry-after")) || 0.5, 2) * 1000;
  await new Promise((resolve) => setTimeout(resolve, retryAfter));
  return __fetch(url, init);
}

const TS_PACKET = 188;
const MIN_SEGMENT_BYTES = 1024;
const MAX_DECOY_BYTES = 1024 * 1024;

export function isImage(bytes: Uint8Array): boolean {
  const magic =
    bytes.length >= 12
      ? String.fromCharCode(...bytes.subarray(0, 12))
      : "";
  return /^(\xff\xd8\xff|\x89PNG|GIF8|BM|RIFF[\s\S]{4}WEBP)/.test(magic);
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function tsOffset(buf: Uint8Array, from: number): number {
  const span = 3 * TS_PACKET;
  for (let i = buf.indexOf(0x47, from); i >= 0 && i + span < buf.length; i = buf.indexOf(0x47, i + 1)) {
    if (buf[i + TS_PACKET] === 0x47 && buf[i + 2 * TS_PACKET] === 0x47 && buf[i + span] === 0x47) return i;
  }
  return -1;
}

/** Offset of the first TS run in a segment that starts with a decoy image. */
export async function findTs(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  head: Uint8Array,
): Promise<{ at: number; buf: Uint8Array }> {
  let buf = head;
  let from = 0;
  for (;;) {
    const at = tsOffset(buf, from);
    if (at >= 0 || buf.length >= MAX_DECOY_BYTES) return { at, buf };
    from = Math.max(0, buf.length - 3 * TS_PACKET);
    const chunk = await reader.read();
    if (chunk.done) return { at, buf };
    buf = concatBytes([buf, chunk.value]);
  }
}

async function looksLikeMedia(response: Response): Promise<boolean> {
  if (!response.ok || !response.body) return false;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MIN_SEGMENT_BYTES) {
    const chunk = await reader.read();
    if (chunk.done) break;
    chunks.push(chunk.value);
    size += chunk.value.length;
  }
  let ok = size >= MIN_SEGMENT_BYTES;
  if (ok) {
    const buf = concatBytes(chunks);
    if (isImage(buf)) ok = (await findTs(reader, buf)).at >= 0;
    else {
      const head = new TextDecoder().decode(buf.subarray(0, 32)).trimStart();
      ok = !head.startsWith("<") && !head.startsWith("{");
    }
  }
  reader.cancel().catch(() => {});
  return ok;
}

const CHECK_TIMEOUT = 6000;

async function isAlive(stream: ScrapedStream): Promise<boolean> {
  const signal = AbortSignal.timeout(CHECK_TIMEOUT);
  const get = (url: string, extra: Record<string, string> = {}) =>
    fetchUpstream(url, { headers: { ...upstreamHeaders(url, stream.headers ?? {}), ...extra }, signal });
  try {
    if (stream.type !== "hls") {
      const r = await get(stream.url, { Range: "bytes=0-0" });
      await r.body?.cancel().catch(() => {});
      return r.ok && !(r.headers.get("content-type") || "").includes("text/html");
    }
    let url = stream.url;
    for (let depth = 0; depth < 3; depth++) {
      const r = await get(url);
      const text = r.ok ? await r.text() : "";
      if (!text.trimStart().startsWith("#EXTM3U")) return false;
      const refs = text
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#"));
      if (!refs.length) return false;
      const child = (ref: string) => childUrl(ref, r.url || url, new URL(url).searchParams.get("token"));
      if (!text.includes("#EXT-X-STREAM-INF")) {
        const samples = new Set([refs[refs.length >> 1], refs[(refs.length * 3) >> 2]]);
        const results = await Promise.all([...samples].map(async (ref) => looksLikeMedia(await get(child(ref!)))));
        return results.every(Boolean);
      }
      url = child(refs[0]!);
    }
    return false;
  } catch {
    return false;
  }
}

// ---- the provider roster + scrape --------------------------------------------

function firstNonEmpty(...extractors: Extractor[]): Extractor {
  return async (...args) => {
    for (const extract of extractors) {
      const streams = await extract(...args);
      if (streams.length) return streams;
    }
    return [];
  };
}

const PROVIDERS: { id: string; name: string; extract: Extractor }[] = [
  { id: "vidsrc", name: "VidSrc", extract: firstNonEmpty(vidsrcExtract, autoembedExtract as Extractor) },
  { id: "videasy", name: "Videasy", extract: videasyExtract as Extractor },
  { id: "vidzen", name: "VidZen", extract: vidzenExtract as Extractor },
  { id: "vixsrc", name: "VixSrc", extract: vixsrcExtract as Extractor },
  { id: "vidzee", name: "VidZee", extract: vidzeeExtract as Extractor },
  { id: "twoembed", name: "2Embed", extract: twoembedExtract as Extractor },
  { id: "vidnest", name: "VidNest", extract: vidnestExtract as Extractor },
  { id: "vidprime", name: "VidPrime", extract: vidprimeExtract as Extractor },
];

const PROVIDER_TIMEOUT = 15_000;
const GRACE_AFTER_FIRST = 6000;
const HARD_DEADLINE = 18_000;

function withTimeout(promise: Promise<unknown>, ms: number): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise,
    new Promise<unknown>((resolve) => {
      timer = setTimeout(() => resolve([]), ms);
    }),
  ]).finally(() => clearTimeout(timer!));
}

/** Run every provider at once; returns live streams in provider order. */
export async function scrapeAllStreams(
  type: string,
  tmdbId: string,
  season?: string,
  episode?: string,
): Promise<ScrapedStream[]> {
  const slots: (ScrapedStream | false | undefined)[][] = PROVIDERS.map(() => []);
  let onLive: () => void = () => {};
  const pending = PROVIDERS.map((provider, i) =>
    withTimeout(
      Promise.resolve()
        .then(() => provider.extract(type, tmdbId, season, episode))
        .then(async (streams) => {
          await Promise.all(
            streams.map(async (stream, j) => {
              slots[i]![j] = (await isAlive(stream)) && stream;
              if (slots[i]![j]) onLive();
            }),
          );
        })
        .catch(() => {}),
      PROVIDER_TIMEOUT,
    ),
  );
  const collect = () => slots.flatMap((slot) => slot.filter(Boolean) as ScrapedStream[]);
  await new Promise<void>((resolve) => {
    let grace: ReturnType<typeof setTimeout> | null = null;
    const hard = setTimeout(resolve, HARD_DEADLINE);
    const done = () => {
      clearTimeout(hard);
      if (grace) clearTimeout(grace);
      resolve();
    };
    Promise.all(pending).then(done);
    onLive = () => {
      grace ??= setTimeout(done, GRACE_AFTER_FIRST);
    };
  });
  return collect();
}
