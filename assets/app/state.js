/**
 * b-anime — Reactive State, Settings & Watch History
 */

const KEYS = {
  settings: 'b-anime_settings',
  history: 'b-anime_watch_history'
};

export const MATURITY_LEVELS = [
  { value: 'all', label: 'All Ratings' },
  { value: '18', label: '18+' },
  { value: '17', label: '17+' },
  { value: '13', label: '13+' }
];

const DEFAULT_SETTINGS = {
  title_lang: 'english', // 'english' | 'romaji' | 'native'
  source_type: 'sub',    // 'sub' | 'dub'
  default_server: 'bee', // 'bee' | 'cloud' | 'adp' | 'mega' | 'zoro' | 'animegg'
  maturity_rating: '17', // 'all' | '18' | '17' | '13' — max allowed maturity level
  wisp_enabled: true,    // Wisp WebSocket fallback tunnel on/off
  autoplay: true,
  autoplay_next: true,
  autoskip_intro: false,
  autoskip_outro: false,
  ambient_mode: true,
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
      const oldHist = localStorage.getItem('yayaya_watch_history')
        || localStorage.getItem('animetsu_watch_history')
        || localStorage.getItem('user-watch_history');
      if (oldHist) localStorage.setItem(KEYS.history, oldHist);
    }
    if (!localStorage.getItem(KEYS.settings)) {
      const oldSettings = localStorage.getItem('yayaya_settings')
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
// Kitsu ageRating: G | PG | R | R18 · ageRatingGuide: e.g. "13+", "17+", "18+"
export function getMaturityLevel(anime) {
  const guide = String(anime?.age_rating_guide || '');
  const rating = String(anime?.age_rating || '').toUpperCase();
  if (/18/.test(guide) || rating === 'R18' || rating === 'RX') return 18;
  if (/17/.test(guide) || rating === 'R') return 17;
  if (/13/.test(guide) || rating === 'PG') return 13;
  return 0;
}

export function maturityLabel(anime) {
  const level = getMaturityLevel(anime);
  return level > 0 ? `${level}+` : '';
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
