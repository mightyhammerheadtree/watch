/**
 * b-anime — Reactive State, Settings & Watch History
 */

const KEYS = {
  settings: 'zoobra_settings',
  history: 'zoobra_watch_history',
  list: 'zoobra_mylist',
  movieHistory: 'zoobra_movie_history',
  onboarded: 'zoobra_onboarded'
};

// `value` is the highest rating level a visitor allows. Adult (18+) titles
// are excluded from the catalogue entirely, so the list stops at TV-MA/R.
export const MATURITY_LEVELS = [
  { value: 'all', label: 'All Ratings', short: 'All' },
  { value: '17', label: 'TV-MA / R', short: 'TV-MA' },
  { value: '13', label: 'TV-14 / PG-13', short: 'TV-14' },
  { value: '7', label: 'TV-Y7 / PG', short: 'TV-Y7' }
];

const DEFAULT_SETTINGS = {
  mode: 'anime',         // 'anime' | 'cinema'
  layout: 'auto',        // 'auto' | 'desktop' | 'mobile'
  title_lang: 'english', // 'english' | 'romaji' | 'native'
  source_type: 'sub',    // 'sub' | 'dub'
  default_server: 'bee', // 'bee' | 'cloud' | 'adp' | 'mega' | 'zoro' | 'animegg'
  maturity_rating: '17', // 'all' | '18' | '17' | '13' — max allowed maturity level
  wisp_enabled: true,    // Wisp WebSocket fallback tunnel on/off
  autoplay: true,
  autoplay_next: true,
  autoskip_intro: false,
  autoskip_outro: false,
  ambient_mode: false,
  pause_history: false,
  hide_spoilers: true
};

const listeners = new Map(); // topic -> Set<fn>

export function subscribe(topic, fn) {
  if (!listeners.has(topic)) listeners.set(topic, new Set());
  listeners.get(topic).add(fn);
  return () => listeners.get(topic)?.delete(fn);
}

function emit(topic, payload) {
  const set = listeners.get(topic);
  if (set) {
    for (const fn of set) {
      try { fn(payload); } catch (e) { console.error('[state]', e); }
    }
  }
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (e) {
    console.warn('[state] storage write failed:', key, e);
  }
}

// ───────── One-time migration from legacy yayaya / animetsu keys ─────────
(function migrateLegacyData() {
  try {
    if (!localStorage.getItem(KEYS.history)) {
      const oldHist = localStorage.getItem('b-anime_watch_history')
        || localStorage.getItem('yayaya_watch_history')
        || localStorage.getItem('animetsu_watch_history')
        || localStorage.getItem('user-watch_history');
      if (oldHist) localStorage.setItem(KEYS.history, oldHist);
    }
    if (!localStorage.getItem(KEYS.settings)) {
      const oldSettings = localStorage.getItem('b-anime_settings')
        || localStorage.getItem('yayaya_settings')
        || localStorage.getItem('animetsu_settings');
      if (oldSettings) localStorage.setItem(KEYS.settings, oldSettings);
    }
  } catch {}
})();

