/**
 * yayaya — Reactive State, Settings, Watch History, Watchlist & AniList Sync
 */

const KEYS = {
  settings: 'yayaya_settings',
  history: 'yayaya_watch_history',
  watchlist: 'yayaya_watchlist',
  user: 'yayaya_user',
  token: 'yayaya_anilist_token'
};

export const WATCH_STATUSES = [
  { value: 'watching', label: 'Watching' },
  { value: 'planning', label: 'Plan to Watch' },
  { value: 'completed', label: 'Completed' },
  { value: 'paused', label: 'On Hold' },
  { value: 'dropped', label: 'Dropped' },
  { value: 'rewatching', label: 'Rewatching' }
];

const DEFAULT_SETTINGS = {
  theme: 'system', // 'dark' | 'light' | 'system'
  density: 0,      // 0 | -1 | -2
  title_lang: 'english', // 'english' | 'romaji' | 'native'
  source_type: 'sub',    // 'sub' | 'dub'
  default_server: 'bee', // 'bee' | 'cloud' | 'adp' | 'mega' | 'zoro' | 'animegg'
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

// ───────── One-time seamless migration from legacy keys ─────────
(function migrateLegacyData() {
  try {
    if (!localStorage.getItem(KEYS.history)) {
      const oldHist = localStorage.getItem('yayaya_watch_history')
        || localStorage.getItem('animetsu_watch_history')
        || localStorage.getItem('user-watch_history');
      if (oldHist) localStorage.setItem(KEYS.history, oldHist);
    }
    if (!localStorage.getItem(KEYS.watchlist)) {
      const oldWl = localStorage.getItem('animetsu_user_watchlist')
        || localStorage.getItem('animetsu_local_watchlist');
      if (oldWl) localStorage.setItem(KEYS.watchlist, oldWl);
    }
    if (!localStorage.getItem(KEYS.user)) {
      const oldUser = localStorage.getItem('animetsu_user');
      if (oldUser) localStorage.setItem(KEYS.user, oldUser);
    }
    if (!localStorage.getItem(KEYS.token)) {
      const oldTok = localStorage.getItem('animetsu_anilist_token');
      if (oldTok) localStorage.setItem(KEYS.token, oldTok);
    }
  } catch {}
})();

// ───────── Settings & Theme ─────────
let currentSettings = (() => {
  const saved = readJson(KEYS.settings, null);
  return { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
})();

export function getEffectiveTheme(pref = currentSettings.theme) {
  if (pref === 'light' || pref === 'dark') return pref;
  try {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyAppearance() {
  const effective = getEffectiveTheme(currentSettings.theme);
  document.documentElement.dataset.theme = effective;
  document.documentElement.style.setProperty('--density', String(Number(currentSettings.density) || 0));
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', effective === 'dark' ? '#141218' : '#FEF7FF');
  }
}

export function getSettings() {
  return { ...currentSettings };
}

export function updateSettings(patch) {
  currentSettings = { ...currentSettings, ...patch };
  writeJson(KEYS.settings, currentSettings);
  applyAppearance();
  emit('settings', currentSettings);
  return currentSettings;
}

export function resetSettings() {
  currentSettings = { ...DEFAULT_SETTINGS };
  writeJson(KEYS.settings, currentSettings);
  applyAppearance();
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

// Listen for OS theme changes when in 'system' mode
try {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (currentSettings.theme === 'system') {
      applyAppearance();
      emit('settings', currentSettings);
    }
  });
} catch {}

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
  localStorage.removeItem('animetsu_watch_history');
  emit('history', []);
}

// ───────── Watchlist / Library & AniList Sync ─────────
export function getUser() {
  return readJson(KEYS.user, null);
}

export function getAniListToken() {
  return localStorage.getItem(KEYS.token) || getUser()?.anilist_token || null;
}

export function getAniListOAuthUrl() {
  const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  const clientId = isLocal ? '50774' : '51540';
  return `https://anilist.co/api/v2/oauth/authorize?client_id=${clientId}&response_type=token`;
}

const mapAlStatus = (s) => {
  const u = String(s || '').toUpperCase();
  if (u === 'CURRENT') return 'watching';
  if (u === 'COMPLETED') return 'completed';
  if (u === 'PAUSED') return 'paused';
  if (u === 'DROPPED') return 'dropped';
  if (u === 'REPEATING') return 'rewatching';
  return 'planning';
};

const toAlStatus = (s) => {
  const l = String(s || '').toLowerCase();
  if (l === 'watching') return 'CURRENT';
  if (l === 'completed') return 'COMPLETED';
  if (l === 'paused') return 'PAUSED';
  if (l === 'dropped') return 'DROPPED';
  if (l === 'rewatching') return 'REPEATING';
  return 'PLANNING';
};

export function getWatchlist() {
  const list = readJson(KEYS.watchlist, []);
  return Array.isArray(list) ? list.filter((x) => x && (x.anime_id || x.id)) : [];
}

export function getWatchlistEntry(animeId) {
  if (!animeId) return null;
  const target = String(animeId);
  return getWatchlist().find((x) => String(x.anime_id || x.id) === target || String(x.anime_info?.idMal) === target) || null;
}

export function inWatchlist(animeId) {
  return Boolean(getWatchlistEntry(animeId));
}

export async function upsertWatchlist(anime, patch = {}) {
  const animeId = String(anime?.id || anime?.anime_id || patch.anime_id || '').trim();
  if (!animeId) return null;

  const list = getWatchlist();
  const idx = list.findIndex((x) => String(x.anime_id || x.id) === animeId);
  const existing = idx !== -1 ? list[idx] : null;
  const nowIso = new Date().toISOString();

  const coverUrl = anime?.poster
    || anime?.cover_image?.extraLarge
    || anime?.cover_image?.large
    || anime?.img
    || existing?.anime_info?.cover_image?.large
    || '';

  const animeInfo = {
    ...(existing?.anime_info || {}),
    id: animeId,
    anilist_id: anime?.anilist_id || existing?.anime_info?.anilist_id || Number(animeId),
    idMal: anime?.mal_id || existing?.anime_info?.idMal || Number(animeId),
    title: typeof anime?.title === 'object'
      ? anime.title
      : (existing?.anime_info?.title || { english: String(anime?.title || 'Anime'), romaji: String(anime?.title || 'Anime') }),
    cover_image: { large: coverUrl, medium: coverUrl, small: coverUrl },
    poster: coverUrl,
    banner: anime?.banner || anime?.banner_image || existing?.anime_info?.banner || coverUrl,
    format: anime?.format || existing?.anime_info?.format || 'TV',
    episodes: anime?.total_eps || anime?.episodes || existing?.anime_info?.episodes || 0,
    status: anime?.status || existing?.anime_info?.status || 'FINISHED',
    average_score: anime?.average_score || existing?.anime_info?.average_score || 0,
    year: anime?.year || existing?.anime_info?.year || ''
  };

  const updated = {
    ...(existing || {}),
    anime_id: animeId,
    anime_info: animeInfo,
    watch_status: patch.watch_status || existing?.watch_status || 'planning',
    score: patch.score !== undefined ? Number(patch.score) : Number(existing?.score || 0),
    progress: patch.progress !== undefined ? Number(patch.progress) : Number(existing?.progress || 0),
    repeat: patch.repeat !== undefined ? Number(patch.repeat) : Number(existing?.repeat || 0),
    notes: patch.notes !== undefined ? String(patch.notes) : String(existing?.notes || ''),
    created_at: existing?.created_at || nowIso,
    updated_at: nowIso
  };

  if (idx !== -1) list[idx] = updated;
  else list.unshift(updated);

  writeJson(KEYS.watchlist, list);
  emit('watchlist', list);

  // Optional background sync to AniList if authenticated
  const token = getAniListToken();
  const mediaId = Number(animeInfo.anilist_id || animeId);
  if (token && mediaId) {
    try {
      const mutation = `
        mutation ($mediaId: Int, $status: MediaListStatus, $score: Float, $progress: Int, $notes: String) {
          SaveMediaListEntry(mediaId: $mediaId, status: $status, score: $score, progress: $progress, notes: $notes) {
            id mediaId status progress score
          }
        }
      `;
      const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Authorization': 'Bearer ' + token
        },
        body: JSON.stringify({
          query: mutation,
          variables: {
            mediaId,
            status: toAlStatus(updated.watch_status),
            score: updated.score,
            progress: updated.progress,
            notes: updated.notes
          }
        })
      });
      const json = await res.json().catch(() => null);
      if (json?.data?.SaveMediaListEntry?.id) {
        updated.id = json.data.SaveMediaListEntry.id;
        writeJson(KEYS.watchlist, list);
      }
    } catch (e) {
      console.warn('[AniList Sync] SaveMediaListEntry warning:', e);
    }
  }

  return updated;
}

