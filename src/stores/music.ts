// Your music library: liked songs, playlists and recently played, saved in
// localStorage (breeze_music). Songs are stored whole (title, artists, art…)
// so the library shows without asking the catalogue again.
import type { Track } from "../pages/music/api";
import { appStorage } from "../lib/storage";
import { createStore } from "./createStore";

const KEY = "breeze_music";
const RECENT_MAX = 30;
export const PLAYLIST_NAME_MAX = 60;
/** The liked songs playlist's route id. */
export const LIKED = "liked";

export type Playlist = { id: string; name: string; tracks: Track[]; created: number };
export type MusicLibrary = { liked: Track[]; playlists: Playlist[]; recent: Track[] };

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

// Saved data is distrusted: a hand-edited or older entry must not crash the page.
export function cleanTrack(raw: unknown): Track | null {
  const t = record(raw);
  const id = str(t.id);
  const title = str(t.title);
  if (!/^\d{1,24}$/.test(id) || !title) return null;
  const album = record(t.album);
  const art = str(t.art);
  return {
    id,
    title,
    artists: (Array.isArray(t.artists) ? t.artists : [])
      .map(record)
      .filter((a) => str(a.name))
      .map((a) => ({ id: str(a.id), name: str(a.name) })),
    album: { id: str(album.id), title: str(album.title) },
    art: art.startsWith("/api/music/art/") ? art : "",
    duration: typeof t.duration === "number" && t.duration > 0 ? t.duration : 0,
    explicit: t.explicit === true,
    isrc: str(t.isrc),
  };
}

const tracks = (raw: unknown): Track[] =>
  Array.isArray(raw) ? raw.map(cleanTrack).filter((track): track is Track => track !== null) : [];

function read(): MusicLibrary {
  let raw: Record<string, unknown> = {};
  try {
    raw = record(JSON.parse(appStorage().getItem(KEY) || "{}"));
  } catch {
    // unreadable: start empty
  }
  const playlists = (Array.isArray(raw.playlists) ? raw.playlists : [])
    .map(record)
    .filter((p) => str(p.id) && p.id !== LIKED)
    .map((p) => ({
      id: str(p.id),
      name: str(p.name).slice(0, PLAYLIST_NAME_MAX) || "untitled playlist",
      tracks: tracks(p.tracks),
      created: typeof p.created === "number" ? p.created : 0,
    }));
  return { liked: tracks(raw.liked), playlists, recent: tracks(raw.recent).slice(0, RECENT_MAX) };
}

export const musicStore = createStore<MusicLibrary>(read());

function save(next: MusicLibrary) {
  musicStore.set(next);
  try {
    appStorage().setItem(KEY, JSON.stringify(next));
  } catch {
    // storage full or blocked: the in-memory library still works this session
  }
}

const update = (change: (library: MusicLibrary) => MusicLibrary) => save(change(musicStore.get()));

export const useMusicLibrary = <U,>(select: (library: MusicLibrary) => U): U => musicStore.use(select);

export const isLiked = (library: MusicLibrary, id: string) => library.liked.some((track) => track.id === id);

/** Newest first, as liked songs lists are. */
export function toggleLike(track: Track): void {
  update((library) => ({
    ...library,
    liked: isLiked(library, track.id) ? library.liked.filter((t) => t.id !== track.id) : [track, ...library.liked],
  }));
}

export function createPlaylist(name: string, initial: Track[] = []): string {
  const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const clean = name.trim().slice(0, PLAYLIST_NAME_MAX) || `playlist ${musicStore.get().playlists.length + 1}`;
  update((library) => ({ ...library, playlists: [...library.playlists, { id, name: clean, tracks: initial, created: Date.now() }] }));
  return id;
}

export function renamePlaylist(id: string, name: string): void {
  const clean = name.trim().slice(0, PLAYLIST_NAME_MAX);
  if (!clean) return;
  update((library) => ({ ...library, playlists: library.playlists.map((p) => (p.id === id ? { ...p, name: clean } : p)) }));
}

export function deletePlaylist(id: string): void {
  update((library) => ({ ...library, playlists: library.playlists.filter((p) => p.id !== id) }));
}

/** Songs already in the playlist are not added twice. Returns how many were added. */
export function addToPlaylist(id: string, add: Track[]): number {
  let added = 0;
  update((library) => ({
    ...library,
    playlists: library.playlists.map((p) => {
      if (p.id !== id) return p;
      const have = new Set(p.tracks.map((t) => t.id));
      const fresh = add.filter((t) => !have.has(t.id) && have.add(t.id));
      added = fresh.length;
      return fresh.length ? { ...p, tracks: [...p.tracks, ...fresh] } : p;
    }),
  }));
  return added;
}

export function removeFromPlaylist(id: string, index: number): void {
  if (id === LIKED) {
    update((library) => ({ ...library, liked: library.liked.filter((_, i) => i !== index) }));
    return;
  }
  update((library) => ({
    ...library,
    playlists: library.playlists.map((p) => (p.id === id ? { ...p, tracks: p.tracks.filter((_, i) => i !== index) } : p)),
  }));
}

export function recordPlayed(track: Track): void {
  update((library) => ({ ...library, recent: [track, ...library.recent.filter((t) => t.id !== track.id)].slice(0, RECENT_MAX) }));
}

// Another tab changed the library.
window.addEventListener("storage", (event) => {
  if (event.key === null || event.key === KEY) musicStore.set(read());
});

export function resetForTests(): void {
  musicStore.set(read());
}
