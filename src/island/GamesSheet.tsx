// The games sheet: rises out of the island without leaving the page. Library,
// webports and favourites tabs, a filter and a grid of covers. The ordering,
// hearts, status lines and retry are the ones the rail's games panel had.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { Game } from "../lib/games";
import { orderGamesForRail } from "../lib/library";
import { gamesStatus } from "../pages/games/status";
import { retryCatalog, useGamesCatalog, type GamesCatalog } from "../pages/games/useGames";
import { toggleFavoriteGame, useFavorites, useRecents } from "../stores/library";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { nextFocusIndex, nextGridIndex } from "./keys";
import { usingKeyboard } from "./modality";
import { VirtualList, type VirtualListHandle } from "./VirtualList";

type Tab = "games" | "webports" | "favourites";

const TABS: { value: Tab; label: string }[] = [
  { value: "games", label: "library" },
  { value: "webports", label: "webports" },
  { value: "favourites", label: "favourites" },
];

const GAP = 8;
// Under the cover: 5px of space and one 17px line of name.
const NAME_SPACE = 22;
// The sheet's inner width at 520px, until the first measurement.
const GUESS_WIDTH = 496;
// Two rows and a half: the cut row says the grid scrolls.
const VISIBLE_ROWS = 2.5;

type Cell = { game: Game; favourite: boolean };
type Row = { key: string; cells: Cell[]; first: number };

function Cover({ game }: { game: Game }) {
  const [broken, setBroken] = useState(false);
  if (!game.img || broken) {
    return (
      <span className="sheet-cover is-empty">
        <Icon name="gamepad-2" />
      </span>
    );
  }
  return <img className="sheet-cover" src={game.img} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBroken(true)} />;
}

// Favourites keep their saved order across both catalogs. The webports feed
// is only fetched when one of them is a webport.
function useFavouriteGames(library: GamesCatalog, ids: string[], enabled: boolean): GamesCatalog {
  const webports = useGamesCatalog("webports", enabled && ids.some((id) => id.startsWith("wp:")));
  return useMemo(() => {
    const byId = new Map([...library.games, ...webports.games].map((game) => [game.id, game]));
    return { games: ids.flatMap((id) => byId.get(id) ?? []), status: library.status };
  }, [library, webports.games, ids]);
}

type GamesSheetProps = {
  /** Dropping away after a close: inert, and no longer the sheet by id. */
  closing?: boolean;
  /** The games item: the sheet springs out of (and back into) it. */
  anchor?: RefObject<HTMLElement | null>;
  onPlay: (game: Game) => void;
  onClose: () => void;
};

