import { uiStore, setGamesOpen, openGame, closeGame, openMovie, closeMovie, setWhatsNew } from "./ui";

it("opens and closes the games sheet", () => {
  setGamesOpen(true);
  expect(uiStore.get().gamesOpen).toBe(true);
  const before = uiStore.get();
  setGamesOpen(true);
  expect(uiStore.get()).toBe(before);
  setGamesOpen(false);
  expect(uiStore.get().gamesOpen).toBe(false);
});

it("opens and closes the players", () => {
  const game = { id: "a", name: "A", path: "a", source: "games" as const };
  openGame(game);
  expect(uiStore.get().gamePlayer).toBe(game);
  closeGame();
  expect(uiStore.get().gamePlayer).toBeNull();
  openMovie({ type: "tv", id: 1, title: "T", season: 1, episode: 2 });
  expect(uiStore.get().moviePlayer).toMatchObject({ type: "tv", episode: 2 });
  closeMovie();
  expect(uiStore.get().moviePlayer).toBeNull();
});

it("toggles the what's new dialog", () => {
  setWhatsNew(true);
  expect(uiStore.get().whatsNewOpen).toBe(true);
  setWhatsNew(false);
  expect(uiStore.get().whatsNewOpen).toBe(false);
});
