import type { Game } from "../../lib/games";
import { highlight, rankGames, searchEverything } from "./search";

const game = (id: string, name: string, source: Game["source"] = "games"): Game => ({ id, name, path: `${id}/`, source, img: `${id}.png` });

const LIBRARY = [
  game("cc", "Cookie Clicker"),
  game("rbc", "Retro Bowl College"),
  game("rb", "Retro Bowl"),
  game("fr", "Ferret Run"),
  game("tet", "Tetris"),
];

describe("rankGames", () => {
  it("puts prefix matches first, then substring matches, each alphabetical", () => {
    expect(rankGames(LIBRARY, "ret").map((g) => g.id)).toEqual(["rb", "rbc", "fr"]);
  });

  it("ignores case and surrounding space", () => {
    expect(rankGames(LIBRARY, "  RETRO ").map((g) => g.id)).toEqual(["rb", "rbc"]);
  });

  it("drops a webport whose name the library already has", () => {
    const out = rankGames([...LIBRARY, game("wp:9", "Retro Bowl", "webports"), game("wp:8", "Retro Racer", "webports")], "retro");
    expect(out.map((g) => g.id)).toEqual(["rb", "rbc", "wp:8"]);
  });

  it("stops at the limit", () => {
    expect(rankGames(LIBRARY, "e", 2)).toHaveLength(2);
  });
});

describe("searchEverything", () => {
  const deps = { games: LIBRARY, engine: "Google" };

  it("returns nothing for an empty or blank query", () => {
    expect(searchEverything("", deps)).toEqual([]);
    expect(searchEverything("   ", deps)).toEqual([]);
  });

  it("groups games, then manga, then shows, then the web", () => {
    const groups = searchEverything("ret", {
      ...deps,
      manga: { source: "pill", items: [{ id: "m1", title: "Return of the Mount Hua Sect", image: "c.jpg" }] },
      shows: [{ id: "7", type: "tv", title: "Retribution", image: null }],
    });
    expect(groups.map((g) => g.kind)).toEqual(["games", "manga", "shows", "web"]);
    expect(groups.map((g) => g.label)).toEqual(["games", "manga", "shows", "web"]);
    expect(groups[0]!.rows.map((r) => r.title)).toEqual(["Retro Bowl", "Retro Bowl College", "Ferret Run"]);
    expect(groups[1]!.rows[0]).toMatchObject({ kind: "manga", source: "pill", id: "m1", action: "read" });
    expect(groups[2]!.rows[0]).toMatchObject({ kind: "show", type: "tv", id: "7", action: "watch" });
  });

  it("leaves out groups with no rows, but always ends with the web row", () => {
    const groups = searchEverything("zzz", { ...deps, manga: { source: "dex", items: [] }, shows: [] });
    expect(groups.map((g) => g.kind)).toEqual(["web"]);
  });

  it("names the chosen search engine on the web row", () => {
    const [web] = searchEverything("cats and dogs", { games: [], engine: "DuckDuckGo" });
    expect(web!.rows[0]).toMatchObject({ kind: "web", title: "search the web for “cats and dogs”", action: "duckduckgo", input: "cats and dogs" });
  });

  it("offers to open what looks like an address instead of searching it", () => {
    const [web] = searchEverything("example.com", { games: [], engine: "Google" });
    expect(web!.rows[0]).toMatchObject({ kind: "web", title: "open “example.com”", action: "open" });
  });

  it("gives every row a unique key", () => {
    const groups = searchEverything("e", {
      ...deps,
      manga: { source: "dex", items: [{ id: "1", title: "One" }] },
      shows: [{ id: "1", type: "movie", title: "One" }],
    });
    const keys = groups.flatMap((g) => g.rows.map((r) => r.key));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("highlight", () => {
  it("marks the first case-insensitive match", () => {
    expect(highlight("Retro Bowl", "ret")).toEqual([
      { text: "Ret", match: true },
      { text: "ro Bowl", match: false },
    ]);
    expect(highlight("Ferret Run", "RET")).toEqual([
      { text: "Fer", match: false },
      { text: "ret", match: true },
      { text: " Run", match: false },
    ]);
  });

  it("returns the text whole when nothing matches", () => {
    expect(highlight("Tetris", "zz")).toEqual([{ text: "Tetris", match: false }]);
    expect(highlight("Tetris", "")).toEqual([{ text: "Tetris", match: false }]);
  });
});
