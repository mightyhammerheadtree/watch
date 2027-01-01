// @ts-nocheck
// Ported verbatim from the hosted server module of the same name (kept
// out of the static build) so the static API returns byte-identical
// shapes. The only change: the fetch implementation is injected and
// routes through the static network chain (src/lib/static-net.ts).
// Read-only proxy for the Monochrome tracks API (tracks.monochrome.st), the
// catalogue and lossless audio behind the music page, plus a lyrics lookup.
// School filters block the music hosts, so the browser only ever calls
// /api/music/*: search and pages come back trimmed to what the page renders,
// artwork and audio are streamed through, and lyrics arrive as TTML for
// <am-lyrics>, which then makes no requests of its own.
// Paths and queries are built here from validated ids, so a caller cannot
// reach any other upstream path.

type Fetch = typeof fetch;

const UPSTREAM = "https://tracks.monochrome.st";
const LRC_RED = "https://lrc.red";
const LRCLIB = "https://lrclib.net";
const UA = "breeze (https://github.com/x8rr/breeze)";
const JSON_TIMEOUT = 15_000;
const LYRICS_TIMEOUT = 8_000;

// Catalogue ids are snowflakes; artwork lives under two proxy prefixes.
const ID = /^\d{1,24}$/;
const ART = /^(?:mi|c\/media)\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/;
const ISRC = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;
const MAX_QUERY = 120;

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
export type Lyrics = { ttml: string | null; plain: string | null };

type Raw = Record<string, any>;

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const idOf = (...values: unknown[]): string => {
  for (const value of values) {
    const id = typeof value === "number" ? String(value) : str(value);
    if (ID.test(id)) return id;
  }
  return "";
};

/** Upstream artwork urls become this server's /api/music/art/… paths; anything else is dropped. */
export function artPath(value: unknown): string {
  const url = str(value);
  const prefix = `${UPSTREAM}/proxy/`;
  if (!url.startsWith(prefix)) return "";
  const rest = url.slice(prefix.length);
  return ART.test(rest) ? `/api/music/art/${rest}` : "";
}

// Search results carry parallel artistIds/artistNames; pages carry artist objects.
function artistsOf(raw: Raw): ArtistRef[] {
  if (Array.isArray(raw.artists)) {
    return raw.artists
      .map((artist: Raw) => ({ id: idOf(artist?.artistId, artist?.id), name: str(artist?.name) || str(artist?.displayName) }))
      .filter((artist: ArtistRef) => artist.name);
  }
  const names: unknown[] = Array.isArray(raw.artistNames) ? raw.artistNames : [];
  const ids: unknown[] = Array.isArray(raw.artistIds) ? raw.artistIds : [];
  return names.map((name, index) => ({ id: idOf(ids[index]), name: str(name) })).filter((artist) => artist.name);
}

export function toTrack(raw: unknown, album?: { id: string; title: string; art: string }): Track | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Raw;
  const id = idOf(item.trackId, item.id);
  const title = str(item.title);
  if (!id || !title || item.playable === false) return null;
  const isrc = str(item.isrc).toUpperCase();
  return {
    id,
    title,
    artists: artistsOf(item),
    album: { id: idOf(item.releaseId) || album?.id || "", title: str(item.albumTitle) || album?.title || "" },
    art: artPath(item.artwork) || album?.art || "",
    duration: typeof item.duration === "number" && item.duration > 0 ? Math.round(item.duration) : 0,
    explicit: item.explicit === true,
    isrc: ISRC.test(isrc) ? isrc : "",
  };
}

export function toAlbum(raw: unknown): Album | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Raw;
  const id = idOf(item.releaseId, item.id);
  const title = str(item.title);
  if (!id || !title) return null;
  const year = Number(str(item.releaseDate).slice(0, 4));
  return {
    id,
    title,
    artists: artistsOf(item),
    art: artPath(item.artwork),
    year: Number.isInteger(year) && year > 0 ? year : null,
    type: str(item.releaseType).toLowerCase() || "album",
  };
}

export function toArtist(raw: unknown): Artist | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Raw;
  const id = idOf(item.artistId, item.id);
  const name = str(item.name) || str(item.displayName);
  return id && name ? { id, name, art: artPath(item.avatar) } : null;
}

const list = <T>(raw: unknown, map: (item: unknown) => T | null): T[] =>
  Array.isArray(raw) ? raw.map(map).filter((item): item is T => item !== null) : [];