export async function removeFromWatchlist(animeId) {
  const target = String(animeId);
  const current = getWatchlist();
  const entry = current.find((x) => String(x.anime_id || x.id) === target);
  const next = current.filter((x) => String(x.anime_id || x.id) !== target);
  writeJson(KEYS.watchlist, next);
  emit('watchlist', next);

  const token = getAniListToken();
  if (token && entry?.id) {
    try {
      await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Authorization': 'Bearer ' + token
        },
        body: JSON.stringify({
          query: `mutation ($id: Int) { DeleteMediaListEntry(id: $id) { deleted } }`,
          variables: { id: Number(entry.id) }
        })
      });
    } catch {}
  }
}

export function clearWatchlist() {
  localStorage.removeItem(KEYS.watchlist);
  emit('watchlist', []);
}

async function fetchAniListCollection({ userId, userName, token }) {
  const query = `
    query ($userId: Int, $userName: String) {
      MediaListCollection(userId: $userId, userName: $userName, type: ANIME) {
        lists {
          entries {
            id mediaId status score(format: POINT_10) progress repeat notes updatedAt createdAt
            media {
              id idMal format status episodes duration bannerImage averageScore seasonYear
              title { romaji english native userPreferred }
              coverImage { extraLarge large medium }
            }
          }
        }
      }
    }
  `;
  const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;

  const variables = {};
  if (userId) variables.userId = Number(userId);
  else if (userName) variables.userName = String(userName).trim();
  else throw new Error('Missing AniList user');

  const res = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers,
    body: JSON.stringify({ query, variables })
  });
  if (!res.ok) throw new Error(`AniList HTTP ${res.status}`);
  const json = await res.json();
  if (json?.errors?.length) throw new Error(json.errors[0].message || 'AniList query failed');

  const lists = json?.data?.MediaListCollection?.lists || [];
  const entries = [];
  const seen = new Set();

  for (const l of lists) {
    for (const e of (l.entries || [])) {
      const m = e.media || {};
      // Prefer MAL id as primary anime_id when available so Kitsu detail lookup matches immediately
      const primaryId = String(m.idMal || e.mediaId || m.id);
      if (seen.has(primaryId)) continue;
      seen.add(primaryId);
      const cover = m.coverImage?.extraLarge || m.coverImage?.large || m.coverImage?.medium || '';
      entries.push({
        id: e.id,
        anime_id: primaryId,
        anime_info: {
          id: primaryId,
          anilist_id: m.id,
          idMal: m.idMal,
          title: {
            romaji: m.title?.romaji || m.title?.userPreferred || 'Anime',
            english: m.title?.english || m.title?.romaji || m.title?.userPreferred || 'Anime',
            native: m.title?.native || ''
          },
          cover_image: { large: cover, medium: cover, small: cover },
          poster: cover,
          banner: m.bannerImage || cover,
          format: m.format || 'TV',
          episodes: m.episodes || 0,
          status: m.status || 'FINISHED',
          average_score: m.averageScore || 0,
          year: m.seasonYear || ''
        },
        watch_status: mapAlStatus(e.status),
        score: e.score || 0,
        progress: e.progress || 0,
        repeat: e.repeat || 0,
        notes: e.notes || '',
        updated_at: e.updatedAt ? new Date(e.updatedAt * 1000).toISOString() : new Date().toISOString(),
        created_at: e.createdAt ? new Date(e.createdAt * 1000).toISOString() : new Date().toISOString()
      });
    }
  }
  return entries;
}

