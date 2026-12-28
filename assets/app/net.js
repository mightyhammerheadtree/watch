// Network layer with direct, WISP, WISP-over-Pulsar, and Pulsar fallbacks.
// Automatic requests always try browser-direct first, then WISP, then Pulsar.
// libcurl.js (vendor/, LGPL-3.0) supplies TLS/HTTP for tunnel transports.

import { PulsarTunnel, DEFAULT_SERVER } from './pulsar.js';
import { backendChain, hostOf } from './net-routing.mjs';
import { CarrierWebSocket } from './wisp-carrier.mjs';

export const Net = {
  backend: 'auto',            // 'auto' | 'direct' | 'pulsar' | 'wisp'
  pulsarHost: DEFAULT_SERVER,
  pulsarPort: 4393,
  wispUrl: 'wss://truffled.lol/wisp/',

  _libcurl: null,             // loaded module
  _libcurlPromise: null,      // deduplicates WASM initialization
  _session: null,             // HTTPSession for the active tunnel
  _sessionBackend: null,      // which backend the session is bound to
  _tunnelQueue: Promise.resolve(),
  _tunnel: null,              // PulsarTunnel
  _sticky: new Map(),         // host -> backend that worked recently
  _imgCache: new Map(),       // url -> blobUrl (bounded)
  _imgInflight: new Map(),    // url -> shared image request
  _testErrors: {},
  onStatus: null,             // callback(status snapshot) for the UI
};

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function defaultUA() { return BROWSER_UA; }

function closeWispConnections(lib) {
  try {
    for (const [key, connection] of Object.entries(lib.wisp.wisp_connections)) {
      try { connection?.ws?.close?.(); } catch {}
      delete lib.wisp.wisp_connections[key];
    }
  } catch {}
}

function normalizeHeaders(headers, url) {
  const h = Object.assign({}, headers || {});
  if (!h['User-Agent'] && !h['user-agent']) h['User-Agent'] = defaultUA(url);
  return h;
}

function requestSignal(opts) {
  const signals = [];
  if (opts.signal) signals.push(opts.signal);
  if (opts.timeout && typeof AbortSignal.timeout === 'function') signals.push(AbortSignal.timeout(opts.timeout));
  if (!signals.length) return undefined;
  if (signals.length === 1) return signals[0];
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals);
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) { controller.abort(signal.reason); break; }
    signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  }
  return controller.signal;
}

function waitForSignal(promise, signal) {
  if (!signal) return Promise.resolve(promise);
  const abortError = () => signal.reason || new DOMException('The request was aborted', 'AbortError');
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => { cleanup(); reject(abortError()); };
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      value => { cleanup(); resolve(value); },
      error => { cleanup(); reject(error); }
    );
  });
}

function markSuccess(backend, url) {
  if (backend === 'auto' || !backend) return;
  const prev = Net._sticky.get(hostOf(url));
  if (prev !== backend) {
    Net._sticky.set(hostOf(url), backend);
    emit();
  }
}

function emit() { if (Net.onStatus) try { Net.onStatus(status()); } catch (_) {} }

export function status() {
  return {
    backend: Net.backend,
    active: Object.fromEntries(Net._sticky),
    tunnel: Net._tunnel && Net._tunnel.alive ? 'up' : (Net._tunnel ? 'down' : 'idle'),
    wisp: ['wisp', 'wisp-pulsar'].includes(Net._sessionBackend) ? 'bound' : 'unknown',
  };
}

// -- direct backend ------------------------------------------------------------

