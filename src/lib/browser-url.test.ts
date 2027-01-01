import {
  INTERNAL_HOME,
  PROTOCOL,
  fillHistoryUrl,
  getFullscreenTarget,
  getFavicon,
  getInternalPath,
  hostnameOf,
  isInternal,
  normalizeUrl,
  resolveUrl,
  resolveWispServer,
  toggleFullscreen,
  wispForTransport,
} from "./browser-url";

it("getFullscreenTarget returns the active tab's iframe element", () => {
  const iframe = { requestFullscreen() {} };

  expect(getFullscreenTarget({ frame: { element: iframe } })).toBe(iframe);
  expect(getFullscreenTarget({ frame: null })).toBe(null);
  expect(getFullscreenTarget(null)).toBe(null);
});

it("toggleFullscreen enters the active iframe and exits the current fullscreen element", async () => {
  const doc: { fullscreenElement: unknown; exitFullscreen(): Promise<void> } = {
    fullscreenElement: null,
    async exitFullscreen() { this.fullscreenElement = null; },
  };
  const iframe = {
    async requestFullscreen() { doc.fullscreenElement = iframe; },
  };

  await toggleFullscreen(doc, iframe);
  expect(doc.fullscreenElement).toBe(iframe);

  await toggleFullscreen(doc, iframe);
  expect(doc.fullscreenElement).toBe(null);
});

it("toggleFullscreen safely ignores tabs without an iframe", async () => {
  const doc = { fullscreenElement: null };

  await toggleFullscreen(doc, null);

  expect(doc.fullscreenElement).toBe(null);
});

it("normalizeUrl rewrites the protocols older builds wrote to storage", () => {
  expect(normalizeUrl("whirl://home")).toBe("breeze://home");
  expect(normalizeUrl("swift://home")).toBe("breeze://home");
  expect(normalizeUrl("breeze://home")).toBe("breeze://home");
  expect(normalizeUrl("https://example.com")).toBe("https://example.com");
});

it("isInternal and getInternalPath split breeze:// urls", () => {
  expect(isInternal("breeze://home")).toBe(true);
  expect(isInternal("https://example.com")).toBe(false);
  expect(getInternalPath("breeze://home")).toBe("home");
  expect(getInternalPath("breeze://home/")).toBe("home");
});

it("resolveUrl passes through urls that already carry a scheme", () => {
  expect(resolveUrl("https://example.com")).toBe("https://example.com");
  expect(resolveUrl("http://example.com/a?b=c")).toBe("http://example.com/a?b=c");
  expect(resolveUrl("breeze://home")).toBe("breeze://home");
});

it("resolveUrl treats bare domains as https", () => {
  expect(resolveUrl("example.com")).toBe("https://example.com");
  expect(resolveUrl("www.youtube.com")).toBe("https://www.youtube.com");
  expect(resolveUrl("example.co.uk/path")).toBe("https://example.co.uk/path");
  expect(resolveUrl("localhost:8231")).toBe("https://localhost:8231");
});

it("resolveUrl sends everything else to the search engine", () => {
  expect(resolveUrl("how do magnets work")).toBe("https://www.google.com/search?q=how%20do%20magnets%20work");
  // A dotted string with a space is a query, not a domain.
  expect(resolveUrl("example.com is down")).toBe("https://www.google.com/search?q=example.com%20is%20down");
  expect(resolveUrl("cats", "DuckDuckGo")).toBe("https://duckduckgo.com/?q=cats");
  // Unknown engines fall back rather than throwing.
  expect(resolveUrl("cats", "Nonsense")).toBe("https://www.google.com/search?q=cats");
});

it("resolveUrl maps the internal route name to the breeze protocol", () => {
  expect(resolveUrl("home")).toBe(INTERNAL_HOME);
  expect(INTERNAL_HOME).toBe(PROTOCOL + "home");
});

it("resolveUrl ignores surrounding whitespace and empty input", () => {
  expect(resolveUrl("  example.com  ")).toBe("https://example.com");
  expect(resolveUrl("")).toBe("");
  expect(resolveUrl("   ")).toBe("");
});