export function GamesSheet({ closing = false, anchor, onPlay, onClose }: GamesSheetProps) {
  // Not persisted: the old games page did not remember the source either.
  const [tab, setTab] = useState<Tab>("games");
  const library = useGamesCatalog("games");
  const webports = useGamesCatalog("webports", tab === "webports");
  const favouriteIds = useFavorites();
  const recents = useRecents();
  const favourites = useFavouriteGames(library, favouriteIds, tab === "favourites");
  const [query, setQuery] = useState("");
  const [width, setWidth] = useState(GUESS_WIDTH);
  const sheet = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const filter = useRef<HTMLInputElement>(null);
  const list = useRef<VirtualListHandle>(null);
  // Distance from the window's bottom to the sheet's top, for the dim, and
  // the games item's centre across the sheet, for where it springs from.
  const [top, setTop] = useState(0);
  const [originX, setOriginX] = useState<number | null>(null);

  const catalog = tab === "games" ? library : tab === "webports" ? webports : favourites;

  // The caret starts in the filter, except on touch, where it would throw up
  // the on-screen keyboard over the sheet.
  useEffect(() => {
    const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    if (!coarse) filter.current?.focus({ preventScroll: true });
  }, []);

  // Layout boxes (offset*), not transformed rects: the sheet is mid-spring.
  useLayoutEffect(() => {
    const el = sheet.current;
    const gridEl = grid.current;
    if (!el) return;
    const measure = () => {
      setTop(innerHeight - el.offsetTop);
      if (gridEl?.clientWidth) setWidth(gridEl.clientWidth);
      const item = anchor?.current;
      if (item) {
        const box = item.getBoundingClientRect();
        setOriginX(box.left + box.width / 2 - el.offsetLeft);
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [anchor]);

  const changeTab = (next: Tab) => {
    setTab(next);
    // Each tab has its own list, so a filter for one makes no sense in the other.
    setQuery("");
  };

  const cells = useMemo<Cell[]>(() => {
    if (tab === "favourites") {
      const needle = query.trim().toLowerCase();
      return favourites.games.filter((game) => !needle || game.name.toLowerCase().includes(needle)).map((game) => ({ game, favourite: true }));
    }
    const groups = orderGamesForRail(catalog.games, favouriteIds, recents, query);
    return [
      ...groups.favorites.map((game) => ({ game, favourite: true })),
      ...groups.recents.map((game) => ({ game, favourite: false })),
      ...groups.rest.map((game) => ({ game, favourite: false })),
    ];
  }, [tab, catalog.games, favourites.games, favouriteIds, recents, query]);

  const cols = width < 420 ? 4 : 6;
  const cellSize = (width - GAP * (cols - 1)) / cols;
  const rowHeight = Math.round(cellSize + NAME_SPACE + GAP);
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (let first = 0; first < cells.length; first += cols) out.push({ key: `r${first / cols}`, cells: cells.slice(first, first + cols), first });
    return out;
  }, [cells, cols]);
  const heightOf = useCallback(() => rowHeight, [rowHeight]);
  const keyOf = useCallback((row: Row) => row.key, []);

  // The cells as last rendered. flushSync below commits synchronously, and
  // layout effects run in that commit, so this is current right after it.
  const latest = useRef(cells);
  useLayoutEffect(() => {
    latest.current = cells;
  });

  const focusCell = (index: number, part: "game" | "heart" = "game") => {
    const root = grid.current;
    // latest, not cells: hearting calls this right after a synchronous re-render.
    if (!root || index < 0 || index >= latest.current.length) return;
    const selector = `[data-index="${index}"] .sheet-${part}`;
    if (!root.querySelector(selector)) list.current?.reveal(`r${Math.floor(index / cols)}`);
    root.querySelector<HTMLElement>(selector)?.focus();
  };

  // Hearting moves the game to the front. If its cell left the rendered
  // window, scroll it back in and put keyboard focus on its heart again.
  const toggleFavourite = (game: Game) => {
    flushSync(() => toggleFavoriteGame(game.id));
    const root = grid.current;
    if (!root || !usingKeyboard() || root.contains(document.activeElement)) return;
    const index = latest.current.findIndex((cell) => cell.game.id === game.id);
    if (index >= 0) focusCell(index, "heart");
  };

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
    if (!cell) return;
    const next = nextGridIndex(cells.length, Number(cell.dataset.index), event.key, cols);
    if (next === null) return;
    event.preventDefault();
    if (next === "above") filter.current?.focus();
    else focusCell(next);
  };

  const onTabsKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.findIndex((entry) => entry.value === tab);
    const next = nextFocusIndex(TABS.length, index, event.key, "horizontal");
    if (next === null) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        filter.current?.focus();
      }
      return;
    }
    event.preventDefault();
    changeTab(TABS[next]!.value);
    sheet.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  const renderRow = (row: Row) => (
    <div className="sheet-row" role="presentation">
      {row.cells.map(({ game, favourite }, offset) => (
        <div key={game.id} className={`sheet-cell${favourite ? " is-fav" : ""}`} data-game-id={game.id} data-index={row.first + offset}>
          <button type="button" className="sheet-game sl squish" onClick={() => onPlay(game)}>
            <Cover game={game} />
            <span className="sheet-name">{game.name}</span>
          </button>
          <button
            type="button"
            className="sheet-heart squish"
            aria-label={`Favourite ${game.name}`}
            title={favourite ? "Remove from favourites" : "Add to favourites"}
            aria-pressed={favourite}
            onClick={() => toggleFavourite(game)}
          >
            <Icon name="heart" size={13} />
          </button>
        </div>
      ))}
    </div>
  );

  const count = catalog.games.length;
  const noun = tab === "webports" ? "webports" : tab === "favourites" ? "favourites" : "games";
  let message: string | null;
  if (tab === "favourites") {
    const needle = query.trim();
    message = catalog.status === "loading" && !cells.length ? "loading games…" : cells.length ? null : needle ? `no favourites match “${needle}”.` : "no favourites yet.";
  } else {
    message = gamesStatus(catalog.status, tab, cells.length, query);
  }

  const gridHeight = Math.min(rows.length, VISIBLE_ROWS) * rowHeight;

  return (
    <>
      <div
        className={`island-scrim${closing ? " is-closing" : ""}`}
        aria-hidden="true"
        style={{ "--sheet-top": `${top}px` } as CSSProperties}
        onPointerDown={onClose}
      />
      <div
        ref={sheet}
        id={closing ? undefined : "games-sheet"}
        className={`sheet glass-surface${closing ? " is-closing" : ""}`}
        role="dialog"
        aria-label="games"
        inert={closing}
        style={originX === null ? undefined : ({ "--origin-x": `${originX}px` } as CSSProperties)}
      >
        <div className="sheet-tabs" role="tablist" aria-label="Game source" onKeyDown={onTabsKey}>
          {TABS.map((entry) => {
            const selected = entry.value === tab;
            return (
              <button
                key={entry.value}
                type="button"
                role="tab"
                className="sheet-tab sl"
                aria-selected={selected}
                aria-controls="games-sheet-grid"
                tabIndex={selected ? 0 : -1}
                onClick={() => changeTab(entry.value)}
              >
                {entry.label}
              </button>
            );
          })}
        </div>

        <label className="sheet-filter">
          <Icon name="search" size={14} />
          <input
            ref={filter}
            className="sheet-filter-input"
            type="search"
            aria-label={`Filter ${noun}`}
            placeholder={count ? `filter ${count} ${noun}` : `filter ${noun}`}
            value={query}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              // Enter plays the first match, so filter-and-go needs no mouse.
              if (event.key === "Enter" && cells[0]) onPlay(cells[0].game);
              else if (event.key === "ArrowDown" && cells.length) {
                event.preventDefault();
                focusCell(0);
              }
            }}
          />
        </label>

        <div ref={grid} id="games-sheet-grid" className="sheet-grid" onKeyDown={onGridKey} style={{ "--cols": cols } as CSSProperties}>
          {message ? (
            <div className="sheet-note-row">
              <p className="sheet-note" role="status">{message}</p>
              {catalog.status === "error" && tab !== "favourites" && (
                <Button size="sm" onClick={() => retryCatalog(tab)}>try again</Button>
              )}
            </div>
          ) : (
            <VirtualList
              ref={list}
              className="sheet-list"
              items={rows}
              getKey={keyOf}
              heightOf={heightOf}
              renderItem={renderRow}
              resetKey={`${tab}:${query}`}
              style={{ height: gridHeight }}
            />
          )}
        </div>
      </div>
    </>
  );
}
