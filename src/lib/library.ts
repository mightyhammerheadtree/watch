// Favourites and recents for the games sheet, kept pure so the ordering is testable.
// Storage keys (breeze_favorites, breeze_recent) are owned by the store that
// calls these.
import type { Game } from "./games";

export type RecentItem = {
  kind: "game" | "movie" | "tv" | "manga";
  id: string;
  title: string;
  image?: string;
  at: number;
};

const MAX_RECENTS = 12;

export function toggleFavorite(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id];
}

// Newest first, one entry per kind+id, capped at 12.
export function addRecent(list: RecentItem[], item: Omit<RecentItem, "at">, now: number = Date.now()): RecentItem[] {
  const rest = list.filter((entry) => !(entry.kind === item.kind && entry.id === item.id));
  return [{ ...item, at: now }, ...rest].slice(0, MAX_RECENTS);
}

// Favourites keep their saved order, recents follow the recent list (games that
// aren't favourites), and everything else is alphabetical. A game appears in
// exactly one group. `query` filters all three by name, case-insensitively.
export function orderGamesForRail(
  games: Game[],
  favorites: string[],
  recents: RecentItem[],
  query: string,
): { favorites: Game[]; recents: Game[]; rest: Game[] } {
  const needle = query.trim().toLowerCase();
  const byId = new Map(games.map((game) => [game.id, game]));
  const matches = (game: Game) => !needle || game.name.toLowerCase().includes(needle);

  // A duplicate id in the saved list must not show a game twice.
  const uniqueFavorites = [...new Set(favorites)];
  const favoriteGames = uniqueFavorites.flatMap((id) => {
    const game = byId.get(id);
    return game && matches(game) ? [game] : [];
  });
  const taken = new Set(uniqueFavorites);

  const recentGames: Game[] = [];
  for (const recent of recents) {
    if (recent.kind !== "game" || taken.has(recent.id)) continue;
    const game = byId.get(recent.id);
    if (!game) continue;
    taken.add(recent.id);
    if (matches(game)) recentGames.push(game);
  }

  const rest = games
    .filter((game) => !taken.has(game.id) && matches(game))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { favorites: favoriteGames, recents: recentGames, rest };
}