// ---- lyrics -------------------------------------------------------------------

const escapeXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Line-synced LRC to the line-timed TTML <am-lyrics> renders. A line ends where
 * the next one (or a blank gap marker) begins; the last one runs 5s.
 */
export function lrcToTtml(lrc: string): string | null {
  const cues: { at: number; text: string }[] = [];
  for (const line of lrc.split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!stamps.length) continue;
    const text = line.slice(stamps.at(-1)!.index! + stamps.at(-1)![0].length).trim();
    for (const stamp of stamps) {
      const seconds = Number(stamp[1]) * 60 + Number(stamp[2]!.replace(":", "."));
      if (Number.isFinite(seconds)) cues.push({ at: seconds, text });
    }
  }
  cues.sort((a, b) => a.at - b.at);
  const lines: string[] = [];
  cues.forEach((cue, index) => {
    if (!cue.text) return;
    const end = cues[index + 1]?.at ?? cue.at + 5;
    lines.push(`<p begin="${cue.at.toFixed(3)}" end="${Math.max(end, cue.at + 0.1).toFixed(3)}">${escapeXml(cue.text)}</p>`);
  });
  if (!lines.length) return null;
  return `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="Line"><body><div>${lines.join("")}</div></body></tt>`;
}

async function getJson(url: string, fetchImpl: Fetch, timeout: number): Promise<Raw | null> {
  try {
    const response = await fetchImpl(url, { headers: { accept: "application/json", "user-agent": UA }, signal: AbortSignal.timeout(timeout) });
    if (!response.ok) return null;
    const data = await response.json();
    return data && typeof data === "object" ? (data as Raw) : null;
  } catch {
    return null;
  }
}

type LyricsQuery = { isrc: string; title: string; artist: string; album: string; duration: number };

// lrc.red holds Apple-style word-synced TTML keyed by ISRC; `byModel` marks
// machine-timed lyrics, which are kept only when nothing better exists.
async function lrcRed(query: LyricsQuery, fetchImpl: Fetch): Promise<{ ttml: string; byModel: boolean } | null> {
  const song = async (isrc: string) => {
    const data = await getJson(`${LRC_RED}/s/${encodeURIComponent(isrc)}.song.json`, fetchImpl, LYRICS_TIMEOUT);
    const ttml = str(data?.source);
    return ttml.startsWith("<") ? { ttml, byModel: data?.byModel === true } : null;
  };
  if (query.isrc) {
    const found = await song(query.isrc);
    if (found) return found;
  }
  if (!query.title || !query.artist) return null;
  const params = new URLSearchParams({ track: query.title, artist: query.artist });
  if (query.album) params.set("album", query.album);
  if (query.duration) params.set("duration", String(query.duration));
  const match = await getJson(`${LRC_RED}/match.json?${params}`, fetchImpl, LYRICS_TIMEOUT);
  const isrc = str(match?.hits?.[0]?.isrc).toUpperCase();
  return ISRC.test(isrc) && isrc !== query.isrc ? song(isrc) : null;
}

async function lrclib(query: LyricsQuery, fetchImpl: Fetch): Promise<{ synced: string | null; plain: string | null } | null> {
  if (!query.title || !query.artist) return null;
  const params = new URLSearchParams({ track_name: query.title, artist_name: query.artist });
  if (query.album) params.set("album_name", query.album);
  if (query.duration) params.set("duration", String(query.duration));
  const data = await getJson(`${LRCLIB}/api/get?${params}`, fetchImpl, LYRICS_TIMEOUT);
  if (!data) return null;
  return { synced: str(data.syncedLyrics) ? lrcToTtml(str(data.syncedLyrics)) : null, plain: str(data.plainLyrics) || null };
}

export async function findLyrics(query: LyricsQuery, fetchImpl: Fetch): Promise<Lyrics> {
  const [red, lib] = await Promise.all([lrcRed(query, fetchImpl), lrclib(query, fetchImpl)]);
  if (red && !red.byModel) return { ttml: red.ttml, plain: null };
  if (lib?.synced) return { ttml: lib.synced, plain: null };
  if (red) return { ttml: red.ttml, plain: null };
  return { ttml: null, plain: lib?.plain ?? null };
}

// ---- spotify import ---------------------------------------------------------
// What a public Spotify playlist or album holds, for importing it into the
// library. Spotify's embed player page carries the list in its __NEXT_DATA__
// without any login; it stops at the first 100 songs of a playlist. The page
// matches each song against the catalogue itself (src/pages/music/spotify.ts).

