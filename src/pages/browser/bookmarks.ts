// The browser's bookmarks: a list of pages, saved in localStorage
// (breeze_bookmarks), shown as a grid of favicons above the new tab button.
// The star in the address bar adds or removes the current page.
import { isInternal } from "../../lib/browser-url";
import { appStorage } from "../../lib/storage";
import { createStore } from "../../stores/createStore";

const KEY = "breeze_bookmarks";
/** Enough for a grid that still fits beside a few tabs. */
export const BOOKMARK_MAX = 40;

export type Bookmark = { url: string; title: string };

// Saved data is distrusted: only http(s) pages with a title string survive.
function read(): Bookmark[] {
  try {
    const raw: unknown = JSON.parse(appStorage().getItem(KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: Bookmark[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== "object") continue;
      const { url, title } = entry as Record<string, unknown>;
      if (typeof url !== "string" || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      out.push({ url, title: typeof title === "string" ? title : url });
    }
    return out.slice(0, BOOKMARK_MAX);
  } catch {
    return [];
  }
}

export const bookmarkStore = createStore<Bookmark[]>(read());

function save(next: Bookmark[]) {
  bookmarkStore.set(next);
  try {
    appStorage().setItem(KEY, JSON.stringify(next));
  } catch {
    // storage full or blocked: the bookmarks still work this session
  }
}

export const useBookmarks = (): Bookmark[] => bookmarkStore.use((list) => list);

/** Only real pages can be bookmarked, not breeze's own new tab page. */
export const canBookmark = (url: string): boolean => Boolean(url) && !isInternal(url) && /^https?:\/\//i.test(url);

/** Adds the page at the end, or removes it when it is already there. Returns whether it is now bookmarked. */
export function toggleBookmark(url: string, title: string): boolean {
  const list = bookmarkStore.get();
  if (list.some((b) => b.url === url)) {
    save(list.filter((b) => b.url !== url));
    return false;
  }
  if (!canBookmark(url) || list.length >= BOOKMARK_MAX) return false;
  save([...list, { url, title: title.trim() || url }]);
  return true;
}

export function removeBookmark(url: string): void {
  save(bookmarkStore.get().filter((b) => b.url !== url));
}

// Another tab changed the bookmarks.
window.addEventListener("storage", (event) => {
  if (event.key === null || event.key === KEY) bookmarkStore.set(read());
});

export function resetForTests(): void {
  bookmarkStore.set(read());
}
