import {
  api,
  chapterLabel,
  chapters,
  detailMeta,
  forgetSeries,
  imageUrl,
  latest,
  loadSeries,
  neighbours,
  pages,
  peekSeries,
  readSource,
  recentId,
  retrySrc,
  saveSource,
  search,
  series,
  SOURCE_KEY,
  SOURCES,
  type Chapter,
  type Series,
} from "./api";

function stubFetch(handler: (url: string) => unknown, status = 200) {
  const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(handler(url)), { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const urls = (fetch: ReturnType<typeof stubFetch>) => fetch.mock.calls.map(([url]) => url);

const info = (extra: Partial<Series> = {}): Series => ({
  id: "x",
  title: "Yotsuba&!",
  cover: "",
  description: "",
  status: "",
  year: null,
  tags: [],
  authors: [],
  ...extra,
});

const ch = (id: string, chapter = "", title = ""): Chapter => ({ id, chapter, title, pages: 0 });

afterEach(() => {
  vi.unstubAllGlobals();
  forgetSeries();
  localStorage.clear();
});

describe("requests", () => {
  it("builds the legacy MangaDex endpoints", async () => {
    const fetch = stubFetch(() => ({ total: 0, items: [], next: null, chapters: [], pages: [] }));
    await latest("dex");
    await latest("dex", 100);
    await search("dex", "one piece", 24);
    await series("dex", "58be6aa6-06cb-4ca5-bd20-f1392ce451fb");
    await chapters("dex", "58be6aa6-06cb-4ca5-bd20-f1392ce451fb");
    await pages("dex", "c0ffee00-0000-0000-0000-000000000000");
    expect(urls(fetch)).toEqual([
      "api/manga/latest?offset=0",
      "api/manga/latest?offset=100",
      "api/manga/search?title=one%20piece&offset=24",
      "api/manga/58be6aa6-06cb-4ca5-bd20-f1392ce451fb",
      "api/manga/58be6aa6-06cb-4ca5-bd20-f1392ce451fb/chapters",
      "api/manga/chapter/c0ffee00-0000-0000-0000-000000000000/pages",
    ]);
  });

  it("builds the legacy MangaPill endpoints, whose ids carry a slug", async () => {
    const fetch = stubFetch(() => ({ total: 0, items: [], next: null, chapters: [], pages: [] }));
    await latest("pill");
    await search("pill", "blue lock", 2);
    await series("pill", "2/one-piece");
    await chapters("pill", "2/one-piece");
    await pages("pill", "2-11001000/one-piece-chapter-1000");
    expect(urls(fetch)).toEqual([
      "api/manga/pill/search?title=&page=1",
      "api/manga/pill/search?title=blue%20lock&page=2",
      "api/manga/pill/title/2/one-piece",
      "api/manga/pill/title/2/one-piece/chapters",
      "api/manga/pill/chapter/2-11001000/one-piece-chapter-1000/pages",
    ]);
  });

  it("unwraps chapter and page lists", async () => {
    stubFetch((url) => (url.endsWith("chapters") ? { total: 1, chapters: [ch("a", "1")] } : { pages: ["p1", "p2"] }));
    expect(await chapters("dex", "m")).toEqual([ch("a", "1")]);
    expect(await pages("dex", "a")).toEqual(["p1", "p2"]);
  });

  it("uses the legacy status lines", async () => {
    stubFetch(() => ({ error: "not found" }), 404);
    await expect(api("x")).rejects.toThrow("not found");
    stubFetch(() => ({ error: "mangadex is unreachable" }), 502);
    await expect(api("x")).rejects.toThrow("the source is not responding");
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await expect(api("x")).rejects.toThrow("the source is not responding");
  });

  it("routes images through breezeApi as the legacy page did", () => {
    expect(imageUrl("/api/manga/img?u=https%3A%2F%2Fcdn")).toBe("api/manga/img?u=https%3A%2F%2Fcdn");
    expect(imageUrl("https://uploads.mangadex.org/covers/a/b.jpg.256.jpg")).toBe("https://uploads.mangadex.org/covers/a/b.jpg.256.jpg");
    expect(imageUrl("")).toBe("");
    window.breezeApi = (path) => (path.startsWith("/") ? `https://backend.example${path}` : path);
    try {
      expect(imageUrl("/api/manga/img?u=x")).toBe("https://backend.example/api/manga/img?u=x");
    } finally {
      delete window.breezeApi;
    }
  });
});

describe("source choice", () => {
  it("reads and saves breeze.manga.source, defaulting to MangaPill", () => {
    expect(readSource()).toBe("pill");
    saveSource("dex");
    expect(localStorage.getItem(SOURCE_KEY)).toBe("dex");
    expect(readSource()).toBe("dex");
    localStorage.setItem(SOURCE_KEY, "mangadex");
    expect(readSource()).toBe("pill");
  });

  it("labels the headings as the legacy page", () => {
    expect(SOURCES.dex.heading("")).toBe("latest updates");
    expect(SOURCES.pill.heading("")).toBe("newest");
    expect(SOURCES.pill.heading("x")).toBe("results");
  });
});

describe("series cache", () => {
  it("loads detail and chapters together and reuses them for the same series", async () => {
    const fetch = stubFetch((url) => (url.endsWith("/chapters") ? { chapters: [ch("c1", "1")] } : info()));
    const first = await loadSeries("pill", "2/one-piece");
    expect(first.chapters).toEqual([ch("c1", "1")]);
    expect(peekSeries("pill", "2/one-piece")).toBe(first);
    expect(await loadSeries("pill", "2/one-piece")).toBe(first);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(peekSeries("dex", "2/one-piece")).toBeUndefined();
  });

  it("expires after ten minutes and never keeps a failure", async () => {
    let fail = true;
    const fetch = vi.fn(async (url: string) =>
      fail ? new Response("{}", { status: 502 }) : new Response(JSON.stringify(url.endsWith("/chapters") ? { chapters: [] } : info())),
    );
    vi.stubGlobal("fetch", fetch);
    await expect(loadSeries("dex", "a", 0)).rejects.toThrow("the source is not responding");
    expect(peekSeries("dex", "a", 0)).toBeUndefined();
    fail = false;
    await loadSeries("dex", "a", 0);
    expect(peekSeries("dex", "a", 1000)).toBeDefined();
    expect(peekSeries("dex", "a", 10 * 60 * 1000)).toBeUndefined();
  });
});

describe("mapping", () => {
  it("labels chapters as the legacy page", () => {
    expect(chapterLabel(ch("a", "12", "The Duel"))).toBe("Chapter 12 · The Duel");
    expect(chapterLabel(ch("a", "3"))).toBe("Chapter 3");
    expect(chapterLabel(ch("a", "", "Pilot"))).toBe("Oneshot · Pilot");
  });

  it("joins authors, status and year, skipping blanks", () => {
    expect(detailMeta(info({ authors: ["Azuma Kiyohiko"], status: "hiatus", year: 2003 }))).toBe("Azuma Kiyohiko · hiatus · 2003");
    expect(detailMeta(info({ status: "ongoing" }))).toBe("ongoing");
    expect(detailMeta(info())).toBe("");
  });

  it("finds the previous and next chapter in reading order", () => {
    const list = [ch("a", "1"), ch("b", "2"), ch("c", "3")];
    expect(neighbours(list, "a")).toEqual({ index: 0, prev: undefined, next: list[1] });
    expect(neighbours(list, "b")).toEqual({ index: 1, prev: list[0], next: list[2] });
    expect(neighbours(list, "c")).toEqual({ index: 2, prev: list[1], next: undefined });
    expect(neighbours(list, "zzz")).toEqual({ index: -1 });
  });

  it("keys recents as <source>:<id> for the home card", () => {
    expect(recentId("dex", "58be6aa6")).toBe("dex:58be6aa6");
    expect(recentId("pill", "2/one-piece")).toBe("pill:2/one-piece");
  });

  it("adds a retry marker without breaking the query", () => {
    expect(retrySrc("api/manga/img?u=x", 0)).toBe("api/manga/img?u=x");
    expect(retrySrc("api/manga/img?u=x", 2)).toBe("api/manga/img?u=x&retry=2");
    expect(retrySrc("https://uploads.mangadex.org/data-saver/h/1.jpg", 1)).toBe("https://uploads.mangadex.org/data-saver/h/1.jpg?retry=1");
  });
});
