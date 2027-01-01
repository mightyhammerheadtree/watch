// The one-search card under the home pill: games straight from the loaded
// catalogs, manga and shows a moment later through their APIs, then the web.
// Home keeps the input and drives this through the handle (arrow keys, Enter).
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { useSettings } from "../../stores/settings";
import { Icon, type IconName } from "../../ui/Icon";
import { useGamesCatalog } from "../games/useGames";
import { imageUrl as mangaImage, readSource, search as searchManga } from "../manga/api";
import { imageUrl as posterImage, search as searchShows, titleOf, typeOf } from "../movies/api";
import { highlight, searchEverything, type MangaHit, type SearchRow, type ShowHit } from "./search";

// Manga and shows wait for typing to pause, so each keystroke is not a request.
export const REMOTE_DELAY = 250;
// Room kept under the card for the island.
const BOTTOM_ROOM = 96;
const MIN_HEIGHT = 180;

export type SearchResultsHandle = {
  /** Moves the highlighted row (arrow keys). */
  move(step: 1 | -1): void;
  /** Picks the highlighted row; false when there is none. */
  pick(): boolean;
};

type Remote = { manga?: { source: "dex" | "pill"; items: MangaHit[] }; shows?: ShowHit[] };

// Manga and shows for the query. Each half keeps showing what it last found
// until the newer answer arrives, so the groups do not blink out on every
// keystroke; a request for an older query never lands (the live flag), and
// a failing source is left out.
function useRemoteResults(query: string): Remote {
  const [manga, setManga] = useState<Remote["manga"]>(undefined);
  const [shows, setShows] = useState<Remote["shows"]>(undefined);
  // An edit keeps the last results until the new ones arrive, but an emptied
  // box drops them: the next, unrelated query must not show (or let Enter
  // pick) the old query's manga and shows.
  const empty = !query.trim();
  const [wasEmpty, setWasEmpty] = useState(empty);
  if (empty !== wasEmpty) {
    setWasEmpty(empty);
    if (empty) {
      setManga(undefined);
      setShows(undefined);
    }
  }
  useEffect(() => {
    const needle = query.trim();
    if (!needle) return;
    let live = true;
    const timer = setTimeout(() => {
      const source = readSource();
      searchManga(source, needle)
        .then((page) => {
          if (live) setManga({ source, items: page.items.map((item) => ({ id: item.id, title: item.title, image: mangaImage(item.cover) || null })) });
        })
        .catch(() => live && setManga(undefined));
      searchShows("all", needle)
        .then((page) => {
          if (live) setShows(page.results.map((item) => ({ id: String(item.id), type: typeOf(item), title: titleOf(item), image: posterImage(item.poster_path, "w300") })));
        })
        .catch(() => live && setShows(undefined));
    }, REMOTE_DELAY);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);
  return useMemo(() => ({ manga, shows }), [manga, shows]);
}

const GLYPH: Record<SearchRow["kind"], IconName> = { game: "gamepad-2", manga: "sushi", show: "clapperboard", web: "search" };

function Thumb({ row }: { row: SearchRow }) {
  const [broken, setBroken] = useState(false);
  const src = row.kind === "web" ? null : row.image;
  if (src && !broken) {
    // No referrer: MangaDex swaps hotlinked covers for a placeholder.
    return <img className="home-result-thumb" src={src} alt="" width={28} height={28} loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} onError={() => setBroken(true)} />;
  }
  return (
    <span className="home-result-thumb is-glyph" aria-hidden="true">
      <Icon name={GLYPH[row.kind]} size={15} />
    </span>
  );
}

type SearchResultsProps = {
  ref?: Ref<SearchResultsHandle>;
  query: string;
  onPick: (row: SearchRow) => void;
  /** The highlighted row's element id, for the input's aria-activedescendant. */
  onActiveChange?: (id: string | undefined) => void;
  id?: string;
};

