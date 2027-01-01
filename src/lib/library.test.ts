import { addRecent, orderGamesForRail, toggleFavorite, type RecentItem } from "./library";

const g = (id: string, name: string) => ({ id, name, path: id, source: "games" as const });

describe("library", () => {
  it("toggles favourites", () => {
    expect(toggleFavorite([], "a")).toEqual(["a"]);
    expect(toggleFavorite(["a", "b"], "a")).toEqual(["b"]);
  });

  it("does not mutate the favourites it is given", () => {
    const ids = ["a"];
    toggleFavorite(ids, "b");
    expect(ids).toEqual(["a"]);
  });

  it("keeps 12 recents, newest first, without duplicates", () => {
    let list: RecentItem[] = [];
    for (let i = 0; i < 14; i++) list = addRecent(list, { kind: "game", id: String(i), title: String(i) }, i);
    list = addRecent(list, { kind: "game", id: "5", title: "5" }, 99);
    expect(list).toHaveLength(12);
    expect(list[0]!.id).toBe("5");
    expect(list[0]!.at).toBe(99);
    expect(list.filter((r) => r.id === "5")).toHaveLength(1);
  });

  it("dedupes by kind and id together", () => {
    let list: RecentItem[] = [];
    list = addRecent(list, { kind: "game", id: "1", title: "g" }, 1);
    list = addRecent(list, { kind: "movie", id: "1", title: "m" }, 2);
    expect(list.map((r) => r.kind)).toEqual(["movie", "game"]);
  });

  it("orders rail games: favourites, then recents, then the rest alphabetically", () => {
    const games = [g("c", "Cookie"), g("a", "Apple"), g("b", "Bloons"), g("d", "Dash")];
    const out = orderGamesForRail(games, ["d"], [{ kind: "game", id: "b", title: "Bloons", at: 1 }], "");
    expect(out.favorites.map((x) => x.id)).toEqual(["d"]);
    expect(out.recents.map((x) => x.id)).toEqual(["b"]);
    expect(out.rest.map((x) => x.id)).toEqual(["a", "c"]);
    // "oo" is in both Bloons and Cookie, so both stay in the alphabetical rest.
    expect(orderGamesForRail(games, ["d"], [], "oo").rest.map((x) => x.id)).toEqual(["b", "c"]);
    expect(orderGamesForRail(games, ["d"], [], "cook").rest.map((x) => x.id)).toEqual(["c"]);
  });

  it("keeps favourites in their saved order and keeps favourites out of recents", () => {
    const games = [g("a", "Apple"), g("b", "Bloons"), g("c", "Cookie")];
    const recents: RecentItem[] = [
      { kind: "game", id: "c", title: "Cookie", at: 2 },
      { kind: "movie", id: "a", title: "Apple the movie", at: 1 },
      { kind: "game", id: "b", title: "Bloons", at: 0 },
    ];
    const out = orderGamesForRail(games, ["c", "a"], recents, "");
    expect(out.favorites.map((x) => x.id)).toEqual(["c", "a"]);
    expect(out.recents.map((x) => x.id)).toEqual(["b"]);
    expect(out.rest).toEqual([]);
  });

  it("filters case-insensitively on the name", () => {
    const games = [g("a", "Apple"), g("b", "Bloons")];
    const out = orderGamesForRail(games, ["a"], [], "APP");
    expect(out.favorites.map((x) => x.id)).toEqual(["a"]);
    expect(out.rest).toEqual([]);
  });

  it("does not repeat a game when the saved favourites hold a duplicate id", () => {
    const out = orderGamesForRail([g("a", "Apple"), g("b", "Bloons")], ["a", "a"], [], "");
    expect(out.favorites.map((x) => x.id)).toEqual(["a"]);
  });
});