export async function importAniListByUsername(username) {
  const clean = String(username || '').trim();
  if (!clean) throw new Error('Enter an AniList username');
  const imported = await fetchAniListCollection({ userName: clean });
  // Merge imported with local list (imported entries update or add)
  const existing = getWatchlist();
  const byId = new Map(existing.map((x) => [String(x.anime_id), x]));
  for (const item of imported) {
    byId.set(String(item.anime_id), item);
  }
  const merged = Array.from(byId.values());
  writeJson(KEYS.watchlist, merged);
  emit('watchlist', merged);
  return imported.length;
}

export async function loginWithAniListToken(rawToken) {
  const token = String(rawToken || '').trim();
  if (!token) throw new Error('Missing AniList access token');
  const res = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + token,
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: JSON.stringify({
      query: 'query { Viewer { id name avatar { large medium } bannerImage } }'
    })
  });
  if (!res.ok) throw new Error('Invalid AniList token');
  const json = await res.json();
  const viewer = json?.data?.Viewer;
  if (!viewer?.id) throw new Error('Could not verify AniList account');

  const userObj = {
    id: 'al_' + viewer.id,
    anilist_id: viewer.id,
    username: viewer.name,
    display_name: viewer.name,
    avatar: viewer.avatar?.large || viewer.avatar?.medium || '',
    banner: viewer.bannerImage || '',
    anilist_token: token
  };
  writeJson(KEYS.user, userObj);
  localStorage.setItem(KEYS.token, token);
  emit('auth', userObj);

  try {
    const entries = await fetchAniListCollection({ userId: viewer.id, token });
    if (entries.length) {
      writeJson(KEYS.watchlist, entries);
      emit('watchlist', entries);
    }
  } catch (e) {
    console.warn('[AniList] Initial watchlist sync warning:', e);
  }
  return userObj;
}

export async function syncAniListWatchlist() {
  const user = getUser();
  const token = getAniListToken();
  if (!user?.anilist_id && !user?.username) throw new Error('Connect AniList first');
  const entries = await fetchAniListCollection({
    userId: user.anilist_id,
    userName: user.username,
    token
  });
  writeJson(KEYS.watchlist, entries);
  emit('watchlist', entries);
  return entries.length;
}

export function logoutAniList() {
  localStorage.removeItem(KEYS.user);
  localStorage.removeItem(KEYS.token);
  emit('auth', null);
}

// Auto-handle #access_token=... callback on page load
export async function checkAniListHashCallback() {
  try {
    const hash = location.hash ? location.hash.slice(1) : '';
    if (!hash || !hash.includes('access_token=')) return null;
    const params = new URLSearchParams(hash);
    const token = params.get('access_token');
    if (!token) return null;
    history.replaceState(null, '', location.pathname + location.search);
    return await loginWithAniListToken(token);
  } catch (e) {
    console.warn('[AniList Callback]', e);
    return null;
  }
}
