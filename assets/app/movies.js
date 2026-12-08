/**
 * zoobra — Cinema engine (movies & TV shows via TMDB)
 *
 * The anime side of zoobra keeps its Kitsu/Jikan pipeline; this module feeds
 * the "cinema" mode with TMDB metadata, artwork, trailers, streaming-provider
 * availability and season/episode data.
 *
 * Fetch order: TMDB direct with two browser-safe public keys, so one bad key
 * or a transient failure never blocks the first paint. Every call degrades to
 * a cached payload when the network is unavailable.
 */
import { resilientFetch } from './engine.js';

const DIRECT_BASE = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';
const KEYS = ['3b0fa3c43dea59ff255ee83f04849655', '8871b4dba1715cd776c063a458ae8795'];
const CACHE_PREFIX = 'zoobra_tmdb_';
const mem = new Map();

function readCache(key) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCache(key, value, ttlMs) {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), ttl: ttlMs, value }));
  } catch {}
}

function cached(key) {
  const entry = readCache(key);
  if (!entry) return null;
  if (Date.now() - entry.at > (entry.ttl || 0)) return null;
  return entry.value;
}

function stale(key) {
  const entry = readCache(key);
  return entry ? entry.value : null;
}

/** GET a TMDB path with key failover and a small cache. */
export async function tmdb(path, params = {}, { ttl = 10 * 60 * 1000, force = false } = {}) {
  const qs = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])
  );
  const cacheKey = `${path}?${qs.toString()}`;
  if (!force) {
    if (mem.has(cacheKey)) return mem.get(cacheKey);
    const hit = cached(cacheKey);
    if (hit) {
      mem.set(cacheKey, hit);
      return hit;
    }
  }

  const attempts = [];
  for (const key of KEYS) {
    attempts.push(`${DIRECT_BASE}${path}?${qs}&api_key=${key}`);
  }

  let lastErr = null;
  for (const url of attempts) {
    try {
      const res = await resilientFetch(url, { headers: { accept: 'application/json' } }, 7000);
      if (!res.ok) {
        lastErr = new Error(`TMDB ${res.status}`);
        continue;
      }
      const json = await res.json();
      mem.set(cacheKey, json);
      writeCache(cacheKey, json, ttl);
      return json;
    } catch (err) {
      lastErr = err;
    }
  }

  const fallback = stale(cacheKey);
  if (fallback) return fallback;
  throw lastErr || new Error('TMDB unavailable');
}

// ───────── Mapping ─────────
const img = (path, size = 'w500') => (path ? `${IMG}/${size}${path}` : '');

const MOVIE_CERT_TV = {
  G: 'G', PG: 'PG', 'PG-13': 'PG-13', R: 'R', 'NC-17': 'NC-17', NR: 'NR', 'Not Rated': 'NR'
};

function certFromMovieReleaseDates(json) {
  const regions = json?.release_dates?.results || [];
  const us = regions.find((r) => r.iso_3166_1 === 'US') || regions[0];
  const cert = (us?.release_dates || []).map((r) => r.certification).find(Boolean);
  return cert ? (MOVIE_CERT_TV[cert] || cert) : '';
}

function certFromTvRatings(json) {
  const ratings = json?.content_ratings?.results || [];
  const us = ratings.find((r) => r.iso_3166_1 === 'US') || ratings[0];
  return us?.rating || '';
}

function levelForRating(label, adult) {
  if (adult) return 18;
  if (/^(R|NC-17|TV-MA)$/i.test(label)) return 17;
  if (/^(PG-13|TV-14)$/i.test(label)) return 13;
  if (/^(PG|TV-PG|TV-Y7)$/i.test(label)) return 7;
  return 0;
}

function yearOf(date) {
  return date ? Number(String(date).slice(0, 4)) || '' : '';
}

const GENRE_NAMES = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime',
  99: 'Documentary', 18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History',
  27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi',
  10770: 'TV Movie', 53: 'Thriller', 10752: 'War', 37: 'Western',
  10759: 'Action & Adventure', 10762: 'Kids', 10763: 'News', 10764: 'Reality',
  10765: 'Sci-Fi & Fantasy', 10766: 'Soap', 10767: 'Talk', 10768: 'War & Politics'
};

function genreNames(list = []) {
  return list.slice(0, 3).map((g) => (typeof g === 'string' ? g : g?.name || GENRE_NAMES[g?.id] || '')).filter(Boolean);
}

/**
 * Normalise a TMDB movie/tv object into the card shape the whole app renders
 * (same fields the anime cards use, so one card component serves both modes).
 */
