// The music API. Everything is served by the Bun server under /api/music/*
// (server/music.ts), which fronts the Monochrome tracks catalogue: search,
// albums, artists, lossless audio, artwork and lyrics. Artwork and audio urls
// are root-relative /api/music/… paths, which breezeApi points at the
// configured backend.
import { breezeApi, config } from "../../lib/globals";

export type ArtistRef = { id: string; name: string };
export type Track = {
  id: string;
  title: string;
  artists: ArtistRef[];
  album: { id: string; title: string };
  art: string;
  /** Milliseconds. */
  duration: number;
  explicit: boolean;
  isrc: string;
};
export type Album = { id: string; title: string; artists: ArtistRef[]; art: string; year: number | null; type: string };
export type Artist = { id: string; name: string; art: string };

export type SearchResults = { tracks: Track[]; albums: Album[]; artists: Artist[] };
export type AlbumPage = { album: Album; tracks: Track[] };
export type ArtistPage = { artist: Artist; top: Track[]; albums: Album[]; singles: Album[] };
export type Lyrics = { ttml: string | null; plain: string | null };
export type SpotifyType = "playlist" | "album";
/** A song as Spotify lists it: no catalogue id, just what to search for. */
export type SpotifyTrack = { title: string; artists: string[]; duration: number };
export type SpotifyList = { name: string; type: SpotifyType; tracks: SpotifyTrack[] };

async function api<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(breezeApi(`/api/music/${path}`), { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("the source is not responding");
  }
  if (!response.ok) throw new Error(response.status === 404 ? "not found" : "the source is not responding");
  return (await response.json()) as T;
}

export const search = (query: string, signal?: AbortSignal) => api<SearchResults>(`search?q=${encodeURIComponent(query)}`, signal);
export const album = (id: string, signal?: AbortSignal) => api<AlbumPage>(`album/${encodeURIComponent(id)}`, signal);
export const artist = (id: string, signal?: AbortSignal) => api<ArtistPage>(`artist/${encodeURIComponent(id)}`, signal);
/** A public Spotify playlist or album, read by the server (server/music.ts). */
export const spotifyList = (type: SpotifyType, id: string, signal?: AbortSignal) => api<SpotifyList>(`spotify/${type}/${id}`, signal);

export function lyrics(track: Track, signal?: AbortSignal): Promise<Lyrics> {
  const params = new URLSearchParams({ title: track.title, artist: track.artists[0]?.name ?? "" });
  if (track.isrc) params.set("isrc", track.isrc);
  if (track.album.title) params.set("album", track.album.title);
  if (track.duration) params.set("duration", String(Math.round(track.duration / 1000)));
  return api<Lyrics>(`lyrics?${params}`, signal);
}

export const streamUrl = (track: Track): string => breezeApi(`/api/music/stream/${track.id}`);
export const artUrl = (art: string): string => (art ? breezeApi(art) : "");

export const artistNames = (artists: ArtistRef[]): string => artists.map((a) => a.name).join(", ");

/**
 * Saves the song's lossless file as "Artist - Title.flac". The server marks it
 * an attachment, so this works from the CDN build too, where a cross-origin
 * link's `download` attribute is ignored.
 */
export function downloadTrack(track: Track): void {
  const name = `${artistNames(track.artists)} - ${track.title}`;
  const link = document.createElement("a");
  link.href = breezeApi(`/api/music/stream/${track.id}?download=${encodeURIComponent(name)}`);
  link.download = "";
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
}

/** 3:05, or 1:02:09 past an hour. */
export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
