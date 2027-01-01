import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { resetForTests as resetAnnouncements } from "../../stores/announcements";
import { resetForTests as resetGames } from "../games/useGames";
import { resetForTests as resetLibrary } from "../../stores/library";
import { resetForTests as resetUi, uiStore } from "../../stores/ui";
import { Widgets } from "./Widgets";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const ANNOUNCEMENTS = { entries: [{ id: "b", version: "1.2.0", title: "Glass & accents", items: ["x"] }, { id: "a", version: "1.1.0", title: "Older", items: ["y"] }] };
const GAMES = [{ id: "retro-bowl", name: "Retro Bowl", path: "retro-bowl/", img: "assets/img/games/retro-bowl.png" }];

async function mount(recents: unknown[] = []) {
  localStorage.setItem("breeze_recent", JSON.stringify(recents));
  resetLibrary();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Widgets />));
  await act(async () => {});
}

beforeEach(() => {
  resetAnnouncements();
  resetGames();
  resetUi();
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    new Response(JSON.stringify(String(url).includes("announcements") ? ANNOUNCEMENTS : GAMES))));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const card = (name: string) => host.querySelector(`[data-widget="${name}"]`);

it("shows the clock with a lowercase date and time", async () => {
  await mount();
  const clock = card("clock")!;
  expect(clock).not.toBeNull();
  expect(clock.querySelector(".widget-label")?.textContent).toMatch(/^[a-z]+day, [a-z]{3} \d{1,2}$/);
  expect(clock.querySelector(".widget-time")?.textContent).toMatch(/^\d{1,2}:\d{2}( [ap]m)?$/);
});

it("hides jump back in when nothing was played", async () => {
  await mount();
  expect(card("recent")).toBeNull();
});

it("jump back in shows the newest recent and reopens the game", async () => {
  await mount([{ kind: "game", id: "retro-bowl", title: "Retro Bowl", image: "assets/img/games/retro-bowl.png", at: Date.now() - 5 * 60_000 }]);
  const recent = card("recent") as HTMLButtonElement;
  expect(recent.textContent).toContain("jump back in");
  expect(recent.textContent).toContain("Retro Bowl");
  expect(recent.textContent).toContain("played 5 minutes ago");
  expect(recent.querySelector("img")?.getAttribute("src")).toContain("retro-bowl.png");
  await act(async () => recent.click());
  expect(uiStore.get().gamePlayer?.id).toBe("retro-bowl");
});

it("jump back in reopens a manga series recorded as <source>:<id>, its cover sent without a referrer", async () => {
  const cover = "https://uploads.mangadex.org/covers/58be6aa6/f.jpg.512.jpg";
  await mount([{ kind: "manga", id: "pill:2/one-piece", title: "One Piece", image: cover, at: Date.now() }]);
  const recent = card("recent") as HTMLButtonElement;
  expect(recent.querySelector("img")?.getAttribute("referrerpolicy")).toBe("no-referrer");
  await act(async () => recent.click());
  expect(location.hash).toBe("#/manga/pill/2%2Fone-piece");
  location.hash = "";
});

it("what's new shows the newest version and opens the dialog", async () => {
  await mount();
  const whatsNew = card("whatsnew") as HTMLButtonElement;
  expect(whatsNew.textContent).toContain("1.2.0 · glass & accents");
  expect(uiStore.get().whatsNewOpen).toBe(false);
  await act(async () => whatsNew.click());
  expect(uiStore.get().whatsNewOpen).toBe(true);
});