export function mapTmdbItem(raw, kindHint) {
  if (!raw) return null;
  const kind = kindHint || raw.media_type || (raw.first_air_date || raw.name ? 'tv' : 'movie');
  if (kind !== 'movie' && kind !== 'tv') return null;
  const id = String(raw.id || '');
  if (!id) return null;
  const title = raw.title || raw.name || raw.original_title || raw.original_name || 'Untitled';
  const date = raw.release_date || raw.first_air_date || '';
  const rating = kind === 'movie'
    ? certFromMovieReleaseDates(raw)
    : certFromTvRatings(raw);
  const adult = Boolean(raw.adult);
  const score = Math.round(Number(raw.vote_average || 0) * 10);

  return {
    kind,
    id,
    tmdb_id: id,
    media_type: kind,
    title: { english: title, romaji: raw.original_title || raw.original_name || title, native: '' },
    poster: img(raw.poster_path, 'w500'),
    poster_large: img(raw.poster_path, 'w780'),
    img: img(raw.poster_path, 'w500'),
    banner: img(raw.backdrop_path, 'w1280'),
    banner_image: img(raw.backdrop_path, 'w1280'),
    year: yearOf(date),
    start_date: date,
    format: kind === 'movie' ? 'MOVIE' : 'TV',
    status: kind === 'movie'
      ? (date && date > new Date().toISOString().slice(0, 10) ? 'NOT_YET_RELEASED' : 'FINISHED')
      : (raw.status === 'Returning Series' || raw.status === 'In Production' ? 'RELEASING' : 'FINISHED'),
    average_score: score,
    total_eps: Number(raw.number_of_episodes || raw.episode_count || 0) || 0,
    runtime: Number(raw.runtime || raw.episode_run_time?.[0] || 0) || 0,
    description: raw.overview || '',
    genres: (raw.genres && genreNames(raw.genres)) || [],
    genre_ids: raw.genre_ids || [],
    rating_tv: rating && rating !== 'NR' ? rating : '',
    rating_level: levelForRating(rating, adult),
    rating_exact: Boolean(rating),
    is_adult: adult,
    popularity: raw.popularity || 0,
    seasons: raw.number_of_seasons || 0
  };
}

function mapList(json) {
  return (json?.results || []).map((item) => mapTmdbItem(item, item.media_type)).filter(Boolean);
}

// ───────── Age ratings for list results ─────────
// TMDB list endpoints omit certifications, so the small set of hero titles
// gets one cached lookup each. Detail pages already request them inline.
export async function attachCertifications(items = []) {
  await Promise.allSettled(items.map(async (item) => {
    if (!item?.id || item.rating_tv) return;
    try {
      const path = item.kind === 'tv'
        ? `/tv/${encodeURIComponent(item.id)}/content_ratings`
        : `/movie/${encodeURIComponent(item.id)}/release_dates`;
      const json = await tmdb(path, {}, { ttl: 30 * 864e5 });
      const cert = item.kind === 'tv' ? certFromTvRatings(json) : certFromMovieReleaseDates(json);
      if (cert && cert !== 'NR') item.rating_tv = cert;
    } catch {}
  }));
  return items;
}

// ───────── Home ─────────
const HOME_ROWS = [
  { key: 'trending', title: 'Trending This Week', path: '/trending/all/week', mixed: true },
  { key: 'movies_popular', title: 'Popular Movies', path: '/movie/popular', kind: 'movie' },
  { key: 'tv_popular', title: 'Popular Series', path: '/tv/popular', kind: 'tv' },
  { key: 'movies_top', title: 'Top Rated Movies', path: '/movie/top_rated', kind: 'movie' },
  { key: 'tv_top', title: 'Top Rated Series', path: '/tv/top_rated', kind: 'tv' },
  { key: 'movies_now', title: 'In Theatres Now', path: '/movie/now_playing', kind: 'movie' },
  { key: 'tv_airing', title: 'Airing This Week', path: '/tv/on_the_air', kind: 'tv' },
  { key: 'movies_upcoming', title: 'Coming Soon', path: '/movie/upcoming', kind: 'movie' }
];

