/**
 * b-anime playback preferences and local watch history
 */

const KEYS = {
  settings: 'b-anime_settings',
  history: 'b-anime_watch_history',
};

const SERVER_IDS = ['reanime', 'strmcx', 'anipmbeta', 'anipm', 'aniyan', 'animegg', 'piratexplay', 'shiro', 'anikoto', 'tryembed', 'mkissa', 'mega', 'zoro'];
const LEGACY_SERVERS = { bee: 'reanime', kissa: 'mkissa' };
function normalizeServerId(id) {
  const value = String(id || '').trim().toLowerCase();
  return LEGACY_SERVERS[value] || value;
}

const DEFAULT_SETTINGS = {
  source_type: 'sub',    // 'sub' | 'dub'
  default_server: 'reanime', // see STREAM_SERVERS
  autoplay: true,
  autoplay_next: true,
  autoskip_intro: false,
  autoskip_outro: false,
  ambient_mode: false,
  pause_history: false,
  hide_spoilers: true,
  backend: 'auto',
  pulsarHost: '216.250.119.217',
  pulsarPort: 4393,
  wispUrl: 'wss://truffled.lol/wisp/'
};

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
      const oldHist = localStorage.getItem('zoobra_watch_history')
        || localStorage.getItem('yayaya_watch_history')
        || localStorage.getItem('animetsu_watch_history')
        || localStorage.getItem('user-watch_history');
      if (oldHist) localStorage.setItem(KEYS.history, oldHist);
    }
    if (!localStorage.getItem(KEYS.settings)) {
      const oldSettings = localStorage.getItem('zoobra_settings')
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
  delete merged.mode;
  delete merged.layout;
  delete merged.title_lang;
  merged.default_server = normalizeServerId(merged.default_server);
  if (!SERVER_IDS.includes(merged.default_server)) merged.default_server = DEFAULT_SETTINGS.default_server;
  if (!['auto', 'direct', 'pulsar', 'wisp'].includes(merged.backend)) merged.backend = 'auto';
  merged.pulsarHost = String(merged.pulsarHost || DEFAULT_SETTINGS.pulsarHost);
  merged.pulsarPort = Number(merged.pulsarPort) || DEFAULT_SETTINGS.pulsarPort;
  merged.wispUrl = String(merged.wispUrl || DEFAULT_SETTINGS.wispUrl);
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
  return currentSettings;
}

export function getTitle(anime, langOverride) {
  if (!anime) return 'Untitled';
  const title = anime.title;
  if (typeof title === 'string') return title || 'Untitled';
  const lang = langOverride || currentSettings.title_lang || 'english';
  const en = title?.english || title?.romaji || title?.user_preferred || title?.userPreferred || title?.native || anime.name || 'Untitled';
  const romaji = title?.romaji || title?.english || title?.user_preferred || title?.userPreferred || title?.native || anime.name || 'Untitled';
  const native = title?.native || title?.romaji || title?.english || anime.name || 'Untitled';
  if (lang === 'romaji') return romaji;
  if (lang === 'native') return native;
  return en;
}

// ───────── Maturity Ratings ─────────
// Levels: 0 = TV-Y/G · 7 = TV-Y7/PG · 13 = TV-14/PG-13 · 17 = TV-MA/R · 18 = TV-MA/NC-17
// `rating_level`/`rating_tv` are display-only labels derived from the source
// catalogue metadata; nothing is hidden or gated by them.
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
  if (anime?.rating_tv) return anime.rating_tv;
  const level = getMaturityLevel(anime);
  if (!level && !anime?.age_rating_guide && !anime?.age_rating) return '';
  const isMovie = String(anime?.format || '').toUpperCase() === 'MOVIE';
  return (isMovie ? MOVIE_LABELS : TV_LABELS)[level] || '';
}

/** Normalize list-shaped catalogue responses. */
export function asList(list) {
  return Array.isArray(list) ? list : [];
}

// ───────── Watch History ─────────
export function getHistory() {
  const list = readJson(KEYS.history, []);
  if (!Array.isArray(list)) return [];
  return list.filter((x) => x && (x.anime_id || x.id));
}

