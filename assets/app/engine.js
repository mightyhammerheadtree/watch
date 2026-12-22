/**
 * b-anime — client-side anime search, metadata, and playback engine
 *
 * Sources:
 *  - Anime search, details, franchise & recommendations: Kitsu JSON:API (CORS-open, key-less)
 *  - ID Mapping & Episode Metadata: ani.zip
 *  - HD Transparent ClearLogos: TMDB + ani.zip
 *  - Streams: Animetsu API sources, Shiro/Roo, and MegaPlay/Zoro/TryEmbed embeds
 *  - Network Resilience: Direct fetch with per-host timeouts and cached fallbacks
 */

const KITSU_URL = 'https://kitsu.io/api/edge';
const ANIZIP_URL = 'https://api.ani.zip/mappings';
const TMDB_API_KEY = '3b0fa3c43dea59ff255ee83f04849655';
const TMDB_DIRECT_BASE = 'https://api.themoviedb.org/3';
const SUPABASE_URL = 'https://sdiudutweiotvhwpmyis.supabase.co';
const SUPABASE_KEY = 'sb_publishable_rulrCMOcT0vTPP1XsBS4sQ_dZZihNex';

import Net from './net.js';

export function configureNetwork(settings = {}) {
  Net.configure({
    backend: settings.backend || 'auto',
    pulsarHost: settings.pulsarHost || '216.250.119.217',
    pulsarPort: Number(settings.pulsarPort) || 4393,
    wispUrl: settings.wispUrl || 'wss://truffled.lol/wisp/',
    resetTunnel: true
  });
}

export const BROWSE_GENRES = [
  'Action', 'Adventure', 'Comedy', 'Drama', 'Ecchi', 'Fantasy',
  'Horror', 'Mahou Shoujo', 'Mecha', 'Music', 'Mystery', 'Psychological',
  'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'
];

const GENRE_TO_KITSU = {
  'action': 'action',
  'adventure': 'adventure',
  'comedy': 'comedy',
  'drama': 'drama',
  'ecchi': 'ecchi',
  'fantasy': 'fantasy',
  'horror': 'horror',
  'mahou shoujo': 'mahou-shoujo',
  'mecha': 'mecha',
  'music': 'music',
  'mystery': 'mystery',
  'psychological': 'psychological',
  'romance': 'romance',
  'sci-fi': 'science-fiction',
  'science fiction': 'science-fiction',
  'slice of life': 'slice-of-life',
  'sports': 'sports',
  'supernatural': 'supernatural',
  'thriller': 'thriller'
};

// Auto-upgrade http proxy stream URLs to https on HTTPS pages
const rawFetch = window.fetch.bind(window);
try {
  window.fetch = function (input, init) {
    if (typeof input === 'string' && input.startsWith('http://ad-anivexa-api')) {
      input = input.replace(/^http:\/\//i, 'https://');
    } else if (input && input.url && input.url.startsWith('http://ad-anivexa-api')) {
      input = new Request(input.url.replace(/^http:\/\//i, 'https://'), input);
    }
    return rawFetch(input, init);
  };
} catch {}

const memCache = new Map();
const pendingRequests = new Map();
const anizipMissCache = new Map();
const pendingAnizipFetches = new Map();
const malSourcedIds = new Set();
const malToAnilistCache = new Map();
const anilistToMalCache = new Map();

export async function resilientFetch(url, opts = {}, timeoutMs = 8500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await Net.fetch(String(url), { ...opts, signal: controller.signal, timeout: timeoutMs });
  } finally {
    clearTimeout(timer);
  }
}

// ───────── Multi-tier Cache ─────────
function getStorage(type = 'local') {
  try {
    return type === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

function safeStorageSet(storage, key, value) {
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    try {
      const evict = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && k.startsWith('b-anime_cache_')) evict.push(k);
      }
      for (let i = 0; i < Math.min(evict.length, 30); i++) {
        storage.removeItem(evict[i]);
      }
      storage.setItem(key, value);
    } catch {}
  }
}

function getCached(key, storageType = 'local') {
  if (memCache.has(key)) {
    const e = memCache.get(key);
    if (e && e.exp > Date.now()) return e.data;
  }
  const storage = getStorage(storageType);
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.exp > Date.now()) {
      memCache.set(key, parsed);
      return parsed.data;
    }
  } catch {}
  return null;
}

function getStaleCached(key, storageType = 'local') {
  if (memCache.has(key)) return memCache.get(key)?.data || null;
  const storage = getStorage(storageType);
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw)?.data || null : null;
  } catch {
    return null;
  }
}

function setCached(key, data, ttlMs, storageType = 'local') {
  if (!data) return;
  const entry = { data, exp: Date.now() + ttlMs };
  memCache.set(key, entry);
  const storage = getStorage(storageType);
  if (storage) safeStorageSet(storage, key, JSON.stringify(entry));
}

function dedupe(key, fn) {
  if (pendingRequests.has(key)) return pendingRequests.get(key);
  const p = Promise.resolve().then(fn).finally(() => pendingRequests.delete(key));
  pendingRequests.set(key, p);
  return p;
}

export function clearEngineCache() {
  memCache.clear();
  try {
    for (const store of [localStorage, sessionStorage]) {
      const keys = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k && (k.startsWith('b-anime_cache_') || k.startsWith('b-anime_logo_') || k.startsWith('animetsu_info_') || k.startsWith('animetsu_eps_') || k.startsWith('animetsu_home_'))) {
          keys.push(k);
        }
      }
      keys.forEach((k) => store.removeItem(k));
    }
  } catch {}
}

// ───────── Maturity ratings (display only) ─────────
// Kitsu's ageRatingGuide usually carries the full MAL guide string
// ("PG-13 - Teens 13 or older"), which maps cleanly to TV/MPAA labels.
// Nothing is filtered by these labels — they are shown on cards and details.
const GUIDE_RATING_MAP = {
  'G - All Ages': { tv: 'TV-Y', movie: 'G', level: 0 },
  'PG - Children': { tv: 'TV-Y7', movie: 'PG', level: 7 },
  'PG-13 - Teens 13 or older': { tv: 'TV-14', movie: 'PG-13', level: 13 },
  'R - 17+ (violence & profanity)': { tv: 'TV-MA', movie: 'R', level: 17 },
  'R+ - Mild Nudity': { tv: 'TV-MA', movie: 'R', level: 17 },
  'Rx - Hentai': { tv: 'TV-MA', movie: 'NC-17', level: 18 }
};

