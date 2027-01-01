import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";
import type { Game } from "../lib/games";
import { navigation } from "../app/useDocumentBehaviours";
import { libraryStore } from "../stores/library";
import { updateSettings } from "../stores/settings";
import { closeGame, openGame, uiStore } from "../stores/ui";
import { buildGameDownload, GamePlayer, gameLaunchPlan } from "./GamePlayer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const local: Game = { id: "2048", name: "2048", path: "2048/index.html", img: "http://x/2048.png", source: "games" };
const port: Game = { id: "wp:1", name: "Port", path: "", webportUrl: "https://wasm.rip/g/1/", source: "webports" };

// The SW-free rewriting engine fetches through staticFetch; fail fast so a
// proxied webport settles on the engine's error document in tests.
vi.mock("../lib/static-net", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/static-net")>();
  return {
    ...actual,
    staticFetch: vi.fn(async () => {
      throw new TypeError("offline");
    }),
  };
});
const api = (path: string) => path.replace(/^\//, "");

describe("gameLaunchPlan", () => {
  it("plays a local game directly when the backend serves the page", () => {
    expect(gameLaunchPlan(local, { api: "" }, api)).toEqual({ kind: "direct", src: "games/2048/index.html" });
  });

  it("proxies a local game when the backend is remote", () => {
    expect(gameLaunchPlan(local, { api: "https://api.example" }, (p) => "https://api.example" + p)).toEqual({
      kind: "proxy",
      url: "https://api.example/games/2048/index.html",
    });
  });

  it("always proxies a webport, whatever the config", () => {
    expect(gameLaunchPlan(port, { api: "" }, api)).toEqual({ kind: "proxy", url: "https://wasm.rip/g/1/" });
    expect(gameLaunchPlan(port, { api: "https://api.example" }, api)).toEqual({ kind: "proxy", url: "https://wasm.rip/g/1/" });
  });
});

describe("buildGameDownload", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("saves the game's own page with a base pointing back at it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html><head></head><body>hi</body></html>")));
    const { html, fileName } = await buildGameDownload("Retro Bowl", "https://b.example/games/rb/index.html");
    expect(fileName).toBe("retro-bowl.html");
    expect(html).toContain('<head><base href="https://b.example/games/rb/index.html">');
    expect(html).not.toContain("<iframe");
  });

  it("falls back to a framed launcher when the page cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("cors"); }));
    const { html } = await buildGameDownload("Port", "https://wasm.rip/g/1/");
    expect(html).toContain('<iframe src="https://wasm.rip/g/1/"');
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    expect((await buildGameDownload("Port", "https://wasm.rip/g/1/")).html).toContain("<iframe");
  });
});

describe("<GamePlayer/>", () => {
  let page: HTMLDivElement;
  let overlay: HTMLDivElement;
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    page = document.createElement("div");
    page.id = "root";
    overlay = document.createElement("div");
    overlay.id = "overlay-root";
    host = document.createElement("div");
    page.append(host);
    document.body.append(page, overlay);
    root = createRoot(host);
    await act(async () => root.render(<GamePlayer />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    page.remove();
    overlay.remove();
  });

  it("renders nothing until a game is set", () => {
    expect(overlay.querySelector(".game-player")).toBeNull();
    expect(page.hasAttribute("inert")).toBe(false);
  });

  it("frames a local game with the legacy attributes, records it, and inerts the page", async () => {
    await act(async () => openGame(local));
    const dialog = overlay.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute("aria-label")).toBe("2048");
    const frame = overlay.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toMatch(/games\/2048\/index\.html$/);
    expect(frame.getAttribute("allow")).toBe("autoplay; fullscreen; gamepad");
    expect(frame.getAttribute("sandbox")).toContain("allow-same-origin");
    expect(page.hasAttribute("inert")).toBe(true);
    expect(libraryStore.get().recents[0]).toMatchObject({ kind: "game", id: "2048", title: "2048", image: "http://x/2048.png" });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Close game");
  });

  it("hears the panic key from inside a same-origin game frame", async () => {
    const replace = vi.spyOn(navigation, "replace").mockImplementation(() => {});
    updateSettings({ panicKey: "F9", panicUrl: "https://example.com/" });
    await act(async () => openGame(local));
    const frame = overlay.querySelector("iframe")!;
    frame.dispatchEvent(new Event("load"));
    frame.contentWindow!.document.dispatchEvent(new KeyboardEvent("keydown", { key: "F9", bubbles: true, cancelable: true }));
    expect(replace).toHaveBeenCalledWith(window.top, "https://example.com/");
    replace.mockRestore();
  });

  it("starts a webport through the rewriting fallback when no service worker can start", async () => {
    // jsdom has no service worker: ensureEngine() resolves with the SW-free
    // rewriting engine, so the port is framed (settling on the engine's
    // error document because staticFetch is mocked offline) with no alert.
    const create = (URL as { createObjectURL?: unknown }).createObjectURL;
    const revoke = (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
    (URL as { createObjectURL: unknown }).createObjectURL = () => "blob:mock";
    (URL as { revokeObjectURL: unknown }).revokeObjectURL = () => {};
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await act(async () => openGame(port));
      const frame = overlay.querySelector<HTMLIFrameElement>("iframe");
      expect(frame).not.toBeNull();
      expect(frame!.getAttribute("sandbox")).toContain("allow-same-origin");
      expect(frame!.src).toBe("blob:mock");
      expect(overlay.querySelector('[role="alert"]')).toBeNull();
      expect(error).not.toHaveBeenCalledWith("[games] proxy failed:", expect.anything());
    } finally {
      error.mockRestore();
      (URL as { createObjectURL?: unknown }).createObjectURL = create;
      (URL as { revokeObjectURL?: unknown }).revokeObjectURL = revoke;
    }
  });

  it("Escape closes it and lifts the inert", async () => {
    await act(async () => openGame(local));
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(uiStore.get().gamePlayer).toBeNull();
    expect(overlay.querySelector(".game-player")).toBeNull();
    expect(page.hasAttribute("inert")).toBe(false);
  });

  it("the close button closes it, and the heart toggles the favourite", async () => {
    await act(async () => openGame(local));
    const heart = overlay.querySelector<HTMLButtonElement>(".game-bar-heart")!;
    await act(async () => heart.click());
    expect(libraryStore.get().favorites).toEqual(["2048"]);
    expect(heart.getAttribute("aria-pressed")).toBe("true");
    await act(async () => overlay.querySelector<HTMLButtonElement>("[data-game-close]")!.click());
    expect(uiStore.get().gamePlayer).toBeNull();
    await act(async () => closeGame());
  });
});
