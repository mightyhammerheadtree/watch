import { addRecent, toggleFavorite, type RecentItem } from "../lib/library";
import { createStore } from "./createStore";

const FAVORITES_KEY = "breeze_favorites";
const RECENT_KEY = "breeze_recent";
const KINDS: RecentItem["kind"][] = ["game", "movie", "tv", "manga"];

type Library = { favorites: string[]; recents: RecentItem[] };

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

// Saved data is distrusted: a hand-edited or older entry must not crash the rail.
function readFavorites(): string[] {
  const raw = readJson(FAVORITES_KEY);
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((id): id is string => typeof id === "string" && id !== ""))];
}

function readRecents(): RecentItem[] {
  const raw = readJson(RECENT_KEY);
  if (!Array.isArray(raw)) return [];
  const items: RecentItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { kind, id, title, image, at } = entry as Record<string, unknown>;
    if (!KINDS.includes(kind as RecentItem["kind"]) || typeof id !== "string" || typeof title !== "string") continue;
    items.push({
      kind: kind as RecentItem["kind"],
      id,
      title,
      ...(typeof image === "string" ? { image } : {}),
      at: typeof at === "number" && Number.isFinite(at) ? at : 0,
    });
  }
  return items.slice(0, 12);
}

const read = (): Library => ({ favorites: readFavorites(), recents: readRecents() });

export const libraryStore = createStore<Library>(read());

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked: the in-memory list still works for this session
  }
}

export function toggleFavoriteGame(id: string): void {
  const favorites = toggleFavorite(libraryStore.get().favorites, id);
  write(FAVORITES_KEY, favorites);
  libraryStore.set((library) => ({ ...library, favorites }));
}

export function recordRecent(item: Omit<RecentItem, "at">): void {
  const recents = addRecent(libraryStore.get().recents, item);
  write(RECENT_KEY, recents);
  libraryStore.set((library) => ({ ...library, recents }));
}

export const useFavorites = (): string[] => libraryStore.use((library) => library.favorites);
export const useRecents = (): RecentItem[] => libraryStore.use((library) => library.recents);

window.addEventListener("storage", (event) => {
  if (event.key === null || event.key === FAVORITES_KEY || event.key === RECENT_KEY) libraryStore.set(read());
});

export function resetForTests(): void {
  libraryStore.set(read());
}
