// One search for everything on home: games from the local catalogs, then
// manga and shows from their APIs, then the web. Pure, so ranking and grouping
// are testable; SearchResults fetches and feeds it.
import { DEFAULT_SEARCH_ENGINE, SEARCH_ENGINES, resolveUrl } from "../../lib/browser-url";
import type { Game } from "../../lib/games";

export const GAME_LIMIT = 3;
export const MANGA_LIMIT = 2;
export const SHOW_LIMIT = 2;

export type MangaHit = { id: string; title: string; image?: string | null };
export type ShowHit = { id: string; type: "movie" | "tv"; title: string; image?: string | null };

export type SearchRow =
  | { kind: "game"; key: string; title: string; image?: string; action: "play"; game: Game }
  | { kind: "manga"; key: string; title: string; image?: string | null; action: "read"; source: "dex" | "pill"; id: string }
  | { kind: "show"; key: string; title: string; image?: string | null; action: "watch"; type: "movie" | "tv"; id: string }
  | { kind: "web"; key: string; title: string; action: string; input: string; query: string };

export type SearchGroup = { kind: "games" | "manga" | "shows" | "web"; label: string; rows: SearchRow[] };

export type SearchDeps = {
  /** The library first, then webports: a webport named like a library game is dropped. */
  games: Game[];
  manga?: { source: "dex" | "pill"; items: MangaHit[] };
  shows?: ShowHit[];
  engine: string;
};

/** Names that start with the query first, then names that merely contain it, each alphabetical. */
export function rankGames(games: Game[], query: string, limit = GAME_LIMIT): Game[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const seen = new Set<string>();
  const prefix: Game[] = [];
  const inside: Game[] = [];
  for (const game of games) {
    const name = game.name.toLowerCase();
    if (seen.has(name)) continue;
    const at = name.indexOf(needle);
    if (at < 0) continue;
    seen.add(name);
    (at === 0 ? prefix : inside).push(game);
  }
  const byName = (a: Game, b: Game) => a.name.localeCompare(b.name);
  return [...prefix.sort(byName), ...inside.sort(byName)].slice(0, limit);
}

export function searchEverything(query: string, deps: SearchDeps): SearchGroup[] {
  const needle = query.trim();
  if (!needle) return [];
  const groups: SearchGroup[] = [];

  const games = rankGames(deps.games, needle);
  if (games.length) {
    groups.push({
      kind: "games",
      label: "games",
      rows: games.map((game) => ({ kind: "game", key: `game:${game.id}`, title: game.name, image: game.img, action: "play", game })),
    });
  }

  const manga = deps.manga;
  if (manga?.items.length) {
    groups.push({
      kind: "manga",
      label: "manga",
      rows: manga.items.slice(0, MANGA_LIMIT).map((item) => ({
        kind: "manga",
        key: `manga:${manga.source}:${item.id}`,
        title: item.title,
        image: item.image,
        action: "read",
        source: manga.source,
        id: item.id,
      })),
    });
  }

  if (deps.shows?.length) {
    groups.push({
      kind: "shows",
      label: "shows",
      rows: deps.shows.slice(0, SHOW_LIMIT).map((show) => ({
        kind: "show",
        key: `show:${show.type}:${show.id}`,
        title: show.title,
        image: show.image,
        action: "watch",
        type: show.type,
        id: show.id,
      })),
    });
  }

  // What the browser would do with the input: an address opens, anything
  // else goes to the chosen search engine.
  const engine = SEARCH_ENGINES[deps.engine] ? deps.engine : DEFAULT_SEARCH_ENGINE;
  const searches = resolveUrl(needle, engine) === SEARCH_ENGINES[engine]!.replace("%s", encodeURIComponent(needle));
  groups.push({
    kind: "web",
    label: "web",
    rows: [
      {
        kind: "web",
        key: "web",
        title: searches ? `search the web for “${needle}”` : `open “${needle}”`,
        action: searches ? engine.toLowerCase() : "open",
        input: needle,
        query: needle,
      },
    ],
  });

  return groups;
}

/** Splits `text` around the first case-insensitive match of `query`, for bolding. */
export function highlight(text: string, query: string): { text: string; match: boolean }[] {
  const needle = query.trim().toLowerCase();
  const at = needle ? text.toLowerCase().indexOf(needle) : -1;
  if (at < 0) return [{ text, match: false }];
  const parts = [
    { text: text.slice(0, at), match: false },
    { text: text.slice(at, at + needle.length), match: true },
    { text: text.slice(at + needle.length), match: false },
  ];
  return parts.filter((part) => part.text);
}
