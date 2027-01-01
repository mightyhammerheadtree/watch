// The announcements file, fetched once and shared: the island's bell dot, the
// home widget, the What's new dialog and the banner all read the same copy.
// The storage logic is the legacy b.announcements.js: the id of the newest
// entry seen, the id of the dismissed banner, and a first visit that starts at
// the newest entry.
import { useEffect } from "react";
import { asset } from "../lib/asset";
import {
  BANNER_KEY,
  SEEN_KEY,
  isFirstVisit,
  normalizeAnnouncements,
  seedSeen,
  unseenEntries,
  type AnnounceEntry,
  type Announcements,
} from "../lib/announcements";
import { createStore } from "./createStore";

type State = { data: Announcements | null; seen: string | null; dismissed: string | null };

// Storage can be blocked or full; announcements must never depend on it.
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // not persisted; the state still holds for this visit
  }
}

function initial(): State {
  return { data: null, seen: read(SEEN_KEY), dismissed: read(BANNER_KEY) };
}

const store = createStore<State>(initial());

// Decided when this module loads, before anything else of ours has written
// storage: by the time the file arrives, the app may already have saved
// settings, which would make a first visit look like a returning one.
function readFirstVisit(): boolean {
  try {
    return isFirstVisit(read(SEEN_KEY), localStorage);
  } catch {
    return false;
  }
}
let firstVisit = readFirstVisit();

/** True for a visitor with no breeze data at the start of this visit; they are seeded, not greeted. */
export const isFirstVisitNow = (): boolean => firstVisit;

let request: Promise<Announcements | null> | null = null;

export function loadAnnouncements(): Promise<Announcements | null> {
  request ??= fetch(asset("assets/json/announcements.json"), { cache: "no-cache" })
    .then((res) => (res.ok ? res.json() : null))
    .then((raw) => {
      if (raw === null) return null;
      const data = normalizeAnnouncements(raw);
      // A first visit starts at the newest entry, so only later ones count as unseen.
      const seed = seedSeen(data.entries, firstVisit);
      if (seed) write(SEEN_KEY, seed);
      store.set((state) => ({ ...state, data, seen: seed ?? state.seen }));
      return data;
    })
    .catch(() => null); // no announcements is fine
  return request;
}

function useLoaded(): void {
  useEffect(() => {
    void loadAnnouncements();
  }, []);
}

export function useAnnouncementsData(): Announcements | null {
  useLoaded();
  return store.use((state) => state.data);
}

export function useNewestEntry(): AnnounceEntry | null {
  useLoaded();
  return store.use((state) => state.data?.entries[0] ?? null);
}

/** The id of the newest entry seen, or null when nothing is saved. */
export function useSeenId(): string | null {
  return store.use((state) => state.seen);
}

export const currentAnnouncements = (): { data: Announcements | null; unseen: AnnounceEntry[] } => {
  const { data, seen } = store.get();
  return { data, unseen: data ? unseenEntries(data.entries, seen) : [] };
};

/**
 * The island's bell dot: something newer than the entry last seen. A first
 * visit is seeded at the newest entry when the file arrives, so it has no dot
 * until a later entry is published.
 */
export function useWhatsNewUnseen(): boolean {
  useLoaded();
  return store.use((state) => (state.data ? unseenEntries(state.data.entries, state.seen).length > 0 : false));
}

/** Opening What's new marks the newest entry seen, as the legacy dialog did. */
export function markWhatsNewSeen(): void {
  const id = store.get().data?.entries[0]?.id;
  if (!id) return;
  write(SEEN_KEY, id);
  store.set((state) => (state.seen === id ? state : { ...state, seen: id }));
}

/** Remembers the dismissed banner by id, so a new banner shows again. */
export function dismissAnnouncementBanner(): void {
  const id = store.get().data?.banner?.id;
  if (!id) return;
  write(BANNER_KEY, id);
  store.set((state) => ({ ...state, dismissed: id }));
}

export const useDismissedBannerId = (): string | null => store.use((state) => state.dismissed);

export function resetForTests(): void {
  request = null;
  firstVisit = readFirstVisit();
  store.set(initial());
}