// ───────── Settings ─────────
let currentSettings = (() => {
  const saved = readJson(KEYS.settings, null);
  const merged = { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
  // Drop legacy theme/density keys if present in migrated settings
  delete merged.theme;
  delete merged.density;
  if (!MATURITY_LEVELS.some((l) => l.value === merged.maturity_rating)) {
    merged.maturity_rating = DEFAULT_SETTINGS.maturity_rating;
  }
  // Calm-by-default migration: earlier builds switched the blurred ambient
  // glow on for everyone. Turn it off once; people can re-enable it.
  try {
    if (!localStorage.getItem('zoobra_calm_v1')) {
      merged.ambient_mode = false;
      localStorage.setItem('zoobra_calm_v1', '1');
      localStorage.setItem(KEYS.settings, JSON.stringify(merged));
    }
  } catch {}
  return merged;
})();

export function getSettings() {
  return { ...currentSettings };
}

export function updateSettings(patch) {
  currentSettings = { ...currentSettings, ...patch };
  writeJson(KEYS.settings, currentSettings);
  emit('settings', currentSettings);
  return currentSettings;
}

export function resetSettings() {
  currentSettings = { ...DEFAULT_SETTINGS };
  writeJson(KEYS.settings, currentSettings);
  emit('settings', currentSettings);
  return currentSettings;
}

// ───────── Mode (anime ↔ cinema) & Layout (desktop / mobile) ─────────
export const MODES = [
  { value: 'anime', label: 'Anime', tagline: 'Series, films & simulcasts' },
  { value: 'cinema', label: 'Movies', tagline: 'Movies & TV shows' }
];

export function getMode() {
  return currentSettings.mode === 'cinema' ? 'cinema' : 'anime';
}

export function setMode(mode) {
  const next = mode === 'cinema' ? 'cinema' : 'anime';
  updateSettings({ mode: next });
  return next;
}

export function applyMode(mode = getMode()) {
  try {
    document.documentElement.dataset.mode = mode;
    document.body?.setAttribute('data-mode', mode);
  } catch {}
}

const MOBILE_QUERY = '(max-width: 860px)';

export function resolveLayout() {
  const pref = currentSettings.layout;
  if (pref === 'desktop' || pref === 'mobile') return pref;
  try {
    return window.matchMedia(MOBILE_QUERY).matches ? 'mobile' : 'desktop';
  } catch {
    return 'desktop';
  }
}

export function applyLayout() {
  const resolved = resolveLayout();
  try {
    document.documentElement.dataset.layout = resolved;
    document.documentElement.dataset.layoutPref = currentSettings.layout;
  } catch {}
  return resolved;
}

export function setLayout(pref) {
  const next = ['auto', 'desktop', 'mobile'].includes(pref) ? pref : 'auto';
  updateSettings({ layout: next });
  applyLayout();
  return next;
}

export function needsOnboarding() {
  try {
    return localStorage.getItem(KEYS.onboarded) !== '1';
  } catch {
    return false;
  }
}

export function completeOnboarding(layout) {
  if (layout === 'mobile' || layout === 'desktop') setLayout(layout);
  try { localStorage.setItem(KEYS.onboarded, '1'); } catch {}
  emit('onboarded', getSettings());
}

export function replayOnboarding() {
  try { localStorage.removeItem(KEYS.onboarded); } catch {}
}

// ───────── My List (shared across anime + cinema) ─────────
export function getMyList() {
  const list = readJson(KEYS.list, []);
  return Array.isArray(list) ? list.filter((x) => x && x.id) : [];
}

export function isInMyList(kind, id) {
  return getMyList().some((x) => String(x.id) === String(id) && (x.kind || 'anime') === kind);
}

export function toggleMyList(entry) {
  const kind = entry?.kind || 'anime';
  const id = String(entry?.id || '');
  if (!id) return false;
  const list = getMyList();
  const idx = list.findIndex((x) => String(x.id) === id && (x.kind || 'anime') === kind);
  let added;
  if (idx >= 0) {
    list.splice(idx, 1);
    added = false;
  } else {
    list.unshift({
      kind,
      id,
      title: entry.title || '',
      poster: entry.poster || '',
      banner: entry.banner || '',
      year: entry.year || '',
      format: entry.format || '',
      score: entry.score || entry.average_score || 0,
      added: Date.now()
    });
    added = true;
  }
  writeJson(KEYS.list, list.slice(0, 240));
  emit('mylist', list);
  return added;
}

// ───────── Recently opened cinema titles ─────────
export function getMovieHistory() {
  const list = readJson(KEYS.movieHistory, []);
  return Array.isArray(list) ? list : [];
}

export function pushMovieHistory(entry) {
  if (!entry?.id) return;
  const list = getMovieHistory().filter((x) => String(x.id) !== String(entry.id) || x.kind !== entry.kind);
  list.unshift({ ...entry, viewed: Date.now() });
  writeJson(KEYS.movieHistory, list.slice(0, 40));
  emit('movie-history', list);
}

export function clearMovieHistory() {
  writeJson(KEYS.movieHistory, []);
  emit('movie-history', []);
}

export function getTitle(anime, langOverride) {
  if (!anime) return 'Untitled';
  const t = anime.title;
  if (typeof t === 'string') return t || 'Untitled';
  const lang = langOverride || currentSettings.title_lang || 'english';
  const en = t?.english || t?.romaji || t?.user_preferred || t?.userPreferred || t?.native || anime.name || 'Untitled';
  const ro = t?.romaji || t?.english || t?.user_preferred || t?.userPreferred || t?.native || anime.name || 'Untitled';
  const na = t?.native || t?.romaji || t?.english || anime.name || 'Untitled';
  if (lang === 'romaji') return ro;
  if (lang === 'native') return na;
  return en;
}

export function getAltTitle(anime) {
  if (!anime || typeof anime.title !== 'object') return '';
  const primary = getTitle(anime);
  const candidates = [anime.title.romaji, anime.title.english, anime.title.native].filter(Boolean);
  return candidates.find((c) => c.toLowerCase() !== primary.toLowerCase()) || '';
}

// ───────── Maturity Ratings ─────────
// Levels: 0 = TV-Y/G · 7 = TV-Y7/PG · 13 = TV-14/PG-13 · 17 = TV-MA/R · 18 = TV-MA/NC-17
// `rating_level`/`rating_tv` come from Jikan (accurate TV/MPAA ratings);
// Kitsu ageRating/ageRatingGuide is the fallback when Jikan data is absent.
export function getMaturityLevel(anime) {
  if (anime && typeof anime.rating_level === 'number') return anime.rating_level;
  const guide = String(anime?.age_rating_guide || '');
  const rating = String(anime?.age_rating || '').toUpperCase();
  // Kitsu's numeric guide ("13+"/"17+") is the most specific signal
  const numeric = guide.match(/(\d+)\s*\+/);
  if (numeric) {
    const n = Number(numeric[1]);
    if (n >= 18) return 18;
    if (n >= 17) return 17;
    if (n >= 13) return 13;
    if (n >= 7) return 7;
    return 0;
  }
  // Full MAL guide strings next ("R - 17+ (violence & profanity)" …)
  if (/^rx/i.test(guide)) return 18;
  if (/^r\b|^r\s*-|\br\+/.test(guide) || /17/.test(guide)) return 17;
  if (/^pg-13/i.test(guide) || /13/.test(guide)) return 13;
  if (/^pg\b|^pg\s*-\s*children/i.test(guide) || /7/.test(guide)) return 7;
  // Kitsu ageRating codes: G = all ages, PG = parental guidance, R = 17+, R18 = adult
  if (rating === 'R18' || rating === 'RX' || rating === 'X') return 18;
  if (rating === 'R') return 17;
  if (rating === 'PG') return 7;
  return 0;
}

const TV_LABELS = { 7: 'TV-Y7', 13: 'TV-14', 17: 'TV-MA', 18: 'TV-MA' };
const MOVIE_LABELS = { 7: 'PG', 13: 'PG-13', 17: 'R', 18: 'NC-17' };

export function maturityLabel(anime) {
  const level = getMaturityLevel(anime);
  if (level <= 0) return '';
  if (anime?.rating_tv) return anime.rating_tv;
  const isMovie = String(anime?.format || '').toUpperCase() === 'MOVIE';
  return (isMovie ? MOVIE_LABELS : TV_LABELS)[level] || '';
}

export function isAllowedByMaturity(anime) {
  const max = currentSettings.maturity_rating;
  if (max === 'all') return true;
  return getMaturityLevel(anime) <= Number(max);
}

export function filterByMaturity(list) {
  if (!Array.isArray(list)) return [];
  if (currentSettings.maturity_rating === 'all') return list;
  return list.filter((a) => isAllowedByMaturity(a));
}

// ───────── Watch History ─────────
export function getHistory() {
  const list = readJson(KEYS.history, []);
  if (!Array.isArray(list)) return [];
  return list.filter((x) => x && (x.anime_id || x.id));
}

export function getHistoryEntry(animeId) {
  if (!animeId) return null;
  const target = String(animeId);
  return getHistory().find((x) => String(x.anime_id || x.id) === target) || null;
}

export function getEpisodeProgress(animeId, epNum) {
  const entry = getHistoryEntry(animeId);
  if (!entry) return { progress: 0, duration: 1440, watched: false };
  const epData = entry.eps?.[String(epNum)];
  if (epData) {
    return {
      progress: Number(epData.progress) || 0,
      duration: Number(epData.duration) || 1440,
      watched: Boolean(epData.watched)
    };
  }
  if (Number(entry.ep_num) === Number(epNum)) {
    const prog = Number(entry.progress) || 0;
    const dur = Number(entry.duration) || 1440;
    return { progress: prog, duration: dur, watched: dur > 0 && (prog / dur) >= 0.85 };
  }
  return { progress: 0, duration: 1440, watched: false };
}

export function saveWatchProgress(animeOrId, epNum, timeSec, durationSec = 1440, isComplete = false) {
  if (currentSettings.pause_history) return;
  const animeObj = typeof animeOrId === 'object' && animeOrId !== null ? animeOrId : null;
  const animeId = String(animeObj ? (animeObj.id || animeObj.anime_id || animeObj.mal_id) : animeOrId || '').trim();
  if (!animeId) return;

  const safeEp = Math.max(1, Number(epNum) || 1);
  const time = Math.max(0, Math.round(Number(timeSec) || 0));
  const dur = Math.max(60, Math.round(Number(durationSec) || 1440));
  const isWatched = Boolean(isComplete || (dur > 0 && time / dur >= 0.85));

  const list = getHistory();
  const idx = list.findIndex((x) => String(x.anime_id || x.id) === animeId);
  const existing = idx !== -1 ? list.splice(idx, 1)[0] : null;

  const titleStr = animeObj ? getTitle(animeObj, 'english') : (existing?.title || 'Anime');
  const titleObj = animeObj?.title || existing?.title_obj || { english: titleStr, romaji: titleStr };
  const img = animeObj?.poster
    || animeObj?.cover_image?.extraLarge
    || animeObj?.cover_image?.large
    || animeObj?.img
    || existing?.img
    || '';
  const banner = animeObj?.banner || animeObj?.banner_image || existing?.banner || img;

  const eps = { ...(existing?.eps || {}) };
  const prevEp = eps[String(safeEp)];
  eps[String(safeEp)] = {
    progress: time,
    duration: dur,
    watched: Boolean(prevEp?.watched || isWatched)
  };

  const entry = {
    ...(existing || {}),
    id: animeId,
    anime_id: animeId,
    ep_num: safeEp,
    name: `Episode ${safeEp}`,
    title: titleStr,
    title_obj: titleObj,
    img,
    poster: img,
    banner,
    format: animeObj?.format || existing?.format || 'TV',
    total_eps: animeObj?.total_eps || existing?.total_eps || 0,
    progress: time,
    duration: dur,
    eps,
    updated_at: new Date().toISOString(),
    created_at: existing?.created_at || new Date().toISOString()
  };

  list.unshift(entry);
  const capped = list.slice(0, 60);
  writeJson(KEYS.history, capped);
  try { localStorage.setItem('user-watch_history', JSON.stringify(capped)); } catch {}
  emit('history', capped);
}

export function removeHistoryItem(animeId) {
  const target = String(animeId);
  const filtered = getHistory().filter((x) => String(x.anime_id || x.id) !== target);
  writeJson(KEYS.history, filtered);
  try { localStorage.setItem('user-watch_history', JSON.stringify(filtered)); } catch {}
  emit('history', filtered);
}

export function clearHistory() {
  localStorage.removeItem(KEYS.history);
  localStorage.removeItem('user-watch_history');
  localStorage.removeItem('yayaya_watch_history');
  localStorage.removeItem('animetsu_watch_history');
  emit('history', []);
}