export async function getCinemaHome() {
  const settled = await Promise.allSettled(
    HOME_ROWS.map((row) => tmdb(row.path, { page: 1 }, { ttl: 10 * 60 * 1000 }))
  );

  const rows = [];
  const byKey = {};
  settled.forEach((res, i) => {
    if (res.status !== 'fulfilled') return;
    const def = HOME_ROWS[i];
    const items = mapList(res.value);
    if (!items.length) return;
    const row = { ...def, items };
    rows.push(row);
    byKey[def.key] = items;
  });

  if (!rows.length) throw new Error('Cinema catalogue unavailable');

  // Netlify-style hero: backdrops + overviews from the most popular titles.
  const heroPool = [...(byKey.trending || []), ...(byKey.movies_popular || []), ...(byKey.tv_popular || [])]
    .filter((x) => x.banner);
  const seen = new Set();
  const hero = heroPool.filter((x) => {
    if (seen.has(x.id)) return false;
    seen.add(x.id);
    return true;
  }).slice(0, 6);

  await attachCertifications(hero);

  return { rows, hero };
}

// ───────── Genres ─────────
let genreCache = null;

export async function getCinemaGenres() {
  if (genreCache) return genreCache;
  try {
    const [mv, tv] = await Promise.all([
      tmdb('/genre/movie/list', {}, { ttl: 7 * 864e5 }),
      tmdb('/genre/tv/list', {}, { ttl: 7 * 864e5 })
    ]);
    const norm = (list) => (list || []).map((g) => ({
      id: String(g.id),
      name: g.name,
      value: String(g.id),
      label: g.name,
      text: g.name
    }));
    const movies = norm(mv.genres);
    const series = norm(tv.genres);
    genreCache = { movies, series };
    return genreCache;
  } catch {
    return { movies: [], series: [] };
  }
}

// ───────── Search & browse ─────────
export async function searchCinema(query, page = 1) {
  const q = String(query || '').trim();
  if (!q) return { results: [], total: 0 };
  const json = await tmdb('/search/multi', { query: q, page, include_adult: 'false' }, { ttl: 5 * 60 * 1000 });
  const results = (json.results || [])
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .map((r) => mapTmdbItem(r, r.media_type));
  return { results, total: json.total_results || results.length, page };
}

const SORTS = {
  popular: 'popularity.desc',
  rating: 'vote_average.desc',
  newest: 'primary_release_date.desc',
  oldest: 'primary_release_date.asc',
  revenue: 'revenue.desc'
};

export async function browseCinema({ kind = 'movie', genre = '', year = '', sort = 'popular', page = 1 } = {}) {
  const type = kind === 'tv' ? 'tv' : 'movie';
  const tvSorts = { popular: 'popularity.desc', rating: 'vote_average.desc', newest: 'first_air_date.desc', oldest: 'first_air_date.asc', revenue: 'popularity.desc' };
  const params = {
    page,
    sort_by: type === 'tv' ? (tvSorts[sort] || tvSorts.popular) : (SORTS[sort] || SORTS.popular),
    include_adult: 'false',
    'vote_count.gte': sort === 'rating' ? 300 : 40
  };
  if (genre) params.with_genres = genre;
  if (year) {
    if (type === 'movie') params.primary_release_year = year;
    else params.first_air_date_year = year;
  }
  const json = await tmdb(`/discover/${type}`, params, { ttl: 5 * 60 * 1000 });
  return {
    results: mapList(json),
    total: json.total_results || 0,
    page: json.page || page,
    totalPages: Math.min(500, json.total_pages || 1)
  };
}

// ───────── Detail ─────────
function pickTrailer(videos) {
  const list = videos?.results || [];
  const yt = list.filter((v) => v.site === 'YouTube' && v.key);
  const trailer = yt.find((v) => /trailer/i.test(v.type)) || yt.find((v) => /teaser/i.test(v.type));
  return trailer ? { key: trailer.key, name: trailer.name || 'Trailer' } : null;
}

function mapProviders(json) {
  const regions = json?.['watch/providers']?.results || {};
  const region = regions.US || regions.GB || Object.values(regions)[0];
  if (!region) return { link: '', flatrate: [], rent: [], buy: [] };
  const uniq = (arr = []) => {
    const seen = new Set();
    return arr.filter((p) => {
      if (!p || seen.has(p.provider_id)) return false;
      seen.add(p.provider_id);
      return true;
    });
  };
  return {
    link: region.link || '',
    flatrate: uniq(region.flatrate),
    rent: uniq(region.rent),
    buy: uniq(region.buy)
  };
}

function crewHighlights(credits) {
  const crew = credits?.crew || [];
  const byJob = (job) => crew.filter((c) => c.job === job).map((c) => c.name).slice(0, 2).join(', ');
  return {
    director: byJob('Director'),
    writer: byJob('Screenplay') || byJob('Writer'),
    creator: (credits?.crew || []).filter((c) => /creator/i.test(c.job || '')).map((c) => c.name).slice(0, 2).join(', ')
  };
}