async function directFetch(url, opts) {
  if (location.protocol === 'https:' && /^http:\/\//i.test(url)) throw new Error('insecure URL requires tunnel transport');
  const res = await fetch(url, {
    method: opts.method || 'GET', headers: normalizeHeaders(opts.headers, url), body: opts.body,
    signal: requestSignal(opts), redirect: 'follow',
  });
  return res;
}

// Non-retryable upstream response. Retryable source blocks are explicitly
// marked non-final by the response validators below.
class FinalError extends Error {
  constructor(msg) { super(msg); this.final = true; }
}

// -- tunnel backends (libcurl.js) ----------------------------------------------

async function loadLibcurl() {
  if (Net._libcurl) return Net._libcurl;
  if (Net._libcurlPromise) return Net._libcurlPromise;
  Net._libcurlPromise = (async () => {
    const mod = await import('./vendor/libcurl.mjs');
    const lib = mod.libcurl || mod.default;
    await lib.load_wasm(new URL('./vendor/libcurl.wasm', import.meta.url).href);
    Net._libcurl = lib;
    return lib;
  })();
  try { return await Net._libcurlPromise; }
  catch (error) { Net._libcurlPromise = null; throw error; }
}

async function ensurePulsarTunnel(signal) {
  // WebRTC can take ~30s to fail; do not immediately retry a known failure.
  if (Net._tunnelFailedAt && Date.now() - Net._tunnelFailedAt < 60000) {
    throw new Error('pulsar tunnel unavailable (cooling down)');
  }
  if (!Net._tunnel) Net._tunnel = new PulsarTunnel(Net.pulsarHost, Net.pulsarPort);
  const tunnel = Net._tunnel;
  const wasAlive = tunnel.alive;
  const connecting = tunnel.ensure();
  connecting.catch(() => {
    if (Net._tunnel === tunnel) {
      Net._tunnelFailedAt = Date.now();
      emit();
    }
  });
  try {
    await waitForSignal(connecting, signal);
    if (!wasAlive) emit();
    return tunnel;
  } catch (error) {
    if (!signal?.aborted) {
      Net._tunnelFailedAt = Date.now();
      emit();
    }
    throw error;
  }
}

async function tunnelFetchUnlocked(url, opts) {
  const signal = opts._requestSignal || requestSignal(opts);
  const lib = await waitForSignal(loadLibcurl(), signal);
  const backend = opts._backend; // 'pulsar' | 'wisp' | 'wisp-pulsar'

  if (backend === 'pulsar' || backend === 'wisp-pulsar') {
    const tunnel = await ensurePulsarTunnel(signal);
    if (Net._sessionBackend !== backend) {
      closeWispConnections(lib);
      lib.wisp.setWebSocketFactory(backend === 'wisp-pulsar'
        ? relayUrl => new CarrierWebSocket(lib, relayUrl)
        : null);
      if (backend === 'wisp-pulsar') {
        lib.transport = tunnel.makeLibcurlTransport(Net.wispUrl);
        lib.set_websocket(Net.wispUrl);
      } else {
        lib.transport = tunnel.makeLibcurlTransport();
        lib.set_websocket('wss://pulsar-tunnel.local/');
      }
      Net._session = new lib.HTTPSession();
      Net._sessionBackend = backend;
    }
  } else { // direct WISP relay
    if (Net._sessionBackend !== 'wisp') {
      closeWispConnections(lib);
      lib.wisp.setWebSocketFactory(null);
      if (Net._tunnel) { Net._tunnel.close(); Net._tunnel = null; }
      lib.transport = 'wisp';
      lib.set_websocket(Net.wispUrl);
      Net._session = new lib.HTTPSession();
      Net._sessionBackend = 'wisp';
    }
  }

  const session = Net._session;
  const headers = normalizeHeaders(opts.headers, url);
  if (opts.referer) headers['Referer'] = opts.referer;
  const res = await session.fetch(url, {
    method: opts.method || 'GET',
    headers,
    body: opts.body,
    redirect: 'follow',
    signal,
  });
  return res;
}

// libcurl uses one active session/transport; serialize tunnel requests.
async function tunnelFetch(url, opts, consume = response => response) {
  const signal = requestSignal(opts);
  const previous = Net._tunnelQueue;
  let release;
  const turn = new Promise(resolve => { release = resolve; });
  Net._tunnelQueue = previous.then(() => turn);
  try {
    await waitForSignal(previous, signal);
    const response = await tunnelFetchUnlocked(url, { ...opts, _requestSignal: signal });
    // Keep the shared libcurl session reserved until the caller has consumed
    // the body; otherwise another relay request can corrupt an in-flight body.
    return await consume(response);
  } finally { release(); }
}

// -- public request API ---------------------------------------------------------
// tryChain walks the backend chain; handle(res, backend) validates the response
// and throws to trigger failover to the next backend (e.g. a bot-challenge
// HTML page masquerading as a 200).

async function tryChain(url, opts, handle) {
  const chain = backendChain(url, opts.backend || Net.backend, Net._sticky.get(hostOf(url)));
  let lastError = null;
  const attempts = [];
  for (const backend of chain) {
    if (backend === 'direct' && opts.noDirect) continue;
    try {
      const result = backend === 'direct'
        ? await handle(await directFetch(url, opts), backend)
        : await tunnelFetch(url, Object.assign({ _backend: backend }, opts), response => handle(response, backend));
      markSuccess(backend, url);
      return result;
    } catch (error) {
      lastError = error;
      attempts.push({ backend, message: error?.message || String(error) });
      if (error?.final) throw error;
      if (Net._sticky.get(hostOf(url)) === backend) Net._sticky.delete(hostOf(url));
    }
  }
  if (attempts.length > 1) {
    const detail = attempts.map(({ backend, message }) => `${backend}: ${message}`).join(' | ');
    const error = new Error(`All network routes failed for ${hostOf(url)} — ${detail}`, { cause: lastError });
    error.attempts = attempts;
    throw error;
  }
  throw lastError || new Error('all network backends failed for ' + hostOf(url));
}

const CHALLENGE_RE = /bot challenge|just a moment|cf-chl|cloudflare|attention required|pardon our interruption|checking your browser/i;
const isChallenge = (text) => CHALLENGE_RE.test((text || '').slice(0, 500));

export async function getJSON(url, opts = {}) {
  return tryChain(url, Object.assign({ timeout: 25000 }, opts), async (res, b) => {
    const text = await res.text();
    if (res.status >= 400) {
      const err = new FinalError('HTTP ' + res.status + ' via ' + b + ': ' + text.slice(0, 120));
      // These responses commonly indicate a source blocking the current route.
      // Try another transport before surfacing them to the reader.
      if (res.status === 403 || res.status === 407 || res.status === 408 || res.status === 429 || res.status >= 500 || isChallenge(text)) err.final = false;
      throw err;
    }
    try { return JSON.parse(text); }
    catch (_) {
      const err = new FinalError('bad JSON via ' + b + ' (' + res.status + '): ' + text.slice(0, 80));
      // a bot-challenge response is a transport-level problem — try the next
      // backend; a real 4xx/5xx from the API itself is final
      if (res.status < 400 || isChallenge(text)) err.final = false;
      throw err;
    }
  });
}

export async function getText(url, opts = {}) {
  return tryChain(url, Object.assign({ timeout: 25000 }, opts), async (res, b) => {
    const text = await res.text();
    if (res.status >= 400) {
      const err = new FinalError('HTTP ' + res.status + ' via ' + b);
      if (res.status === 403 || res.status === 407 || res.status === 408 || res.status === 429 || res.status >= 500 || isChallenge(text)) err.final = false;
      throw err;
    }
    return text;
  });
}

export async function getDOM(url, opts = {}) {
  const text = await getText(url, opts);
  return new DOMParser().parseFromString(text, 'text/html');
}

// Probe a sequential MangaTaro image URL with one byte of an actual GET. Some
// storage responses advertise the full image length to HEAD without returning
// a body; libcurl then reports CURLE_PARTIAL_FILE (18) before discovery yields
// its first page. A ranged GET avoids that malformed HEAD response.
export async function checkImage(url, referer) {
  return tryChain(url, { method: 'GET', headers: { Range: 'bytes=0-0' }, referer, timeout: 25000 }, async (res, backend) => {
    if (res.status === 404) { const error = new FinalError(`HTTP 404 probing image via ${backend}`); error.final = true; throw error; }
    if (res.status >= 400) throw new Error(`HTTP ${res.status} probing image via ${backend}`);
    const type = res.headers?.get?.('content-type') || '';
    if (type && !type.startsWith('image') && !type.startsWith('application/octet-stream')) throw new Error(`not an image via ${backend} (${type})`);
    if (res.status === 206) await res.arrayBuffer(); // Consume the requested byte so the transfer completes cleanly.
    else try { await res.body?.cancel(); } catch {} // Range-ignoring servers may return the full image.
    return true;
  });
}

// Fetch an image through the active backend and return a blob: URL.
export async function loadImage(url, referer) {
  if (/(?:^|\.)(?:mfcdn\.net|mangahere\.com)$/i.test(hostOf(url))) {
    throw new Error('This image host is disabled; use another cover source.');
  }
  if (Net._imgCache.has(url)) {
    const cached = Net._imgCache.get(url);
    Net._imgCache.delete(url);
    Net._imgCache.set(url, cached);
    return cached;
  }
  if (Net._imgInflight.has(url)) return Net._imgInflight.get(url);
  const backendErrors = [];
  const request = tryChain(url, { referer, timeout: 60000 }, async (res, b) => {
    if (res.status >= 400) {
      let responseHint = '';
      try { responseHint = (await res.text()).replace(/\s+/g, ' ').slice(0, 240); } catch {}
      const err = new FinalError('HTTP ' + res.status + ' loading image via ' + b);
      backendErrors.push(`${b}: HTTP ${res.status}${responseHint ? ` (${responseHint})` : ''}`);
      if (res.status === 403 || res.status === 404 || res.status === 407 || res.status === 408 || res.status === 429 || res.status >= 500) err.final = false;
      throw err;
    }
    const ct = res.headers && res.headers.get ? (res.headers.get('content-type') || '') : '';
    if (ct && !ct.startsWith('image') && !ct.startsWith('application/octet-stream')) throw new Error('not an image via ' + b + ' (' + ct + ')');
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 100) throw new Error('suspiciously small image via ' + b);
    return URL.createObjectURL(new Blob([buf], { type: ct.startsWith('image') ? ct : 'image/jpeg' }));
  }).catch(error => {
    const routes = backendErrors.length ? `; backend responses: ${backendErrors.join(' | ')}` : '';
    throw new Error(`${error.message}; image URL: ${url}${routes}`);
  });
  Net._imgInflight.set(url, request);
  try {
    const blobUrl = await request;
    Net._imgCache.set(url, blobUrl);
    while (Net._imgCache.size > 120) {
      const first = Net._imgCache.keys().next().value;
      URL.revokeObjectURL(Net._imgCache.get(first));
      Net._imgCache.delete(first);
    }
    return blobUrl;
  } finally {
    Net._imgInflight.delete(url);
  }
}


