import { configuredWisp, inLoaderFrame, LOADER_FRAME, loaderWorker, mirrorTitleToLoader, resetForTests, startLoaderLink, workingWisps } from "./loader";

type Posted = unknown[];

/** A navigator.serviceWorker whose controller is `script`, recording what is posted to it. */
function fakeServiceWorker(script: string | null) {
  const posted: Posted = [];
  const target = new EventTarget();
  const sw = Object.assign(target, {
    controller: script ? { scriptURL: script, postMessage: (data: unknown) => posted.push(data) } : null,
  });
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: sw });
  return { sw, posted, send: (data: unknown) => target.dispatchEvent(new MessageEvent("message", { data })) };
}

/** Makes this window a frame inside `parent`. */
function framedIn(parent: { postMessage: (data: unknown, origin: string) => void }) {
  return vi.spyOn(window, "parent", "get").mockReturnValue(parent as unknown as Window);
}

const previousConfig = window.breezeConfig;

beforeEach(() => {
  resetForTests();
  window.name = "";
});

afterEach(() => {
  window.breezeConfig = previousConfig;
  Reflect.deleteProperty(navigator, "serviceWorker");
  vi.restoreAllMocks();
});

const withLoader = (name = "q4n.js") => {
  window.breezeConfig = { api: "", wisp: "wss://pool.test/wind/", ready: Promise.resolve(), loader: name };
};

describe("loaderWorker", () => {
  it("names the loader only when the loader is what controls the page", () => {
    fakeServiceWorker(new URL("q4n.js", document.baseURI).href);
    expect(loaderWorker()).toBeNull();
    withLoader();
    expect(loaderWorker()).toBe("q4n.js");
    // The build opened whole from b/, under its own worker.
    fakeServiceWorker(new URL("b/serv05.js", document.baseURI).href);
    expect(loaderWorker()).toBeNull();
    fakeServiceWorker(null);
    expect(loaderWorker()).toBeNull();
  });
});

describe("inLoaderFrame", () => {
  it("is the named frame of a one-file copy, and nothing else", () => {
    expect(inLoaderFrame()).toBe(false);
    window.name = LOADER_FRAME;
    expect(inLoaderFrame()).toBe(false);
    framedIn({ postMessage() {} });
    expect(inLoaderFrame()).toBe(true);
    window.name = "something else";
    expect(inLoaderFrame()).toBe(false);
  });
});

describe("mirrorTitleToLoader", () => {
  it("hands the tab the title and icon, again whenever they change, once per change", async () => {
    const posted: Posted = [];
    framedIn({ postMessage: (data) => posted.push(data) });
    document.title = "breeze";
    const stop = mirrorTitleToLoader();
    expect(posted).toEqual([{ ld: "title", title: "breeze", icon: "" }]);
    document.title = "Classes";
    await Promise.resolve();
    expect(posted.at(-1)).toEqual({ ld: "title", title: "Classes", icon: "" });
    const count = posted.length;
    document.body.append(document.createElement("div"));
    await Promise.resolve();
    expect(posted.length).toBe(count);
    stop();
  });
});

describe("startLoaderLink", () => {
  it("does nothing off a loader copy", () => {
    const { posted } = fakeServiceWorker(new URL("sw.js", document.baseURI).href);
    const ask = vi.fn(() => false);
    startLoaderLink({ wisp: () => "wss://mine.test/", onSettingsChange: () => () => {}, ask })();
    expect(posted).toEqual([]);
  });

  it("says hello, and offers a reload once per tab when the worker has a newer build", () => {
    withLoader();
    const { send, posted } = fakeServiceWorker(new URL("q4n.js", document.baseURI).href);
    const ask = vi.fn(() => false);
    const stop = startLoaderLink({ wisp: () => "", onSettingsChange: () => () => {}, ask });
    expect(posted).toEqual([{ ld: "hello" }]);
    send({ ld: "progress" });
    expect(ask).not.toHaveBeenCalled();
    send({ ld: "update" });
    send({ ld: "update" });
    expect(ask).toHaveBeenCalledTimes(1);
    stop();
  });

  it("tells the worker the wisp server typed into Settings, when there is a valid one", () => {
    withLoader();
    const { posted } = fakeServiceWorker(new URL("q4n.js", document.baseURI).href);
    let typed = "not a url";
    let changed = () => {};
    startLoaderLink({
      wisp: () => typed,
      onSettingsChange: (listener) => {
        changed = listener;
        return () => {};
      },
    });
    expect(posted).toEqual([{ ld: "hello" }]);
    typed = "wss://mine.test/wind/";
    changed();
    changed();
    expect(posted).toEqual([{ ld: "hello" }, { ld: "wisp", url: "wss://mine.test/wind/" }]);
  });
});

describe("configuredWisp", () => {
  it("never stands in for an address typed into Settings", async () => {
    withLoader();
    fakeServiceWorker(new URL("q4n.js", document.baseURI).href);
    const SharedWorker = vi.fn();
    vi.stubGlobal("SharedWorker", SharedWorker);
    expect(await configuredWisp("wss://mine.test/", "wss://pool.test/wind/")).toBe("wss://pool.test/wind/");
    expect(SharedWorker).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("takes the prober's first working server on a loader copy, and tells the worker", async () => {
    withLoader();
    const { posted } = fakeServiceWorker(new URL("q4n.js", document.baseURI).href);
    const port = { onmessage: null as ((e: MessageEvent) => void) | null, postMessage: vi.fn() };
    vi.stubGlobal(
      "SharedWorker",
      vi.fn(function (this: { port: typeof port }, url: string, options: { name: string }) {
        expect(url).toBe(new URL("q4n.js", document.baseURI).href);
        expect(options).toEqual({ name: "ld" });
        this.port = port;
      }),
    );
    const pending = configuredWisp("", "wss://pool.test/wind/");
    expect(port.postMessage).toHaveBeenCalledWith({ ld: "probe" });
    port.onmessage?.(new MessageEvent("message", { data: { ld: "wisps", ok: ["wss://works.test/wind/"], done: false } }));
    expect(await pending).toBe("wss://works.test/wind/");
    expect(posted).toEqual([{ ld: "wisps", ok: ["wss://works.test/wind/"] }]);
    vi.unstubAllGlobals();
  });

  it("keeps the pool's pairing when this is not a loader copy", async () => {
    fakeServiceWorker(null);
    expect(await workingWisps()).toEqual([]);
    expect(await configuredWisp("", "wss://pool.test/wind/")).toBe("wss://pool.test/wind/");
  });
});