export async function getCinemaInfo(id, kind = 'movie') {
  const type = kind === 'tv' ? 'tv' : 'movie';
  const append = type === 'movie'
    ? 'credits,videos,similar,recommendations,watch/providers,release_dates,keywords'
    : 'credits,videos,similar,recommendations,watch/providers,content_ratings,keywords';
  const json = await tmdb(
    `/${type}/${encodeURIComponent(id)}`,
    { append_to_response: append, include_image_language: 'en,null' },
    { ttl: 6 * 3600 * 1000 }
  );

  const base = mapTmdbItem(json, type);
  if (!base) throw new Error('Title not found');

  const similar = (json.similar?.results || [])
    .map((r) => mapTmdbItem(r, type))
    .filter((x) => x && x.id !== base.id)
    .slice(0, 18);
  const recs = (json.recommendations?.results || [])
    .map((r) => mapTmdbItem(r, type))
    .filter((x) => x && x.id !== base.id && !similar.some((s) => s.id === x.id))
    .slice(0, 18);

  const cast = (json.credits?.cast || []).slice(0, 14).map((c) => ({
    id: String(c.id),
    name: c.name,
    character: c.character || '',
    photo: img(c.profile_path, 'w185')
  }));

  const seasons = (json.seasons || [])
    .filter((s) => s.season_number > 0)
    .map((s) => ({
      number: s.season_number,
      name: s.name,
      episodes: s.episode_count || 0,
      year: yearOf(s.air_date),
      poster: img(s.poster_path, 'w342'),
      overview: s.overview || ''
    }));

  const crew = crewHighlights(json.credits);
  const providers = mapProviders(json);
  const trailer = pickTrailer(json.videos);

  return {
    ...base,
    tagline: json.tagline || '',
    description: json.overview || base.description,
    genres: genreNames(json.genres),
    runtime: Number(json.runtime || base.runtime || 0) || 0,
    episode_runtime: Number(json.episode_run_time?.[0] || 0) || 0,
    seasons_count: json.number_of_seasons || 0,
    seasons_list: seasons,
    status_text: json.status || '',
    release_date: json.release_date || json.first_air_date || '',
    vote_count: json.vote_count || 0,
    homepage: json.homepage || '',
    original_language: json.original_language || '',
    cast,
    crew,
    providers,
    trailer,
    similar,
    recommendations: recs,
    imdb: json.imdb_id ? `https://www.imdb.com/title/${json.imdb_id}/` : '',
    tmdb_url: `https://www.themoviedb.org/${type}/${id}`,
    network: (json.networks || [])[0]?.name || '',
    original_title: json.original_title || json.original_name || '',
    first_air_date: json.first_air_date || '',
    last_air_date: json.last_air_date || '',
    episode_count: Number(json.number_of_episodes || base.total_eps || 0) || 0,
    production_companies: (json.production_companies || []).map((x) => x.name).filter(Boolean).slice(0, 6),
    production_countries: (json.production_countries || []).map((x) => x.name || x.iso_3166_1).filter(Boolean),
    spoken_languages: (json.spoken_languages || []).map((x) => x.english_name || x.name).filter(Boolean),
    budget: Number(json.budget || 0) || 0,
    revenue: Number(json.revenue || 0) || 0,
    keywords: ((json.keywords?.keywords || json.keywords?.results || [])).map((x) => x.name).filter(Boolean).slice(0, 12)
  };
}

export async function getCinemaSeason(id, seasonNumber) {
  const json = await tmdb(`/tv/${encodeURIComponent(id)}/season/${encodeURIComponent(seasonNumber)}`, {}, { ttl: 6 * 3600 * 1000 });
  return (json.episodes || []).map((ep) => ({
    number: ep.episode_number,
    name: ep.name || `Episode ${ep.episode_number}`,
    overview: ep.overview || '',
    runtime: ep.runtime || 0,
    air_date: ep.air_date || '',
    still: img(ep.still_path, 'w300')
  }));
}

// ───────── Recently opened cinema title ─────────
export function historyEntryFromInfo(info) {
  return {
    kind: info.kind,
    id: String(info.id),
    title: info.title?.english || info.title?.romaji || '',
    poster: info.poster || '',
    banner: info.banner || '',
    year: info.year || '',
    format: info.format || '',
    score: info.average_score || 0
  };
}

export const CINEMA_KINDS = [
  { value: 'movie', label: 'Movies' },
  { value: 'tv', label: 'TV Shows' }
];
