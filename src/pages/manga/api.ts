// The manga API, ported from assets/js/b.manga.js. Both sources are served by
// the Bun server under /api/manga/*: MangaDex through server/manga.ts, and
// MangaPill (for series MangaDex lacks) through server/mangapill.ts, which
// returns the same shapes. MangaPill's image host rejects hotlinking, so its
// covers and pages arrive already pointed at /api/manga/img?u=….
import { breezeApi } from "../../lib/globals";

export type Source = "dex" | "pill";

export type MangaItem = { id: string; title: string; cover: string };
export type BrowsePage = { total: number; items: MangaItem[]; next: number | null };

export type Series = MangaItem & {
  description: string;
  status: string;
  year: number | null;
  tags: string[];
  authors: string[];
};

// `chapter` is the number as text ("" for a oneshot). MangaPill reports no
// page count, so `pages` is 0 there.
export type Chapter = { id: string; chapter: string; title: string; pages: number };

type SourceInfo = {
  label: string;
  /** The first cursor: MangaDex pages by offset, MangaPill by page number. */
  first: number;
  browse: (title: string, cursor: number) => string;
  detail: (id: string) => string;
  chapters: (id: string) => string;
  pages: (chapterId: string) => string;
  heading: (title: string) => string;
};

export const SOURCES: Record<Source, SourceInfo> = {
  dex: {
    label: "MangaDex",
    first: 0,
    browse: (title, cursor) =>
      title ? `search?title=${encodeURIComponent(title)}&offset=${cursor}` : `latest?offset=${cursor}`,
    detail: (id) => id,
    chapters: (id) => `${id}/chapters`,
    pages: (id) => `chapter/${id}/pages`,
    heading: (title) => (title ? "results" : "latest updates"),
  },
  pill: {
    label: "MangaPill",
    first: 1,
    browse: (title, cursor) => `pill/search?title=${encodeURIComponent(title)}&page=${cursor}`,
    detail: (id) => `pill/title/${id}`,
    chapters: (id) => `pill/title/${id}/chapters`,
    pages: (id) => `pill/chapter/${id}/pages`,
    heading: (title) => (title ? "results" : "newest"),
  },
};

export const SOURCE_OPTIONS: { value: Source; label: string }[] = [
  { value: "dex", label: SOURCES.dex.label },
  { value: "pill", label: SOURCES.pill.label },
];

// Same key and values as the legacy page ("dex" / "pill", which are also the
// route's source segment), so the choice carries over. MangaPill is the default.
export const SOURCE_KEY = "breeze.manga.source";

export const isSource = (value: unknown): value is Source => value === "dex" || value === "pill";

export function readSource(): Source {
  try {
    const saved = localStorage.getItem(SOURCE_KEY);
    if (isSource(saved)) return saved;
  } catch {
    // storage can be blocked; the default source is fine
  }
  return "pill";
}

export function saveSource(source: Source): void {
  try {
    localStorage.setItem(SOURCE_KEY, source);
  } catch {
    // not persisted; still switches for this visit
  }
}

export const otherSource = (source: Source): Source => (source === "dex" ? "pill" : "dex");

// ---- requests ------------------------------------------------------------------

// The lowercase status lines are the legacy copy and are shown as-is. A
// network failure reads the same as a failing upstream.
export async function api<T>(path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(breezeApi(`/api/manga/${path}`));
  } catch {
    throw new Error("the source is not responding");
  }
  if (!response.ok) throw new Error(response.status === 404 ? "not found" : "the source is not responding");
  return (await response.json()) as T;
}

// MangaDex has a real "latest" list; MangaPill's is its search with no title
// (the homepage's recently updated series, a single page).
export function latest(source: Source, cursor: number = SOURCES[source].first): Promise<BrowsePage> {
  return api<BrowsePage>(SOURCES[source].browse("", cursor));
}

