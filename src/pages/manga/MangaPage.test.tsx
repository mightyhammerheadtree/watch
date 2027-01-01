import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { libraryStore, resetForTests } from "../../stores/library";
import { forgetSeries } from "./api";
import { MangaDetail } from "./MangaDetail";
import { MangaPage } from "./MangaPage";
import { MangaReader } from "./MangaReader";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Handler = (url: string) => Promise<Response> | Response;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const item = (id: string, title: string) => ({ id, title, cover: `/api/manga/img?u=${id}` });

const SERIES = {
  id: "2/one-piece",
  title: "One Piece",
  cover: "/api/manga/img?u=cover",
  description: "Pirates.\nAnd more.",
  status: "publishing",
  year: 1997,
  tags: ["Action", "Adventure"],
  authors: [],
};
const CHAPTERS = [
  { id: "2-10001000/one-piece-chapter-1", chapter: "1", title: "Romance Dawn", pages: 0 },
  { id: "2-10002000/one-piece-chapter-2", chapter: "2", title: "", pages: 0 },
  { id: "2-10003000/one-piece-chapter-3", chapter: "3", title: "", pages: 0 },
];

let host: HTMLDivElement;
let root: Root;
let calls: string[];

function serve(handler: Handler) {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(url);
    return handler(url);
  }));
}

// A series on MangaPill: detail, chapters and two pages per chapter.
const pill: Handler = (url) => {
  if (url.endsWith("/chapters")) return json({ total: 3, chapters: CHAPTERS });
  if (url.endsWith("/pages")) return json({ pages: ["/api/manga/img?u=p1", "/api/manga/img?u=p2"] });
  return json(SERIES);
};

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const titles = () => [...host.querySelectorAll(".manga-card-label")].map((el) => el.textContent);
const press = (key: string, target: EventTarget = document.body) =>
  act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  localStorage.clear();
  resetForTests();
  forgetSeries();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  location.hash = "";
});