export function ratingFromGuide(guide, ageRating, isMovie) {
  const g = String(guide || '').trim();
  const mapped = GUIDE_RATING_MAP[g];
  if (mapped) return { label: isMovie ? mapped.movie : mapped.tv, level: mapped.level };
  const a = String(ageRating || '').toUpperCase();
  if (!g && !a) return { label: '', level: 0 };
  const numeric = g.match(/(\d+)\s*\+/);
  if (numeric) {
    const n = Number(numeric[1]);
    if (n >= 18) return { label: isMovie ? 'NC-17' : 'TV-MA', level: 18 };
    if (n >= 17) return { label: isMovie ? 'R' : 'TV-MA', level: 17 };
    if (n >= 13) return { label: isMovie ? 'PG-13' : 'TV-14', level: 13 };
    if (n >= 7) return { label: isMovie ? 'PG' : 'TV-Y7', level: 7 };
    return { label: isMovie ? 'G' : 'TV-Y', level: 0 };
  }
  if (/^rx/i.test(g) || a === 'R18' || a === 'RX' || a === 'X') return { label: isMovie ? 'NC-17' : 'TV-MA', level: 18 };
  if (/^r\b|^r\s*-|\br\+/.test(g) || /17/.test(g) || a === 'R') return { label: isMovie ? 'R' : 'TV-MA', level: 17 };
  if (/^pg-13/i.test(g) || /13/.test(g)) return { label: isMovie ? 'PG-13' : 'TV-14', level: 13 };
  if (/^pg\b/i.test(g) || /7/.test(g) || a === 'PG') return { label: isMovie ? 'PG' : 'TV-Y7', level: 7 };
  return { label: isMovie ? 'G' : 'TV-Y', level: 0 };
}

// ───────── Kitsu Helpers ─────────
async function kitsuFetch(path, timeoutMs = 8500) {
  const res = await resilientFetch(KITSU_URL + path, { headers: { accept: 'application/vnd.api+json' } }, timeoutMs);
  if (!res.ok) throw new Error(`Kitsu HTTP ${res.status}`);
  return await res.json();
}

function mapKitsuAnime(malId, node) {
  const a = node?.attributes || node || {};
  // Cards render ~170px wide: the 342px `medium` variant is plenty and
  // ~40% lighter than `large`. Keep `large` for hero/detail views.
  const posterLarge = a.posterImage?.large || a.posterImage?.original || a.posterImage?.medium || a.posterImage?.tiny || '';
  const poster = a.posterImage?.medium || a.posterImage?.small || posterLarge;
  const banner = a.coverImage?.large || a.coverImage?.original || a.coverImage?.small || poster;
  const titles = a.titles || {};
  const en = titles.en || titles.en_us || a.canonicalTitle || '';
  const romaji = titles.en_jp || titles.en_cnr || titles.en_us || a.canonicalTitle || 'Untitled';
  const native = titles.ja_jp || '';
  const status = a.status === 'current'
    ? 'RELEASING'
    : (a.status === 'upcoming' || a.status === 'tba' || a.status === 'unreleased')
      ? 'NOT_YET_RELEASED'
      : 'FINISHED';
  const subtypeMap = { tv: 'TV', movie: 'MOVIE', ova: 'OVA', ona: 'ONA', special: 'SPECIAL', music: 'MUSIC' };
  const fmt = subtypeMap[String(a.subtype || 'tv').toLowerCase()] || 'TV';
  malSourcedIds.add(String(malId));

  const guideRating = ratingFromGuide(a.ageRatingGuide, a.ageRating, fmt === 'MOVIE');
  const rating_tv = guideRating.label;
  const rating_level = guideRating.level;

  return {
    id: String(malId),
    anilist_id: malId,
    mal_id: malId,
    kitsu_id: node?.id ? String(node.id) : '',
    type: 'anime',
    title: {
      english: en || romaji,
      romaji,
      native
    },
    format: fmt,
    season: String(a.season || '').toUpperCase() || '',
    year: Number(String(a.startDate || '').slice(0, 4)) || 0,
    status,
    total_eps: a.episodeCount || 0,
    duration: Number(a.episodeLength) || (fmt === 'MOVIE' ? 0 : 24),
    cover_image: { extraLarge: posterLarge, large: posterLarge, medium: poster, small: poster },
    img: poster,
    poster,
    poster_large: posterLarge,
    banner,
    banner_image: banner,
    genres: [],
    description: (a.synopsis || '').replace(/\[Written by MAL Rewrite\]/gi, '').trim(),
    popularity: a.userCount || 0,
    start_date: a.startDate || '',
    end_date: a.endDate || '',
    age_rating: a.ageRating || '',
    age_rating_guide: a.ageRatingGuide || '',
    rating_tv,
    rating_level,
  };
}

function mapKitsuList(json) {
  const mappingById = new Map();
  for (const inc of (json?.included || [])) {
    if (inc?.type === 'mappings' && inc?.attributes) {
      mappingById.set(String(inc.id), {
        site: String(inc.attributes.externalSite || ''),
        ext: inc.attributes.externalId
      });
    }
  }
  const out = [];
  for (const node of (json?.data || [])) {
    try {
      if (!node || node.type !== 'anime') continue;
      const rel = node.relationships?.mappings?.data || [];
      let malId = null;
      for (const rv of rel) {
        const m = mappingById.get(String(rv.id));
        if (m && m.site === 'myanimelist/anime' && m.ext != null) {
          malId = Number(m.ext);
          break;
        }
      }
      if (!malId) continue;
      const a = node.attributes || {};
      out.push(mapKitsuAnime(malId, node));
    } catch {}
  }
  return out;
}

// ───────── AniZip ID Mappings & ClearLogo ─────────
async function anizipFetch(url) {
  const missUntil = anizipMissCache.get(url) || 0;
  if (Date.now() < missUntil) return { status: 'miss' };
  if (pendingAnizipFetches.has(url)) return pendingAnizipFetches.get(url);

  const p = (async () => {
    let res = null;
    try {
      res = await resilientFetch(url, { signal: AbortSignal.timeout(5000) });
    } catch {}
    try {
      if (!res || !res.ok) {
        if (res && res.status === 404) {
          anizipMissCache.set(url, Date.now() + 6 * 3600 * 1000);
          return { status: 'miss' };
        }
        return { status: 'error' };
      }
      const json = await res.json();
      if (json?.mappings) {
        if (json.mappings.anilist_id) memCache.set(`anizip_raw_${json.mappings.anilist_id}`, json);
        if (json.mappings.mal_id) memCache.set(`anizip_raw_${json.mappings.mal_id}`, json);
      }
      return { status: 'ok', json };
    } catch {
      return { status: 'error' };
    }
  })();

  pendingAnizipFetches.set(url, p);
  try {
    return await p;
  } finally {
    pendingAnizipFetches.delete(url);
  }
}

