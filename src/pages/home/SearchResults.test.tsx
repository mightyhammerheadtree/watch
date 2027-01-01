import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { resetForTests as resetGames } from "../games/useGames";
import { uiStore } from "../../stores/ui";
import { Home } from "./Home";
import { REMOTE_DELAY, SearchResults } from "./SearchResults";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const GAMES = [
  { id: "retro-bowl", name: "Retro Bowl", path: "retro-bowl/", img: "rb.png" },
  { id: "retro-bowl-college", name: "Retro Bowl College", path: "rbc/", img: "rbc.png" },
  { id: "tetris", name: "Tetris", path: "tetris/" },
];

let host: HTMLDivElement;
let root: Root;
const onNavigate = vi.fn();

beforeEach(async () => {
  resetGames();
  location.hash = "";
  onNavigate.mockClear();
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = String(input);
    if (url.includes("games.json")) return new Response(JSON.stringify(GAMES));
    if (url.includes("wasm.rip")) return new Response("[]");
    if (url.includes("api/manga/")) return new Response(JSON.stringify({ total: 1, items: [{ id: "hua", title: "Return of the Mount Hua Sect", cover: "" }], next: null }));
    if (url.includes("api/movies/search")) return new Response(JSON.stringify({ results: [{ id: 42, name: "Retribution", media_type: "tv", first_air_date: "2020-01-01" }] }));
    return new Response("{}");
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Home onNavigate={onNavigate} />));
  await act(async () => {});
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const input = () => host.querySelector<HTMLInputElement>(".home-search-input")!;
const card = () => host.querySelector<HTMLElement>(".home-results");
const titles = () => [...host.querySelectorAll(".home-result-title")].map((el) => el.textContent);
const active = () => host.querySelector(".home-result.is-active .home-result-title")?.textContent;

async function type(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const press = (key: string) =>
  act(async () => {
    input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
const submit = () =>
  act(async () => {
    host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
const waitForRemote = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, REMOTE_DELAY + 50)));

it("drops a card of results under the pill and hides the shortcuts and widgets", async () => {
  expect(card()).toBeNull();
  expect(host.querySelector(".home-shortcuts")).not.toBeNull();
  await type("ret");
  expect(card()).not.toBeNull();
  expect(host.querySelector(".home-shortcuts")).toBeNull();
  expect(host.querySelector(".home-widgets")).toBeNull();
  expect(input().getAttribute("aria-expanded")).toBe("true");
  // Games show at once, ranked; the web row closes the list.
  expect(titles()).toEqual(["Retro Bowl", "Retro Bowl College", "search the web for “ret”"]);
  expect(host.querySelector(".home-result mark")?.textContent).toBe("Ret");
});

it("adds manga and shows once typing pauses", async () => {
  await type("ret");
  await waitForRemote();
  expect([...host.querySelectorAll(".home-results-group")].map((el) => el.textContent)).toEqual(["games", "manga", "shows", "web"]);
  expect(titles()).toContain("Return of the Mount Hua Sect");
  expect(titles()).toContain("Retribution");
});

it("highlights the top game, and Enter plays it", async () => {
  await type("ret");
  expect(active()).toBe("Retro Bowl");
  expect(host.querySelector(".home-result.is-active .home-result-kind")?.textContent).toBe("play ↵");
  await submit();
  expect(uiStore.get().gamePlayer?.id).toBe("retro-bowl");
  expect(onNavigate).not.toHaveBeenCalled();
  expect(input().value).toBe("");
});

it("moves with the arrow keys and picks what is highlighted", async () => {
  await type("ret");
  await waitForRemote();
  await press("ArrowDown");
  expect(active()).toBe("Retro Bowl College");
  await press("ArrowDown");
  expect(active()).toBe("Return of the Mount Hua Sect");
  expect(input().getAttribute("aria-activedescendant")).toBe(host.querySelector(".home-result.is-active")!.id);
  await submit();
  expect(location.hash).toBe("#/manga/pill/hua");
});

it("keeps the manga and shows groups while the next query is on its way", async () => {
  await type("ret");
  await waitForRemote();
  await type("retr");
  expect(titles()).toContain("Return of the Mount Hua Sect");
  expect(titles()).toContain("Retribution");
});

it("drops the old manga and shows once the query is emptied", async () => {
  // Rendered on its own so it stays mounted through the empty query (Home
  // unmounts it, but the hook must not rely on that).
  const solo = document.createElement("div");
  document.body.append(solo);
  const soloRoot = createRoot(solo);
  const render = (query: string) => act(async () => soloRoot.render(<SearchResults query={query} onPick={() => {}} />));
  const soloTitles = () => [...solo.querySelectorAll(".home-result-title")].map((el) => el.textContent);
  await render("ret");
  await waitForRemote();
  expect(soloTitles()).toContain("Return of the Mount Hua Sect");
  await render("ret ");
  expect(soloTitles()).toContain("Return of the Mount Hua Sect");
  await render("");
  await render("tet");
  // The new query's own results have not arrived: none of the old ones show.
  expect(soloTitles()).not.toContain("Return of the Mount Hua Sect");
  expect(soloTitles()).not.toContain("Retribution");
  expect(soloTitles()).toContain("Tetris");
  await act(async () => soloRoot.unmount());
  solo.remove();
});

it("opens a show on its page", async () => {
  await type("retri");
  await waitForRemote();
  const show = [...host.querySelectorAll<HTMLElement>(".home-result")].find((el) => el.textContent?.includes("Retribution"))!;
  await act(async () => show.click());
  expect(location.hash).toBe("#/movies/tv/42");
});

it("with no game, Enter searches the web as before", async () => {
  await type("cats");
  await submit();
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith("cats");
});

it("Escape puts the results away until the next keystroke", async () => {
  await type("ret");
  await press("Escape");
  expect(card()).toBeNull();
  expect(host.querySelector(".home-shortcuts")).not.toBeNull();
  await type("retr");
  expect(card()).not.toBeNull();
});