const SPOTIFY_EMBED = "https://open.spotify.com/embed";
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
// The embed page is only served whole to a browser.
const BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

export type SpotifyType = "playlist" | "album";
export type SpotifyTrack = { title: string; artists: string[]; duration: number };
export type SpotifyList = { name: string; type: SpotifyType; tracks: SpotifyTrack[] };

/** The list in an embed page, or null when the page holds none. */
export function parseSpotifyEmbed(html: string, type: SpotifyType): SpotifyList | null {
  const match = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!match) return null;
  let entity: Raw;
  try {
    entity = JSON.parse(match[1]!)?.props?.pageProps?.state?.data?.entity;
  } catch {
    return null;
  }
  if (!entity || typeof entity !== "object" || !Array.isArray(entity.trackList)) return null;
  const tracks: SpotifyTrack[] = [];
  for (const item of entity.trackList as Raw[]) {
    const title = str(item?.title);
    if (!title || (item.entityType && item.entityType !== "track")) continue;
    // "Artist A,\u00a0Artist B"
    const artists = str(item.subtitle).split(/,\s*/).map((name) => name.trim()).filter(Boolean);
    const duration = Number(item.duration);
    tracks.push({ title, artists, duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 0 });
  }
  return { name: str(entity.name) || str(entity.title), type, tracks };
}

async function spotifyList(type: SpotifyType, id: string, fetchImpl: Fetch): Promise<SpotifyList | "missing" | null> {
  try {
    const response = await fetchImpl(`${SPOTIFY_EMBED}/${type}/${id}`, {
      headers: { accept: "text/html", "user-agent": BROWSER_UA },
      signal: AbortSignal.timeout(JSON_TIMEOUT),
    });
    if (response.status === 404) return "missing";
    if (!response.ok) return null;
    return parseSpotifyEmbed(await response.text(), type) ?? "missing";
  } catch {
    return null;
  }
}

// ---- routes -------------------------------------------------------------------

export type MusicRoute =
  | { kind: "search"; query: string }
  | { kind: "album"; id: string }
  | { kind: "artist"; id: string }
  | { kind: "stream"; id: string; download: string }
  | { kind: "art"; path: string }
  | { kind: "lyrics"; query: LyricsQuery }
  | { kind: "spotify"; type: SpotifyType; id: string };

export function musicRoute(pathname: string, params: URLSearchParams): MusicRoute | null {
  const rest = pathname.slice("/api/music/".length);
  if (rest === "search") {
    const query = (params.get("q") || "").trim().slice(0, MAX_QUERY);
    return query ? { kind: "search", query } : null;
  }
  if (rest === "lyrics") {
    const isrc = (params.get("isrc") || "").trim().toUpperCase();
    const duration = Math.round(Number(params.get("duration")) || 0);
    return {
      kind: "lyrics",
      query: {
        isrc: ISRC.test(isrc) ? isrc : "",
        title: (params.get("title") || "").trim().slice(0, 200),
        artist: (params.get("artist") || "").trim().slice(0, 200),
        album: (params.get("album") || "").trim().slice(0, 200),
        duration: duration > 0 && duration < 7200 ? duration : 0,
      },
    };
  }
  if (rest.startsWith("art/")) {
    const path = rest.slice(4);
    return ART.test(path) ? { kind: "art", path } : null;
  }
  if (rest.startsWith("spotify/")) {
    const [type, id, extra] = rest.slice("spotify/".length).split("/");
    if (extra !== undefined || (type !== "playlist" && type !== "album") || !id || !SPOTIFY_ID.test(id)) return null;
    return { kind: "spotify", type, id };
  }
  const [kind, id, extra] = rest.split("/");
  if (extra !== undefined || !id || !ID.test(id)) return null;
  if (kind === "stream") return { kind, id, download: downloadName(params.get("download")) };
  if (kind === "album" || kind === "artist") return { kind, id };
  return null;
}

/**
 * `?download=Artist - Title` asks for the file as an attachment under that
 * name. Characters no file system takes, control characters and dots that
 * would make a hidden file are dropped.
 */
export function downloadName(value: string | null): string {
  return (value || "")
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 150)
    .trim();
}

