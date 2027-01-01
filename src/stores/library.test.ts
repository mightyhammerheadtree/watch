import { libraryStore, recordRecent, toggleFavoriteGame } from "./library";

it("saves favourites and recents", () => {
  toggleFavoriteGame("retro-bowl");
  recordRecent({ kind: "game", id: "retro-bowl", title: "Retro Bowl" });
  expect(JSON.parse(localStorage.getItem("breeze_favorites")!)).toEqual(["retro-bowl"]);
  expect(JSON.parse(localStorage.getItem("breeze_recent")!)[0].id).toBe("retro-bowl");
  expect(libraryStore.get().favorites).toEqual(["retro-bowl"]);
});

it("un-favourites on a second toggle", () => {
  toggleFavoriteGame("a");
  toggleFavoriteGame("a");
  expect(libraryStore.get().favorites).toEqual([]);
});

it("keeps one recent entry per item, newest first", () => {
  recordRecent({ kind: "game", id: "a", title: "A" });
  recordRecent({ kind: "game", id: "b", title: "B" });
  recordRecent({ kind: "game", id: "a", title: "A" });
  expect(libraryStore.get().recents.map((r) => r.id)).toEqual(["a", "b"]);
});

it("reads existing data on reset and ignores malformed storage", () => {
  localStorage.setItem("breeze_favorites", JSON.stringify(["x", "x", 3]));
  localStorage.setItem("breeze_recent", "not json");
  window.dispatchEvent(new StorageEvent("storage", { key: null }));
  expect(libraryStore.get().favorites).toEqual(["x"]);
  expect(libraryStore.get().recents).toEqual([]);
});
