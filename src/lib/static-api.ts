// The static build's whole "backend", in the browser.
//
// Breeze's pages call relative /api/… paths (src/pages/manga/api.ts,
// src/pages/movies/api.ts, src/pages/music/api.ts, src/lib/account.ts …).
// On a hosted deployment those are answered by server.ts; here
// installStaticApi() registers window.__breezeStaticApi and
// assets/js/b.config.js routes those fetches to it instead of the network.
// Every upstream answer is fetched through the static network chain
// (src/lib/static-net.ts: direct -> Wisp -> Wisp-over-Pulsar -> Pulsar), and
// the route modules are the hosted server's own (src/lib/static-server/),
// so responses match the hosted build's shapes byte for byte.
//
// Accounts are device-local: users, sessions, pictures and save slots live
// in localStorage under breeze_static_* keys. There is no cross-device sync
// in a static deployment — the account simply becomes this browser's profile
// (see README). Chat needs a hosted gateway and answers 410.

import { proxyManga } from "./static-server/manga";
import { pillRoute, proxyImage } from "./static-server/mangapill";
import { handleMusic } from "./static-server/music";
import { scrapeAllStreams, upstreamHeaders } from "./movies-providers/index";
import { tmdb } from "./movies-providers/tmdb";
import { __fetch } from "./movies-providers/net";
import { staticFetch } from "./static-net";
import { settingsStore } from "../stores/settings";

type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

/** The fetch the ported server modules run on: the static chain, as fetch. */
const upstreamFetch: FetchImpl = (url, init) => staticFetch(String(url), init ?? {});
/** Same, typed as the modules expect (they call it with string/URL inputs). */
const serverFetch: typeof fetch = upstreamFetch as unknown as typeof fetch;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function parsePath(path: string): { pathname: string; params: URLSearchParams } {
  const url = new URL(path, "http://static.local");
  return { pathname: url.pathname, params: url.searchParams };
}

function initSignal(init?: RequestInit): AbortSignal | undefined {
  return init?.signal ?? undefined;
}

function initHeaders(init?: RequestInit): Headers {
  return new Headers(init?.headers);
}

// ---- movies -------------------------------------------------------------------

const ID_RE = /^\d+$/;
const PRIVATE_IP = /^(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|0\.|169\.254\.|::1|fc|fd|fe80)/i;

function isBlockedUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return true;
    if (PRIVATE_IP.test(url.hostname)) return true;
    return url.hostname === "localhost" || url.hostname === "metadata.google.internal";
  } catch {
    return true;
  }
}

type Media = {
  type: "movie" | "show";
  title: string;
  releaseYear: number;
  tmdbId: string;
  imdbId?: string;
  season?: { number: number; tmdbId: string };
  episode?: { number: number; tmdbId: string };
};

async function buildMovieMedia(tmdbId: string): Promise<Media> {
  const details = (await tmdb(`/movie/${tmdbId}`, { append_to_response: "external_ids" })) as {
    title: string;
    release_date: string;
    id: number;
    imdb_id?: string;
    external_ids?: { imdb_id?: string };
  };
  return {
    type: "movie",
    title: details.title,
    releaseYear: new Date(details.release_date).getFullYear(),
    tmdbId: String(details.id),
    imdbId: details.imdb_id || details.external_ids?.imdb_id || undefined,
  };
}

async function buildShowMedia(tmdbId: string, season: string, episode: string): Promise<Media> {
  const show = (await tmdb(`/tv/${tmdbId}`, { append_to_response: "external_ids" })) as {
    name: string;
    first_air_date: string;
    id: number;
    external_ids?: { imdb_id?: string };
  };
  const seasonData = (await tmdb(`/tv/${tmdbId}/season/${season}`)) as {
    id: number;
    episodes?: { episode_number: number; id: number }[];
  };
  const ep = seasonData.episodes?.find((entry) => entry.episode_number === Number(episode));
  return {
    type: "show",
    title: show.name,
    releaseYear: new Date(show.first_air_date).getFullYear(),
    tmdbId: String(show.id),
    imdbId: show.external_ids?.imdb_id || undefined,
    season: { number: Number(season), tmdbId: String(seasonData.id) },
    episode: { number: Number(episode), tmdbId: ep ? String(ep.id) : String(episode) },
  };
}

