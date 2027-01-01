import { asset } from "./asset";
import {
  createLoadTracker,
  gameLabel,
  gameLauncherFileName,
  gameLauncherHtml,
  gameStandaloneHtml,
  mapLocalGames,
  mapWebports,
  summarize,
} from "./games";

it("gameLabel falls back to the id when a game has no name", () => {
  expect(gameLabel({ id: "a", name: "Tetris" })).toBe("Tetris");
  expect(gameLabel({ id: "abc", name: "" })).toBe("abc");
});

it("summarize reports the result count and the active query", () => {
  expect(summarize(0, "")).toBe("no games");
  expect(summarize(1, "")).toBe("1 game");
  expect(summarize(240, "")).toBe("240 games");
  expect(summarize(0, "tetris")).toBe('no games match "tetris"');
  expect(summarize(3, "tetris")).toBe('3 games for "tetris"');
  expect(summarize(1, "tetris")).toBe('1 game for "tetris"');
});

it("appending the next page does not orphan the previous page's cover art", () => {
  const tracker = createLoadTracker();
  const first = tracker.begin(false);
  const second = tracker.begin(true);

  expect(tracker.isCurrentRequest(first)).toBe(false);
  expect(tracker.isCurrentRequest(second)).toBe(true);
  expect(tracker.ownsGrid(first)).toBe(true);
  expect(tracker.ownsGrid(second)).toBe(true);
});

it("a new search drops art meant for the grid it replaced", () => {
  const tracker = createLoadTracker();
  const old = tracker.begin(false);
  const next = tracker.begin(false);

  expect(tracker.ownsGrid(old)).toBe(false);
  expect(tracker.ownsGrid(next)).toBe(true);
});

it("gameLauncherHtml frames the game url and escapes what it is given", () => {
  const html = gameLauncherHtml('Tom & "Jerry" <3', "https://breeze.example/games/a/index.html?x=1&y=2");

  expect(html).toMatch(/^<!doctype html>/);
  expect(html.includes("<title>Tom &#38; &#34;Jerry&#34; &#60;3</title>")).toBeTruthy();
  expect(html.includes('<iframe src="https://breeze.example/games/a/index.html?x=1&#38;y=2"')).toBeTruthy();
  expect(!html.includes('"Jerry"')).toBeTruthy();
});

it("gameLauncherFileName makes a safe .html name", () => {
  expect(gameLauncherFileName("1v1.LOL")).toBe("1v1-lol.html");
  expect(gameLauncherFileName("  Retro Bowl!  ")).toBe("retro-bowl.html");
  expect(gameLauncherFileName("../../")).toBe("game.html");
});

it("gameStandaloneHtml points the game's own page back at its files", () => {
  const url = "https://breeze.example/games/a/index.html?x=1&y=2";
  const base = '<base href="https://breeze.example/games/a/index.html?x=1&#38;y=2">';

  expect(gameStandaloneHtml('<!DOCTYPE html><html><HEAD lang="en"><script src="a.js"></script></head></html>', url)).toBe(`<!DOCTYPE html><html><HEAD lang="en">${base}<script src="a.js"></script></head></html>`);
  expect(gameStandaloneHtml("<!doctype html><canvas></canvas>", url)).toBe(`<!doctype html>${base}<canvas></canvas>`);
  expect(gameStandaloneHtml("<canvas></canvas>", url)).toBe(`${base}<canvas></canvas>`);
  expect(!gameStandaloneHtml("<head></head>", url).includes("<iframe")).toBeTruthy();
});


it("mapWebports resolves relative image and game urls against wasm.rip", () => {
  const games = mapWebports([
    { id: "a", name: "Alpha", imageUrl: "img/a.png", gameUrl: "play/a/" },
    { id: "b", name: "Beta", imageUrl: "https://cdn.example/b.png", gameUrl: "https://other.example/b/" },
  ]);
  expect(games).toEqual([
    { id: "wp:a", name: "Alpha", path: "", img: "https://wasm.rip/img/a.png", webportUrl: "https://wasm.rip/play/a/", source: "webports" },
    { id: "wp:b", name: "Beta", path: "", img: "https://cdn.example/b.png", webportUrl: "https://other.example/b/", source: "webports" },
  ]);
});

it("mapWebports keeps entries without art or a play url and tolerates junk", () => {
  const [game] = mapWebports([{ id: "a", name: "A" }, null, { name: "No id" }]);
  expect(game).toEqual({ id: "wp:a", name: "A", path: "", img: undefined, webportUrl: undefined, source: "webports" });
  expect(mapWebports([null, { name: "No id" }])).toEqual([]);
  expect(mapWebports("nope")).toEqual([]);
});

it("mapWebports accepts the numeric ids the live feed uses", () => {
  const games = mapWebports([
    { id: 1, name: "One", imageUrl: "a.png", gameUrl: "g/1/" },
    { id: 0, name: "Zero", gameUrl: "g/0/" },
    { id: Number.NaN, name: "Bad" },
  ]);
  expect(games.map((g) => g.id)).toEqual(["wp:1", "wp:0"]);
  expect(games[0]).toEqual({ id: "wp:1", name: "One", path: "", img: "https://wasm.rip/a.png", webportUrl: "https://wasm.rip/g/1/", source: "webports" });
});

it("mapWebports namespaces ids and keeps repeated ids apart", () => {
  const games = mapWebports([
    { id: 31, name: "ClusterTruck", gameUrl: "files/ct/index.html" },
    { id: 31, name: "How To Fish", gameUrl: "files/fish/index.html" },
    { id: "2048", name: "Same as a local id" },
  ]);
  expect(games.map((g) => g.id)).toEqual([
    "wp:31",
    "wp:31:https://wasm.rip/files/fish/index.html",
    "wp:2048",
  ]);
  expect(new Set(games.map((g) => g.id)).size).toBe(3);
});

it("mapLocalGames makes root-absolute cover art document-relative", () => {
  const [game] = mapLocalGames([{ id: "2048", name: "2048", path: "2048/index.html", img: "/assets/img/games/2048.png" }]);
  expect(game).toEqual({
    id: "2048",
    name: "2048",
    path: "2048/index.html",
    img: asset("assets/img/games/2048.png"),
    source: "games",
  });
  expect(mapLocalGames([{ id: "x", name: "X", path: "x/index.html" }])[0]?.img).toBeUndefined();
  expect(mapLocalGames(null)).toEqual([]);
});