describe("<MangaPage/>", () => {
  it("shows flat loading tiles, then MangaPill's newest by default", async () => {
    let release!: (r: Response) => void;
    serve(() => new Promise((resolve) => (release = resolve)));
    await act(async () => root.render(<MangaPage />));
    expect(host.querySelectorAll(".manga-card.is-skeleton").length).toBe(12);
    expect(host.querySelector(".manga-title")?.textContent).toBe("manga");
    expect(host.querySelector(".manga-count")?.textContent).toBe("newest");
    await act(async () => release(json({ total: 0, items: [item("2/one-piece", "One Piece"), item("3/x", "X")], next: null })));
    expect(titles()).toEqual(["One Piece", "X"]);
    expect(host.querySelector<HTMLImageElement>(".manga-card img")?.getAttribute("src")).toBe("api/manga/img?u=2/one-piece");
    expect(calls).toEqual(["api/manga/pill/search?title=&page=1"]);
    expect(host.querySelector(".manga-more")).toBeNull();
  });

  it("remembers the source under breeze.manga.source", async () => {
    serve(() => json({ total: 0, items: [], next: null }));
    await act(async () => root.render(<MangaPage />));
    const dex = host.querySelectorAll<HTMLButtonElement>(".manga-sources .seg-option")[0]!;
    expect(dex.textContent).toBe("MangaDex");
    await act(async () => dex.click());
    expect(localStorage.getItem("breeze.manga.source")).toBe("dex");
    expect(calls.at(-1)).toBe("api/manga/latest?offset=0");
    expect(host.querySelector(".manga-count")?.textContent).toBe("latest updates");
    expect(host.querySelector(".manga-status")?.textContent).toBe("nothing found");
  });

  it("starts on the saved source, and a source in the route wins and is saved", async () => {
    localStorage.setItem("breeze.manga.source", "dex");
    serve(() => json({ total: 0, items: [], next: null }));
    await act(async () => root.render(<MangaPage />));
    expect(calls).toEqual(["api/manga/latest?offset=0"]);
    await act(async () => root.render(<MangaPage source="pill" />));
    expect(calls.at(-1)).toBe("api/manga/pill/search?title=&page=1");
    expect(localStorage.getItem("breeze.manga.source")).toBe("pill");
  });

  it("drops a slow response for a source the user has already left", async () => {
    const pending: ((r: Response) => void)[] = [];
    serve((url) => (url.includes("pill") ? new Promise((resolve) => pending.push(resolve)) : json({ items: [item("d", "Dex hit")], next: null })));
    await act(async () => root.render(<MangaPage />));
    await act(async () => host.querySelectorAll<HTMLButtonElement>(".manga-sources .seg-option")[0]!.click());
    expect(titles()).toEqual(["Dex hit"]);
    await act(async () => pending.forEach((resolve) => resolve(json({ items: [item("s", "Stale")], next: null }))));
    expect(titles()).toEqual(["Dex hit"]);
  });

  it("searches once typing pauses, pages with load more and skips repeats", async () => {
    vi.useFakeTimers();
    localStorage.setItem("breeze.manga.source", "dex");
    serve((url) =>
      url.includes("offset=24")
        ? json({ total: 30, items: [item("b", "B"), item("c", "C")], next: null })
        : json({ total: 30, items: [item("a", "A"), item("b", "B")], next: 24 }),
    );
    await act(async () => root.render(<MangaPage />));
    const input = host.querySelector<HTMLInputElement>(".manga-search input")!;
    const type = (value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    await act(async () => type("yot"));
    await act(async () => type("yotsuba "));
    await act(async () => vi.advanceTimersByTime(300));
    await act(async () => {});
    expect(calls.filter((url) => url.includes("search"))).toEqual(["api/manga/search?title=yotsuba&offset=0"]);
    expect(host.querySelector(".manga-count")?.textContent).toBe("results");
    await act(async () => host.querySelector<HTMLButtonElement>(".manga-more")!.click());
    expect(calls.at(-1)).toBe("api/manga/search?title=yotsuba&offset=24");
    expect(titles()).toEqual(["A", "B", "C"]);
    expect(host.querySelector(".manga-more")).toBeNull();
    // The query outlives the page (as the legacy page's did); clear it for the next test.
    await act(async () => type(""));
    await act(async () => vi.advanceTimersByTime(300));
  });

  it("shows the legacy error line with a retry", async () => {
    let fail = true;
    serve(() => (fail ? json({ error: "mangapill is unreachable" }, 502) : json({ items: [item("x", "Back")], next: null })));
    await act(async () => root.render(<MangaPage />));
    await flush();
    expect(host.querySelector(".manga-status.is-error")?.textContent).toBe("the source is not responding");
    fail = false;
    await act(async () => host.querySelector<HTMLButtonElement>(".manga-more")!.click());
    await flush();
    expect(titles()).toEqual(["Back"]);
  });

  it("opens a series at its route, keeping MangaPill's slash in the id", async () => {
    serve(() => json({ items: [item("2/one-piece", "One Piece")], next: null }));
    await act(async () => root.render(<MangaPage />));
    await flush();
    await act(async () => host.querySelector<HTMLButtonElement>(".manga-card")!.click());
    expect(location.hash).toBe("#/manga/pill/2%2Fone-piece");
  });
});

describe("<MangaDetail/>", () => {
  it("shows the series, lists chapters newest first and records a recent", async () => {
    serve(pill);
    await act(async () => root.render(<MangaDetail source="pill" id="2/one-piece" />));
    await flush();
    expect(host.querySelector(".manga-detail-title")?.textContent).toBe("One Piece");
    expect(host.querySelector(".manga-detail-meta")?.textContent).toBe("publishing · 1997");
    expect([...host.querySelectorAll(".manga-tag")].map((el) => el.textContent)).toEqual(["Action", "Adventure"]);
    expect([...host.querySelectorAll(".manga-chapter-name")].map((el) => el.textContent)).toEqual([
      "Chapter 3",
      "Chapter 2",
      "Chapter 1 · Romance Dawn",
    ]);
    expect(calls).toEqual(["api/manga/pill/title/2/one-piece", "api/manga/pill/title/2/one-piece/chapters"]);
    expect(libraryStore.get().recents[0]).toMatchObject({
      kind: "manga",
      id: "pill:2/one-piece",
      title: "One Piece",
      image: "api/manga/img?u=cover",
    });
    expect(JSON.parse(localStorage.getItem("breeze_recent")!)[0].id).toBe("pill:2/one-piece");
  });

  it("starts reading at the first chapter and opens a row's chapter", async () => {
    serve(pill);
    await act(async () => root.render(<MangaDetail source="pill" id="2/one-piece" />));
    await flush();
    await act(async () => host.querySelector<HTMLButtonElement>(".manga-start")!.click());
    expect(location.hash).toBe("#/manga/pill/2%2Fone-piece/2-10001000%2Fone-piece-chapter-1");
    await act(async () => host.querySelector<HTMLButtonElement>(".manga-chapter")!.click());
    expect(location.hash).toBe("#/manga/pill/2%2Fone-piece/2-10003000%2Fone-piece-chapter-3");
  });

  it("points at the other source when there are no chapters", async () => {
    serve((url) => (url.endsWith("/chapters") ? json({ total: 0, chapters: [] }) : json({ ...SERIES, id: "u" })));
    await act(async () => root.render(<MangaDetail source="dex" id="u" />));
    await flush();
    expect(host.querySelector(".manga-chapters .manga-status")?.textContent).toBe("no english chapters on MangaDex, try MangaPill");
    expect(host.querySelector(".manga-start")).toBeNull();
  });

  it("shows not found with a retry, and records nothing", async () => {
    serve(() => json({ error: "not found" }, 404));
    await act(async () => root.render(<MangaDetail source="pill" id="9/nope" />));
    await flush();
    expect(host.querySelector(".manga-status.is-error")?.textContent).toBe("not found");
    expect(libraryStore.get().recents).toEqual([]);
  });
});

describe("<MangaReader/>", () => {
  const render = (chapter: string) => act(async () => root.render(<MangaReader key={chapter} source="pill" id="2/one-piece" chapter={chapter} />));

  it("stacks the chapter's pages under the bar and reuses the loaded series", async () => {
    serve(pill);
    await render(CHAPTERS[1]!.id);
    await flush();
    expect(host.querySelector(".manga-reader-label")?.textContent).toBe("One Piece · Chapter 2");
    const pages = [...host.querySelectorAll<HTMLImageElement>(".manga-page")];
    expect(pages.map((img) => img.getAttribute("src"))).toEqual(["api/manga/img?u=p1", "api/manga/img?u=p2"]);
    expect(pages.every((img) => img.getAttribute("loading") === "lazy")).toBe(true);
    expect(pages[0]!.alt).toBe("page 1");
    expect(calls).toContain("api/manga/pill/chapter/2-10002000/one-piece-chapter-2/pages");
    // the next chapter mounts afresh and only asks for its pages
    calls.length = 0;
    await render(CHAPTERS[2]!.id);
    expect(host.querySelector(".manga-reader-label")?.textContent).toBe("One Piece · Chapter 3");
    await flush();
    expect(calls).toEqual(["api/manga/pill/chapter/2-10003000/one-piece-chapter-3/pages"]);
  });

  it("steps chapters with the buttons and arrow keys, and stops at the ends", async () => {
    serve(pill);
    await render(CHAPTERS[0]!.id);
    await flush();
    const prev = host.querySelector<HTMLButtonElement>('[aria-label="Previous chapter"]')!;
    const next = host.querySelector<HTMLButtonElement>('[aria-label="Next chapter"]')!;
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    await press("ArrowLeft");
    expect(location.hash).toBe("");
    await press("ArrowRight");
    expect(location.hash).toBe("#/manga/pill/2%2Fone-piece/2-10002000%2Fone-piece-chapter-2");
    await act(async () => next.click());
    expect(location.hash).toBe("#/manga/pill/2%2Fone-piece/2-10002000%2Fone-piece-chapter-2");

    await render(CHAPTERS[2]!.id);
    await flush();
    expect(host.querySelector<HTMLButtonElement>('[aria-label="Next chapter"]')!.disabled).toBe(true);
    expect(host.querySelector(".manga-pages + .manga-more")).toBeNull();
    await press("ArrowLeft");
    expect(location.hash).toBe("#/manga/pill/2%2Fone-piece/2-10002000%2Fone-piece-chapter-2");
  });

  it("offers the next chapter at the end of the strip", async () => {
    serve(pill);
    await render(CHAPTERS[0]!.id);
    await flush();
    const end = host.querySelector<HTMLButtonElement>(".manga-pages + .manga-more")!;
    expect(end.textContent).toBe("next chapter");
    await act(async () => end.click());
    expect(location.hash).toBe("#/manga/pill/2%2Fone-piece/2-10002000%2Fone-piece-chapter-2");
  });

  it("leaves arrow keys to fields and to the page behind an overlay", async () => {
    serve(pill);
    await render(CHAPTERS[0]!.id);
    await flush();
    const field = document.createElement("input");
    document.body.append(field);
    await press("ArrowRight", field);
    expect(location.hash).toBe("");
    field.remove();
    document.getElementById("root") ?? document.body.append(Object.assign(document.createElement("div"), { id: "root" }));
    document.getElementById("root")!.setAttribute("inert", "");
    await press("ArrowRight");
    expect(location.hash).toBe("");
    document.getElementById("root")!.remove();
    await press("ArrowRight");
    expect(location.hash).toBe("#/manga/pill/2%2Fone-piece/2-10002000%2Fone-piece-chapter-2");
  });

  it("goes back to the series", async () => {
    serve(pill);
    await render(CHAPTERS[0]!.id);
    await flush();
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Back to chapters"]')!.click());
    expect(location.hash).toBe("#/manga/pill/2%2Fone-piece");
  });

  it("retries a page that fails, then shows it as failed with its own retry", async () => {
    vi.useFakeTimers();
    serve(pill);
    await render(CHAPTERS[0]!.id);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const first = () => host.querySelector<HTMLImageElement>(".manga-page")!;
    expect(first().classList.contains("is-loading")).toBe(true);
    for (let attempt = 1; attempt <= 3; attempt++) {
      await act(async () => { first().dispatchEvent(new Event("error")); });
      await act(async () => { vi.advanceTimersByTime(800 * attempt); });
      expect(first().getAttribute("src")).toBe(`api/manga/img?u=p1&retry=${attempt}`);
    }
    await act(async () => { first().dispatchEvent(new Event("error")); });
    const failed = host.querySelector(".manga-page.is-failed")!;
    expect(failed.querySelector(".manga-status")?.textContent).toBe("page 1 did not load");
    await act(async () => failed.querySelector<HTMLButtonElement>(".manga-more")!.click());
    expect(first().getAttribute("src")).toBe("api/manga/img?u=p1&retry=4");
    await act(async () => { first().dispatchEvent(new Event("load")); });
    expect(first().classList.contains("is-loading")).toBe(false);
  });

  it("shows the pages error with a retry", async () => {
    let fail = true;
    serve((url) => (url.endsWith("/pages") && fail ? json({ error: "x" }, 502) : pill(url)));
    await render(CHAPTERS[0]!.id);
    await flush();
    expect(host.querySelector(".manga-status.is-error")?.textContent).toBe("the source is not responding");
    fail = false;
    await act(async () => host.querySelector<HTMLButtonElement>(".manga-foot .manga-more")!.click());
    await flush();
    expect(host.querySelectorAll(".manga-page")).toHaveLength(2);
  });
});