// Fetch-compatible adapter for the anime engine. Tunnel responses are fully
// consumed before releasing libcurl's shared session, then rehydrated as a
// browser Response so existing JSON/error handling stays unchanged.
async function readResponseBody(res, maxBytes = 0) {
  const declaredLength = Number(res.headers?.get?.('content-length')) || 0;
  if (maxBytes > 0 && declaredLength > maxBytes) {
    try { await res.body?.cancel(); } catch {}
    const error = new Error(`Response exceeds the ${Math.round(maxBytes / 1024 / 1024)} MiB limit`);
    error.final = true;
    throw error;
  }
  if (!res.body?.getReader) {
    const body = await res.arrayBuffer();
    if (maxBytes > 0 && body.byteLength > maxBytes) {
      const error = new Error(`Response exceeds the ${Math.round(maxBytes / 1024 / 1024)} MiB limit`);
      error.final = true;
      throw error;
    }
    return body;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (maxBytes > 0 && total > maxBytes) {
        await reader.cancel();
        const error = new Error(`Response exceeds the ${Math.round(maxBytes / 1024 / 1024)} MiB limit`);
        error.final = true;
        throw error;
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.byteLength; }
  return joined.buffer;
}

export async function fetchResponse(url, opts = {}) {
  return tryChain(url, Object.assign({ timeout: 25000 }, opts), async (res, backend) => {
    const body = await readResponseBody(res, opts.maxBytes || 0);
    const contentType = res.headers?.get?.('content-type') || '';
    const textResponse = /(?:json|text|html|xml|javascript)/i.test(contentType);
    const bodyText = textResponse ? new TextDecoder().decode(body.slice(0, 1200)) : '';
    const retryableStatus = [403, 407, 408, 429].includes(res.status) || res.status >= 500;
    if (retryableStatus || (textResponse && isChallenge(bodyText))) {
      const hint = bodyText.replace(/\\s+/g, ' ').trim().slice(0, 180);
      const error = new Error(`retryable HTTP ${res.status} via ${backend}${hint ? `: ${hint}` : ''}`);
      error.backend = backend;
      error.status = res.status;
      throw error;
    }
    const headers = new Headers();
    try { res.headers?.forEach?.((value, key) => headers.append(key, value)); } catch {}
    const status = res.status || 200;
    const responseBody = [204, 205, 304].includes(status) ? null : body;
    return new Response(responseBody, { status, statusText: res.statusText || '', headers });
  });
}

// Reconfigure at runtime (Settings view).
export function configure(cfg = {}) {
  if (cfg.backend && Net.backend !== cfg.backend) {
    Net.backend = ['server', 'direct'].includes(cfg.backend) ? 'auto' : cfg.backend;
    Net._sticky.clear();
  }
  if (cfg.pulsarHost) Net.pulsarHost = cfg.pulsarHost;
  if (cfg.pulsarPort) Net.pulsarPort = cfg.pulsarPort;
  if (cfg.wispUrl) Net.wispUrl = cfg.wispUrl;
  if (cfg.resetTunnel) {
    if (Net._tunnel) { Net._tunnel.close(); Net._tunnel = null; }
    Net._session = null;
    Net._sessionBackend = null;
    // Keep the initialized WASM module alive; re-loading Emscripten WASM can
    // assert. A new HTTPSession is sufficient after transport reconfiguration.
    Net._tunnelFailedAt = 0;
  }
  emit();
}

// Preload the tunnel (called when the user picks pulsar/wisp explicitly).
export async function warmup(backend) {
  if (backend === 'pulsar' || backend === 'wisp') {
    try {
      const res = await tunnelFetch('https://example.com/', { _backend: backend, method: 'GET', timeout: 20000 }, async response => {
        await response.arrayBuffer();
        return response;
      });
      if (res.status >= 500) throw new Error('relay test returned HTTP ' + res.status);
      delete Net._testErrors[backend];
      emit();
      return true;
    } catch (e) {
      Net._testErrors[backend] = e && e.message ? e.message : String(e);
      emit();
      return false;
    }
  }
  return true;
}

export default { getJSON, getText, getDOM, checkImage, loadImage, fetch: fetchResponse, configure, warmup, status };
