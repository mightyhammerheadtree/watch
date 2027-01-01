// The service-worker-free proxy engine: a rewriting fallback for when no
// service worker can be registered (blocked, unsupported, or the worker
// script is unreachable under the deployment path).
//
// Inspired by the single-file "nano" proxy (sandstone + libcurl + Pulsar,
// AGPL-3.0 — not copied here; this is an independent reimplementation of the
// same idea on top of breeze's own static network chain):
//
//   parent frame                          proxied frame (blob: document)
//   ───────────                           ─────────────────────────────
//   fetch document via staticFetch        runtime from REWRITE_RUNTIME
//   rewrite HTML with DOMParser:          fetch/XHR/WebSocket overrides
//   subresources → blob: URLs,            link/form interception, and a
//   styles/scripts through the chain,     virtualised history.location
//   runtime injected first                all bridged over postMessage
//
// Limitations versus Scramjet are real (no extensions, no true service-
// worker routing, location assignment escapes the frame, streaming bodies
// are buffered): this is the fallback that keeps pages and games loading
// where Scramjet cannot start at all, not a replacement for it.

import { AD_HOST_SUBSTRINGS, AD_HOSTS, isAdUrl } from "../../lib/adblock";
import { staticFetch } from "../../lib/static-net";
import { settingsStore } from "../../stores/settings";
import { openInBrowser, registerFrame, stopLoading, updateTab } from "./store";
import type { Engine, Frame } from "./engine";

const PLACEHOLDER_GIF =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

function adsBlocked(): boolean {
  return settingsStore.get().blockAds;
}

type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

const defaultFetch: FetchImpl = (url, init) => staticFetch(url, init ?? {});

const isHttp = (url: string): boolean => /^https?:\/\//i.test(url);

function resolveAgainst(url: string, base: string): string {
  try {
    return new URL(url, base).href;
  } catch {
    return url;
  }
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
}

async function replaceAsync(
  text: string,
  pattern: RegExp,
  replacer: (match: RegExpExecArray) => Promise<string>,
): Promise<string> {
  let out = "";
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    out += text.slice(last, match.index);
    out += await replacer(match);
    last = match.index + match[0].length;
  }
  return out + text.slice(last);
}

interface FetchedText {
  text: string;
  finalUrl: string;
}

async function fetchText(url: string, fetchImpl: FetchImpl, referer?: string): Promise<FetchedText> {
  const response = await fetchImpl(url, referer ? { headers: { Referer: referer } } : {});
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return { text: await response.text(), finalUrl: response.url || url };
}

async function fetchBlobUrl(
  url: string,
  fetchImpl: FetchImpl,
  referer: string | undefined,
  mime: string | undefined,
  blobs: string[],
): Promise<string> {
  const response = await fetchImpl(url, referer ? { headers: { Referer: referer } } : {});
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const blob = mime ? new Blob([await response.blob()], { type: mime }) : await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  blobs.push(objectUrl);
  return objectUrl;
}

function textBlobUrl(text: string, mime: string, blobs: string[]): string {
  const objectUrl = URL.createObjectURL(new Blob([text], { type: mime }));
  blobs.push(objectUrl);
  return objectUrl;
}

