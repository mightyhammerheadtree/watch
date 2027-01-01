// The movies API, ported from assets/js/b.movies.js. Everything is served by
// the Bun server under /api/movies/* (server/movies.ts), which fronts TMDB for
// listings and the stream providers for playback.
import { breezeApi } from "../../lib/globals";

export const IMG = "https://image.tmdb.org/t/p";

export type MediaType = "movie" | "tv";
export type BrowseType = "all" | MediaType;

export const BROWSE_TYPES: { value: BrowseType; label: string }[] = [
  { value: "all", label: "All" },
  { value: "movie", label: "Movies" },
  { value: "tv", label: "TV Shows" },
];

// Same key and values as the legacy page, so the choice carries over.
export const TYPE_KEY = "breeze.movies.type";

export function readBrowseType(): BrowseType {
  try {
    const saved = localStorage.getItem(TYPE_KEY);
    if (saved === "all" || saved === "movie" || saved === "tv") return saved;
  } catch {}
  return "all";
}

export function saveBrowseType(type: BrowseType): void {
  try {
    localStorage.setItem(TYPE_KEY, type);
  } catch {}
}

// ---- TMDB shapes (only the fields the pages read) ----------------------------

export type Listing = {
  id: number;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  media_type?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
};

export type ListPage = { page?: number; total_pages?: number; results: Listing[] };

export type SeasonSummary = { season_number: number; name: string; episode_count?: number };

export type Details = Listing & {
  runtime?: number | null;
  vote_average?: number;
  number_of_seasons?: number;
  genres?: { id?: number; name: string }[];
  overview?: string;
  seasons?: SeasonSummary[];
};

export type Episode = { episode_number: number; name?: string; runtime?: number | null };
export type Season = { episodes?: Episode[] };

export type Stream = {
  url: string;
  type: "hls" | "file";
  quality?: string | number;
  provider?: string;
  providerName: string;
  // Request headers the host wants (a Referer or Origin), sent by the proxy.
  headers?: Record<string, string>;
};

export type Caption = {
  url: string;
  language: string;
  type: string;
  hasCorsRestrictions?: boolean;
  label?: string;
  // The file's character set, when it is not UTF-8 (OpenSubtitles').
  encoding?: string;
};

export type StreamResult = { streams: Stream[]; captions: Caption[] };

// ---- requests ------------------------------------------------------------------

// The lowercase status lines are the legacy copy; they are shown as-is. A
// network failure reads the same as a failing upstream.
export async function api<T>(path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(breezeApi(`/api/movies/${path}`));
  } catch {
    throw new Error("the source is not responding");
  }
  if (!response.ok) throw new Error(response.status === 404 ? "not found" : "the source is not responding");
  return (await response.json()) as T;
}

export function trending(type: BrowseType, page = 1): Promise<ListPage> {
  return api<ListPage>(`trending/${type}/week?page=${page}`);
}

// "All" searches TMDB's multi endpoint, which also returns people; only
// movies and shows can be opened.
export async function search(type: BrowseType, query: string, page = 1): Promise<ListPage> {
  const endpoint = type === "all" ? "multi" : type;
  const data = await api<ListPage>(`search/${endpoint}?query=${encodeURIComponent(query)}&page=${page}`);
  if (type === "all") data.results = (data.results ?? []).filter((r) => r.media_type === "movie" || r.media_type === "tv");
  return data;
}

export function details(type: MediaType, id: string | number): Promise<Details> {
  return api<Details>(`${type}/${id}`);
}

export function season(showId: string | number, seasonNumber: number): Promise<Season> {
  return api<Season>(`tv/${showId}/season/${seasonNumber}`);
}

// A stream lookup scrapes every provider and the server allows 15 a minute,
// so a lookup already in flight is shared rather than repeated (a double
// click, or the player remounting under StrictMode in development).
const inflight = new Map<string, Promise<StreamResult>>();

