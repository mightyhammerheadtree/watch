import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { uiStore } from "../../stores/ui";
import { MovieDetail } from "./MovieDetail";
import { MoviesPage } from "./MoviesPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Handler = (url: string) => Promise<Response> | Response;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const listing = (id: number, title: string, extra: Record<string, unknown> = {}) => ({ id, title, release_date: "2001-01-01", media_type: "movie", poster_path: "/p.jpg", ...extra });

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

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const titles = () => [...host.querySelectorAll(".movies-card-label")].map((el) => el.textContent);

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  location.hash = "";
});

describe("<MoviesPage/>", () => {
  it("shows flat loading tiles, then this week's trending", async () => {
    let release!: (r: Response) => void;
    serve(() => new Promise((resolve) => (release = resolve)));
    await act(async () => root.render(<MoviesPage />));
    expect(host.querySelectorAll(".movies-card.is-skeleton").length).toBe(12);
    expect(host.querySelector(".movies-title")?.textContent).toBe("movies");
    await act(async () => release(json({ total_pages: 1, results: [listing(1, "Fight Club"), listing(2, "Severance", { media_type: "tv", title: undefined, name: "Severance", first_air_date: "2022-02-18", release_date: undefined })] })));
    expect(titles()).toEqual(["Fight Club", "Severance"]);
    expect(host.querySelector(".movies-card-year")?.textContent).toBe("2001 · movie");
    expect(calls).toEqual(["api/movies/trending/all/week?page=1"]);
    expect(host.querySelector(".movies-more")).toBeNull();
  });

  it("remembers the Movies/TV choice under breeze.movies.type", async () => {
    serve(() => json({ total_pages: 1, results: [] }));
    await act(async () => root.render(<MoviesPage />));
    const tv = host.querySelectorAll<HTMLButtonElement>(".movies-types .seg-option")[2]!;
    await act(async () => tv.click());
    expect(localStorage.getItem("breeze.movies.type")).toBe("tv");
    expect(calls.at(-1)).toBe("api/movies/trending/tv/week?page=1");
    expect(host.querySelector(".movies-status")?.textContent).toBe("nothing found");
  });

  it("drops a slow response for a type the user has already left", async () => {
    const pending: ((r: Response) => void)[] = [];
    serve((url) => (url.includes("/all/") ? new Promise((resolve) => pending.push(resolve)) : json({ results: [listing(9, "Show")] })));
    await act(async () => root.render(<MoviesPage />));
    await act(async () => host.querySelectorAll<HTMLButtonElement>(".movies-types .seg-option")[2]!.click());
    expect(titles()).toEqual(["Show"]);
    await act(async () => pending.forEach((resolve) => resolve(json({ results: [listing(1, "Stale")] }))));
    expect(titles()).toEqual(["Show"]);
  });

  it("searches once typing pauses, and pages with load more", async () => {
    vi.useFakeTimers();
    serve((url) => json({ total_pages: 2, results: [listing(url.includes("page=2") ? 2 : 1, url.includes("search") ? "Hit" : "Trend")] }));
    await act(async () => root.render(<MoviesPage />));
    const input = host.querySelector<HTMLInputElement>(".movies-search input")!;
    const type = (value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    await act(async () => type("mat"));
    await act(async () => type("matrix "));
    await act(async () => vi.advanceTimersByTime(350));
    await act(async () => {});
    expect(calls.filter((url) => url.includes("search"))).toEqual(["api/movies/search/multi?query=matrix&page=1"]);
    expect(host.querySelector(".movies-count")?.textContent).toBe("results");
    await act(async () => host.querySelector<HTMLButtonElement>(".movies-more")!.click());
    expect(calls.at(-1)).toBe("api/movies/search/multi?query=matrix&page=2");
    expect(titles()).toEqual(["Hit", "Hit"]);
  });

  it("shows the legacy error line with a retry", async () => {
    let fail = true;
    serve(() => (fail ? json({ error: "TMDB_API_KEY not configured" }, 500) : json({ results: [listing(1, "Back")] })));
    await act(async () => root.render(<MoviesPage />));
    await flush();
    expect(host.querySelector(".movies-status.is-error")?.textContent).toBe("the source is not responding");
    fail = false;
    await act(async () => host.querySelector<HTMLButtonElement>(".movies-more")!.click());
    await flush();
    expect(titles()).toEqual(["Back"]);
  });

  it("opens a title at its route", async () => {
    serve(() => json({ results: [listing(550, "Fight Club")] }));
    await act(async () => root.render(<MoviesPage />));
    await flush();
    await act(async () => host.querySelector<HTMLButtonElement>(".movies-card")!.click());
    expect(location.hash).toBe("#/movies/movie/550");
  });
});

describe("<MovieDetail/>", () => {
  it("shows a movie and plays it", async () => {
    serve(() => json({ id: 550, title: "Fight Club", release_date: "1999-10-15", runtime: 139, vote_average: 8.4, genres: [{ id: 1, name: "Drama" }], overview: "x", poster_path: "/p.jpg", backdrop_path: "/b.jpg" }));
    await act(async () => root.render(<MovieDetail type="movie" id="550" />));
    await flush();
    expect(host.querySelector(".movies-detail-title")?.textContent).toBe("Fight Club");
    expect(host.querySelector(".movies-detail-meta")?.textContent).toBe("1999 · 139 min · 8.4 / 10");
    expect(host.querySelector(".movies-backdrop img")?.getAttribute("src")).toBe("https://image.tmdb.org/t/p/w1280/b.jpg");
    await act(async () => host.querySelector<HTMLButtonElement>(".movies-play")!.click());
    expect(uiStore.get().moviePlayer).toEqual({ type: "movie", id: 550, title: "Fight Club", image: "https://image.tmdb.org/t/p/w300/p.jpg" });
  });

  it("lists a season's episodes and plays one", async () => {
    serve((url) =>
      url.includes("/season/")
        ? json({ episodes: [{ episode_number: 1, name: "Pilot", runtime: 58 }, { episode_number: 2, name: "" }] })
        : json({ id: 1396, name: "Breaking Bad", first_air_date: "2008-01-20", number_of_seasons: 5, seasons: [{ season_number: 0, name: "Specials" }, { season_number: 1, name: "Season 1" }] }),
    );
    await act(async () => root.render(<MovieDetail type="tv" id="1396" />));
    await flush();
    await flush();
    expect(calls).toContain("api/movies/tv/1396/season/1");
    expect(host.querySelector(".movies-play")).toBeNull();
    const rows = [...host.querySelectorAll<HTMLButtonElement>(".movies-episode")];
    expect(rows.map((row) => row.textContent)).toEqual(["S1E1Pilot58 min", "S1E2Episode 2"]);
    await act(async () => rows[1]!.click());
    expect(uiStore.get().moviePlayer).toMatchObject({ type: "tv", id: 1396, title: "Breaking Bad", season: 1, episode: 2 });
  });

  it("says not found for a missing title", async () => {
    serve(() => json({ error: "not found" }, 404));
    await act(async () => root.render(<MovieDetail type="movie" id="1" />));
    await flush();
    expect(host.querySelector(".movies-status.is-error")?.textContent).toBe("not found");
  });
});
