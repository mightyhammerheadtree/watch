// Which channel categories are folded in the sidebar. Persisted per browser
// (Discord keeps it per device too), as one small list of category ids.
import { appStorage } from "../../../lib/storage";
import { createStore } from "../../../stores/createStore";

export const COLLAPSED_KEY = "breeze_chat_collapsed";
// Ids of deleted categories would otherwise pile up forever.
const MAX_REMEMBERED = 200;

function read(): number[] {
  try {
    const saved: unknown = JSON.parse(appStorage().getItem(COLLAPSED_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter((id): id is number => Number.isInteger(id)) : [];
  } catch {
    return [];
  }
}

const store = createStore<number[]>(read());

export const useCollapsed = (categoryId: number): boolean => store.use((ids) => ids.includes(categoryId));

export function toggleCollapsed(categoryId: number): void {
  store.set((ids) => (ids.includes(categoryId) ? ids.filter((id) => id !== categoryId) : [...ids, categoryId].slice(-MAX_REMEMBERED)));
  appStorage().setItem(COLLAPSED_KEY, JSON.stringify(store.get()));
}

/** Tests start from what storage holds now. */
export function resetCollapsedForTests(): void {
  store.set(read());
}