async function resolveAniZipMappings(numericId, preferNamespace = 'mal') {
  const numId = Number(numericId);
  if (!numId) return { matchedBy: null, anilistId: null, malId: null, json: null };

  const anilistUrl = `${ANIZIP_URL}?anilist_id=${numId}`;
  const malUrl = `${ANIZIP_URL}?mal_id=${numId}`;

  const anMissed = Date.now() < (anizipMissCache.get(anilistUrl) || 0) || malSourcedIds.has(String(numId));
  const malMissed = Date.now() < (anizipMissCache.get(malUrl) || 0);

  const probe = async (url, selfField) => {
    const r = await anizipFetch(url);
    if (r.status === 'ok' && r.json?.mappings) {
      return { ok: true, matched: Number(r.json.mappings[selfField]) === numId, json: r.json };
    }
    return { ok: false, matched: false, json: null };
  };

  const order = preferNamespace === 'mal' ? ['mal', 'anilist'] : ['anilist', 'mal'];
  let first = null;
  let second = null;

  if (order[0] === 'mal') {
    if (!malMissed) first = await probe(malUrl, 'mal_id');
    if ((!first || !first.matched) && !anMissed) second = await probe(anilistUrl, 'anilist_id');
  } else {
    if (!anMissed) first = await probe(anilistUrl, 'anilist_id');
    if ((!first || !first.matched) && !malMissed) second = await probe(malUrl, 'mal_id');
  }

  const hit = first?.matched ? first : (second?.matched ? second : null);
  if (hit) {
    return {
      matchedBy: hit === first ? order[0] : order[1],
      anilistId: Number(hit.json.mappings.anilist_id) || null,
      malId: Number(hit.json.mappings.mal_id) || null,
      json: hit.json
    };
  }
  return { matchedBy: null, anilistId: null, malId: null, json: null };
}

export async function getAnilistIdFromMalId(malId) {
  const num = Number(malId);
  if (!num) return malId;
  if (malToAnilistCache.has(num)) return malToAnilistCache.get(num);

  const cachedZip = memCache.get(`anizip_raw_${num}`);
  if (cachedZip?.mappings?.anilist_id) {
    const ani = Number(cachedZip.mappings.anilist_id);
    malToAnilistCache.set(num, ani);
    return ani;
  }

  const resolved = await resolveAniZipMappings(num, 'mal');
  const ani = Number(resolved?.anilistId) || num;
  malToAnilistCache.set(num, ani);
  return ani;
}

export async function getMalIdFromAnimeId(animeId) {
  const num = Number(animeId);
  if (!num) return animeId;
  if (anilistToMalCache.has(num)) return anilistToMalCache.get(num);
  if (malSourcedIds.has(String(num))) {
    anilistToMalCache.set(num, num);
    return num;
  }

  const cachedZip = memCache.get(`anizip_raw_${num}`);
  if (cachedZip?.mappings?.mal_id) {
    const m = Number(cachedZip.mappings.mal_id);
    anilistToMalCache.set(num, m);
    return m;
  }

  const resolved = await resolveAniZipMappings(num, 'anilist');
  const m = Number(resolved?.malId) || num;
  anilistToMalCache.set(num, m);
  return m;
}

async function fetchTmdbLogo(tmdbId, isMovie = false) {
  if (!tmdbId) return null;
  const type = isMovie ? 'movie' : 'tv';
  try {
    const res = await resilientFetch(`${TMDB_DIRECT_BASE}/${type}/${tmdbId}/images?api_key=${TMDB_API_KEY}`, {}, 4000);
    if (res.ok) {
      const data = await res.json();
      const logos = data?.logos || [];
      const en = logos.find((l) => l.iso_639_1 === 'en') || logos.find((l) => !l.iso_639_1) || logos[0];
      if (en?.file_path) return 'https://image.tmdb.org/t/p/w500' + en.file_path;
    }
  } catch {}
  return null;
}

export async function getAnimeLogo(animeId) {
  const numId = Number(animeId);
  if (!numId) return null;
  const memKey = `logo_${numId}`;
  if (memCache.has(memKey)) return memCache.get(memKey);

  try {
    const local = localStorage.getItem(`b-anime_logo_${numId}`) || localStorage.getItem(`animetsu_logo_${numId}`);
    if (local && !local.endsWith('.jpg') && !local.includes('/icons/')) {
      memCache.set(memKey, local);
      return local;
    }
  } catch {}

  try {
    let az = memCache.get(`anizip_raw_${numId}`);
    if (!az) {
      const resolved = await resolveAniZipMappings(numId, 'mal');
      az = resolved?.json || null;
    }
    if (az) {
      const tmdbId = az.mappings?.themoviedb_id;
      const isMovie = /movie/i.test(String(az.mappings?.type || ''));
      if (tmdbId) {
        const tmdbLogo = await fetchTmdbLogo(tmdbId, isMovie);
        if (tmdbLogo) {
          memCache.set(memKey, tmdbLogo);
          try { localStorage.setItem(`b-anime_logo_${numId}`, tmdbLogo); } catch {}
          return tmdbLogo;
        }
      }
      const cleanLogo = (az.images || []).find(
        (img) =>
          (img.coverType === 'Clearlogo' || img.coverType === 'Clearart') &&
          img.url &&
          img.url.toLowerCase().endsWith('.png') &&
          !img.url.toLowerCase().includes('/icons/')
      );
      if (cleanLogo?.url) {
        memCache.set(memKey, cleanLogo.url);
        try { localStorage.setItem(`b-anime_logo_${numId}`, cleanLogo.url); } catch {}
        return cleanLogo.url;
      }
    }
  } catch {}
  return null;
}

// ───────── Anime search and catalogue ─────────
export async function searchAnime(params = {}) {
  if (typeof params === 'string') params = { query: params };
  const page = Math.max(1, Number(params.page) || 1);
  const perPage = Math.min(Math.max(Number(params.per_page || params.perPage || 20), 1), 20);
  const query = String(params.query || params.search || '').trim();
  const genres = Array.isArray(params.genres)
    ? params.genres
    : String(params.genres || '').split(',').map((genre) => genre.trim()).filter(Boolean);
  const key = JSON.stringify({ page, perPage, query, genres });
  const cacheKey = `b-anime_cache_search_${key}`;
  const cached = getCached(cacheKey, 'session');
  if (cached?.results) return cached;

  return dedupe(cacheKey, async () => {
    const parts = [];
    if (query) parts.push(`filter[text]=${encodeURIComponent(query)}`);
    const categories = [...new Set(genres.map((value) => GENRE_TO_KITSU[value.toLowerCase()] || value.toLowerCase().replace(/[^a-z0-9]+/g, '-')).filter(Boolean))].slice(0, 3);
    if (categories.length) parts.push(`filter[categories]=${categories.join(',')}`);
    const offset = (page - 1) * perPage;
    const paging = [`page[limit]=${perPage}`, `page[offset]=${offset}`, 'include=mappings', 'sort=-userCount'];
    const request = (filters) => kitsuFetch(`/anime?${[...filters, ...paging].join('&')}`, 9000);

    try {
      let json = await request(parts);
      let results = mapKitsuList(json);
      let total = Number(json?.meta?.count) || 0;
      if (categories.length > 1 && !results.length) {
        json = await request([...parts.filter((part) => !part.startsWith('filter[categories]=')), `filter[categories]=${categories[0]}`]);
        results = mapKitsuList(json);
        total = Number(json?.meta?.count) || 0;
      }
      const result = { results, total, current_page: page, has_next_page: offset + results.length < total && results.length > 0 };
      if (results.length) setCached(cacheKey, result, 15 * 60 * 1000, 'session');
      return result;
    } catch {
      return { results: [], total: 0, current_page: page, has_next_page: false };
    }
  });
}