// OpenSubtitles' legacy REST API (no key needed), as in server/movies.ts.
const OS_UA = "TemporaryUserAgent";
const OS_FORMATS: Record<string, string> = { srt: "srt", vtt: "vtt", ssa: "ass", ass: "ass" };

type Caption = {
  url: string;
  language: string;
  type: string;
  hasCorsRestrictions?: boolean;
  label?: string;
  encoding?: string;
};

async function searchOpenSubtitles(media: Media): Promise<Caption[]> {
  const imdb = String(media.imdbId || "").replace(/^tt/, "");
  if (!/^\d+$/.test(imdb)) return [];
  const show = media.type === "show";
  const base = show
    ? `episode-${media.episode!.number}/imdbid-${imdb}/season-${media.season!.number}`
    : `imdbid-${imdb}`;
  const get = async (path: string): Promise<Record<string, unknown>[]> => {
    try {
      const response = await upstreamFetch(`https://rest.opensubtitles.org/search/${path}`, {
        headers: { "User-Agent": OS_UA, "X-User-Agent": OS_UA },
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) return [];
      const data = await response.json();
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  };
  const [all, english] = await Promise.all([get(base), get(`${base}/sublanguageid-eng`)]);
  const best = new Map<string, Record<string, unknown>>();
  for (const sub of [...english, ...all]) {
    const format = String(sub.SubFormat || "");
    if (!OS_FORMATS[format] || !sub.SubDownloadLink || !sub.ISO639) continue;
    if (show && (Number(sub.SeriesSeason) !== media.season!.number || Number(sub.SeriesEpisode) !== media.episode!.number)) continue;
    const language = String(sub.ISO639);
    const current = best.get(language);
    if (!current || Number(sub.SubDownloadsCnt) > Number(current.SubDownloadsCnt)) best.set(language, sub);
  }
  return [...best.values()]
    .sort((a, b) =>
      a.ISO639 === "en" ? -1 : b.ISO639 === "en" ? 1 : String(a.LanguageName).localeCompare(String(b.LanguageName)),
    )
    .map((sub) => ({
      url: String(sub.SubDownloadLink),
      language: String(sub.ISO639),
      type: OS_FORMATS[String(sub.SubFormat)] as string,
      hasCorsRestrictions: true,
      encoding: sub.SubEncoding ? String(sub.SubEncoding) : undefined,
      label: `${sub.LanguageName || sub.ISO639} (OpenSubtitles)`,
    }));
}

const streamCache = new Map<string, { at: number; streams: unknown[] }>();
const STREAM_CACHE_TTL = 20 * 60_000;

async function scrapedStreams(key: string, run: () => Promise<unknown[]>): Promise<unknown[]> {
  const hit = streamCache.get(key);
  if (hit && Date.now() - hit.at < STREAM_CACHE_TTL) return hit.streams;
  const streams = await run().catch(() => []);
  if (streams.length) {
    streamCache.set(key, { at: Date.now(), streams });
    if (streamCache.size > 200) {
      const oldest = streamCache.keys().next().value;
      if (oldest) streamCache.delete(oldest);
    }
  }
  return streams;
}

// Subtitle files: gunzipped when the host sends a .gz, re-decoded when the
// caller names the encoding (server/movies.ts subtitleBody, async edition).
async function subtitleBody(url: string, body: ArrayBuffer, encoding: string | null): Promise<ArrayBuffer | string> {
  let data = new Uint8Array(body);
  if (data[0] === 0x1f && data[1] === 0x8b && /\.gz($|\?)/.test(url)) {
    try {
      const stream = new Blob([data.buffer as ArrayBuffer]).stream().pipeThrough(new DecompressionStream("gzip"));
      data = new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      // not actually gzipped: keep the bytes as they are
    }
  }
  if (!encoding) return data.buffer as ArrayBuffer;
  const label = encoding.replace(/^CP(\d+)$/i, "windows-$1");
  try {
    return new TextDecoder(label).decode(data);
  } catch {
    return data.buffer as ArrayBuffer;
  }
}

// Sniff playlists so HLS children can be re-pointed at this proxy, exactly as
// the hosted movies service did (its /api/proxy entries became /api/movies/proxy).
const PASS_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges"];
const MAX_CHUNK = 8 * 1024 * 1024;

async function proxyMedia(
  url: string,
  options: { encoding?: string | null; headers?: string | null; range?: string | null; signal?: AbortSignal } = {},
): Promise<Response> {
  const { encoding = null, headers: headersParam = null, range = null, signal } = options;
  if (encoding !== null || /\.gz($|\?)/.test(url)) {
    try {
      const upstream = await upstreamFetch(url, {
        headers: { "User-Agent": USER_AGENT, Referer: new URL(url).origin + "/" },
        signal,
      });
      if (!upstream.ok) return new Response("", { status: upstream.status });
      const text = await subtitleBody(url, await upstream.arrayBuffer(), encoding);
      return new Response(text, {
        headers: {
          "content-type": typeof text === "string" ? "text/plain; charset=utf-8" : "application/octet-stream",
        },
      });
    } catch {
      return new Response("", { status: 502 });
    }
  }

  let extra: Record<string, string | null> = {};
  if (headersParam && headersParam.length <= 2048) {
    try {
      const parsed = JSON.parse(headersParam) as Record<string, unknown>;
      const blocked = new Set(["host", "content-length", "connection", "range"]);
      extra = Object.fromEntries(
        Object.entries(parsed).filter(
          ([key, value]) => (typeof value === "string" || value === null) && !blocked.has(key.toLowerCase()),
        ) as [string, string | null][],
      );
    } catch {
      extra = {};
    }
  }

  try {
    const headers = upstreamHeaders(url, extra);
    if (range) {
      const match = range.match(/^bytes=(\d+)-(\d*)$/);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), start + MAX_CHUNK - 1) : start + MAX_CHUNK - 1;
        headers.Range = `bytes=${start}-${end}`;
      } else {
        headers.Range = range;
      }
    }
    const upstream = await upstreamFetch(url, { headers, signal });
    if (!upstream.ok) return new Response("", { status: upstream.status });

    const contentType = upstream.headers.get("content-type") || "";
    if (contentType.includes("mpegurl")) {
      const text = (await upstream.text()).replace(/(^|URI=")\/api\/proxy\?/gm, "$1/api/movies/proxy?");
      return new Response(text, { headers: { "content-type": "application/vnd.apple.mpegurl" } });
    }
    const responseHeaders = new Headers();
    for (const name of PASS_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    if (!contentType) responseHeaders.set("content-type", "application/octet-stream");
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch {
    return new Response("", { status: 502 });
  }
}

async function handleMovies(pathname: string, params: URLSearchParams, init?: RequestInit): Promise<Response> {
  const parts = pathname.replace(/^\/api\/movies\/?/, "").split("/").filter(Boolean);
  try {
    if (parts[0] === "trending" && parts.length === 3) {
      const [, type, window] = parts;
      if (!["all", "movie", "tv"].includes(type!) || !["day", "week"].includes(window!)) {
        return json({ error: "not found" }, 404);
      }
      return json(await tmdb(`/trending/${type}/${window}`, { page: params.get("page") ?? undefined }));
    }
    if (parts[0] === "search" && parts.length === 2) {
      const type = parts[1]!;
      if (!["movie", "tv", "multi"].includes(type)) return json({ error: "not found" }, 404);
      const query = params.get("query");
      if (!query) return json({ error: "query required" }, 400);
      return json(await tmdb(`/search/${type}`, { query, page: params.get("page") ?? undefined }));
    }
    if (parts[0] === "movie" && parts.length === 2 && ID_RE.test(parts[1]!)) {
      return json(await tmdb(`/movie/${parts[1]}`, { append_to_response: "external_ids" }));
    }
    if (parts[0] === "tv" && parts.length === 2 && ID_RE.test(parts[1]!)) {
      return json(await tmdb(`/tv/${parts[1]}`, { append_to_response: "external_ids" }));
    }
    if (parts[0] === "tv" && parts.length === 4 && parts[2] === "season" && ID_RE.test(parts[1]!) && ID_RE.test(parts[3]!)) {
      return json(await tmdb(`/tv/${parts[1]}/season/${parts[3]}`));
    }
    if (parts[0] === "stream" && parts[1] === "movie" && parts.length === 3 && ID_RE.test(parts[2]!)) {
      const streams = await scrapedStreams(`movie/${parts[2]}`, () => scrapeAllStreams("movie", parts[2]!));
      return json({ streams, captions: [] });
    }
    if (
      parts[0] === "stream" &&
      parts[1] === "tv" &&
      parts.length === 5 &&
      [parts[2], parts[3], parts[4]].every((part) => ID_RE.test(part!))
    ) {
      const streams = await scrapedStreams(`tv/${parts[2]}/${parts[3]}/${parts[4]}`, () =>
        scrapeAllStreams("tv", parts[2]!, parts[3]!, parts[4]!),
      );
      return json({ streams, captions: [] });
    }
    const captionKey =
      parts[0] === "captions" && parts[1] === "movie" && parts.length === 3 && ID_RE.test(parts[2]!)
        ? `movie/${parts[2]}`
        : parts[0] === "captions" && parts[1] === "tv" && parts.length === 5 && parts.slice(2).every((p) => ID_RE.test(p!))
          ? `tv/${parts[2]}/${parts[3]}/${parts[4]}`
          : null;
    if (captionKey) {
      const media =
        parts[1] === "movie" ? await buildMovieMedia(parts[2]!) : await buildShowMedia(parts[2]!, parts[3]!, parts[4]!);
      const captions = await searchOpenSubtitles(media).catch(() => []);
      return json({ captions, pending: false });
    }
    if (parts[0] === "proxy" && parts.length === 1) {
      const url = params.get("url");
      if (!url) return json({ error: "url required" }, 400);
      if (isBlockedUrl(url)) return json({ error: "blocked" }, 403);
      return proxyMedia(url, {
        encoding: params.get("enc"),
        headers: params.get("headers"),
        range: initHeaders(init).get("range"),
        signal: initSignal(init),
      });
    }
    return json({ error: "not found" }, 404);
  } catch (error) {
    const status = (error as { status?: number })?.status || 502;
    return json({ error: error instanceof Error ? error.message : "movies request failed" }, status);
  }
}

// ---- accounts (device-local) ---------------------------------------------------

const USERS_KEY = "breeze_static_users";
const SESSIONS_KEY = "breeze_static_sessions";
const SAVE_MAX_BYTES = 8 * 1024 * 1024;
const SAVE_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

type StaticUser = {
  username: string;
  passwordHash: string;
  displayName: string;
  bio: string;
  avatar: string | null; // data URL
  banner: string | null; // data URL
  createdAt: number;
  saves: Record<string, { data: string; size: number; updatedAt: number }>;
};

function readUsers(): Record<string, StaticUser> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(USERS_KEY) || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, StaticUser>) : {};
  } catch {
    return {};
  }
}

