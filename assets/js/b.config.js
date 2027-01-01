// Where the backend lives — or, on this static fork, where it doesn't.
//
// This repository is a static build of Breeze: there is no hosted server.
// window.breezeConfig therefore defaults to
//   { static: true, wispPool: [...public relays...], pulsar: {...} }
// and every root-relative "/api/..." fetch/XHR/beacon is routed to the
// in-browser API (window.__breezeStaticApi, registered by
// src/lib/static-api.ts) instead of the network; the browser proxy rides a
// public Wisp websocket relay or a Pulsar WebRTC tunnel (Settings > Proxy >
// Network). A pre-set window.breezeConfig (the old same-origin/CDN builds)
// can still override pieces: setting `static: false` with an `api` restores
// the hosted behaviour below, untouched.
//
// Wrapped so its helpers are not page globals: classic scripts share one scope.

(function () {
  const config = window.breezeConfig || {};

  // Static fork defaults. Keep the Wisp pool in step with
  // DEFAULT_WISP_SERVERS in src/lib/browser-url.ts (wss://anura.pro and the
  // mathematics.* relays are the long-lived public endpoints carried over
  // from backends.json; truffled.lol is a community relay).
  if (config.static === undefined) config.static = true;
  if (!Array.isArray(config.wispPool) || !config.wispPool.length) {
    config.wispPool = [
      "wss://anura.pro/",
      "wss://truffled.lol/wisp/",
      "wss://mathematics.kristenblackburnvolleyballcamps.com/wind/",
      "wss://mathematics.southpadreislandkiteboarding.com/wind/",
      "wss://mathematics.bananadogstore.com/wind/",
      "wss://mathematics.aplusmartialarts-templehills.com/wind/",
      "wss://mathematics.actingoutdoor.com/wind/",
      "wss://mathematics.restorecounselingcenter.org/wind/",
    ];
  }
  if (!config.pulsar || typeof config.pulsar !== "object") {
    config.pulsar = { host: "216.250.119.217", port: 4393 };
  }

  // Hosted-build pool plumbing, kept for a config that opts back into it.
  config.pool = Array.isArray(config.pool) ? config.pool : [];
  config.api = config.api || config.pool[0]?.api || "";
  config.wisp = config.wisp || config.pool[0]?.wisp || "";
  window.breezeConfig = config;

  // "/api/x" -> "<api>/api/x". Anything that is not a root-relative path
  // (absolute urls, blob:, data:, "//host") passes through, so it is safe to
  // wrap values that may already be absolute. On the static build api stays
  // empty and the path is returned unchanged for the in-browser API to take.
  window.breezeApi = function breezeApi(path) {
    if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return path;
    return (config.api || "").replace(/\/+$/, "") + path;
  };

  // Reroute every root-relative "/api/..." (and, statically, "/games/...")
  // request, not only the call sites that remember to use breezeApi: fetch,
  // XHR and beacons all pass through here.
  const API_PATH = /^\/api\//;
  const STATIC_PATH = /^\/(api|games)\//;

  const staticHandler = () => (typeof window.__breezeStaticApi === "function" ? window.__breezeStaticApi : null);

  async function staticFetch(path, init) {
    const handler = staticHandler();
    if (!handler) throw new Error("the in-browser API is not ready yet");
    const response = await handler(path, init);
    if (!response) throw new Error(`no static route for ${path}`);
    return response;
  }

  function staticInitFromRequest(request, init) {
    // Clone the caller's init onto a plain object the handler understands.
    const merged = { ...(init || {}) };
    if (merged.method === undefined) merged.method = request.method;
    if (merged.headers === undefined && request.headers) merged.headers = request.headers;
    if (merged.signal === undefined && request.signal) merged.signal = request.signal;
    if (merged.body === undefined && request.method !== "GET" && request.method !== "HEAD") {
      merged.body = request.clone().body ?? undefined;
    }
    return merged;
  }

  if (config.static) {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (typeof Request !== "undefined" && input instanceof Request) {
        let url;
        try {
          url = new URL(input.url);
        } catch {
          return nativeFetch(input, init);
        }
        if (url.origin === location.origin && STATIC_PATH.test(url.pathname)) {
          return staticFetch(url.pathname + url.search, staticInitFromRequest(input, init));
        }
        return nativeFetch(input, init);
      }
      if (typeof input === "string" && STATIC_PATH.test(input)) {
        return staticFetch(input, init);
      }
      // breezeApi() on a static build returns "/api/..." unchanged, but a few
      // callers strip the slash; catch the relative form too.
      if (typeof input === "string" && /^(api|games)\//.test(input)) {
        return staticFetch("/" + input, init);
      }
      return nativeFetch(input, init);
    };

    if (navigator.sendBeacon) {
      const nativeBeacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url, data) => {
        if (typeof url === "string" && STATIC_PATH.test(url)) return true; // client-errors etc.: handled in-page, nothing to send
        return nativeBeacon(url, data);
      };
    }

    const nativeOpen = XMLHttpRequest.prototype.open;
    const nativeSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__breezeStaticUrl = typeof url === "string" ? url : String(url);
      this.__breezeStaticMethod = method;
      return nativeOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (body) {
      const url = this.__breezeStaticUrl;
      if (config.static && typeof url === "string" && STATIC_PATH.test(url)) {
        const xhr = this;
        const set = (prop, value) => {
          try {
            Object.defineProperty(xhr, prop, { value, configurable: true });
          } catch {
            // read-only in this browser: readyState/status still update below
          }
        };
        set("readyState", 2);
        staticFetch(url, { method: this.__breezeStaticMethod || "GET", body: body ?? undefined })
          .then(async (response) => {
            const text = await response.text();
            set("status", response.status);
            set("statusText", response.statusText || "");
            set("responseText", text);
            try {
              set("response", JSON.parse(text));
            } catch {
              set("response", text);
            }
            set("readyState", 4);
            xhr.dispatchEvent(new Event("load"));
            xhr.dispatchEvent(new Event("loadend"));
          })
          .catch((error) => {
            set("readyState", 4);
            xhr.dispatchEvent(new ErrorEvent("error", { error }));
            xhr.dispatchEvent(new Event("loadend"));
          });
        return;
      }
      return nativeSend.call(this, body);
    };
  } else if (config.api || config.pool.length) {
    // Hosted behaviour, unchanged from upstream: rewrite to the backend host.
    const rewrite = (input) => (typeof input === "string" && API_PATH.test(input) ? window.breezeApi(input) : input);

    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (typeof Request !== "undefined" && input instanceof Request) {
        const url = new URL(input.url);
        if (url.origin === location.origin && API_PATH.test(url.pathname)) {
          return nativeFetch(new Request(window.breezeApi(url.pathname + url.search), input), init);
        }
        return nativeFetch(input, init);
      }
      return nativeFetch(rewrite(input), init);
    };

    if (navigator.sendBeacon) {
      const nativeBeacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url, data) => nativeBeacon(rewrite(url), data);
    }

    const nativeOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      return nativeOpen.call(this, method, rewrite(typeof url === "string" ? url : String(url)), ...rest);
    };
  }

  // With several hosted backends, settle on the first that answers a manga
  // search (it exercises the whole API, where /healthz only proves the host
  // is up), unless Settings pinned one. Static builds skip this entirely:
  // the Wisp/Pulsar choice is Settings > Proxy > Network, probed at engine
  // start (src/pages/browser/static-transport.ts).
  const SERVER_KEY = "breeze.server";
  let pinned = -1;
  try {
    const saved = Number(localStorage.getItem(SERVER_KEY) ?? "");
    if (Number.isInteger(saved) && saved >= 0 && saved < config.pool.length) pinned = saved;
  } catch {
    // storage can be blocked; auto is fine
  }
  config.server = pinned;

  async function probe(entry) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(entry.api.replace(/\/+$/, "") + "/api/manga/pill/search?title=naruto&page=1", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(String(response.status));
      const body = await response.json();
      if (!Array.isArray(body?.items) || !body.items.length) throw new Error("empty");
      return entry;
    } finally {
      clearTimeout(timer);
    }
  }

  const use = (entry) => {
    config.api = entry.api;
    config.wisp = entry.wisp || config.wisp;
  };

  config.ready = Promise.resolve();
  if (!config.static) {
    if (pinned >= 0) {
      use(config.pool[pinned]);
    } else if (config.pool.length > 1) {
      config.ready = Promise.any(config.pool.map(probe))
        .then(use)
        .catch(() => {});
    }
  }
})();