// ───────── Anime Detail, Franchise & Recommendations ─────────
function normTitle(t) {
  return String(t || '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, '');
}

function seasonLabel(title) {
  const T = String(title || '');
  const pm = T.match(/part\s*(\d+)/i);
  const partSuffix = pm ? ` (Part ${pm[1]})` : '';
  const sm = T.match(/season\s*(\d+)/i);
  if (sm) return `Season ${sm[1]}${partSuffix}`;
  if (/final season/i.test(T)) return `Final Season${partSuffix}`;
  const rm = T.match(/\b(II|III|IV|V|VI|VII|VIII)\s*$/i);
  if (rm) {
    const nums = { II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8 };
    const n = nums[rm[1].toUpperCase()];
    if (n) return `Season ${n}${partSuffix}`;
  }
  return 'Sequel';
}

function classifyRelation(card, selfStart) {
  const T = String(card.title?.english || card.title?.romaji || '');
  if (/junior high|chimi|parody|spin.?off/i.test(T)) return 'Spin-Off';
  const f = String(card.format || '').toLowerCase();
  if (f === 'movie') return /(recap|chronicle|compil)/i.test(T) ? 'Summary' : 'Movie';
  if (f === 'ova' || f === 'special' || f === 'music') return 'Side Story';
  const same = String(card.start_date || '').slice(0, 10);
  const after = !selfStart || !same ? true : same >= String(selfStart).slice(0, 10);
  return after ? 'Sequel' : 'Prequel';
}

async function fetchKitsuCategoriesAndSimilar(kitsuId, excludeMalId) {
  const catJson = await kitsuFetch(`/anime/${kitsuId}/categories?page[limit]=30`, 8500);
  const rawCats = (catJson?.data || [])
    .map((c) => ({
      title: c?.attributes?.title || '',
      slug: c?.attributes?.slug || '',
      count: Number(c?.attributes?.totalMediaCount) || 0,
      nsfw: Boolean(c?.attributes?.nsfw) || /hentai|x-rated/i.test(String(c?.attributes?.title || ''))
    }))
    .filter((c) => c.slug && c.title && !c.nsfw && c.count >= 10 && !['notinmy', 'notagenre'].includes(c.slug));

  // Broad genres for display chips (sorted by popularity / recognizability)
  const displayGenres = rawCats
    .slice()
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((c) => c.title);

  // Specific categories for similarity lookup
  const specific = rawCats.slice().sort((a, b) => a.count - b.count).slice(0, 3);
  if (!specific.length) return { genres: displayGenres, similar: [] };

  const pools = [];
  if (specific.length >= 2) pools.push(specific.slice(0, 2).map((c) => c.slug));
  for (const c of specific) pools.push([c.slug]);

  const seen = new Set();
  const merged = [];
  for (const slugs of pools) {
    if (merged.length >= 12) break;
    try {
      const j = await kitsuFetch(`/anime?filter[categories]=${slugs.join(',')}&sort=-userCount&page[limit]=20&include=mappings`, 8500);
      for (const card of mapKitsuList(j)) {
        const key = String(card.mal_id);
        if (key === String(excludeMalId) || seen.has(key)) continue;
        seen.add(key);
        merged.push(card);
      }
    } catch {}
  }

  return { genres: displayGenres, similar: merged.slice(0, 14) };
}

async function fetchKitsuFranchise(anNode, selfMalId) {
  const a = anNode?.attributes || {};
  const rawTitles = [a.titles?.en, a.titles?.en_us, a.titles?.en_jp, a.canonicalTitle].filter(Boolean);

  const bases = [];
  const addBase = (value, minLen = 4) => {
    const n = normTitle(value);
    if (n && n.length >= minLen && !bases.includes(n)) bases.push(n);
  };

  // Full titles plus their franchise root ("Higurashi: When They Cry - Gou"
  // → "higurashi"), so a sequel page can still find its prequels.
  const roots = [];
  for (const t of rawTitles) {
    addBase(t);
    const root = String(t).split(/\s*[:–—]\s*|\s+-\s+/)[0].trim();
    if (root && normTitle(root) !== normTitle(t)) {
      addBase(root, 5);
      if (root.length >= 5 && !roots.includes(root)) roots.push(root);
    }
  }
  const paren = /(.+?)\(/.exec(String(a.titles?.en || a.canonicalTitle || ''));
  if (paren) addBase(paren[1], 5);
  if (!bases.length) return [];

  // Query the widest sensible term: the franchise root when we found one.
  const qTitle = roots.sort((x, y) => x.length - y.length)[0]
    || a.titles?.en_jp || a.titles?.en || a.canonicalTitle || '';
  if (!qTitle) return [];

  const j = await kitsuFetch(`/anime?filter[text]=${encodeURIComponent(qTitle)}&sort=-userCount&page[limit]=20&include=mappings`, 8500);
  const pool = mapKitsuList(j);

  const selfSet = new Set(rawTitles.map(normTitle).filter(Boolean));
  const seen = new Set([String(selfMalId)]);
  const sibs = [];

  // A sibling is a title that shares the franchise root in either direction,
  // which also covers the prequels of a sequel page.
  const isSibling = (n) => bases.some((b) => {
    if (!n || n === b) return false;
    if (Math.min(n.length, b.length) < 5) return false;
    return n.startsWith(b) || b.startsWith(n);
  });

  for (const card of pool) {
    const key = String(card.mal_id);
    if (seen.has(key)) continue;
    const cn = [normTitle(card.title?.english), normTitle(card.title?.romaji)].filter((n) => n && !selfSet.has(n));
    if (cn.some(isSibling)) {
      seen.add(key);
      sibs.push(card);
    }
  }

  const rank = { tv: 0, ona: 1, ova: 2, special: 3, music: 4, movie: 5 };
  sibs.sort((x, y) => {
    const rx = rank[String(x.format || 'tv').toLowerCase()] ?? 6;
    const ry = rank[String(y.format || 'tv').toLowerCase()] ?? 6;
    if (rx !== ry) return rx - ry;
    return String(x.start_date || '').localeCompare(String(y.start_date || ''));
  });
  return sibs.slice(0, 20);
}

// Resolve a single MAL id to a full card (poster, format, year…) via Kitsu.
async function getKitsuCardByMalId(malId) {
  const key = `kitsu_card_${malId}`;
  if (memCache.has(key)) return memCache.get(key);
  try {
    const json = await kitsuFetch(
      `/mappings?filter[externalSite]=myanimelist/anime&filter[externalId]=${encodeURIComponent(malId)}&include=item`,
      8000
    );
    const an = (json?.included || []).find((x) => x && x.type === 'anime' && x.attributes);
    if (!an) return null;
    const card = mapKitsuAnime(malId, an);
    memCache.set(key, card);
    return card;
  } catch {
    return null;
  }
}

// Merge MAL's relation list with the Kitsu franchise pool: MAL decides what
// is related and how, Kitsu supplies the artwork.
async function buildRelations({ malId, selfStart, franchise, malRelations }) {
  const poolById = new Map();
  for (const card of franchise || []) poolById.set(String(card.mal_id), card);

  const seen = new Set([String(malId)]);
  const relations = [];
  const stubs = [];

  for (const rel of malRelations || []) {
    const key = String(rel.mal_id);
    if (seen.has(key)) continue;
    seen.add(key);
    const card = poolById.get(key);
    if (card) relations.push({ ...card, relation_type: rel.relation });
    else stubs.push({ rel, key });
  }

  // Titles the Kitsu text search missed still get a real card.
  const hydrated = await Promise.allSettled(stubs.slice(0, 8).map((s) => getKitsuCardByMalId(s.rel.mal_id)));
  hydrated.forEach((res, i) => {
    const { rel, key } = stubs[i];
    const card = res.status === 'fulfilled' ? res.value : null;
    relations.push(card
      ? { ...card, relation_type: rel.relation }
      : {
          id: key,
          mal_id: Number(key),
          title: { english: rel.name, romaji: rel.name },
          format: String(rel.type || 'TV').toUpperCase(),
          poster: '',
          relation_type: rel.relation
        });
  });

  // Keep franchise matches MAL did not list (movies, specials, ONAs).
  for (const card of franchise || []) {
    const key = String(card.mal_id);
    if (seen.has(key)) continue;
    seen.add(key);
    relations.push({ ...card, relation_type: classifyRelation(card, selfStart) });
  }

  const order = {
    Prequel: 0, 'Parent Story': 1, 'Full Story': 2, Sequel: 3,
    'Side Story': 4, 'Spin-Off': 5, Alternate: 6, Summary: 7, Cameo: 8, Related: 9
  };
  relations.sort((a, b) => (order[a.relation_type] ?? 9) - (order[b.relation_type] ?? 9));
  return relations;
}

export async function getAnimeInfo(animeId) {
  if (!/^\d+$/.test(String(animeId || ''))) return null;
  const cacheKey = `b-anime_cache_info_v2_${animeId}`;
  const cached = getCached(cacheKey, 'local');
  if (cached?.id) return cached;

  return dedupe(`info_${animeId}`, async () => {
    const numericId = Number(animeId);
    let malId = null;
    let anilistId = 0;

    try {
      if (malSourcedIds.has(String(numericId))) {
        malId = numericId;
      } else {
        const rz = await resolveAniZipMappings(numericId, 'mal');
        if (rz.matchedBy === 'mal' && Number(rz.malId)) malId = Number(rz.malId);
        else if (rz.matchedBy === 'anilist' && Number(rz.malId)) malId = Number(rz.malId);
        if (Number(rz.anilistId)) anilistId = Number(rz.anilistId);
      }
      if (!malId) malId = numericId;
    } catch {
      malId = numericId;
    }

    try {
      const json = await kitsuFetch(`/mappings?filter[externalSite]=myanimelist/anime&filter[externalId]=${encodeURIComponent(malId)}&include=item`, 9000);
      const an = (json?.included || []).find((x) => x && x.type === 'anime');
      if (!an?.attributes) throw new Error('Kitsu mapping not found');

      const info = mapKitsuAnime(malId, an);
      info.id = String(animeId);
      info.anilist_id = Number(anilistId) || Number(malId);
      info.rank = an.attributes.ratingRank || null;
      info.popularity_rank = an.attributes.popularityRank || null;

      const [catAndSim, franchise, logo] = await Promise.all([
        fetchKitsuCategoriesAndSimilar(an.id, malId).catch(() => ({ genres: [], similar: [] })),
        fetchKitsuFranchise(an, malId).catch(() => []),
        getAnimeLogo(anilistId || malId).catch(() => null)
      ]);

      info.genres = catAndSim.genres || [];
      if (logo) info.clear_logo = logo;

      const selfStart = String(an.attributes.startDate || '');
      info.relations = await buildRelations({ malId, selfStart, franchise });

      const tvSibs = franchise.filter(
        (c) => ['tv', 'ona'].includes(String(c.format || '').toLowerCase()) &&
               !/junior high|chimi|parody|spin.?off/i.test(String(c.title?.english || c.title?.romaji || ''))
      );
      info.seasons = [
        {
          id: info.id,
          mal_id: malId,
          title: info.title,
          format: info.format,
          relation: 'Current',
          poster: info.poster
        },
        ...tvSibs.map((c) => ({
          id: String(c.mal_id),
          mal_id: c.mal_id,
          title: c.title,
          format: c.format,
          relation: seasonLabel(c.title?.english || c.title?.romaji),
          poster: c.poster
        }))
      ];

      const frIds = new Set(franchise.map((c) => String(c.mal_id)));
      const recs = (catAndSim.similar || []).filter((c) => !frIds.has(String(c.mal_id)));
      info.recommendations = (recs.length ? recs : (catAndSim.similar || [])).slice(0, 14);

      const isReleasing = info.status === 'RELEASING' || info.status === 'NOT_YET_RELEASED';
      setCached(cacheKey, info, isReleasing ? 2 * 3600 * 1000 : 7 * 86400 * 1000, 'local');
      return info;
    } catch (e) {
      const stale = getStaleCached(cacheKey, 'local');
      if (stale?.id) return stale;
      return null;
    }
  });
}

// ───────── Episodes ─────────
export async function getAnimeEpisodes(animeId) {
  if (!/^\d+$/.test(String(animeId || ''))) return [];
  const cacheKey = `b-anime_cache_eps_${animeId}`;
  const cached = getCached(cacheKey, 'local');
  if (Array.isArray(cached) && cached.length) return cached;

  return dedupe(`eps_${animeId}`, async () => {
    const anilistId = await getAnilistIdFromMalId(animeId);
    let data = memCache.get(`anizip_raw_${animeId}`) || (anilistId ? memCache.get(`anizip_raw_${anilistId}`) : null);

    if (!data) {
      const rMal = await anizipFetch(`${ANIZIP_URL}?mal_id=${encodeURIComponent(animeId)}`);
      if (rMal.status === 'ok' && rMal.json) data = rMal.json;
    }
    if (!data && anilistId && String(anilistId) !== String(animeId)) {
      const rAni = await anizipFetch(`${ANIZIP_URL}?anilist_id=${encodeURIComponent(anilistId)}`);
      if (rAni.status === 'ok' && rAni.json) data = rAni.json;
    }

    const cachedInfo = getStaleCached(`b-anime_cache_info_v2_${animeId}`, 'local');
    const defaultImg = cachedInfo?.banner || cachedInfo?.poster || '';

    if (data?.episodes && typeof data.episodes === 'object') {
      const now = Date.now();
      const epMap = new Map();

      for (const [key, ep] of Object.entries(data.episodes)) {
        if (!ep) continue;
        const rawEp = ep.episode || key;
        const epNum = Number(rawEp);
        if (isNaN(epNum) || epNum < 1 || !/^\d+$/.test(String(rawEp).trim())) continue;

        const rawDate = ep.airDateUtc || ep.airDate || ep.airdate;
        if (rawDate) {
          const t = new Date(rawDate).getTime();
          if (!isNaN(t) && t > now + 86400000) continue;
        }
        if (epMap.has(epNum)) continue;

        epMap.set(epNum, {
          id: ep.tvdbId || ep.anidbEid || epNum,
          ep_num: epNum,
          name: ep.title?.en || ep.title?.['x-jat'] || ep.title?.ja || `Episode ${epNum}`,
          img: ep.image || defaultImg || '',
          desc: ep.overview || ep.summary || '',
          aired_at: rawDate || '',
          runtime: ep.runtime || ep.length || 24
        });
      }

      const episodes = Array.from(epMap.values()).sort((a, b) => a.ep_num - b.ep_num);
      if (episodes.length > 0) {
        setCached(cacheKey, episodes, 4 * 3600 * 1000, 'local');
        return episodes;
      }
    }

    // Fallback: synthesize episode list from anime info total_eps
    let info = cachedInfo;
    if (!info) info = await getAnimeInfo(animeId).catch(() => null);
    const total = Math.min(Math.max(Number(info?.total_eps) || 12, 1), 1200);
    const fallbackEps = [];
    for (let i = 1; i <= total; i++) {
      fallbackEps.push({
        id: `${animeId}-${i}`,
        ep_num: i,
        name: `Episode ${i}`,
        img: info?.banner || info?.poster || '',
        desc: '',
        aired_at: '',
        runtime: info?.duration || 24
      });
    }
    setCached(cacheKey, fallbackEps, 2 * 3600 * 1000, 'local');
    return fallbackEps;
  });
}

// ───────── Stream Providers & Resolution ─────────
const ANIMETSU_API = 'https://api.animetsu.site';
const ANIMETSU_REF = 'https://animetsu.site/';
export const STREAM_SERVERS = [
  { id: 'reanime', name: 'Reanime', tip: 'Animetsu API · HLS', default: true },
  { id: 'strmcx', name: 'StreamCX', tip: 'Animetsu API · SUB/DUB', default: false },
  { id: 'anipmbeta', name: 'AniPM Beta', tip: 'Animetsu API · HLS', default: false },
  { id: 'anipm', name: 'AniPM', tip: 'Animetsu API · SUB/DUB', default: false },
  { id: 'aniyan', name: 'Aniyan', tip: 'Animetsu API · SUB/DUB', default: false },
  { id: 'animegg', name: 'AnimeGG', tip: 'Animetsu API · SUB/DUB', default: false },
  { id: 'piratexplay', name: 'PirateX', tip: 'Animetsu API · SUB/DUB', default: false },
  { id: 'shiro', name: 'Shiro / Roo', tip: 'Shiro episode API', default: false },
  { id: 'anikoto', name: 'AniKoto', tip: 'Animetsu API · SUB/DUB', default: false },
  { id: 'tryembed', name: 'TryEmbed', tip: 'Third-party iframe', default: false },
  { id: 'mkissa', name: 'MKissa', tip: 'Animetsu API · embed/stream', default: false },
  { id: 'mega', name: 'MegaPlay', tip: 'Third-party iframe · SUB/DUB', default: false },
  { id: 'zoro', name: 'Zoro', tip: 'Third-party iframe · SUB/DUB', default: false }
];

export function getServers() {
  return STREAM_SERVERS.slice();
}

/** Legacy API fallback used by the MKissa resolver. */
async function providerJson(path, timeout = 8500) {
  for (const base of [ANIMETSU_API, 'https://api.b-anime.site']) {
    try {
      const res = await resilientFetch(`${base}${path}`, {
        headers: { Referer: ANIMETSU_REF, Origin: 'https://animetsu.site' }
      }, timeout);
      if (!res.ok) continue;
      const data = await res.json();
      if (data && !data.error) return { data, base };
    } catch {}
  }
  return null;
}

function proxyOn(base, url) {
  if (!url) return '';
  const target = String(url).replace(/^http:\/\/ad-anivexa-api/i, 'https://ad-anivexa-api');
  if (target.startsWith('/') && base !== ANIMETSU_API) return `${base}${target}`;
  if (target.includes('/proxy?url=')) return target;
  const proxy = new URL(`${base}/proxy`);
  proxy.searchParams.set('url', target);
  proxy.searchParams.set('ref', ANIMETSU_REF);
  proxy.searchParams.set('origin', 'https://animetsu.site');
  return proxy.href;
}

function streamType(url, type = '') {
  const kind = String(type || '').toLowerCase();
  if (/embed|iframe|html/.test(kind)) return 'iframe';
  if (/mpegurl|hls|m3u8/.test(kind) || /\.m3u8(?:[?#]|$)/i.test(String(url))) return 'hls';
  return 'mp4';
}

function findStreamPayload(payload) {
  const roots = [payload, payload?.data, payload?.result, payload?.stream, payload?.media].filter(Boolean);
  for (const root of roots) {
    if (typeof root === 'string' && /^https?:\/\//i.test(root)) return { url: root };
    const list = Array.isArray(root) ? root : [root];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const streams = Array.isArray(item.sources) ? item.sources : (Array.isArray(item.streams) ? item.streams : []);
      const candidate = streams.find((s) => s && (s.url || s.file || s.src || s.embedUrl)) || item;
      const url = candidate.url || candidate.file || candidate.src || candidate.extractedUrl || candidate.embedUrl || candidate.embed_url
        || candidate.streamUrl || candidate.stream_url || candidate.proxied_stream_url || candidate.proxy_url
        || candidate.iframe || item.url || item.file || item.streamUrl || item.stream_url || item.proxied_stream_url;
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
        return { url, type: candidate.type || candidate.kind || candidate.extractedType || item.type || '', referer: candidate.referer || candidate.headers?.Referer || item.referer || '' };
      }
    }
  }
  return null;
}

async function fetchAnimetsuSource(provider, anilistId, track, epNum) {
  const endpoint = `${ANIMETSU_API}/watch/${provider}/${encodeURIComponent(anilistId)}/${track}/${provider}-${encodeURIComponent(epNum)}`;
  const res = await resilientFetch(endpoint, {
    headers: { Referer: ANIMETSU_REF, Origin: 'https://animetsu.site', Accept: 'application/json' }
  }, 11000);
  if (!res.ok) throw new Error(`${provider} API returned HTTP ${res.status}`);
  const data = await res.json();
  const found = findStreamPayload(data);
  if (!found) throw new Error(data?.message || data?.error || `No stream URL in ${provider} response`);
  const kind = streamType(found.url, found.type);
  return {
    ok: true, server: provider, mode: kind,
    url: kind === 'iframe' ? found.url : proxyOn(ANIMETSU_API, found.url),
    subtitles: data?.subtitles || data?.tracks || [],
    skips: (data?.intro || data?.outro) ? { intro: data.intro || null, outro: data.outro || null } : null,
    referer: found.referer || ANIMETSU_REF
  };
}

async function fetchShiro(anilistId, epNum, track) {
  const url = new URL('https://shiro.aniflix.uno/api/episode');
  url.search = new URLSearchParams({ id: String(anilistId), ep: String(epNum), audio: track, skip: 'true' }).toString();
  const res = await resilientFetch(url.href, {}, 10000);
  if (!res.ok) throw new Error(`Shiro API returned HTTP ${res.status}`);
  const data = await res.json();
  const found = findStreamPayload(data);
  if (!found) throw new Error(data?.message || 'No stream URL in Shiro response');
  const kind = streamType(found.url, found.type);
  return { ok: true, server: 'shiro', mode: kind, url: kind === 'iframe' ? found.url : proxyOn(ANIMETSU_API, found.url), subtitles: data?.subtitles || [], skips: data?.intro || data?.outro ? { intro: data.intro || null, outro: data.outro || null } : null };
}

export async function resolveStream(animeId, epNum, lang = 'sub', serverId = 'reanime', options = {}) {
  const track = lang === 'dub' ? 'dub' : 'sub';
  const srv = String(serverId || 'reanime').toLowerCase();
  const aniId = (await getAnilistIdFromMalId(animeId)) || animeId;
  const malId = String(animeId || '');

  if (['reanime', 'strmcx', 'anipmbeta', 'anipm', 'aniyan', 'animegg', 'piratexplay', 'anikoto', 'mkissa'].includes(srv)) {
    const provider = srv === 'mkissa' ? 'mkissa' : srv;
    try {
      return await fetchAnimetsuSource(provider, aniId, track, epNum);
    } catch (error) {
      // The stream routes are documented for Reanime and AniPM Beta. Use them
      // as a proxy-backed HLS fallback when their watch endpoint is unavailable.
      if (srv === 'reanime' || srv === 'anipmbeta') {
        const streamProvider = srv;
        const streamUrl = `${ANIMETSU_API}/stream/${streamProvider}/${encodeURIComponent(aniId)}/${track}/${encodeURIComponent(epNum)}?pref_audio=${track}&ext=.m3u8`;
        return { ok: true, server: srv, mode: 'hls', url: proxyOn(ANIMETSU_API, streamUrl), subtitles: [], skips: null, referer: ANIMETSU_REF, fallbackNotice: error.message };
      }
      return { ok: false, server: srv, error: error.message || `No ${track.toUpperCase()} stream found on ${srv}` };
    }
  }

  if (srv === 'shiro') {
    try { return await fetchShiro(aniId, epNum, track); }
    catch (error) { return { ok: false, server: srv, error: error.message || 'No stream found on Shiro' }; }
  }

  if (srv === 'tryembed') {
    return { ok: true, server: srv, mode: 'iframe', url: `https://tryembed.us.cc/embed/anime/${encodeURIComponent(aniId)}/${encodeURIComponent(epNum)}` };
  }
  if (srv === 'mega') {
    return { ok: true, server: srv, mode: 'iframe', url: `https://megaplay.buzz/stream/mal/${encodeURIComponent(malId)}/${epNum}/${track}` };
  }
  if (srv === 'zoro') {
    const src = malId ? 'mal' : 'anilist';
    const targetId = malId || aniId;
    return { ok: true, server: srv, mode: 'iframe', url: `https://zokoanime.video/stream/${src}/${encodeURIComponent(targetId)}/${epNum}/${track}?color=35d5bf` };
  }
  return { ok: false, server: srv, error: `Unknown server: ${srv}` };
}

export async function getDownloadLinks(animeId, epNum, lang = 'sub') {
  const track = lang === 'dub' ? 'dub' : 'sub';
  const malId = (await getMalIdFromAnimeId(animeId)) || animeId;
  const links = [];
  if (malId && /^\d+$/.test(String(malId))) {
    links.push({
      name: 'AniSnatch (Multi-Server Direct)',
      url: `https://dl.anisnatch.top/anime/${encodeURIComponent(malId)}/${epNum}`
    });
    links.push({
      name: `Zoro Download (${track.toUpperCase()} · All Qualities)`,
      url: `https://zokoanime.video/download/mal/${encodeURIComponent(malId)}/${epNum}/${track}`
    });
  } else {
    links.push({
      name: `Zoro Download (${track.toUpperCase()} · All Qualities)`,
      url: `https://zokoanime.video/download/anilist/${encodeURIComponent(animeId)}/${epNum}/${track}`
    });
  }
  return links;
}

export async function getEpisodeViews(animeId, epNum, readOnly = false) {
  let count = 0;
  const storageKey = `b-anime_views_${animeId}_${epNum}`;
  try {
    const c = localStorage.getItem(storageKey) || localStorage.getItem(`animetsu_real_views_${animeId}_${epNum}`);
    if (c !== null) count = Number(c) || 0;
  } catch {}

  try {
    const watchUrlSite = `b-anime.site/watch?id=${animeId}&ep=${epNum}`;
    const q = readOnly ? 'output=json&nocount=1' : 'output=json';
    const res = await resilientFetch(`https://hitscounter.dev/api/hit?${q}&url=${encodeURIComponent(watchUrlSite)}`, {
      signal: AbortSignal.timeout(3500)
    });
    if (res.ok) {
      const data = await res.json();
      const hits = Number(data?.total_hits) || 0;
      if (hits > 0) {
        count = hits;
        try { localStorage.setItem(storageKey, String(count)); } catch {}
      }
    }
  } catch {}
  return count;
}

// ───────── Community Discussions, Reactions & GIFs ─────────
const sbHeaders = {
  'apikey': SUPABASE_KEY,
  'Authorization': `Bearer ${SUPABASE_KEY}`,
  'Content-Type': 'application/json'
};

function getLocalReactions() {
  try {
    return JSON.parse(localStorage.getItem('b-anime_reactions') || localStorage.getItem('animetsu_user_reactions') || '{}');
  } catch {
    return {};
  }
}

function setLocalReaction(targetId, rxType) {
  try {
    const store = getLocalReactions();
    if (!rxType || rxType === 'none') delete store[String(targetId)];
    else store[String(targetId)] = rxType;
    localStorage.setItem('b-anime_reactions', JSON.stringify(store));
  } catch {}
}

export async function getReaction(targetId) {
  const localRx = getLocalReactions()[String(targetId)] || 'none';
  try {
    const res = await resilientFetch(`${SUPABASE_URL}/rest/v1/reactions?target_id=eq.${encodeURIComponent(targetId)}&reaction_type=eq.like&select=id`, {
      method: 'HEAD',
      headers: { ...sbHeaders, 'Prefer': 'count=exact' },
      signal: AbortSignal.timeout(4000)
    });
    const cntH = res.headers.get('content-range');
    const likes = parseInt(cntH?.split('/')[1] || '0', 10) || 0;
    return { likes, reaction: localRx };
  } catch {
    return { likes: localRx === 'like' ? 1 : 0, reaction: localRx };
  }
}

export async function toggleReaction(targetId, targetType = 'episode', userId = 'usr_banime_guest') {
  const cur = getLocalReactions()[String(targetId)] || 'none';
  const next = cur === 'like' ? 'none' : 'like';
  setLocalReaction(targetId, next);

  try {
    const rxId = `rx_${userId}_${targetId}`;
    if (next === 'none') {
      await resilientFetch(`${SUPABASE_URL}/rest/v1/reactions?user_id=eq.${encodeURIComponent(userId)}&target_id=eq.${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
        headers: sbHeaders
      });
    } else {
      await resilientFetch(`${SUPABASE_URL}/rest/v1/reactions`, {
        method: 'POST',
        headers: { ...sbHeaders, 'Prefer': 'resolution=merge-duplicates' },
        body: JSON.stringify({
          id: rxId,
          user_id: userId,
          target_id: String(targetId),
          target_type: targetType,
          reaction_type: 'like'
        })
      });
    }
  } catch {}
  return next;
}

function mapThreadRow(r, replyCounts = {}) {
  const u = r.user || {};
  const localRx = getLocalReactions()[r.id] || 'none';
  return {
    id: r.id,
    anime_id: String(r.watch_id || ''),
    ep_num: Number(r.ep_num || 1),
    parent_id: r.parent_id || null,
    spoiler: Boolean(r.spoiler),
    text: r.text || '',
    gif: r.gif_url || '',
    likes: Number(r.likes || 0),
    reaction: localRx,
    replies_count: replyCounts[r.id] || 0,
    created_at: r.created_at,
    user: {
      id: u.id || r.user_id || 'usr_guest',
      name: u.display_name || u.username || 'Viewer',
      avatar: u.avatar || ''
    }
  };
}

export async function getEpisodeThreads(animeId, epNum) {
  try {
    const res = await resilientFetch(
      `${SUPABASE_URL}/rest/v1/threads?watch_id=eq.${encodeURIComponent(animeId)}&ep_num=eq.${Number(epNum) || 1}&select=*,user:users(*)&order=likes.desc,created_at.desc&limit=100`,
      { headers: sbHeaders, signal: AbortSignal.timeout(5500) }
    );
    if (!res.ok) return [];
    const rows = await res.json();
    const replyCounts = {};
    for (const r of (rows || [])) {
      if (r.parent_id) replyCounts[r.parent_id] = (replyCounts[r.parent_id] || 0) + 1;
    }
    const roots = (rows || []).filter((r) => !r.parent_id).map((r) => mapThreadRow(r, replyCounts));
    const byParent = {};
    for (const r of (rows || [])) {
      if (r.parent_id) {
        if (!byParent[r.parent_id]) byParent[r.parent_id] = [];
        byParent[r.parent_id].push(mapThreadRow(r));
      }
    }
    return roots.map((root) => ({
      ...root,
      replies: (byParent[root.id] || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
    }));
  } catch {
    return [];
  }
}

export async function postThread({ animeId, epNum, text, gif = '', spoiler = false, parentId = null, user = null }) {
  const lastPost = parseInt(localStorage.getItem('b-anime_last_post_ts') || '0', 10);
  if (Date.now() - lastPost < 10000) {
    const wait = Math.ceil((10000 - (Date.now() - lastPost)) / 1000);
    throw new Error(`Please wait ${wait}s before posting again.`);
  }
  localStorage.setItem('b-anime_last_post_ts', String(Date.now()));

  const effectiveUser = user?.id
    ? user
    : {
        id: 'usr_banime_' + (localStorage.getItem('b-anime_anon_id') || (() => {
          const id = Math.random().toString(36).slice(2, 10);
          try { localStorage.setItem('b-anime_anon_id', id); } catch {}
          return id;
        })()),
        username: 'Guest',
        display_name: 'Guest',
        avatar: ''
      };

  resilientFetch(`${SUPABASE_URL}/rest/v1/users`, {
    method: 'POST',
    headers: { ...sbHeaders, 'Prefer': 'resolution=merge-duplicates' },
    body: JSON.stringify({
      id: effectiveUser.id,
      username: effectiveUser.username || 'Guest',
      display_name: effectiveUser.display_name || effectiveUser.username || 'Guest',
      avatar: effectiveUser.avatar || ''
    })
  }).catch(() => {});

  const threadId = 'th_' + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(36).slice(2));
  const row = {
    id: threadId,
    watch_id: String(animeId),
    ep_num: Number(epNum) || 1,
    parent_id: parentId || null,
    user_id: effectiveUser.id,
    text: String(text || '').trim(),
    gif_url: gif || '',
    spoiler: Boolean(spoiler),
    likes: 0,
    dislikes: 0
  };

  await resilientFetch(`${SUPABASE_URL}/rest/v1/threads`, {
    method: 'POST',
    headers: { ...sbHeaders, 'Prefer': 'return=minimal' },
    body: JSON.stringify(row)
  });

  memCache.delete('b-anime_cache_recent_threads');
  return {
    id: threadId,
    anime_id: String(animeId),
    ep_num: Number(epNum) || 1,
    parent_id: parentId,
    spoiler: Boolean(spoiler),
    text: row.text,
    gif: row.gif_url,
    likes: 0,
    reaction: 'none',
    replies: [],
    replies_count: 0,
    created_at: new Date().toISOString(),
    user: {
      id: effectiveUser.id,
      name: effectiveUser.display_name || effectiveUser.username || 'Guest',
      avatar: effectiveUser.avatar || ''
    }
  };
}

export async function deleteThread(threadId) {
  if (!threadId) return;
  await resilientFetch(`${SUPABASE_URL}/rest/v1/threads?id=eq.${encodeURIComponent(threadId)}`, {
    method: 'DELETE',
    headers: sbHeaders
  }).catch(() => {});
}

export async function searchGifs(query = '') {
  const q = String(query || '').trim();
  if (q) {
    try {
      const res = await resilientFetch(`https://api.giphy.com/v1/gifs/search?api_key=sXpGFDGZs0Dv1mmNFvYaGUvYwKX0PWIh&q=${encodeURIComponent(q)}&limit=18&rating=g`);
      if (res.ok) {
        const json = await res.json();
        const urls = (json.data || [])
          .map((i) => i.images?.fixed_height?.url || i.images?.downsized_medium?.url)
          .filter(Boolean);
        if (urls.length) return urls;
      }
    } catch {}
    try {
      const nRes = await resilientFetch(`https://nekos.best/api/v2/search?query=${encodeURIComponent(q)}&type=2`);
      if (nRes.ok) {
        const nJson = await nRes.json();
        const urls = (nJson.results || []).map((r) => r.url).filter(Boolean);
        if (urls.length) return urls;
      }
    } catch {}
  }
  return [
    'https://nekos.best/api/v2/happy/825bada1-4217-46bb-ae3b-7fbdf0a642c5.gif',
    'https://nekos.best/api/v2/dance/4b43019f-b9e4-4478-97d9-5db62dd05578.gif',
    'https://nekos.best/api/v2/laugh/a518cefd-6c3b-4473-a241-76db169ee5a7.gif',
    'https://nekos.best/api/v2/smug/b3c973a2-5ef4-4407-b131-2cd1acde204d.gif',
    'https://nekos.best/api/v2/thumbsup/9ae4b7fc-54ad-4a71-9d01-e6f228f34d74.gif',
    'https://nekos.best/api/v2/shocked/bf8e219c-f258-4ee5-985f-3f95cc246f1b.gif'
  ];
}

// Expose the anime catalogue and playback API for debugging.
window.BAnimeEngine = {
  searchAnime,
  getAnimeInfo,
  getAnimeEpisodes,
  getServers,
  resolveStream,
  getDownloadLinks,
  clearEngineCache
};