export function search(source: Source, query: string, cursor: number = SOURCES[source].first): Promise<BrowsePage> {
  return api<BrowsePage>(SOURCES[source].browse(query, cursor));
}

export function series(source: Source, id: string): Promise<Series> {
  return api<Series>(SOURCES[source].detail(id));
}

export async function chapters(source: Source, id: string): Promise<Chapter[]> {
  return (await api<{ chapters?: Chapter[] }>(SOURCES[source].chapters(id))).chapters ?? [];
}

export async function pages(source: Source, chapterId: string): Promise<string[]> {
  return (await api<{ pages?: string[] }>(SOURCES[source].pages(chapterId))).pages ?? [];
}

// Covers and pages: MangaPill's are root-relative /api/manga/img?u=… paths,
// which breezeApi points at the configured backend; MangaDex's are absolute
// and pass through unchanged.
export const imageUrl = (src: string | null | undefined): string => (src ? breezeApi(src) : "");

// ---- one series, shared by the detail page and the reader ------------------------

// The legacy page handed the loaded series and chapter list from the detail
// view to the reader in memory. Routes remount the views, so the last series
// is kept here instead: opening a chapter, or stepping to the next one, does
// not fetch the chapter list again. A failed load is never kept.
export type SeriesData = { info: Series; chapters: Chapter[] };

const SERIES_TTL = 10 * 60 * 1000;
let cached: { key: string; at: number; promise: Promise<SeriesData>; value?: SeriesData } | null = null;

export function loadSeries(source: Source, id: string, now: number = Date.now()): Promise<SeriesData> {
  const key = `${source}:${id}`;
  if (cached && cached.key === key && now - cached.at < SERIES_TTL) return cached.promise;
  const entry: NonNullable<typeof cached> = {
    key,
    at: now,
    promise: Promise.all([series(source, id), chapters(source, id)]).then(([info, list]) => {
      const value = { info, chapters: list };
      entry.value = value;
      return value;
    }),
  };
  entry.promise.catch(() => {
    if (cached === entry) cached = null;
  });
  cached = entry;
  return entry.promise;
}

/** The loaded series, if it is the cached one, so a remount can paint at once. */
export function peekSeries(source: Source, id: string, now: number = Date.now()): SeriesData | undefined {
  const key = `${source}:${id}`;
  return cached && cached.key === key && now - cached.at < SERIES_TTL ? cached.value : undefined;
}

export function forgetSeries(): void {
  cached = null;
}

export { createSession } from "../../lib/session";

// ---- mapping -------------------------------------------------------------------

export const chapterNumber = (chapter: Chapter): string => (chapter.chapter ? `Chapter ${chapter.chapter}` : "Oneshot");

export const chapterLabel = (chapter: Chapter): string =>
  chapter.title ? `${chapterNumber(chapter)} · ${chapter.title}` : chapterNumber(chapter);

export const detailMeta = (info: Series): string =>
  [info.authors.join(", "), info.status, info.year].filter(Boolean).join(" · ");

// Recents are saved as "<source>:<id>", which the home "jump back in" card
// turns back into the series route (src/pages/home/Widgets.tsx).
export const recentId = (source: Source, id: string): string => `${source}:${id}`;

// Both sources list chapters oldest first; that order drives Start reading and
// prev/next. The detail page shows the list newest first.
export function neighbours(list: Chapter[], chapterId: string): { index: number; prev?: Chapter; next?: Chapter } {
  const index = list.findIndex((chapter) => chapter.id === chapterId);
  if (index < 0) return { index };
  return { index, prev: list[index - 1], next: list[index + 1] };
}

// Image nodes sometimes drop a request; the reader tries again a few times,
// waiting a little longer each time, before showing the page as failed.
export const PAGE_RETRIES = 3;
export const retryDelay = (attempt: number): number => 800 * attempt;
export const retrySrc = (src: string, attempt: number): string =>
  attempt ? `${src}${src.includes("?") ? "&" : "?"}retry=${attempt}` : src;