export function stream(type: MediaType, id: string | number, seasonNumber?: number, episode?: number): Promise<StreamResult> {
  const path = type === "movie" ? `stream/movie/${id}` : `stream/tv/${id}/${seasonNumber}/${episode}`;
  const shared = inflight.get(path);
  if (shared) return shared;
  const request = api<Partial<StreamResult>>(path)
    .then((result) => ({ streams: result.streams ?? [], captions: result.captions ?? [] }))
    .finally(() => inflight.delete(path));
  inflight.set(path, request);
  return request;
}

// p-stream's captions (which usually come after the streams) and
// OpenSubtitles'; the server waits on the lookup the stream request started.
// `pending` means the lookup is still running and is worth asking again.
export async function captions(
  type: MediaType,
  id: string | number,
  seasonNumber?: number,
  episode?: number,
): Promise<{ captions: Caption[]; pending: boolean }> {
  const path = type === "movie" ? `captions/movie/${id}` : `captions/tv/${id}/${seasonNumber}/${episode}`;
  const result = await api<{ captions?: Caption[]; pending?: boolean }>(path);
  return { captions: result.captions ?? [], pending: Boolean(result.pending) };
}

// HLS playlists and CORS-restricted captions go through the server's proxy.
export const proxyUrl = (url: string, headers?: Record<string, string>): string =>
  breezeApi(
    `/api/movies/proxy?url=${encodeURIComponent(url)}` +
      (headers && Object.keys(headers).length ? `&headers=${encodeURIComponent(JSON.stringify(headers))}` : ""),
  );

// ---- stale-response guard ------------------------------------------------------

export { createSession, type Session } from "../../lib/session";

// ---- mapping -------------------------------------------------------------------

export const titleOf = (item: Listing): string => item.title || item.name || "Untitled";
export const yearOf = (item: Listing): string => (item.release_date || item.first_air_date || "").slice(0, 4);
export const typeOf = (item: Listing): MediaType =>
  item.media_type === "tv" || item.media_type === "movie" ? item.media_type : item.first_air_date ? "tv" : "movie";

export const imageUrl = (path: string | null | undefined, size: "w300" | "w500" | "w1280"): string | null =>
  path ? `${IMG}/${size}${path}` : null;

export const cardMeta = (item: Listing): string => [yearOf(item), typeOf(item)].filter(Boolean).join(" · ");

// Season 0 is TMDB's "Specials", which the providers do not index.
export const realSeasons = (data: Details): SeasonSummary[] => (data.seasons ?? []).filter((s) => s.season_number > 0);

