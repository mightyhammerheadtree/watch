// Manga browse page, ported from showBrowse in assets/js/b.manga.js: the
// latest list or search results from MangaDex or MangaPill, as a cover grid
// with "load more".
import { useEffect, useState } from "react";
import { navigate } from "../../app/router";
import { Button } from "../../ui/Button";
import { Segmented } from "../../ui/Segmented";
import { TextField } from "../../ui/TextField";
import {
  createSession,
  imageUrl,
  latest,
  readSource,
  saveSource,
  search,
  SOURCE_OPTIONS,
  SOURCES,
  type MangaItem,
  type Source,
} from "./api";
import "./manga.css";

// The search survives a trip into a series and back, as the legacy module's
// `query` did.
let lastQuery = "";

const SEARCH_DELAY = 300;
const SKELETON_TILES = 12;

type Status = { kind: "loading" } | { kind: "ready" } | { kind: "error"; message: string };

/** `source` is the route's source segment (#/manga/dex), which wins over the saved choice. */
export function MangaPage({ source: routeSource }: { source?: Source }) {
  const [source, setSource] = useState<Source>(() => routeSource ?? readSource());
  const [input, setInput] = useState(lastQuery);
  const [query, setQuery] = useState(lastQuery);
  const [items, setItems] = useState<MangaItem[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [session] = useState(createSession);

  useEffect(() => () => session.invalidate(), [session]);

  // A link to #/manga/dex or #/manga/pill picks that source and remembers it.
  useEffect(() => {
    if (!routeSource) return;
    saveSource(routeSource);
    setSource(routeSource);
  }, [routeSource]);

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
  // query or source never paints over this one. "Load more" stays in the
  // current session and is dropped the same way if the view moves on.
  function load(from: number | null) {
    const first = from === null;
    const mine = first ? session.next() : session.current();
    const at = from ?? SOURCES[source].first;
    setStatus({ kind: "loading" });
    if (first) setItems([]);
    const request = query ? search(source, query, at) : latest(source, at);
    request.then(
      (data) => {
        if (!session.isCurrent(mine)) return;
        const found = data.items ?? [];
        // The latest list is built from chapters, so a series can repeat across pages.
        setItems((previous) => {
          const seen = new Set(first ? [] : previous.map((item) => item.id));
          const fresh = found.filter((item) => !seen.has(item.id) && seen.add(item.id));
          return first ? fresh : [...previous, ...fresh];
        });
        setCursor(data.next ?? null);
        setStatus({ kind: "ready" });
      },
      (error: unknown) => {
        if (!session.isCurrent(mine)) return;
        setStatus({ kind: "error", message: error instanceof Error ? error.message : String(error) });
      },
    );
  }

  useEffect(() => {
    load(null);
    // load reads source and query from this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, query, attempt]);

  const changeSource = (next: Source) => {
    if (next === source) return;
    saveSource(next);
    setSource(next);
    // Keep the address in step when it names a source, so a reload or Back
    // shows the source on screen.
    if (routeSource) navigate({ name: "manga", source: next });
  };

  const retry = () => (items.length && cursor !== null ? load(cursor) : setAttempt((n) => n + 1));

  const firstLoad = status.kind === "loading" && items.length === 0;
  const canLoadMore = status.kind === "ready" && cursor !== null;

  return (
    <div className="manga">
      <section className="manga-view">
        <header className="manga-head">
          <h1 className="manga-title">manga</h1>
          <span className="manga-count">{SOURCES[source].heading(query)}</span>
          <Segmented className="manga-sources" label="Source" value={source} options={SOURCE_OPTIONS} onChange={changeSource} />
          <form className="manga-search" role="search" onSubmit={(event) => event.preventDefault()}>
            <TextField
              icon="search"
              type="search"
              placeholder="search manga"
              aria-label="Search manga"
              autoComplete="off"
              spellCheck={false}
              value={input}
              onChange={(event) => setInput(event.target.value)}
            />
          </form>
        </header>

        {firstLoad ? (
          <div className="manga-grid" aria-hidden="true">
            {Array.from({ length: SKELETON_TILES }, (_, index) => (
              <span key={index} className="manga-card is-skeleton">
                <span className="manga-card-art" />
                <span className="manga-skeleton-line" />
              </span>
            ))}
          </div>
        ) : (
          items.length > 0 && (
            <div className="manga-grid">
              {items.map((item) => (
                <CoverCard key={item.id} item={item} source={source} />
              ))}
            </div>
          )
        )}

        <div className="manga-foot" role="status">
          {status.kind === "loading" && <p className={firstLoad ? "sr-only" : "manga-status"}>loading...</p>}
          {status.kind === "ready" && items.length === 0 && <p className="manga-status">nothing found</p>}
          {status.kind === "error" && (
            <>
              <p className="manga-status is-error">{status.message}</p>
              <Button className="manga-more" onClick={retry}>
                retry
              </Button>
            </>
          )}
        </div>
        {canLoadMore && (
          <Button className="manga-more" onClick={() => load(cursor)}>
            load more
          </Button>
        )}
      </section>
    </div>
  );
}

function CoverCard({ item, source }: { item: MangaItem; source: Source }) {
  const cover = imageUrl(item.cover);
  return (
    <button type="button" className="manga-card squish" title={item.title} onClick={() => navigate({ name: "manga", source, id: item.id })}>
      <span className="manga-card-art sl">
        {cover && <img src={cover} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} />}
      </span>
      <span className="manga-card-label">{item.title}</span>
    </button>
  );
}
