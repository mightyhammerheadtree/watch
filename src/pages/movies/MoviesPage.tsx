// Movies & TV browse page, ported from the browse half of assets/js/b.movies.js:
// trending this week, or search results, as a poster grid with "load more".
import { useEffect, useState } from "react";
import { navigate } from "../../app/router";
import { Button } from "../../ui/Button";
import { Segmented } from "../../ui/Segmented";
import { TextField } from "../../ui/TextField";
import {
  BROWSE_TYPES,
  cardMeta,
  createSession,
  imageUrl,
  readBrowseType,
  saveBrowseType,
  search,
  titleOf,
  trending,
  typeOf,
  type BrowseType,
  type Listing,
} from "./api";
import "./movies.css";

// The search survives a trip into a title and back, as the legacy module's
// `query` did.
let lastQuery = "";

const SEARCH_DELAY = 350;
const SKELETON_TILES = 12;

type Status = { kind: "loading" } | { kind: "ready" } | { kind: "error"; message: string };

const keyOf = (item: Listing) => `${typeOf(item)}:${item.id}`;

export function MoviesPage() {
  const [type, setType] = useState<BrowseType>(readBrowseType);
  const [input, setInput] = useState(lastQuery);
  const [query, setQuery] = useState(lastQuery);
  const [items, setItems] = useState<Listing[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [session] = useState(createSession);

  useEffect(() => () => session.invalidate(), [session]);

  // Search as you type, once typing pauses.
  useEffect(() => {
    const value = input.trim();
    if (value === query) return;
    const timer = setTimeout(() => setQuery(value), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [input, query]);

  useEffect(() => {
    lastQuery = query;
  }, [query]);

  // A first page starts a new session, so a slower response for an older
  // query or type never paints over this one. "Load more" stays in the
  // current session and is dropped the same way if the view moves on.
  function load(target: number) {
    const mine = target === 1 ? session.next() : session.current();
    setStatus({ kind: "loading" });
    if (target === 1) setItems([]);
    const request = query ? search(type, query, target) : trending(type, target);
    request.then(
      (data) => {
        if (!session.isCurrent(mine)) return;
        const results = data.results ?? [];
        // Trending pages can repeat a title across pages; keep the first.
        setItems((previous) => {
          if (target === 1) return results;
          const seen = new Set(previous.map(keyOf));
          return [...previous, ...results.filter((item) => !seen.has(keyOf(item)))];
        });
        setPage(target);
        setTotalPages(data.total_pages || 0);
        setStatus({ kind: "ready" });
      },
      (error: unknown) => {
        if (!session.isCurrent(mine)) return;
        setStatus({ kind: "error", message: error instanceof Error ? error.message : String(error) });
      },
    );
  }

  useEffect(() => {
    load(1);
    // load reads type and query from this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, query, attempt]);

  const changeType = (next: BrowseType) => {
    if (next === type) return;
    saveBrowseType(next);
    setType(next);
  };

  const retry = () => (items.length ? load(page + 1) : setAttempt((n) => n + 1));

  const firstLoad = status.kind === "loading" && items.length === 0;
  const canLoadMore = status.kind === "ready" && page < totalPages;

  return (
    <div className="movies">
      <section className="movies-view">
        <header className="movies-head">
          <h1 className="movies-title">movies</h1>
          <span className="movies-count">{query ? "results" : "trending this week"}</span>
          <Segmented className="movies-types" label="Media type" value={type} options={BROWSE_TYPES} onChange={changeType} />
          <form className="movies-search" role="search" onSubmit={(event) => event.preventDefault()}>
            <TextField
              icon="search"
              type="search"
              placeholder="search movies and shows"
              aria-label="Search movies and shows"
              autoComplete="off"
              spellCheck={false}
              value={input}
              onChange={(event) => setInput(event.target.value)}
            />
          </form>
        </header>

        {firstLoad ? (
          <div className="movies-grid" aria-hidden="true">
            {Array.from({ length: SKELETON_TILES }, (_, index) => (
              <span key={index} className="movies-card is-skeleton">
                <span className="movies-card-art" />
                <span className="movies-skeleton-line" />
              </span>
            ))}
          </div>
        ) : (
          items.length > 0 && (
            <div className="movies-grid">
              {items.map((item) => (
                <PosterCard key={keyOf(item)} item={item} />
              ))}
            </div>
          )
        )}

        <div className="movies-foot" role="status">
          {status.kind === "loading" && <p className={firstLoad ? "sr-only" : "movies-status"}>loading...</p>}
          {status.kind === "ready" && items.length === 0 && <p className="movies-status">nothing found</p>}
          {status.kind === "error" && (
            <>
              <p className="movies-status is-error">{status.message}</p>
              <Button className="movies-more" onClick={retry}>
                retry
              </Button>
            </>
          )}
        </div>
        {canLoadMore && (
          <Button className="movies-more" onClick={() => load(page + 1)}>
            load more
          </Button>
        )}
      </section>
    </div>
  );
}

function PosterCard({ item }: { item: Listing }) {
  const title = titleOf(item);
  const poster = imageUrl(item.poster_path, "w300");
  const meta = cardMeta(item);
  return (
    <button
      type="button"
      className="movies-card squish"
      title={title}
      onClick={() => navigate({ name: "movies", type: typeOf(item), id: String(item.id) })}
    >
      <span className="movies-card-art sl">
        {poster ? <img src={poster} alt={title} loading="lazy" referrerPolicy="no-referrer" draggable={false} /> : "No Poster"}
      </span>
      <span className="movies-card-label">{title}</span>
      {meta && <span className="movies-card-year">{meta}</span>}
    </button>
  );
}