it("hostnameOf strips the scheme and leading www", () => {
  expect(hostnameOf("https://www.youtube.com/watch?v=1")).toBe("youtube.com");
  expect(hostnameOf("example.com")).toBe("example.com");
  expect(hostnameOf("breeze://home")).toBe("breeze://home");
});

it("getFavicon asks duckduckgo, which serves icons without a white backplate", () => {
  expect(getFavicon("https://www.youtube.com/watch")).toBe("https://icons.duckduckgo.com/ip3/youtube.com.ico");
  expect(getFavicon("breeze://home")).toBe("");
});

it("resolveWispServer uses anura in development and same-origin /wind/ in production", () => {
  expect(resolveWispServer({ protocol: "http:", hostname: "localhost", host: "localhost:8231" })).toBe("wss://anura.pro/");
  expect(resolveWispServer({ protocol: "http:", hostname: "127.0.0.1", host: "127.0.0.1:8231" })).toBe("wss://anura.pro/");
  expect(resolveWispServer({ protocol: "https:", hostname: "breeze.app", host: "breeze.app" })).toBe("wss://breeze.app/wind/");
  // A plain-http deployment must not be handed a wss:// url it cannot open.
  expect(resolveWispServer({ protocol: "http:", hostname: "box.lan", host: "box.lan:8080" })).toBe("ws://box.lan:8080/wind/");
});

it("wispForTransport gives libcurl the trailing slash it requires and leaves epoxy's url as typed", () => {
  expect(wispForTransport("wss://wisp.example/wisp", "libcurl")).toBe("wss://wisp.example/wisp/");
  expect(wispForTransport("wss://wisp.example/wisp/", "libcurl")).toBe("wss://wisp.example/wisp/");
  expect(wispForTransport("wss://wisp.example/wisp", "epoxy")).toBe("wss://wisp.example/wisp");
});

it("fillHistoryUrl supplies the current url when a history call omits it", () => {
  const href = "https://aether.ist/";
  const state = { idx: 0 };

  // React Router's createBrowserHistory calls replaceState(state, "") on boot.
  expect(fillHistoryUrl([state, ""], href)).toEqual([state, "", href]);
  expect(fillHistoryUrl([state, "", undefined], href)).toEqual([state, "", href]);
  expect(fillHistoryUrl([state, "", null], href)).toEqual([state, "", href]);
  expect(fillHistoryUrl([state], href)).toEqual([state, "", href]);
});

it("fillHistoryUrl leaves an explicit url alone, including the empty string", () => {
  const href = "https://aether.ist/";
  expect(fillHistoryUrl([{}, "", "/discover"], href)).toEqual([{}, "", "/discover"]);
  // "" is a real relative url (the current document), not a missing one.
  expect(fillHistoryUrl([{}, "", ""], href)).toEqual([{}, "", ""]);
  const url = new URL("https://aether.ist/movies");
  expect(fillHistoryUrl([{}, "", url], href)).toEqual([{}, "", url]);
});

it("resolveWispServer prefers a valid override over the environment default", () => {
  const prod = { protocol: "https:", hostname: "breeze.app", host: "breeze.app" };
  const dev = { protocol: "http:", hostname: "localhost", host: "localhost:8231" };

  expect(resolveWispServer(prod, "wss://wisp.example.com/")).toBe("wss://wisp.example.com/");
  expect(resolveWispServer(dev, "ws://127.0.0.1:9000/")).toBe("ws://127.0.0.1:9000/");
  // Blank or non-websocket overrides are ignored rather than breaking the proxy.
  expect(resolveWispServer(prod, "")).toBe("wss://breeze.app/wind/");
  expect(resolveWispServer(prod, "https://wisp.example.com/")).toBe("wss://breeze.app/wind/");
  expect(resolveWispServer(dev, undefined)).toBe("wss://anura.pro/");
});

it("resolveWispServer uses the configured backend between the override and the default", () => {
  const prod = { protocol: "https:", hostname: "cdn.example", host: "cdn.example" };
  expect(resolveWispServer(prod, "", "wss://a.example/wind/")).toBe("wss://a.example/wind/");
  expect(resolveWispServer(prod, "wss://mine/", "wss://a.example/wind/")).toBe("wss://mine/");
  expect(resolveWispServer(prod, "", "")).toBe("wss://cdn.example/wind/");
});

