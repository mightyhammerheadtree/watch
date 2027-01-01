import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { resetForTests as resetGames } from "../pages/games/useGames";
import { browserStore } from "../pages/browser/store";
import { uiStore } from "../stores/ui";
import { updateSettings } from "../stores/settings";
import { Island } from "./Island";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const LIBRARY = JSON.stringify([{ id: "a", name: "Alpha", path: "a/" }, { id: "b", name: "Beta", path: "b/" }]);

beforeEach(async () => {
  resetGames();
  location.hash = "";
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(String(url).includes("games.json") ? LIBRARY : "{}")));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Island />));
  await act(async () => {});
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const item = (key: string) => host.querySelector<HTMLElement>(`[data-island-key="${key}"]`)!;
const sheet = () => document.querySelector<HTMLElement>("#games-sheet");
const press = (target: Element, key: string) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
const openSheet = async () => {
  await act(async () => item("games").click());
  await act(async () => {});
};
const typeInto = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("the island", () => {
  it("is one labelled nav with the sections (home is the logo) and the quick actions in order", () => {
    const nav = host.querySelector("nav")!;
    expect(nav.getAttribute("aria-label")).toBe("breeze");
    const keys = [...nav.querySelectorAll("[data-island-key]")].map((el) => el.getAttribute("data-island-key"));
    expect(keys).toEqual(["home", "games", "movies", "manga", "music", "browser", "chat", "roblox", "discord", "whatsnew", "settings"]);
    // The breeze logo is the home item: no separate house, one divider (before the quick actions).
    expect(item("home").querySelector("img")).not.toBeNull();
    expect(item("home").querySelector("svg.icon")).toBeNull();
    expect(item("home").getAttribute("aria-label")).toBe("home");
    expect(item("home").querySelector(".island-label")?.textContent).toBe("home");
    expect(nav.querySelectorAll(".island-div")).toHaveLength(1);
    expect(item("home").nextElementSibling).toBe(item("games"));
    // Roblox closes the main group, before the divider.
    expect(item("roblox").nextElementSibling?.classList.contains("island-div")).toBe(true);
  });

  it("fills the item for the current route", async () => {
    expect(item("home").classList.contains("is-active")).toBe(true);
    // One active indicator, inside the current item.
    expect(host.querySelectorAll(".island-indicator")).toHaveLength(1);
    expect(item("home").querySelector(".island-indicator")).not.toBeNull();
    expect(item("home").getAttribute("aria-current")).toBe("page");
    await act(async () => {
      location.hash = "#/movies/tv/5";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(item("home").classList.contains("is-active")).toBe(false);
    expect(item("movies").classList.contains("is-active")).toBe(true);
    expect(item("movies").getAttribute("aria-current")).toBe("page");
    expect(host.querySelectorAll(".island-indicator")).toHaveLength(1);
    expect(item("movies").querySelector(".island-indicator")).not.toBeNull();
  });

  it("slides the indicator from the old section to the new one", async () => {
    const animate = vi.fn();
    const proto = HTMLElement.prototype as unknown as { animate?: unknown };
    const before = proto.animate;
    proto.animate = animate;
    try {
      await act(async () => {
        location.hash = "#/manga";
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
      expect(animate).toHaveBeenCalledTimes(0); // jsdom has no layout: zero-width boxes are skipped
      const rect = (left: number) => ({ left, width: 56, top: 0, height: 38, right: left + 56, bottom: 38, x: left, y: 0, toJSON() {} });
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        return rect(this.closest("[data-island-key]")?.getAttribute("data-island-key") === "manga" ? 300 : 100) as DOMRect;
      });
      await act(async () => {
        location.hash = "#/";
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
      expect(animate).toHaveBeenCalledTimes(1);
      const [frames] = animate.mock.calls[0]!;
      expect(frames[0].transform).toBe("translateX(200px) scaleX(1)");
      expect(frames[1].transform).toBe("none");
    } finally {
      proto.animate = before;
      vi.restoreAllMocks();
    }
  });

  it("widens only the hovered or focused item into its label", async () => {
    await act(async () => {
      item("games").dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    });
    expect(item("games").classList.contains("is-expanded")).toBe(true);
    expect(host.querySelectorAll(".is-expanded")).toHaveLength(1);
    expect(item("games").querySelector(".island-label")?.textContent).toBe("games");

    await act(async () => {
      item("games").dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse" }));
    });
    expect(host.querySelectorAll(".is-expanded")).toHaveLength(0);

    await act(async () => item("movies").focus());
    expect(item("movies").classList.contains("is-expanded")).toBe(true);
    expect(item("movies").querySelector(".island-label")?.textContent).toBe("movies");
    await act(async () => item("movies").blur());
    expect(host.querySelectorAll(".is-expanded")).toHaveLength(0);
  });

  it("moves between items with the arrow keys, Home and End", async () => {
    item("home").focus();
    await press(item("home"), "ArrowRight");
    expect(document.activeElement).toBe(item("games"));
    await press(item("games"), "ArrowLeft");
    expect(document.activeElement).toBe(item("home"));
    await press(item("home"), "End");
    expect(document.activeElement).toBe(item("settings"));
    await press(item("settings"), "ArrowRight");
    expect(document.activeElement).toBe(item("settings"));
    await press(item("settings"), "Home");
    expect(document.activeElement).toBe(item("home"));
  });

  it("opens settings from its item", async () => {
    await act(async () => item("settings").click());
    expect(location.hash).toBe("#/settings/general");
  });

  it("opens what's new from the bell", async () => {
    await act(async () => item("whatsnew").click());
    expect(uiStore.get().whatsNewOpen).toBe(true);
  });

  it("opens roblox.com in a Scramjet 2 browser tab with the sign-in guide", async () => {
    await act(async () => item("roblox").click());
    expect(location.hash).toBe("#/browser");
    const { tabs, activeId } = browserStore.get();
    expect(tabs.find((tab) => tab.id === activeId)).toMatchObject({ url: "https://www.roblox.com/", modern: true });
    expect(uiStore.get().robloxGuideOpen).toBe(true);
  });

  it("puts a hat on the logo only in Christmas mode", async () => {
    await act(async () => updateSettings({ christmasMode: false }));
    expect(item("home").querySelector(".island-logo-hat")).toBeNull();
    await act(async () => updateSettings({ christmasMode: true }));
    expect(item("home").querySelector(".island-logo-hat")?.getAttribute("aria-hidden")).toBe("true");
    await act(async () => updateSettings({ christmasMode: false }));
    expect(item("home").querySelector(".island-logo-hat")).toBeNull();
  });
});

describe("the games sheet", () => {
  it("opens from the games item without navigating, and widens that item", async () => {
    expect(sheet()).toBeNull();
    expect(item("games").getAttribute("aria-expanded")).toBe("false");
    expect(item("games").hasAttribute("aria-controls")).toBe(false);
    await openSheet();
    expect(item("games").getAttribute("aria-controls")).toBe("games-sheet");
    expect(sheet()).not.toBeNull();
    expect(location.hash).toBe("");
    expect(item("games").getAttribute("aria-expanded")).toBe("true");
    expect(item("games").classList.contains("is-expanded")).toBe(true);
    // The caret starts in the filter.
    expect(document.activeElement?.classList.contains("sheet-filter-input")).toBe(true);
  });

  it("closes on Escape and gives focus back to the games item", async () => {
    await openSheet();
    await press(document.activeElement!, "Escape");
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(item("games"));
  });

  it("closes on a click outside it", async () => {
    await openSheet();
    await act(async () => {
      document.querySelector(".island-scrim")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(sheet()).toBeNull();
  });

  it("closes when focus moves outside the sheet and the island", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    await openSheet();
    // Moving within the sheet and the island keeps it open.
    await act(async () => item("movies").focus());
    expect(sheet()).not.toBeNull();
    await act(async () => outside.focus());
    expect(sheet()).toBeNull();
    outside.remove();
  });

  it("drops away inert, then unmounts", async () => {
    vi.useFakeTimers();
    try {
      await openSheet();
      await act(async () => item("games").click());
      const leaving = document.querySelector(".sheet.is-closing");
      expect(leaving).not.toBeNull();
      expect(leaving!.hasAttribute("inert")).toBe(true);
      expect(sheet()).toBeNull();
      await act(async () => vi.advanceTimersByTime(200));
      expect(document.querySelector(".sheet")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("toggles shut from the games item", async () => {
    await openSheet();
    await act(async () => item("games").click());
    expect(sheet()).toBeNull();
  });

  it("plays a picked game in the player and closes", async () => {
    await openSheet();
    const alpha = sheet()!.querySelector<HTMLButtonElement>('[data-game-id="a"] .sheet-game')!;
    await act(async () => alpha.click());
    expect(uiStore.get().gamePlayer?.id).toBe("a");
    expect(sheet()).toBeNull();
  });

  it("Enter in the filter plays the first match", async () => {
    await openSheet();
    const filter = sheet()!.querySelector<HTMLInputElement>(".sheet-filter-input")!;
    await typeInto(filter, "bet");
    await press(filter, "Enter");
    expect(uiStore.get().gamePlayer?.id).toBe("b");
  });

  it("lists covers lazily with their names", async () => {
    await openSheet();
    const names = [...sheet()!.querySelectorAll(".sheet-name")].map((el) => el.textContent);
    expect(names).toEqual(["Alpha", "Beta"]);
  });

  it("hearts a game, which moves it first and shows it under favourites", async () => {
    await openSheet();
    const heart = sheet()!.querySelector<HTMLButtonElement>('[data-game-id="b"] .sheet-heart')!;
    expect(heart.getAttribute("aria-label")).toBe("Favourite Beta");
    expect(heart.getAttribute("aria-pressed")).toBe("false");
    await act(async () => heart.click());
    const first = sheet()!.querySelector("[data-game-id]");
    expect(first?.getAttribute("data-game-id")).toBe("b");
    expect(first?.querySelector(".sheet-heart")?.getAttribute("aria-pressed")).toBe("true");

    const tab = [...sheet()!.querySelectorAll<HTMLElement>('[role="tab"]')].find((el) => el.textContent === "favourites")!;
    await act(async () => tab.click());
    expect([...sheet()!.querySelectorAll(".sheet-name")].map((el) => el.textContent)).toEqual(["Beta"]);
  });

  it("moves through the covers with the arrow keys", async () => {
    await openSheet();
    const filter = sheet()!.querySelector<HTMLInputElement>(".sheet-filter-input")!;
    await press(filter, "ArrowDown");
    expect(document.activeElement?.closest("[data-game-id]")?.getAttribute("data-game-id")).toBe("a");
    await press(document.activeElement!, "ArrowRight");
    expect(document.activeElement?.closest("[data-game-id]")?.getAttribute("data-game-id")).toBe("b");
    await press(document.activeElement!, "ArrowUp");
    expect(document.activeElement).toBe(filter);
  });

  describe("tabs", () => {
    const tab = (name: string) => [...sheet()!.querySelectorAll<HTMLElement>('[role="tab"]')].find((el) => el.textContent === name)!;
    const names = () => [...sheet()!.querySelectorAll(".sheet-name")].map((el) => el.textContent);

    it("starts on the library, says how many games there are, and lists webports, clearing the filter", async () => {
      const fetchMock = vi.fn(async (url: string) =>
        new Response(String(url).includes("wasm.rip")
          ? JSON.stringify([{ id: 5, name: "Port Five", gameUrl: "g/5/" }, { id: 6, name: "Port Six", gameUrl: "g/6/" }])
          : LIBRARY));
      vi.stubGlobal("fetch", fetchMock);
      resetGames();
      await openSheet();
      expect(tab("library").getAttribute("aria-selected")).toBe("true");
      const filter = sheet()!.querySelector<HTMLInputElement>(".sheet-filter-input")!;
      expect(filter.placeholder).toBe("filter 2 games");
      await typeInto(filter, "alp");
      await act(async () => tab("webports").click());
      await act(async () => {});
      expect(tab("webports").getAttribute("aria-selected")).toBe("true");
      expect(filter.value).toBe("");
      expect(names()).toEqual(["Port Five", "Port Six"]);
      expect(sheet()!.querySelector('[data-game-id="wp:5"]')).not.toBeNull();
      // Back to the library refetches neither feed.
      await act(async () => tab("library").click());
      expect(names()).toEqual(["Alpha", "Beta"]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("moves between tabs with the arrow keys", async () => {
      await openSheet();
      tab("library").focus();
      await press(tab("library"), "ArrowRight");
      expect(document.activeElement).toBe(tab("webports"));
      expect(tab("webports").getAttribute("aria-selected")).toBe("true");
    });

    it("says so when the feed fails, and retries", async () => {
      let ok = false;
      vi.stubGlobal("fetch", vi.fn(async (url: string) => {
        if (!String(url).includes("wasm.rip")) return new Response("[]");
        return ok ? new Response(JSON.stringify([{ id: 1, name: "One", gameUrl: "g/1/" }])) : new Response("", { status: 500 });
      }));
      resetGames();
      await openSheet();
      await act(async () => tab("webports").click());
      await act(async () => {});
      expect(sheet()!.querySelector(".sheet-note")?.textContent).toBe("couldn’t load webports.");
      ok = true;
      const retry = [...sheet()!.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "try again")!;
      await act(async () => retry.click());
      await act(async () => {});
      expect(names()).toEqual(["One"]);
    });

    it("an empty filter result says what it found nothing for", async () => {
      await openSheet();
      await typeInto(sheet()!.querySelector<HTMLInputElement>(".sheet-filter-input")!, "zzz");
      expect(sheet()!.querySelector(".sheet-note")?.textContent).toBe("no games match “zzz”.");
    });

    it("an empty favourites tab says so", async () => {
      await openSheet();
      await act(async () => tab("favourites").click());
      expect(sheet()!.querySelector(".sheet-note")?.textContent).toBe("no favourites yet.");
    });
  });
});