export function detailMeta(data: Details, type: MediaType): string {
  const seasons = data.number_of_seasons || realSeasons(data).length;
  return [
    yearOf(data),
    type === "movie" && data.runtime ? `${data.runtime} min` : null,
    type === "tv" && seasons ? `${seasons} ${seasons === 1 ? "season" : "seasons"}` : null,
    data.vote_average ? `${data.vote_average.toFixed(1)} / 10` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export const episodeName = (episode: Episode): string => episode.name || `Episode ${episode.episode_number}`;
export const episodeCode = (seasonNumber: number, episode: number): string => `S${seasonNumber}E${episode}`;

// ---- captions ------------------------------------------------------------------

// SRT only differs from WebVTT by its header and the comma before the
// milliseconds. Files of either kind also arrive with BOMs, CRLFs,
// single-digit hours and ASS position tags ({\an8}), which <track> rejects or
// prints. ASS/SSA (most anime subtitles) is rebuilt from its dialogue lines.
const TIMESTAMP = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/g;

const vttTime = (h: string | undefined, m: string, sec: string, ms: string): string =>
  `${(h ?? "0").padStart(2, "0")}:${m.padStart(2, "0")}:${sec}.${ms.padEnd(3, "0")}`;

// OpenSubtitles slips an advert cue into its files.
const ADVERT = /osdb\.link|opensubtitles\.(org|com)|tryray\.app/i;

export function toVtt(text: string): string {
  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (/^\s*\[Script Info\]/i.test(clean) || /^\[Events\]/im.test(clean)) return assToVtt(clean);
  const lines = clean.split("\n");
  const cues = lines.map((line) =>
    line.includes("-->")
      ? line.replace(TIMESTAMP, (_m, h: string | undefined, m: string, sec: string, ms: string) => vttTime(h, m, sec, ms))
      : line.replace(/\{\\[^}]*\}/g, ""),
  );
  const body = cues
    .join("\n")
    .split(/\n{2,}/)
    .filter((block) => !ADVERT.test(block))
    .join("\n\n");
  return body.startsWith("WEBVTT") ? body : "WEBVTT\n\n" + body.trimStart();
}

// Signs, songs and karaoke are typeset over the picture in ASS; as plain
// captions they would only bury the dialogue.
const ASS_SKIP_STYLE = /sign|song|kara|^op|^ed|title|note|insert/i;

function assToVtt(text: string): string {
  let format: string[] | null = null;
  let events = false;
  const cues: { start: string; end: string; text: string }[] = [];
  const seen = new Set<string>();
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (/^\[.*\]$/.test(line)) {
      events = line.toLowerCase() === "[events]";
      continue;
    }
    if (!events) continue;
    if (/^format:/i.test(line)) {
      format = line.slice(line.indexOf(":") + 1).split(",").map((f) => f.trim().toLowerCase());
      continue;
    }
    if (!/^dialogue:/i.test(line) || !format) continue;
    const values = line.slice(line.indexOf(":") + 1).split(",");
    const field = (name: string) => values[format!.indexOf(name)]?.trim() ?? "";
    const body = values.slice(format.length - 1).join(",");
    if (ASS_SKIP_STYLE.test(field("style")) || /\{[^}]*\\p[1-9]/.test(body)) continue;
    const caption = body
      .replace(/\{[^}]*\}/g, "")
      .replace(/\\N/gi, "\n")
      .replace(/\\h/g, " ")
      .replace(/[ \t]*\n[ \t]*/g, "\n")
      .replace(/\n{2,}/g, "\n")
      .replace(/-->/g, "→")
      .trim();
    const start = field("start").replace(TIMESTAMP, (_m, h, m, sec, ms) => vttTime(h, m, sec, ms));
    const end = field("end").replace(TIMESTAMP, (_m, h, m, sec, ms) => vttTime(h, m, sec, ms));
    const key = `${start}|${end}|${caption}`;
    if (!caption || seen.has(key)) continue;
    seen.add(key);
    cues.push({ start, end, text: caption });
  }
  cues.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return "WEBVTT\n\n" + cues.map((c) => `${c.start} --> ${c.end}\n${c.text}`).join("\n\n") + "\n";
}

// Hands <track> a same-origin text/vtt blob: caption hosts send no CORS
// headers or the wrong content type often enough that a direct src fails, so
// the file is fetched directly first and through the proxy if that fails.
export async function captionBlob(caption: Caption): Promise<string> {
  const proxied = proxyUrl(caption.url) + (caption.encoding ? `&enc=${encodeURIComponent(caption.encoding)}` : "");
  const attempts = caption.hasCorsRestrictions ? [proxied] : [caption.url, proxied];
  let lastError: unknown;
  for (const url of attempts) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(String(response.status));
      const vtt = toVtt(await response.text());
      if (!/-->/.test(vtt)) throw new Error("not a caption file");
      return URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export const captionLabel = (caption: Caption): string => caption.label || caption.language;

// English starts on by itself; the "c" key falls back to the first track.
export const englishCaption = (captions: Caption[]): Caption | undefined => captions.find((c) => c.language === "en");
export const toggleTarget = (captions: Caption[]): Caption | undefined => englishCaption(captions) ?? captions[0];

export const streamLabel = (s: Stream): string => s.providerName + (s.quality ? ` (${s.quality})` : "");