async function rewriteCss(
  css: string,
  base: string,
  depth: number,
  fetchImpl: FetchImpl,
  blobs: string[],
): Promise<string> {
  let out = css;
  if (depth > 0) {
    out = await replaceAsync(out, /@import\s+(["'])([^"']+)\1/g, async (match) => {
      const target = resolveAgainst(match[2]!, base);
      if (!isHttp(target)) return match[0];
      if (adsBlocked() && isAdUrl(target)) return "";
      try {
        const fetched = await fetchText(target, fetchImpl, base);
        const rewritten = await rewriteCss(fetched.text, fetched.finalUrl, depth - 1, fetchImpl, blobs);
        return `@import "${textBlobUrl(rewritten, "text/css", blobs)}"`;
      } catch {
        return match[0];
      }
    });
  }
  out = await replaceAsync(
    out,
    /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/g,
    async (match) => {
      const raw = (match[1] ?? match[2] ?? match[3] ?? "").trim();
      if (!raw || /^(data:|blob:|#)/i.test(raw)) return match[0];
      const target = resolveAgainst(raw, base);
      if (!isHttp(target)) return match[0];
      if (adsBlocked() && isAdUrl(target)) return `url("${PLACEHOLDER_GIF}")`;
      try {
        return `url("${await fetchBlobUrl(target, fetchImpl, base, undefined, blobs)}")`;
      } catch {
        return match[0];
      }
    },
  );
  return out;
}

// Relative module specifiers (import … from, side-effect import, dynamic
// import) are re-pointed at blob copies fetched through the chain. Bare
// specifiers are left alone (they cannot resolve inside a blob anyway).
async function rewriteJsModules(
  code: string,
  base: string,
  depth: number,
  fetchImpl: FetchImpl,
  blobs: string[],
): Promise<string> {
  if (depth <= 0) return code;
  return replaceAsync(code, /\b(?:from\s+|import\s*\(?\s*)(["'])([^"'\n]+)\1/g, async (match) => {
    const specifier = match[2]!;
    if (!specifier.startsWith(".") && !specifier.startsWith("/") && !isHttp(specifier)) return match[0];
    const target = resolveAgainst(specifier, base);
    if (!isHttp(target)) return match[0];
    if (adsBlocked() && isAdUrl(target)) {
      // An ad module becomes an inert stub instead of a fetched blob.
      const quote = match[1]!;
      const rebuilt = match[0].slice(0, match[0].length - specifier.length - 2);
      const stub = `data:text/javascript;base64,${btoa("export default {};")}`;
      return `${rebuilt}${quote}${stub}${quote}`;
    }
    try {
      const fetched = await fetchText(target, fetchImpl, base);
      const rewritten = await rewriteJsModules(fetched.text, fetched.finalUrl, depth - 1, fetchImpl, blobs);
      const quote = match[1]!;
      const rebuilt = match[0].slice(0, match[0].length - specifier.length - 2);
      return `${rebuilt}${quote}${textBlobUrl(rewritten, "text/javascript", blobs)}${quote}`;
    } catch {
      return match[0];
    }
  });
}

async function rewriteSrcset(
  value: string,
  base: string,
  fetchImpl: FetchImpl,
  blobs: string[],
): Promise<string> {
  // Data URIs contain commas, which would corrupt a naive candidate split.
  if (value.includes("data:")) return value;
  const candidates = value.split(",").map((part) => part.trim()).filter(Boolean);
  const rewritten: string[] = [];
  for (const candidate of candidates) {
    const [url, ...descriptors] = candidate.split(/\s+/);
    const target = url ? resolveAgainst(url, base) : "";
    if (!target || !isHttp(target)) {
      rewritten.push(candidate);
      continue;
    }
    if (adsBlocked() && isAdUrl(target)) {
      rewritten.push([PLACEHOLDER_GIF, ...descriptors].join(" "));
      continue;
    }
    try {
      rewritten.push([await fetchBlobUrl(target, fetchImpl, base, undefined, blobs), ...descriptors].join(" "));
    } catch {
      rewritten.push(candidate);
    }
  }
  return rewritten.join(", ");
}

const MAX_DEPTH = 2;

/**
 * Rewrite one HTML document for the blob frame: every subresource is fetched
 * through `fetchImpl` and swapped for a blob: URL (recorded in `blobs` for
 * revocation), navigations are absolutised for the runtime to intercept,
 * CSP/refresh metas are dropped, and the frame runtime is injected first in
 * <head> so it is in place before any page script runs.
 */
export async function rewriteHtml(
  html: string,
  baseUrl: string,
  fetchImpl: FetchImpl = defaultFetch,
  depth = 0,
  blobs: string[] = [],
): Promise<string> {
  const doc = new DOMParser().parseFromString(html, "text/html");

  doc.querySelectorAll('meta[http-equiv="content-security-policy" i], meta[http-equiv="refresh" i]').forEach((meta) => meta.remove());

  const baseEl = doc.querySelector("base[href]");
  const base = baseEl ? resolveAgainst(baseEl.getAttribute("href")!, baseUrl) : baseUrl;
  baseEl?.remove();

  // Ad subresources are dropped before any fetching: scripts/iframes/links
  // are removed outright, images become a transparent placeholder, and
  // media src attributes are emptied. Anchors/forms are left in place —
  // the runtime + parent filter their navigations.
  if (adsBlocked()) {
    doc.querySelectorAll("script[src], iframe[src], frame[src], link[href], embed[src], object[data]").forEach((el) => {
      const tag = el.tagName.toLowerCase();
      const attr = tag === "link" ? "href" : tag === "object" ? "data" : "src";
      const raw = el.getAttribute(attr);
      if (raw && isAdUrl(resolveAgainst(raw, base))) el.remove();
    });
    doc.querySelectorAll("img[src], source[src], video[src], audio[src], track[src], input[src]").forEach((el) => {
      const raw = el.getAttribute("src");
      if (!raw || !isAdUrl(resolveAgainst(raw, base))) return;
      if (el.tagName.toLowerCase() === "img") el.setAttribute("src", PLACEHOLDER_GIF);
      else el.removeAttribute("src");
    });
    doc.querySelectorAll("video[poster]").forEach((el) => {
      const raw = el.getAttribute("poster");
      if (raw && isAdUrl(resolveAgainst(raw, base))) el.setAttribute("poster", PLACEHOLDER_GIF);
    });
  }

  const tasks: Promise<unknown>[] = [];
  const swapped = (
    el: Element,
    attr: string,
    load: (target: string) => Promise<string>,
  ): void => {
    const raw = el.getAttribute(attr);
    if (!raw) return;
    const target = resolveAgainst(raw, base);
    if (!isHttp(target)) return;
    tasks.push(
      load(target)
        .then((objectUrl) => el.setAttribute(attr, objectUrl))
        .catch(() => {}),
    );
  };
  const asBlob = (mime?: string) => async (target: string) =>
    fetchBlobUrl(target, fetchImpl, base, mime, blobs);
  const asScript = async (target: string) => {
    const fetched = await fetchText(target, fetchImpl, base);
    return textBlobUrl(fetched.text, "text/javascript", blobs);
  };
  const asModuleScript = async (target: string) => {
    const fetched = await fetchText(target, fetchImpl, base);
    const rewritten = await rewriteJsModules(fetched.text, fetched.finalUrl, MAX_DEPTH, fetchImpl, blobs);
    return textBlobUrl(rewritten, "text/javascript", blobs);
  };
  const asStylesheet = async (target: string) => {
    const fetched = await fetchText(target, fetchImpl, base);
    const rewritten = await rewriteCss(fetched.text, fetched.finalUrl, MAX_DEPTH, fetchImpl, blobs);
    return textBlobUrl(rewritten, "text/css", blobs);
  };
  const asDocument = async (target: string) => {
    if (depth >= MAX_DEPTH) throw new Error("rewrite depth reached");
    const fetched = await fetchText(target, fetchImpl, base);
    const rewritten = await rewriteHtml(fetched.text, fetched.finalUrl, fetchImpl, depth + 1, blobs);
    return textBlobUrl(rewritten, "text/html", blobs);
  };

  doc.querySelectorAll("img[src], input[src], embed[src]").forEach((el) => swapped(el, "src", asBlob()));
  doc.querySelectorAll("source[src], track[src], audio[src]").forEach((el) => swapped(el, "src", asBlob()));
  doc.querySelectorAll("video[src]").forEach((el) => swapped(el, "src", asBlob()));
  doc.querySelectorAll("video[poster]").forEach((el) => swapped(el, "poster", asBlob()));
  doc.querySelectorAll("object[data]").forEach((el) => swapped(el, "data", asBlob()));
  doc.querySelectorAll("[background]").forEach((el) => swapped(el, "background", asBlob()));
  doc.querySelectorAll("iframe[src], frame[src]").forEach((el) => swapped(el, "src", asDocument));
  doc.querySelectorAll("script[src]").forEach((el) => {
    const type = (el.getAttribute("type") || "").toLowerCase();
    swapped(el, "src", type === "module" ? asModuleScript : asScript);
  });
  doc.querySelectorAll("link[href]").forEach((el) => {
    const rel = (el.getAttribute("rel") || "").toLowerCase();
    const as = (el.getAttribute("as") || "").toLowerCase();
    if (rel === "stylesheet" || (rel === "preload" && as === "style")) swapped(el, "href", asStylesheet);
    else if (rel === "modulepreload" || (rel === "preload" && as === "script")) swapped(el, "href", asModuleScript);
    else if (rel.includes("icon") || (rel === "preload" && (as === "image" || as === "font"))) swapped(el, "href", asBlob());
  });

  doc.querySelectorAll("[srcset]").forEach((el) => {
    const value = el.getAttribute("srcset");
    if (!value) return;
    tasks.push(
      rewriteSrcset(value, base, fetchImpl, blobs)
        .then((rewritten) => el.setAttribute("srcset", rewritten))
        .catch(() => {}),
    );
  });

  doc.querySelectorAll("style").forEach((el) => {
    const css = el.textContent || "";
    if (!css.trim()) return;
    tasks.push(
      rewriteCss(css, base, MAX_DEPTH, fetchImpl, blobs)
        .then((rewritten) => {
          el.textContent = rewritten;
        })
        .catch(() => {}),
    );
  });
  doc.querySelectorAll("script[type=\"module\"]:not([src])").forEach((el) => {
    const code = el.textContent || "";
    if (!code.trim()) return;
    tasks.push(
      rewriteJsModules(code, base, MAX_DEPTH, fetchImpl, blobs)
        .then((rewritten) => {
          el.textContent = rewritten;
        })
        .catch(() => {}),
    );
  });
  doc.querySelectorAll("[style]").forEach((el) => {
    const style = el.getAttribute("style") || "";
    if (!/url\(/i.test(style)) return;
    tasks.push(
      rewriteCss(style, base, MAX_DEPTH, fetchImpl, blobs)
        .then((rewritten) => el.setAttribute("style", rewritten))
        .catch(() => {}),
    );
  });

  // Navigations stay as absolute URLs; the runtime intercepts the click /
  // submit at bubble time (after the page's own handlers had their chance to
  // preventDefault for SPA routing) and asks the parent to load them.
  const absolutise = (selector: string, attr: string): void => {
    doc.querySelectorAll(selector).forEach((el) => {
      const raw = el.getAttribute(attr);
      if (!raw || raw.startsWith("#")) return;
      const target = resolveAgainst(raw, base);
      if (isHttp(target)) el.setAttribute(attr, target);
    });
  };
  absolutise("a[href], area[href]", "href");
  absolutise("form[action]", "action");

  await Promise.allSettled(tasks);

  const boot = doc.createElement("script");
  boot.textContent = `${REWRITE_RUNTIME}(${JSON.stringify(AD_HOSTS)},${JSON.stringify(AD_HOST_SUBSTRINGS)},${adsBlocked() ? "true" : "false"},${JSON.stringify(originOf(base))},${JSON.stringify(base)});`;
  (doc.head ?? doc.documentElement).insertBefore(boot, doc.head?.firstChild ?? null);

  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
}

// ---- the in-frame runtime -----------------------------------------------------
//
// A function-expression source string, injected verbatim into every rewritten
// page. It must stay self-contained (no imports, no closure over this
// module) because it runs alone inside the blob document; keep it free of
// backticks, ${} sequences and the script close tag so it survives being a
// JS string here and a <script> body there.

const REWRITE_RUNTIME = `(function (adHosts, adSubstrings, blockAds, origin, initialUrl) {
  "use strict";
  var PARENT = window.parent;
  if (!PARENT || PARENT === window) return;
  var virtualUrl = initialUrl;
  var seq = 0;
  var pending = new Map();
  var sockets = new Map();

  function post(kind, data, transfer) {
    var msg = { kind: "rw:" + kind };
    if (data) for (var key in data) msg[key] = data[key];
    try { PARENT.postMessage(msg, "*", transfer || []); } catch (e) {}
  }
  function resolveUrl(u) {
    try { return new URL(String(u), virtualUrl).href; } catch (e) { return String(u); }
  }
  function isHttp(u) { return /^https?:\\/\\//i.test(u); }

  // Ad scrubbing (mirrors the parent-side blocklist in src/lib/adblock.ts):
  // dynamically inserted ad elements are removed or neutralised, and the
  // src setters for script/iframe/img refuse ad URLs outright. Fetch/XHR/
  // WebSocket traffic is filtered by the parent bridge regardless.
  var PLACEHOLDER_GIF = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  var adHostCache = {};
  var adHostCacheSize = 0;
  function isAdHostName(host) {
    var h = String(host || "").toLowerCase();
    if (!h) return false;
    var cached = adHostCache[h];
    if (cached !== undefined) return cached;
    var verdict = false;
    for (var i = 0; !verdict && i < adHosts.length; i++) {
      var s = adHosts[i];
      if (h === s || (h.length > s.length + 1 && h.slice(h.length - s.length - 1) === "." + s)) verdict = true;
    }
    for (var j = 0; !verdict && j < adSubstrings.length; j++) {
      if (h.indexOf(adSubstrings[j]) !== -1) verdict = true;
    }
    if (!verdict) {
      var first = h.split(".")[0];
      verdict = first === "ads" || first === "ad";
    }
    if (adHostCacheSize > 4096) { adHostCache = {}; adHostCacheSize = 0; }
    adHostCache[h] = verdict;
    adHostCacheSize += 1;
    return verdict;
  }
  function isAdHref(value) {
    if (!blockAds || !value) return false;
    var v = String(value);
    if (/^(data:|blob:|#)/i.test(v)) return false;
    // Relative references resolve against the page origin the user chose:
    // never ad hosts, and they are the hot path on mutation-heavy pages,
    // so only absolute / protocol-relative values pay for a URL parse.
    if (!/^[a-z][a-z0-9+.-]*:/i.test(v) && v.slice(0, 2) !== "//") return false;
    try { return isAdHostName(new URL(v, virtualUrl).hostname); } catch (e) { return false; }
  }
  function scrubElement(el) {
    if (!blockAds || !el || typeof el.getAttribute !== "function") return;
    var tag = (el.tagName || "").toLowerCase();
    var attr = tag === "link" ? "href" : tag === "object" ? "data" : "src";
    var value = el.getAttribute(attr);
    if (!value || !isAdHref(value)) return;
    if (tag === "script" || tag === "iframe" || tag === "link" || tag === "embed" || tag === "object") {
      if (typeof el.remove === "function") el.remove();
    } else if (tag === "img") {
      el.setAttribute("src", PLACEHOLDER_GIF);
    } else {
      el.removeAttribute(attr);
    }
  }
  var SCRUB_SELECTOR = "script[src], iframe[src], link[href], img[src], source[src], video[src], embed[src], object[data]";
  function scrubTree(root) {
    if (!root || root.nodeType !== 1) return;
    scrubElement(root);
    if (root.querySelectorAll) {
      var found = root.querySelectorAll(SCRUB_SELECTOR);
      for (var i = 0; i < found.length; i++) scrubElement(found[i]);
    }
  }
  function patchSrcSetter(proto, replacement) {
    if (!proto) return;
    var desc = Object.getOwnPropertyDescriptor(proto, "src");
    if (!desc || !desc.set || !desc.get) return;
    var nativeSet = desc.set;
    try {
      Object.defineProperty(proto, "src", {
        configurable: true,
        enumerable: desc.enumerable,
        get: desc.get,
        set: function (value) {
          if (value && isAdHref(String(value))) nativeSet.call(this, replacement);
          else nativeSet.call(this, value);
        },
      });
    } catch (e) {}
  }
  if (blockAds) {
    patchSrcSetter(window.HTMLScriptElement && HTMLScriptElement.prototype, "data:,");
    patchSrcSetter(window.HTMLIFrameElement && HTMLIFrameElement.prototype, "about:blank");
    patchSrcSetter(window.HTMLImageElement && HTMLImageElement.prototype, PLACEHOLDER_GIF);
    var scrubQueue = [];
    var scrubScheduled = false;
    function scheduleScrub() {
      if (scrubScheduled) return;
      scrubScheduled = true;
      var run = function () {
        scrubScheduled = false;
        var batch = scrubQueue;
        scrubQueue = [];
        for (var i = 0; i < batch.length; i++) scrubTree(batch[i]);
      };
      if (window.requestAnimationFrame) window.requestAnimationFrame(run);
      else setTimeout(run, 16);
    }
    try {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          if (m.type === "attributes") { scrubQueue.push(m.target); continue; }
          for (var j = 0; j < m.addedNodes.length; j++) scrubQueue.push(m.addedNodes[j]);
        }
        if (scrubQueue.length) scheduleScrub();
      }).observe(document.documentElement, {
        subtree: true, childList: true, attributes: true, attributeFilter: ["src", "href", "data"],
      });
    } catch (e) {}
  }


  function serializeBody(body) {
    return Promise.resolve(body).then(function (b) {
      if (b === null || b === undefined) return {};
      if (typeof b === "string") return { bytes: new TextEncoder().encode(b).buffer, contentType: "text/plain;charset=UTF-8" };
      if (b instanceof Blob) return b.arrayBuffer().then(function (buf) { return { bytes: buf }; });
      if (b instanceof ArrayBuffer) return { bytes: b };
      if (ArrayBuffer.isView(b)) return { bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
      if (b instanceof URLSearchParams) return { bytes: new TextEncoder().encode(b.toString()).buffer, contentType: "application/x-www-form-urlencoded;charset=UTF-8" };
      if (b instanceof FormData) {
        var entries = [];
        var chain = Promise.resolve();
        b.forEach(function (value, name) {
          chain = chain.then(function () {
            if (value instanceof Blob) {
              return value.arrayBuffer().then(function (buf) {
                entries.push([name, { file: true, name: value.name || "blob", type: value.type || "application/octet-stream", bytes: buf }]);
              });
            }
            entries.push([name, { text: String(value) }]);
            return null;
          });
        });
        return chain.then(function () { return { form: entries }; });
      }
      return { bytes: new TextEncoder().encode(String(b)).buffer };
    });
  }

  function rpcFetch(url, method, headers, bodySer, signal) {
    return new Promise(function (resolve, reject) {
      var id = ++seq;
      var settled = false;
      function onAbort() {
        if (settled) return;
        settled = true;
        pending.delete(id);
        post("fetch-abort", { id: id });
        reject(new DOMException("The operation was aborted.", "AbortError"));
      }
      if (signal) {
        if (signal.aborted) { onAbort(); return; }
        signal.addEventListener("abort", onAbort, { once: true });
      }
      pending.set(id, function (result) {
        if (settled) return;
        settled = true;
        if (signal) signal.removeEventListener("abort", onAbort);
        if (result && result.ok) resolve(result);
        else reject(new TypeError((result && result.error) || "network error"));
      });
      var payload = { kind2: "fetch", id: id, url: url, method: method, headers: headers };
      if (bodySer.form) { payload.form = bodySer.form; post("fetch", payload); }
      else if (bodySer.bytes) post("fetch", Object.assign(payload, { hasBody: true }), [bodySer.bytes]);
      else post("fetch", payload);
    });
  }

  var nativeFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    init = init || {};
    var url = "";
    var method = "GET";
    var headers = [];
    var signal = init.signal || null;
    var bodyPromise = Promise.resolve(init.body);
    function collectHeaders(h) {
      if (!h) return;
      try { new Headers(h).forEach(function (v, k) { headers.push([k, v]); }); } catch (e) {}
    }
    if (typeof Request !== "undefined" && input instanceof Request) {
      url = input.url;
      method = input.method || "GET";
      collectHeaders(input.headers);
      if (!signal) signal = input.signal;
      if (init.body === undefined && method !== "GET" && method !== "HEAD") {
        bodyPromise = input.clone().arrayBuffer();
      }
    } else {
      url = String(input && input.url !== undefined ? input.url : input);
      method = init.method || "GET";
      collectHeaders(init.headers);
    }
    if (init.method) method = init.method;
    collectHeaders(init.headers);
    url = resolveUrl(url);
    if (!isHttp(url)) return nativeFetch(input, init);
    return serializeBodyFromPromise(bodyPromise).then(function (ser) {
      if (ser.contentType && !headers.some(function (h) { return h[0].toLowerCase() === "content-type"; })) {
        headers.push(["content-type", ser.contentType]);
      }
      return rpcFetch(url, method, headers, ser, signal).then(function (result) {
        var body = result.body && result.body.byteLength ? result.body : null;
        var status = result.status >= 200 && result.status <= 599 ? result.status : 502;
        try {
          return new Response(body, { status: status, statusText: result.statusText || "", headers: result.headers || [] });
        } catch (e) {
          return new Response(body, { status: 200, headers: result.headers || [] });
        }
      });
    });
  };
  function serializeBodyFromPromise(p) {
    return Promise.resolve(p).then(function (b) {
      // A Request clone already gave us an ArrayBuffer above.
      return serializeBody(b);
    });
  }

  class RewriteXHR extends EventTarget {
    constructor() {
    super();
    this.readyState = 0;
    this.status = 0;
    this.statusText = "";
    this.response = null;
    this.responseText = "";
    this.responseURL = "";
    this.responseType = "";
    this.timeout = 0;
    this.withCredentials = false;
    this._method = "GET";
    this._url = "";
    this._headers = [];
    this._responseHeaders = [];
    this._aborted = false;
    }
  }
  RewriteXHR.UNSENT = 0; RewriteXHR.OPENED = 1; RewriteXHR.HEADERS_RECEIVED = 2;
  RewriteXHR.LOADING = 3; RewriteXHR.DONE = 4;
  RewriteXHR.prototype.UNSENT = 0; RewriteXHR.prototype.OPENED = 1;
  RewriteXHR.prototype.HEADERS_RECEIVED = 2; RewriteXHR.prototype.LOADING = 3;
  RewriteXHR.prototype.DONE = 4;
  RewriteXHR.prototype._fire = function (type) {
    var ev = new Event(type);
    this.dispatchEvent(ev);
    var prop = this["on" + type];
    if (typeof prop === "function") { try { prop.call(this, ev); } catch (e) {} }
  };
  RewriteXHR.prototype._state = function (state) {
    this.readyState = state;
    this._fire("readystatechange");
  };
  RewriteXHR.prototype.open = function (method, url) {
    this._method = String(method || "GET").toUpperCase();
    this._url = resolveUrl(url || "");
    this._headers = [];
    this._aborted = false;
    this._state(1);
  };
  RewriteXHR.prototype.setRequestHeader = function (name, value) {
    var lower = String(name).toLowerCase();
    for (var i = 0; i < this._headers.length; i++) {
      if (this._headers[i][0].toLowerCase() === lower) { this._headers[i][1] = String(value); return; }
    }
    this._headers.push([String(name), String(value)]);
  };
  RewriteXHR.prototype.getResponseHeader = function (name) {
    var lower = String(name).toLowerCase();
    for (var i = 0; i < this._responseHeaders.length; i++) {
      if (this._responseHeaders[i][0].toLowerCase() === lower) return this._responseHeaders[i][1];
    }
    return null;
  };
  RewriteXHR.prototype.getAllResponseHeaders = function () {
    return this._responseHeaders.map(function (h) { return h[0] + ": " + h[1]; }).join("\\r\\n");
  };
  RewriteXHR.prototype.overrideMimeType = function () {};
  RewriteXHR.prototype.abort = function () {
    this._aborted = true;
    this.status = 0;
    this._state(4);
    this._fire("abort");
    this._fire("loadend");
  };
  RewriteXHR.prototype.send = function (body) {
    var self = this;
    serializeBody(body).then(function (ser) {
      if (ser.contentType && !self._headers.some(function (h) { return h[0].toLowerCase() === "content-type"; })) {
        self._headers.push(["content-type", ser.contentType]);
      }
      if (!isHttp(self._url)) { self._fire("error"); self._fire("loadend"); return; }
      return rpcFetch(self._url, self._method, self._headers, ser, null).then(function (result) {
        if (self._aborted) return;
        self.status = result.status;
        self.statusText = result.statusText || "";
        self.responseURL = self._url;
        self._responseHeaders = result.headers || [];
        self._state(2);
        self._state(3);
        var bytes = result.body || new ArrayBuffer(0);
        var text = "";
        try { text = new TextDecoder().decode(bytes); } catch (e) {}
        if (self.responseType === "arraybuffer") self.response = bytes;
        else if (self.responseType === "blob") {
          var ct = self.getResponseHeader("content-type") || "application/octet-stream";
          self.response = new Blob([bytes], { type: ct.split(";")[0] });
        } else if (self.responseType === "document") {
          self.response = new DOMParser().parseFromString(text, "text/html");
        } else if (self.responseType === "json") {
          try { self.response = JSON.parse(text); } catch (e) { self.response = null; }
        } else {
          self.responseText = text;
          self.response = text;
        }
        self._state(4);
        self._fire("load");
        self._fire("loadend");
      }, function () {
        if (self._aborted) return;
        self._state(4);
        self._fire("error");
        self._fire("loadend");
      });
    });
  };
  // EventTarget plumbing without extending (keeps jsc pass happy in odd spots).
  RewriteXHR.prototype.addEventListener = EventTarget.prototype.addEventListener;
  RewriteXHR.prototype.removeEventListener = EventTarget.prototype.removeEventListener;
  RewriteXHR.prototype.dispatchEvent = EventTarget.prototype.dispatchEvent;
  window.XMLHttpRequest = RewriteXHR;

  class RewriteWebSocket extends EventTarget {
    constructor(url, protocols) {
    super();
    this.url = resolveUrl(url);
    this.protocol = "";
    this.extensions = "";
    this.readyState = 0;
    this.bufferedAmount = 0;
    this.binaryType = "blob";
    this._id = ++seq;
    var self = this;
    sockets.set(this._id, this);
    var list = [];
    if (protocols) { if (Array.isArray(protocols)) list = protocols.slice(); else list = [String(protocols)]; }
    post("ws-open", { id: this._id, socketId: this._id, url: this.url, protocols: list });
    this._selfRef = self;
    }
  }
  RewriteWebSocket.CONNECTING = 0; RewriteWebSocket.OPEN = 1;
  RewriteWebSocket.CLOSING = 2; RewriteWebSocket.CLOSED = 3;
  RewriteWebSocket.prototype.CONNECTING = 0; RewriteWebSocket.prototype.OPEN = 1;
  RewriteWebSocket.prototype.CLOSING = 2; RewriteWebSocket.prototype.CLOSED = 3;
  RewriteWebSocket.prototype._fire = function (type, data) {
    var ev;
    if (type === "message") {
      ev = new MessageEvent("message", { data: data });
    } else if (type === "close") {
      ev = new CloseEvent("close", { code: data && data.code ? data.code : 1006, reason: (data && data.reason) || "", wasClean: true });
    } else ev = new Event(type);
    this.dispatchEvent(ev);
    var prop = this["on" + type];
    if (typeof prop === "function") { try { prop.call(this, ev); } catch (e) {} }
  };
  RewriteWebSocket.prototype.send = function (data) {
    var self = this;
    if (typeof data === "string") { post("ws-send", { socketId: self._id, text: data }); return; }
    serializeBody(data).then(function (ser) {
      if (ser.bytes) post("ws-send", { socketId: self._id, hasBytes: true }, [ser.bytes]);
    });
  };
  RewriteWebSocket.prototype.close = function (code, reason) {
    if (this.readyState === 3 || this.readyState === 2) return;
    this.readyState = 2;
    post("ws-close", { socketId: this._id, code: code || 1000, reason: reason || "" });
  };
  RewriteWebSocket.prototype.addEventListener = EventTarget.prototype.addEventListener;
  RewriteWebSocket.prototype.removeEventListener = EventTarget.prototype.removeEventListener;
  RewriteWebSocket.prototype.dispatchEvent = EventTarget.prototype.dispatchEvent;
  window.WebSocket = RewriteWebSocket;

  window.addEventListener("message", function (ev) {
    var d = ev.data;
    if (!d || typeof d !== "object") return;
    if (ev.source !== PARENT && ev.source !== window.top) return;
    if (d.kind === "rw:fetch-result") {
      var handler = pending.get(d.id);
      if (handler) { pending.delete(d.id); handler(d); }
    } else if (d.kind === "rw:ws-event") {
      var sock = sockets.get(d.socketId);
      if (!sock) return;
      if (d.event === "open") {
        sock.readyState = 1;
        sock.protocol = d.protocol || "";
        sock.extensions = d.extensions || "";
        sock._fire("open");
      } else if (d.event === "message") {
        if (d.text !== undefined) sock._fire("message", d.text);
        else if (sock.binaryType === "arraybuffer") sock._fire("message", d.bytes);
        else sock._fire("message", new Blob([d.bytes]));
      } else if (d.event === "error") {
        sock._fire("error");
      } else if (d.event === "close") {
        sock.readyState = 3;
        sockets.delete(d.socketId);
        sock._fire("close", d);
      }
    }
  });

  document.addEventListener("click", function (ev) {
    if (ev.defaultPrevented) return;
    var target = ev.target;
    if (!target || typeof target.closest !== "function") return;
    var anchor = target.closest("a[href]");
    if (!anchor) return;
    var href = anchor.getAttribute("href") || "";
    if (!href || href.charAt(0) === "#" || /^javascript:/i.test(href)) return;
    var url = resolveUrl(href);
    if (!isHttp(url)) return;
    if (isAdHref(url)) { ev.preventDefault(); return; }
    var blank = anchor.target === "_blank" || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button === 1;
    var named = anchor.target && anchor.target !== "_self" && anchor.target !== "_parent" && anchor.target !== "_top" && anchor.target !== "_blank";
    if (named) return;
    ev.preventDefault();
    if (blank) post("open", { url: url });
    else post("navigate", { url: url });
  }, false);

  document.addEventListener("submit", function (ev) {
    if (ev.defaultPrevented) return;
    var form = ev.target;
    if (!form || typeof form.getAttribute !== "function") return;
    ev.preventDefault();
    var url = resolveUrl(form.getAttribute("action") || virtualUrl);
    var method = String(form.getAttribute("method") || "GET").toUpperCase();
    var fd;
    try { fd = new FormData(form); } catch (e) { post("navigate", { url: url }); return; }
    var submitter = ev.submitter;
    if (submitter && submitter.name) { try { fd.append(submitter.name, submitter.value || ""); } catch (e) {} }
    serializeBody(fd).then(function (ser) {
      var entries = ser.form || [];
      if (method === "GET") {
        var params = new URLSearchParams();
        entries.forEach(function (pair) { if (!pair[1].file) params.append(pair[0], pair[1].text); });
        var target = url.split("?")[0] + "?" + params.toString();
        post("navigate", { url: target });
      } else {
        post("navigate-post", { url: url, method: method, entries: entries });
      }
    });
  }, false);

  var nativePushState = window.history.pushState.bind(window.history);
  var nativeReplaceState = window.history.replaceState.bind(window.history);
  function virtualise(state, unused, url) {
    if (url !== null && url !== undefined) virtualUrl = resolveUrl(String(url));
    post("urlchange", { url: virtualUrl });
  }
  try {
    window.history.pushState = function (state, unused, url) { virtualise(state, unused, url); };
    window.history.replaceState = function (state, unused, url) { virtualise(state, unused, url); };
  } catch (e) {}
  window.addEventListener("hashchange", function () {
    try {
      var next = new URL(virtualUrl);
      next.hash = window.location.hash;
      virtualUrl = next.href;
      post("urlchange", { url: virtualUrl });
    } catch (e) {}
  });

  window.open = function (url) {
    if (url && !isAdHref(String(url))) post("open", { url: resolveUrl(String(url)) });
    return null;
  };

  try {
    Object.defineProperty(document, "baseURI", { value: origin + "/", configurable: true });
  } catch (e) {}
  void nativePushState; void nativeReplaceState; void origin;
})`;

// ---- parent side ----------------------------------------------------------------

type RpcFormEntry = [string, { text: string } | { file: true; name: string; type: string; bytes: ArrayBuffer }];

function formFromEntries(entries: RpcFormEntry[]): FormData {
  const form = new FormData();
  for (const [name, value] of entries) {
    if ("file" in value) form.append(name, new File([value.bytes], value.name, { type: value.type }));
    else form.append(name, value.text);
  }
  return form;
}

const liveFrames = new Set<RewriteFrame>();
let listening = false;

function ensureListener(): void {
  if (listening) return;
  listening = true;
  window.addEventListener("message", (event: MessageEvent) => {
    const source = event.source as Window | null;
    if (!source) return;
    for (const frame of [...liveFrames]) {
      if (!frame.iframe.isConnected) {
        liveFrames.delete(frame);
        frame.dispose();
        continue;
      }
      // The sender may be the frame itself or a rewritten iframe nested in it.
      let cursor: Window | null = source;
      let owned = false;
      for (let hops = 0; cursor && hops < 8; hops++) {
        if (cursor === frame.iframe.contentWindow) {
          owned = true;
          break;
        }
        try {
          cursor = cursor.parent;
        } catch {
          break;
        }
        if (cursor === source) break;
      }
      if (owned) {
        frame.handleMessage(event.data, source);
        return;
      }
    }
  });
}

function errorDocument(url: string, message: string): string {
  const escape = (text: string) =>
    text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>couldn't load</title>` +
    `<style>body{font-family:system-ui,sans-serif;background:#111;color:#ddd;display:grid;place-items:center;height:100vh;margin:0}` +
    `main{text-align:center;max-width:440px;padding:24px}code{color:#888;word-break:break-all}` +
    `button{background:#fff;color:#000;border:0;border-radius:999px;padding:10px 22px;font-size:15px;cursor:pointer}</style></head>` +
    `<body><main><h1>this page didn't load</h1><p><code>${escape(url)}</code></p><p>${escape(message)}</p>` +
    `<button onclick="window.parent.postMessage({kind:'rw:navigate',url:${JSON.stringify(url)}},'*')">try again</button></main></body></html>`
  );
}

/**
 * One rewritten frame: the part of the browser engine's Frame surface that
 * tabs and the game player use (go/back/forward/reload), backed by blob
 * documents instead of a service worker.
 */
export class RewriteFrame {
  readonly element: HTMLIFrameElement;
  private readonly hooks: { onUrl?: (url: string) => void };
  private stack: string[] = [];
  private index = -1;
  private blobs: string[] = [];
  private abort: AbortController | null = null;
  private loadSeq = 0;
  private fetches = new Map<string, AbortController>();
  private sockets = new Map<string, WebSocket>();
  private sourceIds = new WeakMap<Window, number>();
  private nextSourceId = 1;

  constructor(
    readonly iframe: HTMLIFrameElement,
    hooks: { onUrl?: (url: string) => void } = {},
  ) {
    this.element = iframe;
    this.hooks = hooks;
    ensureListener();
    liveFrames.add(this);
  }

  go(url: string): void {
    this.stack.length = this.index + 1;
    this.stack.push(url);
    this.index = this.stack.length - 1;
    this.hooks.onUrl?.(url);
    void this.load(url);
  }

  back(): void {
    if (this.index <= 0) return;
    this.index -= 1;
    const url = this.stack[this.index]!;
    this.hooks.onUrl?.(url);
    void this.load(url);
  }

  forward(): void {
    if (this.index >= this.stack.length - 1) return;
    this.index += 1;
    const url = this.stack[this.index]!;
    this.hooks.onUrl?.(url);
    void this.load(url);
  }

  reload(): void {
    const url = this.stack[this.index];
    if (url) void this.load(url);
  }

  dispose(): void {
    liveFrames.delete(this);
    this.abort?.abort();
    for (const socket of this.sockets.values()) socket.close();
    this.sockets.clear();
    for (const blob of this.blobs) URL.revokeObjectURL(blob);
    this.blobs = [];
  }

  private key(source: Window, id: number): string {
    let assigned = this.sourceIds.get(source);
    if (assigned === undefined) {
      assigned = this.nextSourceId++;
      this.sourceIds.set(source, assigned);
    }
    return `${assigned}:${id}`;
  }

  private setSrc(src: string, blobs: string[]): void {
    const previous = this.blobs;
    this.blobs = [...blobs, ...(src.startsWith("blob:") ? [src] : [])];
    this.iframe.src = src;
    if (previous.length) {
      // The old document may still be finishing a load from its blobs.
      window.setTimeout(() => previous.forEach((blob) => URL.revokeObjectURL(blob)), 1000);
    }
  }

  private async load(url: string, init: { method?: string; body?: BodyInit } = {}): Promise<void> {
    const seq = ++this.loadSeq;
    this.abort?.abort();
    const controller = new AbortController();
    this.abort = controller;
    try {
      const response = await defaultFetch(url, { ...init, signal: controller.signal });
      if (seq !== this.loadSeq) return;
      const finalUrl = response.url || url;
      if (finalUrl !== url) {
        this.stack[this.index] = finalUrl;
        this.hooks.onUrl?.(finalUrl);
      }
      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      if (contentType.includes("text/html") || contentType.includes("application/xhtml") || contentType === "") {
        const html = await response.text();
        if (seq !== this.loadSeq) return;
        const blobs: string[] = [];
        const rewritten = await rewriteHtml(html, finalUrl, defaultFetch, 0, blobs);
        if (seq !== this.loadSeq) {
          blobs.forEach((blob) => URL.revokeObjectURL(blob));
          return;
        }
        const page = URL.createObjectURL(new Blob([rewritten], { type: "text/html" }));
        this.setSrc(page, blobs);
      } else {
        this.setSrc(finalUrl, []);
      }
    } catch (error) {
      if (seq !== this.loadSeq || controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : String(error);
      const page = URL.createObjectURL(
        new Blob([errorDocument(url, message)], { type: "text/html" }),
      );
      this.setSrc(page, []);
    }
  }

  handleMessage(data: unknown, source: Window): void {
    if (!data || typeof data !== "object") return;
    const msg = data as Record<string, unknown>;
    if (typeof msg.kind !== "string" || !msg.kind.startsWith("rw:")) return;
    switch (msg.kind) {
      case "rw:fetch": {
        const id = Number(msg.id);
        const key = this.key(source, id);
        const controller = new AbortController();
        this.fetches.set(key, controller);
        const headers = new Headers();
        for (const pair of (msg.headers as [string, string][] | undefined) ?? []) {
          if (Array.isArray(pair)) headers.append(pair[0], pair[1]);
        }
        const init: RequestInit = {
          method: String(msg.method || "GET"),
          headers,
          signal: controller.signal,
        };
        if (Array.isArray(msg.form)) init.body = formFromEntries(msg.form as RpcFormEntry[]);
        else if (msg.hasBody) init.body = msg.body as ArrayBuffer;
        const reply = (payload: Record<string, unknown>) => {
          this.fetches.delete(key);
          try {
            source.postMessage(payload, "*", payload.body ? [payload.body as ArrayBuffer] : []);
          } catch {
            // frame is gone
          }
        };
        if (adsBlocked() && isAdUrl(String(msg.url))) {
          reply({
            kind: "rw:fetch-result",
            id,
            ok: true,
            status: 204,
            statusText: "No Content",
            headers: [],
            body: new ArrayBuffer(0),
          });
          break;
        }
        defaultFetch(String(msg.url), init).then(
          async (response) => {
            const body = await response.arrayBuffer().catch(() => new ArrayBuffer(0));
            const responseHeaders: [string, string][] = [];
            response.headers.forEach((value, name) => responseHeaders.push([name, value]));
            reply({
              kind: "rw:fetch-result",
              id,
              ok: true,
              status: response.status,
              statusText: response.statusText,
              headers: responseHeaders,
              body,
            });
          },
          (error: unknown) => {
            reply({
              kind: "rw:fetch-result",
              id,
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            });
          },
        );
        break;
      }
      case "rw:fetch-abort": {
        this.fetches.get(this.key(source, Number(msg.id)))?.abort();
        break;
      }
      case "rw:navigate": {
        const url = String(msg.url || "");
        if (isHttp(url) && !(adsBlocked() && isAdUrl(url))) this.go(url);
        break;
      }
      case "rw:navigate-post": {
        const url = String(msg.url || "");
        if (!isHttp(url) || (adsBlocked() && isAdUrl(url))) break;
        this.stack.length = this.index + 1;
        this.stack.push(url);
        this.index = this.stack.length - 1;
        this.hooks.onUrl?.(url);
        void this.load(url, {
          method: String(msg.method || "POST"),
          body: formFromEntries((msg.entries as RpcFormEntry[] | undefined) ?? []),
        });
        break;
      }
      case "rw:open": {
        const url = String(msg.url || "");
        if (isHttp(url) && !(adsBlocked() && isAdUrl(url))) openInBrowser(url);
        break;
      }
      case "rw:urlchange": {
        const url = String(msg.url || "");
        if (url && this.index >= 0) {
          this.stack[this.index] = url;
          this.hooks.onUrl?.(url);
        }
        break;
      }
      case "rw:ws-open": {
        if (adsBlocked() && isAdUrl(String(msg.url))) {
          try {
            source.postMessage(
              { kind: "rw:ws-event", socketId: msg.socketId, event: "close", code: 1006, reason: "blocked" },
              "*",
            );
          } catch {
            // frame is gone
          }
          break;
        }
        const key = this.key(source, Number(msg.socketId));
        let socket: WebSocket;
        try {
          const protocols = (msg.protocols as string[] | undefined) ?? [];
          socket = protocols.length ? new WebSocket(String(msg.url), protocols) : new WebSocket(String(msg.url));
        } catch {
          break;
        }
        this.sockets.set(key, socket);
        const send = (payload: Record<string, unknown>) => {
          try {
            source.postMessage(payload, "*", payload.bytes ? [payload.bytes as ArrayBuffer] : []);
          } catch {
            // frame is gone
          }
        };
        socket.addEventListener("open", () =>
          send({ kind: "rw:ws-event", socketId: msg.socketId, event: "open", protocol: socket.protocol, extensions: socket.extensions }),
        );
        socket.addEventListener("message", (event) => {
          if (typeof event.data === "string") {
            send({ kind: "rw:ws-event", socketId: msg.socketId, event: "message", text: event.data });
          } else if (event.data instanceof ArrayBuffer) {
            send({ kind: "rw:ws-event", socketId: msg.socketId, event: "message", bytes: event.data });
          } else if (event.data instanceof Blob) {
            void event.data.arrayBuffer().then((bytes) =>
              send({ kind: "rw:ws-event", socketId: msg.socketId, event: "message", bytes }),
            );
          }
        });
        socket.addEventListener("error", () => send({ kind: "rw:ws-event", socketId: msg.socketId, event: "error" }));
        socket.addEventListener("close", (event) => {
          this.sockets.delete(key);
          send({ kind: "rw:ws-event", socketId: msg.socketId, event: "close", code: event.code, reason: event.reason });
        });
        break;
      }
      case "rw:ws-send": {
        const socket = this.sockets.get(this.key(source, Number(msg.socketId)));
        try {
          if (typeof msg.text === "string") socket?.send(msg.text);
          else if (msg.bytes instanceof ArrayBuffer) socket?.send(msg.bytes);
        } catch {
          // socket already closed
        }
        break;
      }
      case "rw:ws-close": {
        const socket = this.sockets.get(this.key(source, Number(msg.socketId)));
        try {
          socket?.close(Number(msg.code) || 1000, String(msg.reason || ""));
        } catch {
          // already closed
        }
        break;
      }
      default:
        break;
    }
  }
}

/** The Engine used when service workers cannot start: Scramjet's whole surface, rewrite-backed. */
export function createRewriteEngine(): Engine {
  let instance: Engine | null = null;
  const build = (): Engine => ({
    controller: null,
    sapphire: null,
    createFrame(iframe: HTMLIFrameElement, tabId: string): Frame {
      const frame = new RewriteFrame(iframe, {
        onUrl: (url) => {
          stopLoading(tabId);
          updateTab(tabId, { url });
        },
      });
      registerFrame(tabId, { frame, iframe });
      return frame;
    },
    proxyFrame(iframe: HTMLIFrameElement, url: string): Frame {
      const frame = new RewriteFrame(iframe);
      frame.go(url);
      return frame;
    },
  });
  return {
    get controller() {
      return instance?.controller ?? null;
    },
    get sapphire() {
      return instance?.sapphire ?? null;
    },
    createFrame(iframe: HTMLIFrameElement, tabId: string): Frame {
      instance ??= build();
      return instance.createFrame(iframe, tabId);
    },
    proxyFrame(iframe: HTMLIFrameElement, url: string): Frame {
      instance ??= build();
      return instance.proxyFrame(iframe, url);
    },
  };
}