const optionId = (base: string, key: string) => `${base}-${key.replace(/[^\w-]/g, "_")}`;

export function SearchResults({ ref: handle, query, onPick, onActiveChange, id = "home-results" }: SearchResultsProps) {
  const { searchEngine } = useSettings();
  const library = useGamesCatalog("games");
  const webports = useGamesCatalog("webports");
  const remote = useRemoteResults(query);
  const box = useRef<HTMLDivElement>(null);
  const [maxHeight, setMaxHeight] = useState<number | undefined>(undefined);

  const groups = useMemo(
    () =>
      searchEverything(query, {
        games: [...library.games, ...webports.games],
        manga: remote.manga,
        shows: remote.shows,
        engine: searchEngine,
      }),
    [query, library.games, webports.games, remote, searchEngine],
  );
  const rows = useMemo(() => groups.flatMap((group) => group.rows), [groups]);

  // Enter plays the top game; with no game it does what the pill always did
  // (the web row), even after manga or shows arrive above it.
  const fallback = rows.find((row) => row.kind === "game") ?? rows.find((row) => row.kind === "web");
  const [chosen, setChosen] = useState<string | null>(null);
  const active = rows.find((row) => row.key === chosen) ?? fallback;
  const activeId = active ? optionId(id, active.key) : undefined;

  useEffect(() => {
    onActiveChange?.(activeId);
  }, [activeId, onActiveChange]);
  useEffect(() => () => onActiveChange?.(undefined), [onActiveChange]);

  // A fresh query starts from the top game again.
  useEffect(() => setChosen(null), [query]);

  useImperativeHandle(handle, () => ({
    move(step) {
      if (!rows.length) return;
      const index = active ? rows.indexOf(active) : -1;
      const next = rows[Math.min(rows.length - 1, Math.max(0, index + step))]!;
      setChosen(next.key);
      box.current?.querySelector(`#${CSS.escape(optionId(id, next.key))}`)?.scrollIntoView?.({ block: "nearest" });
    },
    pick() {
      if (!active) return false;
      onPick(active);
      return true;
    },
  }), [rows, active, onPick, id]);

  // The card stops above the island; past that it scrolls.
  useLayoutEffect(() => {
    const measure = () => {
      const top = box.current?.getBoundingClientRect().top ?? 0;
      setMaxHeight(Math.max(MIN_HEIGHT, innerHeight - top - BOTTOM_ROOM));
    };
    measure();
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, []);

  return (
    <div ref={box} id={id} className="home-results" role="listbox" aria-label="results" style={{ maxHeight }}>
      {groups.map((group) => (
        <div key={group.kind} role="group" aria-labelledby={`${id}-${group.kind}`}>
          <div className="home-results-group" id={`${id}-${group.kind}`}>{group.label}</div>
          {group.rows.map((row) => {
            const on = row === active;
            const title = row.kind === "web" ? webTitle(row) : highlight(row.title, query);
            return (
              <div
                key={row.key}
                id={optionId(id, row.key)}
                role="option"
                data-result-kind={row.kind}
                aria-selected={on}
                className={`home-result sl-press${on ? " is-active" : ""}`}
                onPointerMove={() => !on && setChosen(row.key)}
                // Keep focus in the search field.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onPick(row)}
              >
                <Thumb row={row} />
                <span className="home-result-title">
                  {title.map((part, index) => (part.match ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>))}
                </span>
                <span className="home-result-kind">
                  {row.action}
                  {on && " ↵"}
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// "search the web for “ret”": only the query itself is bold.
function webTitle(row: Extract<SearchRow, { kind: "web" }>): { text: string; match: boolean }[] {
  const at = row.title.indexOf(`“${row.query}”`);
  if (at < 0) return [{ text: row.title, match: false }];
  return [
    { text: row.title.slice(0, at + 1), match: false },
    { text: row.query, match: true },
    { text: row.title.slice(at + 1 + row.query.length), match: false },
  ];
}
