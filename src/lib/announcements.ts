// Announcements and What's new: shapes the JSON the owner edits
// (assets/json/announcements.json) into something safe to render, and decides
// what the visitor has not seen yet. Pure, so it runs under vitest.
//
// {
//   "banner": { "id", "text", "href"?, "linkText"? } | null,
//   "entries": [ { "id", "version"?, "date"?, "title"?, "items": ["…"], "link"?: { "href", "text" } } ]   // newest first
//
// An entry needs a version or a title. The version ("1.4.0") is the heading;
// the title becomes its one-line summary. Without a version the title is the heading.
// }

export type AnnounceLink = { href: string; text: string };
export type AnnounceBanner = { id: string; text: string; link: AnnounceLink | null };
export type AnnounceEntry = {
  id: string;
  version: string;
  title: string;
  heading: string;
  date: string;
  items: string[];
  link: AnnounceLink | null;
};
export type Announcements = { banner: AnnounceBanner | null; entries: AnnounceEntry[] };

type Loose = any;

function announceText(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

// Only plain https links, so a typo or a bad edit cannot ship a javascript: url.
function announceLink(link: Loose): AnnounceLink | null {
  const href = announceText(link?.href, 500);
  if (!href) return null;
  try {
    const url = new URL(href);
    if (url.protocol !== "https:") return null;
    return { href: url.href, text: announceText(link.text ?? link.linkText, 80) || url.hostname };
  } catch {
    return null;
  }
}

export function normalizeAnnouncements(raw: unknown): Announcements {
  const source: Loose = raw && typeof raw === "object" ? raw : {};

  const bannerId = announceText(source.banner?.id, 80);
  const bannerText = announceText(source.banner?.text, 300);
  const banner = bannerId && bannerText
    ? { id: bannerId, text: bannerText, link: announceLink({ href: source.banner.href, text: source.banner.linkText }) }
    : null;

  const seen = new Set<string>();
  const entries: AnnounceEntry[] = [];
  for (const item of Array.isArray(source.entries) ? source.entries : []) {
    const id = announceText(item?.id, 80);
    const title = announceText(item?.title, 120);
    const version = announceText(item?.version, 24).replace(/^v(?=\d)/i, "");
    if (!id || (!title && !version) || seen.has(id)) continue;
    seen.add(id);
    const date = announceText(item.date, 10);
    entries.push({
      id,
      version,
      title,
      heading: version ? `v${version}` : title,
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "",
      items: (Array.isArray(item.items) ? item.items : []).map((line: unknown) => announceText(line, 300)).filter(Boolean).slice(0, 12),
      link: announceLink(item.link),
    });
  }
  return { banner, entries };
}

// Entries are newest first, so everything before the last-seen id is new. A
// visitor whose last-seen entry was removed sees them all as new.
export function unseenEntries<T extends { id: string }>(entries: T[], lastSeenId: string | null | undefined): T[] {
  if (!lastSeenId) return entries.slice();
  const index = entries.findIndex((entry) => entry.id === lastSeenId);
  return index === -1 ? entries.slice() : entries.slice(0, index);
}

export function formatAnnounceDate(date: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
  if (!match) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = months[Number(match[2]) - 1];
  return month ? `${month} ${Number(match[3])}, ${match[1]}` : "";
}

// ---- first visit and auto-open ---------------------------------------------

export const SEEN_KEY = "breeze_whatsnew_seen";
export const BANNER_KEY = "breeze_banner_dismissed";
// The launch screen owns the first few seconds; a popup over it would be missed.
export const AUTO_OPEN_DELAY = 3800;

/** Whether any breeze_* key is saved, apart from the two this feature writes itself. */
export function hasBreezeData(storage: Pick<Storage, "length" | "key">): boolean {
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith("breeze_") && key !== SEEN_KEY && key !== BANNER_KEY) return true;
    }
  } catch {
    // unreadable storage counts as no data
  }
  return false;
}

/**
 * A visitor with no breeze data at all is new: popping up changes they have
 * never seen the "before" of is noise, so they start at the newest entry and
 * later ones announce themselves (see seedSeen).
 */
export function isFirstVisit(lastSeen: string | null, storage: Pick<Storage, "length" | "key">): boolean {
  return !lastSeen && !hasBreezeData(storage);
}

/** The entry id to save as seen for a first visit, or null when nothing is to be saved. */
export function seedSeen(entries: { id: string }[], firstVisit: boolean): string | null {
  return firstVisit ? (entries[0]?.id ?? null) : null;
}

/**
 * The browser fills the window with its own chrome, and the players and the
 * games sheet take the screen, so neither the banner nor the auto-opened
 * window belongs there (the legacy `body.browser-open` / `games-open` classes).
 */
export function announcementsSuppressed(state: { routeName: string; gamePlayer: boolean; moviePlayer: boolean; gamesOpen: boolean }): boolean {
  return state.routeName === "browser" || state.gamePlayer || state.moviePlayer || state.gamesOpen;
}

/** A returning visitor with something unseen gets the window opened for them. */
export function shouldAutoOpen(state: { unseen: number; firstVisit: boolean; suppressed: boolean }): boolean {
  return !state.firstVisit && state.unseen > 0 && !state.suppressed;
}
