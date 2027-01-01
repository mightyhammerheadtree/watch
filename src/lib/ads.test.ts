import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AD_COOLDOWN_MS, AD_GAME_LAUNCHES, AD_LAUNCHES_KEY, AD_STORAGE_KEY, installAds, noteGameLaunch, shouldShowAd } from "./ads";

describe("shouldShowAd", () => {
  it("waits the interval and never fires while a game is active", () => {
    expect(shouldShowAd({ now: 100_000, last: 0, gamesActive: false, intervalMs: 60_000 })).toBe(true);
    expect(shouldShowAd({ now: 100_000, last: 70_000, gamesActive: false, intervalMs: 60_000 })).toBe(false);
    expect(shouldShowAd({ now: 100_000, last: 0, gamesActive: true, intervalMs: 60_000 })).toBe(false);
  });

  it("fires exactly when the interval has elapsed", () => {
    expect(shouldShowAd({ now: 160_000, last: 100_000, gamesActive: false, intervalMs: 60_000 })).toBe(true);
    expect(shouldShowAd({ now: 159_999, last: 100_000, gamesActive: false, intervalMs: 60_000 })).toBe(false);
  });

  it("keeps the legacy cooldown and storage key", () => {
    expect(AD_COOLDOWN_MS).toBe(60_000);
    expect(AD_STORAGE_KEY).toBe("breeze.ads.last");
  });
});

describe("installAds", () => {
  let open: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    open = vi.fn();
    vi.stubGlobal("open", open);
    document.body.innerHTML = `<div id="plain">x</div><button data-island-key="games" id="games">g</button>`;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  // jsdom's dispatched events are never trusted (isTrusted is unforgeable), so
  // the listener is captured and handed a stand-in event.
  let handlers: ((event: MouseEvent) => void)[] = [];
  beforeEach(() => {
    handlers = [];
    const add = document.addEventListener.bind(document);
    vi.spyOn(document, "addEventListener").mockImplementation((type: string, listener: any, options?: any) => {
      if (type === "click") handlers.push(listener);
      add(type, listener, options);
    });
    vi.spyOn(document, "removeEventListener").mockImplementation((type: string, listener: any) => {
      handlers = handlers.filter((handler) => handler !== listener);
    });
  });
  function click(selector: string, trusted = true) {
    const target = document.querySelector(selector)!;
    for (const handler of handlers) handler({ isTrusted: trusted, target } as unknown as MouseEvent);
  }

  it("opens the ad on a trusted click, once per cooldown, and records it", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const off = installAds(() => ({ gamesActive: false }));
    click("#plain");
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0]![1]).toBe("_blank");
    expect(open.mock.calls[0]![2]).toBe("noopener,noreferrer");
    expect(localStorage.getItem(AD_STORAGE_KEY)).toBe("1000000");
    click("#plain");
    expect(open).toHaveBeenCalledTimes(1);
    vi.setSystemTime(1_000_000 + AD_COOLDOWN_MS);
    click("#plain");
    expect(open).toHaveBeenCalledTimes(2);
    off();
    vi.setSystemTime(5_000_000);
    click("#plain");
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("ignores untrusted clicks", () => {
    const off = installAds(() => ({ gamesActive: false }));
    click("#plain", false);
    expect(open).not.toHaveBeenCalled();
    off();
  });

  it("stays quiet while a game is active or the click opens the games UI", () => {
    let active = true;
    const off = installAds(() => ({ gamesActive: active }));
    click("#plain");
    expect(open).not.toHaveBeenCalled();
    active = false;
    click("#games");
    expect(open).not.toHaveBeenCalled();
    click("#plain");
    expect(open).toHaveBeenCalledTimes(1);
    off();
  });

  it("works when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const off = installAds(() => ({ gamesActive: false }));
    click("#plain");
    expect(open).toHaveBeenCalledTimes(1);
    off();
    vi.restoreAllMocks();
  });
});

describe("noteGameLaunch", () => {
  let open: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    open = vi.fn();
    vi.stubGlobal("open", open);
    vi.useFakeTimers();
    vi.setSystemTime(10_000_000);
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    localStorage.clear();
  });

  const launch = (times: number) => {
    for (let i = 0; i < times; i++) noteGameLaunch();
  };

  it("opens the ad on every fifth launch, reports it, and starts counting again", () => {
    const gtag = vi.fn();
    vi.stubGlobal("gtag", gtag);
    launch(AD_GAME_LAUNCHES - 1);
    expect(open).not.toHaveBeenCalled();
    launch(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith("event", "ad_open", { trigger: "game", cloaked: false });
    expect(localStorage.getItem(AD_STORAGE_KEY)).toBe("10000000");
    vi.setSystemTime(10_000_000 + AD_COOLDOWN_MS);
    launch(AD_GAME_LAUNCHES - 1);
    expect(open).toHaveBeenCalledTimes(1);
    launch(1);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("waits out a recent click ad, then fires on the next launch", () => {
    localStorage.setItem(AD_STORAGE_KEY, String(10_000_000 - 1_000));
    launch(AD_GAME_LAUNCHES);
    expect(open).not.toHaveBeenCalled();
    vi.setSystemTime(10_000_000 + AD_COOLDOWN_MS);
    launch(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(AD_LAUNCHES_KEY)).toBe("0");
  });

  it("keeps counting in memory when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    launch(AD_GAME_LAUNCHES);
    expect(open).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
});