// The attachment header: an ASCII fallback, and the real name in RFC 5987 form.
function disposition(name: string): string {
  const ascii = name.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/["%;]/g, "").trim() || "song";
  return `attachment; filename="${ascii}.flac"; filename*=UTF-8''${encodeURIComponent(`${name}.flac`)}`;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": status === 200 ? "public, max-age=300" : "no-store",
    },
  });

const unavailable = () => json({ error: "the source is not responding" }, 502);

async function upstreamJson(path: string, fetchImpl: Fetch): Promise<Raw | "missing" | null> {
  try {
    const response = await fetchImpl(`${UPSTREAM}${path}`, {
      headers: { accept: "application/json", "user-agent": UA },
      signal: AbortSignal.timeout(JSON_TIMEOUT),
    });
    if (response.status === 404) return "missing";
    if (!response.ok) return null;
    const data = await response.json();
    return data && typeof data === "object" ? (data as Raw) : null;
  } catch {
    return null;
  }
}

// Audio passes through untouched, so the browser's range requests (seeking,
// resuming) reach the upstream and its partial responses come back as they are.
const PASS_HEADERS = ["content-length", "content-range", "accept-ranges", "etag", "last-modified"];

async function stream(id: string, download: string, range: string | null, signal: AbortSignal | undefined, fetchImpl: Fetch): Promise<Response> {
  try {
    const upstream = await fetchImpl(`${UPSTREAM}/track/${id}`, {
      headers: { "user-agent": UA, ...(range ? { range } : {}) },
      signal,
    });
    if (!upstream.ok) {
      return new Response(null, { status: upstream.status === 404 ? 404 : upstream.status === 416 ? 416 : 502 });
    }
    const headers = new Headers({ "content-type": "audio/flac", "cache-control": "public, max-age=86400" });
    for (const name of PASS_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    if (download) headers.set("content-disposition", disposition(download));
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return new Response(null, { status: 502 });
  }
}

async function art(path: string, fetchImpl: Fetch): Promise<Response> {
  try {
    const upstream = await fetchImpl(`${UPSTREAM}/proxy/${path}`, {
      headers: { "user-agent": UA },
      signal: AbortSignal.timeout(JSON_TIMEOUT),
    });
    const type = upstream.headers.get("content-type") || "";
    if (!upstream.ok || !type.startsWith("image/")) return new Response(null, { status: upstream.status === 404 ? 404 : 502 });
    return new Response(upstream.body, { headers: { "content-type": type, "cache-control": "public, max-age=604800" } });
  } catch {
    return new Response(null, { status: 502 });
  }
}

export async function handleMusic(
  pathname: string,
  params: URLSearchParams,
  { range = null, signal }: { range?: string | null; signal?: AbortSignal } = {},
  fetchImpl: Fetch = fetch,
): Promise<Response> {
  const route = musicRoute(pathname, params);
  if (!route) return json({ error: "not found" }, 404);

  switch (route.kind) {
    case "stream":
      return stream(route.id, route.download, range, signal, fetchImpl);
    case "art":
      return art(route.path, fetchImpl);
    case "lyrics":
      return json(await findLyrics(route.query, fetchImpl));
    case "spotify": {
      const found = await spotifyList(route.type, route.id, fetchImpl);
      if (found === "missing") return json({ error: "not found" }, 404);
      return found ? json(found) : json({ error: "spotify is not responding" }, 502);
    }
    case "search": {
      const data = await upstreamJson(`/search?q=${encodeURIComponent(route.query)}`, fetchImpl);
      if (!data || data === "missing") return unavailable();
      return json({ tracks: list(data.tracks, (item) => toTrack(item)), albums: list(data.releases, toAlbum), artists: list(data.artists, toArtist) });
    }
    case "album": {
      const data = await upstreamJson(`/releases/${route.id}`, fetchImpl);
      if (data === "missing") return json({ error: "not found" }, 404);
      const album = data && toAlbum({ ...data, releaseId: data.releaseId || route.id });
      if (!data || !album) return unavailable();
      return json({ album, tracks: list(data.tracks, (item) => toTrack(item, album)) });
    }
    case "artist": {
      const data = await upstreamJson(`/artists/${route.id}`, fetchImpl);
      if (data === "missing") return json({ error: "not found" }, 404);
      const artist = data && toArtist({ ...data, artistId: data.artistId || route.id });
      if (!data || !artist) return unavailable();
      return json({ artist, top: list(data.topTracks, (item) => toTrack(item)), albums: list(data.albums, toAlbum), singles: list(data.singles, toAlbum) });
    }
  }
}