function writeUsers(users: Record<string, StaticUser>): void {
  try {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  } catch {
    // quota exceeded: the account keeps working for this page load only
  }
}

function readSessions(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SESSIONS_KEY) || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeSessions(sessions: Record<string, string>): void {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
  } catch {
    // see writeUsers
  }
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function profileOf(user: StaticUser) {
  return {
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    avatar: user.avatar ? "/api/account/me/avatar" : null,
    banner: user.banner ? "/api/account/me/banner" : null,
    createdAt: user.createdAt,
  };
}

function authenticate(init: RequestInit): { user: StaticUser; token: string } | null {
  const header = initHeaders(init).get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const username = readSessions()[token];
  if (!username) return null;
  const user = readUsers()[username];
  return user ? { user, token } : null;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${blob.type || "application/octet-stream"};base64,${btoa(binary)}`;
}

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; type: string } {
  const match = /^data:([^;,]*)(?:;base64)?,([\s\S]*)$/.exec(dataUrl);
  const type = match?.[1] || "application/octet-stream";
  const binary = atob(match?.[2] || "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, type };
}

async function bodyJson(init?: RequestInit): Promise<Record<string, unknown>> {
  try {
    const text = init?.body instanceof Blob ? await init.body.text() : typeof init?.body === "string" ? init.body : "";
    const parsed: unknown = JSON.parse(text || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function handleAccount(pathname: string, init: RequestInit = {}): Promise<Response> {
  const rest = pathname.replace(/^\/api\/account\/?/, "");
  const parts = rest.split("/").filter(Boolean);
  const method = (init.method || "GET").toUpperCase();
  const users = readUsers();

  if (parts[0] === "register" && method === "POST") {
    const body = await bodyJson(init);
    const username = String(body.username || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!/^[a-z0-9_]{3,32}$/.test(username)) return json({ error: "username must be 3-32 letters, numbers or underscores" }, 400);
    if (password.length < 6) return json({ error: "password must be at least 6 characters" }, 400);
    if (users[username]) return json({ error: "that username is taken" }, 409);
    const user: StaticUser = {
      username,
      passwordHash: await sha256Hex(password),
      displayName: username,
      bio: "",
      avatar: null,
      banner: null,
      createdAt: Date.now(),
      saves: {},
    };
    users[username] = user;
    writeUsers(users);
    const token = newToken();
    const sessions = readSessions();
    sessions[token] = username;
    writeSessions(sessions);
    return json({ token, user: profileOf(user) });
  }

  if (parts[0] === "login" && method === "POST") {
    const body = await bodyJson(init);
    const username = String(body.username || "").trim().toLowerCase();
    const user = users[username];
    if (!user || user.passwordHash !== (await sha256Hex(String(body.password || "")))) {
      return json({ error: "wrong username or password" }, 401);
    }
    const token = newToken();
    const sessions = readSessions();
    sessions[token] = username;
    writeSessions(sessions);
    return json({ token, user: profileOf(user) });
  }

  if (parts[0] === "logout" && method === "POST") {
    const auth = authenticate(init);
    if (auth) {
      const sessions = readSessions();
      delete sessions[auth.token];
      writeSessions(sessions);
    }
    return json({ ok: true });
  }

  const auth = authenticate(init);
  if (!auth) return json({ error: "not signed in" }, 401);
  const { user } = auth;

  if (parts[0] === "me" && parts.length === 1) {
    if (method === "GET") return json({ user: profileOf(user) });
    if (method === "PATCH") {
      const body = await bodyJson(init);
      if (typeof body.displayName === "string") user.displayName = body.displayName.slice(0, 64);
      if (typeof body.bio === "string") user.bio = body.bio.slice(0, 512);
      users[user.username] = user;
      writeUsers(users);
      return json({ user: profileOf(user) });
    }
  }

  if (parts[0] === "me" && parts.length === 2 && (parts[1] === "avatar" || parts[1] === "banner")) {
    const kind = parts[1] as "avatar" | "banner";
    if (method === "GET") {
      const stored = user[kind];
      if (!stored) return json({ error: "not found" }, 404);
      const { bytes, type } = dataUrlToBytes(stored);
      return new Response(bytes.buffer as ArrayBuffer, { headers: { "content-type": type } });
    }
    if (method === "PUT") {
      const blob = init.body instanceof Blob ? init.body : new Blob([String(init.body ?? "")]);
      const max = kind === "avatar" ? 256 * 1024 : 1024 * 1024;
      if (blob.size > max) return json({ error: "picture is too big" }, 413);
      user[kind] = await blobToDataUrl(blob);
      users[user.username] = user;
      writeUsers(users);
      return json({ user: profileOf(user) });
    }
    if (method === "DELETE") {
      user[kind] = null;
      users[user.username] = user;
      writeUsers(users);
      return json({ user: profileOf(user) });
    }
  }

  if (parts[0] === "saves" && parts.length === 1 && method === "GET") {
    const saves = Object.entries(user.saves)
      .map(([key, save]) => ({ key, size: save.size, updatedAt: save.updatedAt }))
      .sort((a, b) => a.key.localeCompare(b.key));
    return json({ saves });
  }

  if (parts[0] === "saves" && parts.length === 2 && SAVE_KEY.test(parts[1]!)) {
    const key = parts[1]!;
    if (method === "GET") {
      const save = user.saves[key];
      if (!save) return json({ error: "not found" }, 404);
      const { bytes } = dataUrlToBytes(save.data);
      return new Response(bytes.buffer as ArrayBuffer, {
        headers: { "content-type": "application/octet-stream" },
      });
    }
    if (method === "PUT") {
      const blob = init.body instanceof Blob ? init.body : new Blob([String(init.body ?? "")]);
      if (blob.size > SAVE_MAX_BYTES) return json({ error: "save is too big" }, 413);
      user.saves[key] = { data: await blobToDataUrl(blob), size: blob.size, updatedAt: Date.now() };
      users[user.username] = user;
      writeUsers(users);
      return json({ key, size: blob.size, updatedAt: user.saves[key]!.updatedAt });
    }
    if (method === "DELETE") {
      delete user.saves[key];
      users[user.username] = user;
      writeUsers(users);
      return json({ ok: true });
    }
  }

  if (parts[0] === "users" && method === "GET") {
    return json({ user: profileOf(user) });
  }

  return json({ error: "not found" }, 404);
}

// ---- routing -------------------------------------------------------------------

/**
 * Answer one /api (or /games) request in-browser. Returns null for paths the
 * static build does not serve, so the fetch wrapper can pass them through.
 */
export async function handleStaticApi(path: string, init: RequestInit = {}): Promise<Response | null> {
  const { pathname, params } = parsePath(path.startsWith("/") ? path : `/${path}`);
  const method = (init.method || "GET").toUpperCase();

  if (pathname === "/api/client-errors") {
    return new Response(null, { status: 204 });
  }

  if (pathname.startsWith("/api/chat")) {
    return json({ error: "chat needs a hosted breeze server" }, 410);
  }

  if (pathname.startsWith("/api/account/")) {
    return handleAccount(pathname, init);
  }

  if (pathname === "/api/manga/img" && method === "GET") {
    return proxyImage(params.get("u") || "", serverFetch);
  }

  if (pathname.startsWith("/api/manga/pill/") && method === "GET") {
    const result = await pillRoute(pathname, params, serverFetch);
    return json(result.body, result.status);
  }

  if (pathname.startsWith("/api/manga/") && method === "GET") {
    const result = await proxyManga(pathname, params, serverFetch);
    return json(result.body, result.status);
  }

  if (pathname.startsWith("/api/music/") && method === "GET") {
    return handleMusic(pathname, params, { range: initHeaders(init).get("range"), signal: initSignal(init) }, serverFetch);
  }

  if (pathname.startsWith("/api/movies/") && method === "GET") {
    return handleMovies(pathname, params, init);
  }

  if (pathname.startsWith("/games/")) {
    // Local game files were served from vendor/games by the hosted server and
    // are not part of this repository; webports (wasm.rip) open through the
    // proxy directly and never reach here.
    return json({ error: "local game files are not bundled in the static build" }, 404);
  }

  if (pathname.startsWith("/api/")) {
    return json({ error: "not found" }, 404);
  }

  return null;
}

const MUSIC_STREAM_RE = /^\/api\/music\/stream\/(\d{1,24})(?:[?#]|$)/;

// <img>/<audio> loads never pass through fetch(), so their /api/… srcs would
// 404 on a static host. Rewrite them to blob: URLs fetched through the chain
// (music streams keep playing from the upstream directly — media elements do
// not need CORS — so seeking and range requests keep working there).
function installMediaRewriter(): void {
  const blobs = new WeakMap<Element, string>();

  const rewrite = (element: Element): void => {
    const src = element.getAttribute("src");
    if (!src) return;
    const isApiSrc = src.startsWith("/api/") || src.startsWith("api/");
    if (!isApiSrc) return;
    if (element instanceof HTMLAudioElement || element instanceof HTMLVideoElement || element instanceof HTMLSourceElement) {
      const match = MUSIC_STREAM_RE.exec(src.startsWith("/") ? src : `/${src}`);
      if (match) {
        element.setAttribute("src", `https://tracks.monochrome.st/track/${match[1]}`);
        return;
      }
    }
    if (element instanceof HTMLImageElement || element instanceof HTMLAudioElement || element instanceof HTMLVideoElement) {
      void (async () => {
        try {
          const response = await handleStaticApi(src.startsWith("/") ? src : `/${src}`);
          if (!response?.ok) return;
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          const previous = blobs.get(element);
          // The src may have been re-rendered while the fetch was in flight.
          if (element.getAttribute("src") !== src) {
            URL.revokeObjectURL(url);
            return;
          }
          blobs.set(element, url);
          element.setAttribute("src", url);
          if (previous) URL.revokeObjectURL(previous);
        } catch {
          // leave the original src; the broken-image icon is honest enough
        }
      })();
    }
  };

  // The music player drives a detached Audio element (src/stores/player.ts),
  // which no MutationObserver can see; redirect its stream srcs at the setter.
  const mediaSrc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
  if (mediaSrc?.set && mediaSrc?.get) {
    Object.defineProperty(HTMLMediaElement.prototype, "src", {
      configurable: true,
      enumerable: mediaSrc.enumerable,
      get: mediaSrc.get,
      set(value: string) {
        const match = typeof value === "string" ? MUSIC_STREAM_RE.exec(value.startsWith("/") ? value : `/${value}`) : null;
        mediaSrc.set!.call(this, match ? `https://tracks.monochrome.st/track/${match[1]}` : value);
      },
    });
  }

  // <img src> set through the property (React does) starts loading the moment
  // the element is inserted — before a MutationObserver callback can swap it,
  // which is why every cover used to log a 404 from the static host first.
  // Intercept the setter instead: show a transparent placeholder now, fetch
  // the blob through the chain, then swap it in. The observer above stays as
  // the backstop for parser-inserted images.
  const imgSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  if (imgSrc?.set && imgSrc?.get) {
    const nativeSet = imgSrc.set;
    const PLACEHOLDER =
      "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
    const requested = new WeakMap<Element, string>();
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      configurable: true,
      enumerable: imgSrc.enumerable,
      get: imgSrc.get,
      set(value: string) {
        const isApiSrc =
          typeof value === "string" && (value.startsWith("/api/") || value.startsWith("api/"));
        if (!isApiSrc) {
          nativeSet.call(this, value);
          return;
        }
        if (requested.get(this) === value) return;
        requested.set(this, value);
        nativeSet.call(this, PLACEHOLDER);
        const element = this as unknown as Element;
        void (async () => {
          try {
            const response = await handleStaticApi(value.startsWith("/") ? value : `/${value}`);
            if (!response?.ok) return;
            const url = URL.createObjectURL(await response.blob());
            if (requested.get(element) !== value) {
              URL.revokeObjectURL(url);
              return;
            }
            const previous = blobs.get(element);
            blobs.set(element, url);
            nativeSet.call(this, url);
            if (previous) URL.revokeObjectURL(previous);
          } catch {
            // keep the placeholder; no 404 storm, no broken-icon spam
          }
        })();
      },
    });
  }

  const scan = (root: ParentNode): void => {
    root.querySelectorAll?.("img, audio, video, source").forEach(rewrite);
  };

  scan(document);
  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "attributes" && mutation.target instanceof Element) {
        rewrite(mutation.target);
      }
      mutation.addedNodes.forEach((node) => {
        if (node instanceof Element) {
          if (node.matches("img, audio, video, source")) rewrite(node);
          scan(node);
        }
      });
    }
  }).observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["src"],
  });
}

/**
 * Register the in-browser API on window for assets/js/b.config.js to route
 * to, and start rewriting media-element /api/… srcs to fetched blobs. Safe
 * to call once at startup; a no-op outside a browser.
 */
export function installStaticApi(): void {
  if (typeof window === "undefined") return;
  window.__breezeStaticApi = (path: string, init?: RequestInit) => handleStaticApi(path, init ?? {});
  installMediaRewriter();
}

// Re-exported for tests/callers that need the visitor's TMDB key state.
export function hasTmdbKey(): boolean {
  return settingsStore.get().tmdbKey.trim().length > 0;
}
export { __fetch };
