import { bookmarkStore, BOOKMARK_MAX, resetForTests, toggleBookmark } from "./bookmarks";

beforeEach(() => {
  localStorage.clear();
  resetForTests();
});

it("toggles a page in and out, and keeps it across a reload", () => {
  expect(toggleBookmark("https://example.com/", "Example")).toBe(true);
  resetForTests();
  expect(bookmarkStore.get()).toEqual([{ url: "https://example.com/", title: "Example" }]);
  expect(toggleBookmark("https://example.com/", "Example")).toBe(false);
  expect(bookmarkStore.get()).toEqual([]);
});

it("never saves breeze's new tab page, a non-web url, or more than the cap", () => {
  expect(toggleBookmark("breeze://home", "New tab")).toBe(false);
  expect(toggleBookmark("javascript:alert(1)", "x")).toBe(false);
  for (let i = 0; i < BOOKMARK_MAX; i++) toggleBookmark(`https://site${i}.example/`, `${i}`);
  expect(toggleBookmark("https://one-more.example/", "over")).toBe(false);
  expect(bookmarkStore.get()).toHaveLength(BOOKMARK_MAX);
});

it("drops hand-edited entries that are not web pages", () => {
  localStorage.setItem(
    "breeze_bookmarks",
    JSON.stringify([{ url: "javascript:alert(1)", title: "x" }, { url: "https://ok.example/" }, "junk", { url: "https://ok.example/" }]),
  );
  resetForTests();
  expect(bookmarkStore.get()).toEqual([{ url: "https://ok.example/", title: "https://ok.example/" }]);
});
