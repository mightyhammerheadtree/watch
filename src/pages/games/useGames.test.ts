import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { resetForTests, retryCatalog, useGamesCatalog, type GamesCatalog } from "./useGames";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function mount() {
  const seen: GamesCatalog[] = [];
  function Probe() {
    seen.push(useGamesCatalog());
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Probe)));
  await act(async () => {});
  return { seen, unmount: () => act(async () => root.unmount()) };
}

beforeEach(() => resetForTests());
afterEach(() => vi.unstubAllGlobals());

it("loads the catalog once and shares it", async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify([{ id: "a", name: "Alpha", path: "a/" }])));
  vi.stubGlobal("fetch", fetchMock);
  const first = await mount();
  const second = await mount();
  expect(first.seen.at(0)?.status).toBe("loading");
  expect(first.seen.at(-1)).toMatchObject({ status: "ready", games: [{ id: "a", name: "Alpha" }] });
  expect(second.seen.at(-1)?.status).toBe("ready");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await first.unmount();
  await second.unmount();
});

it("reports an error and retries on the next mount", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
  const failed = await mount();
  expect(failed.seen.at(-1)?.status).toBe("error");
  await failed.unmount();

  vi.stubGlobal("fetch", vi.fn(async () => new Response("[]")));
  const retried = await mount();
  expect(retried.seen.at(-1)?.status).toBe("ready");
  await retried.unmount();
});

it("keeps the local and webport catalogs apart and fetches each once", async () => {
  const fetchMock = vi.fn(async (url: string) =>
    new Response(String(url).includes("wasm.rip")
      ? JSON.stringify([{ id: 7, name: "Port", gameUrl: "g/7/" }])
      : JSON.stringify([{ id: "a", name: "Alpha", path: "a/" }]),
    ));
  vi.stubGlobal("fetch", fetchMock);

  const seen: Record<string, GamesCatalog[]> = { games: [], webports: [] };
  function Probe({ source }: { source?: "games" | "webports" }) {
    seen[source ?? "games"]!.push(useGamesCatalog(source));
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Probe)));
  await act(async () => {});
  // The webports feed is not requested until someone asks for it.
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await act(async () => root.render(createElement(Probe, { source: "webports" })));
  await act(async () => {});
  await act(async () => root.render(createElement(Probe, { source: "games" })));
  await act(async () => root.render(createElement(Probe, { source: "webports" })));
  await act(async () => {});
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(seen.games!.at(-1)?.games.map((g) => g.id)).toEqual(["a"]);
  expect(seen.webports!.at(-1)?.games.map((g) => g.id)).toEqual(["wp:7"]);
  await act(async () => root.unmount());
});

it("retryCatalog reloads a failed catalog", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
  const failed = await mount();
  expect(failed.seen.at(-1)?.status).toBe("error");

  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([{ id: "a", name: "A", path: "a/" }]))));
  await act(async () => retryCatalog("games"));
  await act(async () => {});
  expect(failed.seen.at(-1)).toMatchObject({ status: "ready", games: [{ id: "a" }] });
  await failed.unmount();
});