/** Import compact, tab-separated B-ANIME-HISTORY v1 records. Each row is:
 * anime id, episode number, minute offset, and provider id. Existing titles
 * and artwork are retained when rows merge with local history.
 */
export function importHistoryText(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  if (lines[0]?.trim() !== 'B-ANIME-HISTORY\t1') throw new Error('Unsupported history file format');
  const merged = getHistory();
  let imported = 0;
  for (const line of lines.slice(2)) {
    const [idRaw, episodeRaw, minuteRaw, serverRaw] = line.split('\t');
    const id = String(idRaw || '').trim();
    const episode = Math.floor(Number(episodeRaw));
    const minute = Math.floor(Number(minuteRaw));
    const server = normalizeServerId(serverRaw || DEFAULT_SETTINGS.default_server);
    if (!/^\d+$/.test(id) || episode < 1 || minute < 0 || !SERVER_IDS.includes(server)) continue;
    const at = merged.findIndex((entry) => String(entry.anime_id || entry.id) === id);
    const old = at >= 0 ? merged.splice(at, 1)[0] : {};
    const progress = minute * 60;
    const key = String(episode);
    const eps = { ...(old.eps || {}), [key]: { ...(old.eps?.[key] || {}), progress, minute, duration: old.eps?.[key]?.duration || old.duration || 1440, server, watched: false } };
    merged.unshift({ ...old, id, anime_id: id, ep_num: episode, minute, progress, server, duration: old.duration || 1440, eps, updated_at: new Date().toISOString() });
    imported += 1;
  }
  const capped = merged.slice(0, 500);
  writeJson(KEYS.history, capped);
  try { localStorage.setItem('user-watch_history', JSON.stringify(capped)); } catch {}
  return { imported };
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
      watched: Boolean(epData.watched),
      server: normalizeServerId(epData.server || entry.server || DEFAULT_SETTINGS.default_server)
    };
  }
  if (Number(entry.ep_num) === Number(epNum)) {
    const prog = Number(entry.progress) || 0;
    const dur = Number(entry.duration) || 1440;
    return { progress: prog, duration: dur, watched: dur > 0 && (prog / dur) >= 0.85, server: normalizeServerId(entry.server || DEFAULT_SETTINGS.default_server) };
  }
  return { progress: 0, duration: 1440, watched: false, server: normalizeServerId(entry.server || DEFAULT_SETTINGS.default_server) };
}

export function saveWatchProgress(animeOrId, epNum, timeSec, durationSec = 1440, isComplete = false, server = DEFAULT_SETTINGS.default_server) {
  if (currentSettings.pause_history) return;
  const animeObj = typeof animeOrId === 'object' && animeOrId !== null ? animeOrId : null;
  const animeId = String(animeObj ? (animeObj.id || animeObj.anime_id || animeObj.mal_id) : animeOrId || '').trim();
  if (!animeId) return;

  const safeEp = Math.max(1, Number(epNum) || 1);
  const rawTime = Math.max(0, Math.floor(Number(timeSec) || 0));
  const minute = Math.floor(rawTime / 60);
  const time = minute * 60;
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
  const normalizedServer = normalizeServerId(server);
  const safeServer = SERVER_IDS.includes(normalizedServer) ? normalizedServer : normalizeServerId(existing?.server || DEFAULT_SETTINGS.default_server);
  // Player callbacks can fire every few seconds; persist only on minute, episode,
  // or server changes. This keeps localStorage writes predictable.
  if (existing && Number(existing.ep_num) === safeEp && Number(existing.minute ?? Math.floor((Number(existing.progress) || 0) / 60)) === minute && existing.server === safeServer && !isComplete) return;
  eps[String(safeEp)] = {
    progress: time,
    minute,
    server: safeServer,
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
    minute,
    server: safeServer,
    duration: dur,
    eps,
    updated_at: new Date().toISOString(),
    created_at: existing?.created_at || new Date().toISOString()
  };

  list.unshift(entry);
  const capped = list.slice(0, 60);
  writeJson(KEYS.history, capped);
  try { localStorage.setItem('user-watch_history', JSON.stringify(capped)); } catch {}
}
