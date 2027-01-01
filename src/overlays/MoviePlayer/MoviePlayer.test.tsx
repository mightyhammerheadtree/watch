import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { libraryStore } from "../../stores/library";
import { closeMovie, openMovie, uiStore } from "../../stores/ui";
import { fmtOffset, fmtTime, SeekRow } from "./controls";
import { MoviePlayer, playerTitle } from "./MoviePlayer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("fmtTime", () => {
  it("formats like the legacy player", () => {
    expect(fmtTime(0)).toBe("0:00");
    expect(fmtTime(65.9)).toBe("1:05");
    expect(fmtTime(3725)).toBe("1:02:05");
    expect(fmtTime(Number.NaN)).toBe("0:00");
    expect(fmtTime(-3)).toBe("0:00");
  });
});

describe("fmtOffset", () => {
  it("signs the caption timing offset", () => {
    expect(fmtOffset(0)).toBe("0.00s");
    expect(fmtOffset(1.25)).toBe("+1.25s");
    expect(fmtOffset(-0.5)).toBe("\u22120.50s");
  });
});

describe("<SeekRow/>", () => {
  it("commits on change without restarting the drag at the re-rendered position", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const onInput = vi.fn();
    const onCommit = vi.fn();
    act(() => root.render(<SeekRow time={49} duration={8000} value={6} onInput={onInput} onCommit={onCommit} />));
    const input = host.querySelector("input")!;

    input.value = "501";
    act(() => input.dispatchEvent(new Event("input", { bubbles: true })));
    expect(onInput).toHaveBeenCalledWith(501);

    // The commit re-renders the bar at the old time before React's own
    // change handling runs; that must not count as a new drag.
    input.value = "6";
    act(() => input.dispatchEvent(new Event("change", { bubbles: true })));
    expect(onCommit).toHaveBeenCalledWith(6);
    expect(onInput).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    host.remove();
  });
});

describe("playerTitle", () => {
  it("adds the episode code for a show", () => {
    expect(playerTitle({ type: "tv", id: 1, title: "Breaking Bad", season: 2, episode: 5 })).toBe("Breaking Bad S2E5");
    expect(playerTitle({ type: "movie", id: 1, title: "Fight Club" })).toBe("Fight Club");
  });
});

describe("<MoviePlayer/>", () => {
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
    await act(async () => root.render(<MoviePlayer />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    page.remove();
    overlay.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const loaderText = () => overlay.querySelector(".mp-loader-text")?.textContent;
  const press = (key: string) => act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });

  it("renders nothing until a title is set", () => {
    expect(overlay.querySelector(".movies-player")).toBeNull();
    expect(page.hasAttribute("inert")).toBe(false);
  });

  it("asks for the episode's streams, records it and says when none play", async () => {
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    const fetch = vi.fn(async (_url: string) => {
      await answered;
      return new Response(JSON.stringify({ streams: [], captions: [] }));
    });
    vi.stubGlobal("fetch", fetch);
    await act(async () => openMovie({ type: "tv", id: 1396, title: "Breaking Bad", season: 1, episode: 2, image: "http://img/p.jpg" }));
    expect(overlay.querySelector(".mp-title")?.textContent).toBe("Breaking Bad S1E2");
    expect(loaderText()).toBe("finding sources...");
    expect(page.hasAttribute("inert")).toBe(true);
    expect(document.activeElement).toBe(overlay.querySelector(".movies-player"));
    release();
    await flush();
    expect(fetch.mock.calls[0]?.[0]).toBe("api/movies/stream/tv/1396/1/2");
    expect(loaderText()).toBe("no playable stream found");
    expect(libraryStore.get().recents[0]).toMatchObject({ kind: "tv", id: "1396", title: "Breaking Bad", image: "http://img/p.jpg" });
  });

  it("shows the source's error line", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    await act(async () => openMovie({ type: "movie", id: 550, title: "Fight Club" }));
    await flush();
    expect(loaderText()).toBe("the source is not responding");
    expect(overlay.querySelector(".mp-spinner")).toBeNull();
  });

  it("closes on Escape, after a menu, and removes its document listeners", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ streams: [], captions: [] }))));
    const added = vi.spyOn(document, "addEventListener");
    const removed = vi.spyOn(document, "removeEventListener");
    await act(async () => openMovie({ type: "movie", id: 550, title: "Fight Club" }));
    await flush();
    const mine = (spy: typeof added) => spy.mock.calls.filter(([type]) => type === "keydown" || type === "fullscreenchange");
    expect(mine(added).map(([type]) => type).sort()).toEqual(["fullscreenchange", "keydown"]);

    await press("Escape");
    expect(uiStore.get().moviePlayer).toBeNull();
    expect(overlay.querySelector(".movies-player")).toBeNull();
    expect(page.hasAttribute("inert")).toBe(false);
    // Every listener added is removed with the same function.
    for (const [type, listener] of mine(added)) {
      expect(removed.mock.calls.some(([t, l]) => t === type && l === listener)).toBe(true);
    }
  });

  it("closes a menu before the player on Escape", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      streams: [{ url: "https://s/a.mp4", type: "file", providerName: "A" }, { url: "https://s/b.mp4", type: "file", providerName: "B" }],
      captions: [],
    }))));
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    await act(async () => openMovie({ type: "movie", id: 550, title: "Fight Club" }));
    await flush();
    const source = overlay.querySelector<HTMLButtonElement>('[data-control="clapperboard"]')!;
    await act(async () => source.click());
    expect([...overlay.querySelectorAll(".mp-menu-item")].map((item) => item.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    await press("Escape");
    expect(overlay.querySelector(".mp-menu")).toBeNull();
    expect(uiStore.get().moviePlayer).not.toBeNull();
    await act(async () => closeMovie());
  });

  it("falls back to the next source when a direct one fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      streams: [{ url: "https://s/a.mp4", type: "file", providerName: "A" }, { url: "https://s/b.mp4", type: "file", providerName: "B" }],
      captions: [],
    }))));
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    await act(async () => openMovie({ type: "movie", id: 550, title: "Fight Club" }));
    await flush();
    const video = overlay.querySelector("video")!;
    expect(video.getAttribute("src")).toBe("api/movies/proxy?url=https%3A%2F%2Fs%2Fa.mp4");
    await act(async () => { video.dispatchEvent(new Event("error")); });
    expect(video.getAttribute("src")).toBe("api/movies/proxy?url=https%3A%2F%2Fs%2Fb.mp4");
    // The server is asked once more; it has nothing new.
    await act(async () => { video.dispatchEvent(new Event("error")); });
    await flush();
    expect(loaderText()).toBe("stream error");
  });

  it("asks for more sources once when every one has failed", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ streams: [{ url: "https://s/a.mp4", type: "file", providerName: "A" }], captions: [] })))
      .mockImplementation(async () => new Response(JSON.stringify({
        streams: [{ url: "https://s/a.mp4", type: "file", providerName: "A" }, { url: "https://s/c.mp4", type: "file", providerName: "C", headers: { Referer: "https://c/" } }],
        captions: [],
      })));
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    await act(async () => openMovie({ type: "movie", id: 550, title: "Fight Club" }));
    await flush();
    const video = overlay.querySelector("video")!;
    await act(async () => { video.dispatchEvent(new Event("error")); });
    await flush();
    expect(video.getAttribute("src")).toBe(
      `api/movies/proxy?url=https%3A%2F%2Fs%2Fc.mp4&headers=${encodeURIComponent(JSON.stringify({ Referer: "https://c/" }))}`,
    );
  });
});
