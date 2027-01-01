/** b-anime anime search, details, and playback pages built with m3svelte.js. */
import {
  Card, M3, childrenMountSnippet, createAnimeCardElement, createEmptyState,
  createScope, escapeHtml, formatDuration, mountM3Tabs, mountWithClass,
  openM3Dialog, rawSnippet, timeAgo, toast
} from './ui.js';
import {
  BROWSE_GENRES, STREAM_SERVERS, deleteThread, getAnimeEpisodes, getAnimeInfo,
  getDownloadLinks, getEpisodeThreads, getEpisodeViews, getReaction, getServers,
  postThread, resolveStream, searchAnime, searchGifs, toggleReaction
} from './engine.js';
import {
  asList, getEpisodeProgress, getHistoryEntry, getSettings, getTitle,
  maturityLabel, updateSettings
} from './state.js';
import { href, navigate } from './router.js';
import { mountPlayer, renderCommentBodyHtml } from './player.js';
import { setTitle } from './theme.js';

const { ConnectedButtons } = M3;

function setDocTitle(sub) {
  setTitle(sub);
}

// One consistent tab bar (m3svelte VariableTabs) used by every section.
function mountTabBar(navEl, items, activeValue, onChange, scope) {
  return mountM3Tabs(navEl, scope, items, activeValue, onChange);
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. HOME VIEW
// ═══════════════════════════════════════════════════════════════════════════
export async function renderBrowsePage(container, scope, route) {
  const state = { query: route.query.get('q') || '', genres: (route.query.get('genres') || '').split(',').filter(Boolean), page: 1 };
  setDocTitle(state.query ? `Search “${state.query}”` : 'Search Anime');
  container.innerHTML = `
    <div class="b-page b-search-page">
      <div class="b-search-intro"><p class="b-eyebrow">Anime catalogue</p><h1>${state.query ? `Results for “${escapeHtml(state.query)}”` : 'Find an anime'}</h1><p class="b-muted" id="search-status">${state.query ? 'Searching…' : 'Search by title, or choose a genre to explore.'}</p></div>
      <div class="b-search-genres" id="search-genres" aria-label="Anime genres"></div>
      <div class="z-grid b-search-results" id="search-results" aria-live="polite"></div>
      <div class="b-search-more" id="search-more" hidden><button type="button" class="b-search-more-button">Load more</button></div>
    </div>`;
  const grid = container.querySelector('#search-results');
  const status = container.querySelector('#search-status');
  const more = container.querySelector('#search-more');
  const genresHost = container.querySelector('#search-genres');
  let seq = 0;
  let genreScope = null;
  let resultScope = null;
  let busy = false;
  let inFlight = 0;

  const syncAddress = () => {
    const params = new URLSearchParams();
    if (state.query) params.set('q', state.query);
    if (state.genres.length) params.set('genres', state.genres.join(','));
    const next = `/browse${params.toString() ? `?${params}` : ''}`;
    history.replaceState(null, '', href(next));
  };
  const renderGenres = () => {
    genreScope?.destroy();
    genreScope = createScope();
    genresHost.innerHTML = '';
    BROWSE_GENRES.forEach((genre) => {
      const slot = document.createElement('span');
      genresHost.appendChild(slot);
      genreScope.chip(slot, { label: genre, variant: 'input', selected: state.genres.includes(genre), onclick: () => {
        state.genres = state.genres.includes(genre) ? state.genres.filter((item) => item !== genre) : [...state.genres, genre];
        state.page = 1; syncAddress(); renderGenres(); loadResults(false);
      }});
    });
  };
  const loadResults = async (append = false) => {
    const request = ++seq;
    inFlight += 1;
    busy = true;
    if (!append) {
      state.page = 1;
      resultScope?.destroy();
      resultScope = createScope();
      grid.innerHTML = '';
    }
    status.textContent = state.query || state.genres.length ? 'Searching the anime catalogue…' : 'Type a title in the search bar, or select a genre.';
    more.hidden = true;
    if (!state.query && !state.genres.length) { inFlight = Math.max(0, inFlight - 1); busy = inFlight > 0; return; }
    try {
      const result = await searchAnime({ query: state.query, genres: state.genres, page: state.page, perPage: 20 });
      if (scope.destroyed || request !== seq) return;
      const items = asList(result.results);
      items.forEach((item) => grid.appendChild(createAnimeCardElement(item, resultScope)));
      status.textContent = result.total ? `${Number(result.total).toLocaleString()} anime found` : (items.length ? `${items.length} anime found` : 'No matching anime. Try another title or genre.');
      more.hidden = !result.has_next_page;
    } catch {
      if (request === seq) status.textContent = 'Could not reach the anime catalogue. Try again in a moment.';
    } finally {
      inFlight = Math.max(0, inFlight - 1);
      if (request === seq) busy = inFlight > 0;
    }
  };
  renderGenres();
  container.querySelector('.b-search-more-button').addEventListener('click', () => { if (!busy) { state.page += 1; loadResults(true); } });
  loadResults(false);
  scope.onCleanup(() => { seq += 1; genreScope?.destroy(); resultScope?.destroy(); });
}

export async function renderAnimePage(container, scope, route) {
  const animeId = route.params.id;
  container.innerHTML = `
    <div class="b-page b-anime-page">
      <div class="b-center-loader" id="anime-loader"></div>
    </div>
  `;
  scope.loader(container.querySelector('#anime-loader'), 52, true);

  const [info, episodes] = await Promise.all([
    getAnimeInfo(animeId),
    getAnimeEpisodes(animeId)
  ]);
  if (scope.destroyed) return;

  if (!info) {
    container.innerHTML = '<div class="b-page" id="det-error"></div>';
    createEmptyState(container.querySelector('#det-error'), {
      title: "Couldn't load anime details",
      body: 'This anime could not be found or the metadata service timed out.',
      actionLabel: 'Back to search',
      actionHref: href('/')
    }, scope);
    return;
  }

  const title = getTitle(info);
  setDocTitle(title);

  const hist = getHistoryEntry(info.id);
  const resumeEp = hist?.ep_num || 1;
  const ratingLabel = maturityLabel(info);
  const statusMap = {
    RELEASING: 'Airing Now',
    NOT_YET_RELEASED: 'Upcoming',
    FINISHED: 'Completed'
  };
  const seasonCount = Math.max(1, asList(info.seasons).length);
  const isMovie = String(info.format || '').toUpperCase() === 'MOVIE';

  container.innerHTML = `
    <div class="b-page b-anime-page">
      <section class="b-detail-hero">
        <div class="b-detail-backdrop" style="background-image:url('${escapeHtml(info.banner || info.poster || '')}')"></div>
        <div class="b-detail-scrim"></div>
        <div class="b-detail-inner">
          <div class="b-detail-poster-wrap">
            ${info.poster
              ? `<img class="b-detail-poster" src="${escapeHtml(info.poster)}" alt="${escapeHtml(title)}" />`
              : `<span class="b-detail-poster z-detail-poster-empty"></span>`}
          </div>
          <div class="b-detail-info">
            <div class="b-detail-meta">
              <span class="b-pill">${escapeHtml(info.year || 'Year unknown')}</span>
              <span class="b-pill">${escapeHtml(statusMap[info.status] || 'Status unknown')}</span>
              ${isMovie ? `<span class="b-pill">${Number(info.duration) ? `${Number(info.duration)} min` : 'Movie'}</span>` : `<span class="b-pill">${seasonCount} season${seasonCount === 1 ? '' : 's'}</span>`}
              <span class="b-pill b-pill-rating">${escapeHtml(ratingLabel || 'Not rated')}</span>
            </div>

            ${info.clear_logo
              ? `<img class="b-detail-logo" src="${escapeHtml(info.clear_logo)}" alt="${escapeHtml(title)}" />`
              : `<h1 class="b-detail-title">${escapeHtml(title)}</h1>`
            }
            <p class="b-detail-lede">${escapeHtml(info.description || 'No synopsis available.')}</p>
            <div class="b-detail-genres" id="det-genres" aria-label="Genres"></div>

            <div class="b-detail-actions">
              <span id="det-watch-btn"></span>
              <span id="det-share-btn"></span>
            </div>
          </div>
        </div>
      </section>

      <nav class="z-tabs" id="det-tabs" aria-label="Anime sections"></nav>

      <section class="b-tab-panel" data-panel="episodes">
        <div class="b-panel-toolbar">
          <div>
            <h2 class="b-panel-title">Episodes</h2>
          </div>
          <div class="b-ep-toolbar">
            <div id="det-ep-search" style="min-width:13rem"></div>
            <div id="det-ep-view-mode"></div>
          </div>
        </div>
        <div class="b-chip-row" id="det-ep-ranges"></div>
        <div id="det-ep-container" class="b-ep-grid"></div>
      </section>

      <section class="b-tab-panel" data-panel="related" hidden>
        ${info.relations?.length
          ? `<div class="z-grid" id="det-relations-grid"></div>`
          : `<p class="b-muted">No related anime listed.</p>`}
      </section>

      <section class="b-tab-panel" data-panel="more" hidden>
        ${info.recommendations?.length
          ? `<div class="z-grid" id="det-recs-grid"></div>`
          : `<p class="b-muted">No recommendations yet.</p>`}
      </section>
    </div>
  `;

  // Primary Watch / Resume button
  scope.button(container.querySelector('#det-watch-btn'), {
    label: hist ? `Resume Episode ${resumeEp}` : 'Watch Episode 1',
    variant: 'filled',
    size: 'm',
    href: href(`/watch/${info.id}/${resumeEp}`)
  });

  scope.button(container.querySelector('#det-share-btn'), {
    label: 'Copy link',
    variant: 'text',
    size: 'm',
    title: 'Copy link',
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        toast('Link copied to clipboard!');
      } catch {
        toast(location.href);
      }
    }
  });

  // Genre chips
  const genreWrap = container.querySelector('#det-genres');
  (info.genres || []).forEach((g) => {
    const s = document.createElement('span');
    genreWrap.appendChild(s);
    scope.chip(s, {
      label: g,
      variant: 'assist',
      onclick: () => navigate(`/browse?genres=${encodeURIComponent(g)}`)
    });
  });

  // Relations + recommendations render once, into their own panels
  const relatedItems = asList(info.relations).slice(0, 18);
  const recommendedItems = asList(info.recommendations).slice(0, 18);
  if (relatedItems.length) {
    const relGrid = container.querySelector('#det-relations-grid');
    relatedItems.forEach((rel) => {
      relGrid.appendChild(createAnimeCardElement(rel, scope, {
        relationBadge: rel.relation_type || undefined
      }));
    });
  }
  if (recommendedItems.length) {
    const recGrid = container.querySelector('#det-recs-grid');
    recommendedItems.forEach((rec) => {
      recGrid.appendChild(createAnimeCardElement(rec, scope));
    });
  }

  // ── Section tabs (only show sections that actually have content) ──
  const tabDefs = [
    { value: 'episodes', name: 'Episodes' },
    ...(relatedItems.length ? [{ value: 'related', name: `Related (${relatedItems.length})` }] : []),
    ...(recommendedItems.length ? [{ value: 'more', name: 'More Like This' }] : [])
  ];
  const panels = [...container.querySelectorAll('[data-panel]')]
    .filter((p) => tabDefs.some((t) => t.value === p.dataset.panel));
  // Drop panels/tabs that have no data at all
  container.querySelectorAll('[data-panel]').forEach((p) => {
    if (!panels.includes(p)) p.remove();
  });
  mountTabBar(
    container.querySelector('#det-tabs'),
    tabDefs,
    'episodes',
    (val) => {
      panels.forEach((p) => { p.hidden = p.dataset.panel !== val; });
        },
    scope
  );

  // Episodes browser (with range chunks of 50 + search + grid/list toggle)
  const CHUNK = 50;
  let epRangeIdx = Math.floor((resumeEp - 1) / CHUNK);
  let epFilter = '';
  let epLayout = episodes.length > 36 ? 'compact' : 'grid'; // 'grid' | 'compact'
  let rangeScope = null;
  let modeScope = null;
  let epCardScope = null;

  const epContainer = container.querySelector('#det-ep-container');
  const epRangesWrap = container.querySelector('#det-ep-ranges');
  const epModeWrap = container.querySelector('#det-ep-view-mode');

  const renderModeButtons = () => {
    modeScope?.destroy();
    modeScope = createScope();
    epModeWrap.innerHTML = '';
    modeScope.mount(ConnectedButtons, epModeWrap, {
      children: childrenMountSnippet((el, sub) => {
        const s1 = document.createElement('span');
        const s2 = document.createElement('span');
        el.append(s1, s2);
        sub.button(s1, {
          label: 'Cards',
          variant: epLayout === 'grid' ? 'filled' : 'tonal',
          size: 'xs',
          title: 'Rich episode cards',
          onclick: () => { epLayout = 'grid'; renderModeButtons(); renderEpisodes(); }
        });
        sub.button(s2, {
          label: 'Compact',
          variant: epLayout === 'compact' ? 'filled' : 'tonal',
          size: 'xs',
          title: 'Compact number grid',
          onclick: () => { epLayout = 'compact'; renderModeButtons(); renderEpisodes(); }
        });
      })
    });
  };

  const renderRangeChips = () => {
    rangeScope?.destroy();
    rangeScope = createScope();
    epRangesWrap.innerHTML = '';
    if (episodes.length <= CHUNK || epFilter.trim()) return;
    const totalChunks = Math.ceil(episodes.length / CHUNK);
    for (let c = 0; c < totalChunks; c++) {
      const start = episodes[c * CHUNK]?.ep_num || c * CHUNK + 1;
      const end = episodes[Math.min((c + 1) * CHUNK - 1, episodes.length - 1)]?.ep_num || (c + 1) * CHUNK;
      const slot = document.createElement('span');
      epRangesWrap.appendChild(slot);
      rangeScope.chip(slot, {
        label: `${start}–${end}`,
        variant: 'input',
        selected: epRangeIdx === c,
        onclick: () => {
          epRangeIdx = c;
          renderRangeChips();
          renderEpisodes();
        }
      });
    }
  };

  const renderEpisodes = () => {
    const qStr = epFilter.trim().toLowerCase();
    let visible = episodes;
    if (qStr) {
      visible = episodes.filter(
        (ep) => String(ep.ep_num).includes(qStr) || String(ep.name || '').toLowerCase().includes(qStr)
      );
    } else if (episodes.length > CHUNK) {
      visible = episodes.slice(epRangeIdx * CHUNK, (epRangeIdx + 1) * CHUNK);
    }

    if (!visible.length) {
      epContainer.className = '';
      epContainer.innerHTML = `<p class="b-muted">No matching episodes.</p>`;
      return;
    }

    epCardScope?.destroy();
    epCardScope = createScope();
    epContainer.innerHTML = '';

    if (epLayout === 'compact') {
      epContainer.className = 'z-ep-num-grid';
      visible.forEach((ep) => {
        const prog = getEpisodeProgress(info.id, ep.ep_num);
        const isCurrent = ep.ep_num === resumeEp && hist;
        const slot = document.createElement('span');
        slot.className = 'z-ep-num-slot';
        epContainer.appendChild(slot);
        epCardScope.button(slot, {
          label: String(ep.ep_num),
          variant: isCurrent ? 'filled' : prog.watched ? 'tonal' : 'outlined',
          size: 's',
          title: ep.name || `Episode ${ep.ep_num}`,
          className: `z-ep-tile${isCurrent ? ' is-current' : ''}${prog.watched ? ' is-watched' : ''}`,
          onclick: () => navigate(href(`/watch/${info.id}/${ep.ep_num}`))
        });
      });
      return;
    }

    epContainer.className = 'z-grid z-ep-grid';
    visible.forEach((ep) => {
      const prog = getEpisodeProgress(info.id, ep.ep_num);
      const pct = prog.duration > 0 ? Math.min(100, Math.round((prog.progress / prog.duration) * 100)) : 0;
      const thumb = ep.img || info.banner || info.poster || '';
      const inner = `
        <div class="b-ep-card ${prog.watched ? 'is-watched' : ''}">
          <div class="b-ep-thumb">
            ${thumb ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy" />` : ''}
            <span class="z-pill z-pill--accent b-ep-num-badge">EP ${ep.ep_num}</span>
            ${prog.watched ? `<span class="b-ep-watched-tag"> Watched</span>` : ''}
            ${pct > 0 ? `<div class="b-card-progress"><div class="b-card-progress-fill" style="width:${pct}%"></div></div>` : ''}
          </div>
          <div class="b-ep-body">
            <h4>${escapeHtml(ep.name || `Episode ${ep.ep_num}`)}</h4>
            ${ep.desc ? `<p>${escapeHtml(ep.desc)}</p>` : ''}
          </div>
        </div>
      `;
      const card = document.createElement('article');
      card.className = 'z-ep-card';
      const host = document.createElement('span');
      host.className = 'z-ep-card-host';
      card.appendChild(host);
      try {
        mountWithClass(epCardScope, Card, host, {
          variant: 'filled',
          'aria-label': `${ep.name || `Episode ${ep.ep_num}`} — play`,
          children: rawSnippet(inner),
          onclick: () => navigate(href(`/watch/${info.id}/${ep.ep_num}`))
        }, 'z-ep-card-body');
      } catch {
        host.innerHTML = inner;
        host.addEventListener('click', () => navigate(href(`/watch/${info.id}/${ep.ep_num}`)));
      }
      epContainer.appendChild(card);
    });
  };

  scope.textField(container.querySelector('#det-ep-search'), {
    label: 'Find episode…',
    value: '',
    oninput: (val) => {
      epFilter = val;
      renderRangeChips();
      renderEpisodes();
    }
  });

  renderModeButtons();
  renderRangeChips();
  renderEpisodes();

  scope.onCleanup(() => {
    rangeScope?.destroy();
    modeScope?.destroy();
    epCardScope?.destroy();
  });

}

// ═══════════════════════════════════════════════════════════════════════════
// 5. WATCH ROOM VIEW (Native HLS/MP4 + Multi-Server + Episodes + Comments)
// ═══════════════════════════════════════════════════════════════════════════
export async function renderWatchPage(container, scope, route) {
  const animeId = route.params.id;
  const epNum = Math.max(1, Number(route.params.ep) || 1);
  const settings = getSettings();

  let activeAudio = route.query.get('audio') || settings.source_type || 'sub';
  const savedEpisode = getEpisodeProgress(animeId, epNum);
  let activeServer = route.query.get('server') || savedEpisode.server || settings.default_server || 'reanime';
  if (!getServers().some((srv) => srv.id === activeServer)) activeServer = 'reanime';
  const preferredServer = activeServer;
  const attemptedServers = new Set();
  const sourceErrors = [];
  let theaterMode = false;

  container.innerHTML = `
    <div class="b-page b-watch-page" id="watch-root">
      <div class="b-watch-layout">
        <div class="b-watch-primary">
          <div class="b-player-ambient-wrap ${settings.ambient_mode ? 'is-ambient' : ''}" id="b-anime-player-stage">
            <div class="b-ambient-glow" id="watch-ambient-glow"></div>
            <div class="b-player-box" id="watch-player-box">
              <div class="b-center-loader" id="watch-player-loader"></div>
            </div>
          </div>

          <section class="b-watch-deck">
            <div class="b-watch-deck-top">
              <div class="b-ep-nav-btns">
                <span id="watch-prev-btn"></span>
                <div class="b-now-playing-label">
                  <span class="b-eyebrow">Now Playing</span>
                  <strong id="watch-ep-title">Episode ${epNum}</strong>
                </div>
                <span id="watch-next-btn"></span>
              </div>
              <div class="b-player-settings">
                <span class="b-eyebrow">Player settings</span>
                <div class="b-watch-toggles" id="watch-quick-toggles"></div>
              </div>
            </div>

            <div class="b-server-bar">
              <div class="b-audio-switch" id="watch-audio-switch"></div>
              <div class="b-server-chips" id="watch-server-chips"></div>
            </div>
          </section>

          <nav class="z-tabs" id="watch-tabs" aria-label="Watch sections"></nav>

          <section class="b-tab-panel" data-wpanel="details">
            <div class="b-watch-meta-card" id="watch-meta-card">
              <div class="b-shimmer" style="height:5.5rem;border-radius:var(--m3-shape-large)"></div>
            </div>
          </section>

          <section class="b-tab-panel" data-wpanel="discussion" hidden>
            <div class="b-comments-section" id="watch-comments">
              <h2 class="b-panel-title" id="watch-comments-heading">Episode ${epNum} Discussion</h2>
              <div class="b-comment-composer" id="comment-composer"></div>
              <div class="b-comment-list" id="comment-list"></div>
            </div>
          </section>
        </div>

        <aside class="b-watch-sidebar">
          <div class="b-ep-panel">
            <div class="b-ep-panel-head">
              <h3>Episodes</h3>
            </div>
            <div id="watch-ep-search" class="b-ep-panel-search"></div>
            <div id="watch-ep-ranges" class="b-chip-row b-ep-panel-ranges"></div>
            <div id="watch-ep-list" class="b-ep-panel-list"></div>
          </div>
        </aside>
      </div>
    </div>
  `;

  scope.loader(container.querySelector('#watch-player-loader'), 48, true);

  // Fetch anime info & episodes in parallel while also kicking off stream resolution!
  const savedProg = getEpisodeProgress(animeId, epNum);
  const servers = getServers();

  let playerHandle = null;
  let controlsScope = null;
  let streamSeq = 0;
  let animeInfo = null;
  let episodesList = [];

  const goEpisode = (targetEp) => {
    if (targetEp < 1) return;
    navigate(`/watch/${animeId}/${targetEp}`);
  };

  const loadStream = async (tryAutoFallback = true) => {
    const seq = ++streamSeq;
    attemptedServers.add(activeServer);
    playerHandle?.destroy();
    playerHandle = null;

    const box = container.querySelector('#watch-player-box');
    box.innerHTML = `<div class="b-center-loader" id="watch-stream-spin"></div>`;
    const spinScope = createScope();
    spinScope.loader(box.querySelector('#watch-stream-spin'), 48, true);

    const curSettings = getSettings();
    const res = await resolveStream(animeId, epNum, activeAudio, activeServer, {
      startAt: savedProg.progress,
      autoplay: curSettings.autoplay,
      autoskip_intro: curSettings.autoskip_intro,
      autoskip_outro: curSettings.autoskip_outro
    });
    if (!res?.ok) sourceErrors.push(`${activeServer}: ${res?.error || 'source resolution failed'}`);
    spinScope.destroy();
    if (scope.destroyed || seq !== streamSeq) return;

    // A small set of alternate servers is tried when the selected source cannot resolve.
    if ((!res || !res.ok) && tryAutoFallback) {
      const fallbackOrder = ['animegg', 'strmcx', 'anipmbeta', 'piratexplay', 'mega', 'zoro'].filter((s) => s !== activeServer);
      for (const candidate of fallbackOrder) {
        attemptedServers.add(candidate);
        const fb = await resolveStream(animeId, epNum, activeAudio, candidate, {
          startAt: savedProg.progress,
          autoplay: curSettings.autoplay,
          autoskip_intro: curSettings.autoskip_intro,
          autoskip_outro: curSettings.autoskip_outro
        });
        if (scope.destroyed || seq !== streamSeq) return;
        if (!fb?.ok) sourceErrors.push(`${candidate}: ${fb?.error || 'source resolution failed'}`);
        if (fb && fb.ok) {
          activeServer = candidate;
          renderServerControls();
          toast(`Switched to ${servers.find((s) => s.id === candidate)?.name || candidate} server`);
          mountResolvedStream(fb);
          return;
        }
      }
    }

    mountResolvedStream(res);
  };

  const handleSourceFailure = (error) => {
    attemptedServers.add(activeServer);
    if (error?.message) sourceErrors.push(`${activeServer}: ${error.message}`);
    const next = servers.find((srv) => !attemptedServers.has(srv.id));
    if (next) {
      activeServer = next.id;
      renderServerControls();
      toast(`Trying ${next.name} server…`);
      loadStream(false);
      return;
    }

    playerHandle?.destroy();
    playerHandle = null;
    const box = container.querySelector('#watch-player-box');
    if (!box) return;
    box.innerHTML = `
      <div class="b-player-empty">
        <h3>All listed sources failed for this episode</h3>
        <p class="b-muted">Try another audio track or server, or retry source resolution.</p>
        ${sourceErrors.length ? `<details class="b-source-errors"><summary>Playback diagnostics</summary><ul>${sourceErrors.slice(-12).map((message) => `<li>${escapeHtml(message)}</li>`).join('')}</ul></details>` : ''}
        <button type="button" class="b-retry-sources" style="margin-top:0.75rem">Retry sources</button>
      </div>
    `;
    box.querySelector('.b-retry-sources')?.addEventListener('click', () => {
      attemptedServers.clear();
      sourceErrors.length = 0;
      activeServer = preferredServer;
      renderServerControls();
      loadStream(true);
    });
    toast('All listed sources failed. You can select a server or retry.');
  };

  const mountResolvedStream = (streamObj) => {
    const box = container.querySelector('#watch-player-box');
    const maxEp = episodesList.length || Number(animeInfo?.total_eps) || 9999;
    playerHandle = mountPlayer(box, {
      stream: streamObj,
      server: activeServer,
      anime: animeInfo || { id: animeId, title: { english: 'Anime' } },
      epNum,
      startAt: savedProg.progress,
      poster: animeInfo?.banner || animeInfo?.poster || '',
      onEnded: () => {
        if (epNum < maxEp) {
          toast(`Advancing to Episode ${epNum + 1}…`);
          goEpisode(epNum + 1);
        }
      },
      onPrev: () => { if (epNum > 1) goEpisode(epNum - 1); },
      onNext: () => { if (epNum < maxEp) goEpisode(epNum + 1); },
      onStreamError: handleSourceFailure
    });
  };

  const renderServerControls = () => {
    controlsScope?.destroy();
    controlsScope = createScope();

    const maxEp = episodesList.length || Number(animeInfo?.total_eps) || 9999;
    const prevSlot = container.querySelector('#watch-prev-btn');
    const nextSlot = container.querySelector('#watch-next-btn');
    const togglesWrap = container.querySelector('#watch-quick-toggles');
    const audioWrap = container.querySelector('#watch-audio-switch');
    const serverWrap = container.querySelector('#watch-server-chips');

    prevSlot.innerHTML = '';
    nextSlot.innerHTML = '';
    togglesWrap.innerHTML = '';
    audioWrap.innerHTML = '';
    serverWrap.innerHTML = '';

    controlsScope.button(prevSlot, {
      label: 'Previous',
      variant: 'tonal',
      size: 'xs',
      disabled: epNum <= 1,
      title: 'Previous episode',
      onclick: () => goEpisode(epNum - 1)
    });

    controlsScope.button(nextSlot, {
      label: 'Next',
      variant: 'tonal',
      size: 'xs',
      disabled: epNum >= maxEp,
      title: 'Next episode',
      onclick: () => goEpisode(epNum + 1)
    });

    const curS = getSettings();
    [
      {
        label: 'Auto-Next',
        selected: curS.autoplay_next,
        onclick: () => { updateSettings({ autoplay_next: !curS.autoplay_next }); renderServerControls(); }
      },
      {
        label: 'Autoplay',
        selected: curS.autoplay,
        onclick: () => { updateSettings({ autoplay: !curS.autoplay }); renderServerControls(); }
      },
      {
        label: 'Save History',
        selected: !curS.pause_history,
        onclick: () => { updateSettings({ pause_history: !curS.pause_history }); renderServerControls(); }
      },
      {
        label: 'Blur Spoilers',
        selected: curS.hide_spoilers,
        onclick: () => { updateSettings({ hide_spoilers: !curS.hide_spoilers }); renderServerControls(); }
      },
      {
        label: 'Auto-Skip',
        selected: curS.autoskip_intro,
        onclick: () => {
          const next = !curS.autoskip_intro;
          updateSettings({ autoskip_intro: next, autoskip_outro: next });
          renderServerControls();
        }
      },
      {
        label: 'Theater',
        selected: theaterMode,
        onclick: () => {
          theaterMode = !theaterMode;
          container.querySelector('#watch-root')?.classList.toggle('is-theater', theaterMode);
          renderServerControls();
        }
      },
      {
        label: 'Glow',
        selected: curS.ambient_mode,
        onclick: () => {
          const next = !curS.ambient_mode;
          updateSettings({ ambient_mode: next });
          container.querySelector('#b-anime-player-stage')?.classList.toggle('is-ambient', next);
          renderServerControls();
        }
      }
    ].forEach((t) => {
      const s = document.createElement('span');
      togglesWrap.appendChild(s);
      controlsScope.chip(s, {
        label: t.label,
        variant: 'input',
        selected: t.selected,
        onclick: t.onclick
      });
    });

    // SUB / DUB ConnectedButtons
    controlsScope.mount(ConnectedButtons, audioWrap, {
      children: childrenMountSnippet((el, sub) => {
        const sSub = document.createElement('span');
        const sDub = document.createElement('span');
        el.append(sSub, sDub);
        sub.button(sSub, {
          label: 'SUB',
          variant: activeAudio === 'sub' ? 'filled' : 'tonal',
          size: 'xs',
          onclick: () => {
            if (activeAudio === 'sub') return;
            activeAudio = 'sub';
            attemptedServers.clear();
            sourceErrors.length = 0;
            updateSettings({ source_type: 'sub' });
            renderServerControls();
            loadStream(true);
          }
        });
        sub.button(sDub, {
          label: 'DUB',
          variant: activeAudio === 'dub' ? 'filled' : 'tonal',
          size: 'xs',
          onclick: () => {
            if (activeAudio === 'dub') return;
            activeAudio = 'dub';
            attemptedServers.clear();
            sourceErrors.length = 0;
            updateSettings({ source_type: 'dub' });
            renderServerControls();
            loadStream(false);
          }
        });
      })
    });

    // Server chips
    servers.forEach((srv) => {
      const slot = document.createElement('span');
      serverWrap.appendChild(slot);
      controlsScope.chip(slot, {
        label: srv.name,
        variant: 'input',
        selected: activeServer === srv.id,
        title: srv.tip,
        onclick: () => {
          if (activeServer === srv.id) return;
          activeServer = srv.id;
          attemptedServers.clear();
          sourceErrors.length = 0;
          renderServerControls();
          loadStream(false);
        }
      });
    });
  };

  renderServerControls();

  // Start stream resolution & metadata fetch simultaneously for ultra-fast playback!
  const streamPromise = loadStream(true);
  const [info, eps] = await Promise.all([
    getAnimeInfo(animeId),
    getAnimeEpisodes(animeId)
  ]);
  await streamPromise.catch(() => {});
  if (scope.destroyed) return;

  animeInfo = info || { id: animeId, title: { english: 'Anime' }, format: 'TV' };
  episodesList = eps || [];
  renderServerControls();

  const animeTitle = getTitle(animeInfo);
  const activeEpObj = episodesList.find((e) => Number(e.ep_num) === epNum);
  setDocTitle(`Ep ${epNum} · ${animeTitle}`);

  const epTitleEl = container.querySelector('#watch-ep-title');
  if (epTitleEl) {
    epTitleEl.textContent = activeEpObj?.name && activeEpObj.name !== `Episode ${epNum}`
      ? `Episode ${epNum} — ${activeEpObj.name}`
      : `Episode ${epNum}`;
  }

  // Ambient glow image
  const glowEl = container.querySelector('#watch-ambient-glow');
  if (glowEl && (animeInfo.banner || animeInfo.poster)) {
    glowEl.style.backgroundImage = `url('${animeInfo.banner || animeInfo.poster}')`;
  }

  // Populate Episode Sidebar

  const SIDEBAR_CHUNK = 50;
  let sbRangeIdx = Math.floor((epNum - 1) / SIDEBAR_CHUNK);
  let sbSearch = '';
  let sbRangeScope = null;
  let sbListScope = null;

  const sbRangesWrap = container.querySelector('#watch-ep-ranges');
  const sbListWrap = container.querySelector('#watch-ep-list');

  const renderSidebarRanges = () => {
    sbRangeScope?.destroy();
    sbRangeScope = createScope();
    sbRangesWrap.innerHTML = '';
    if (episodesList.length <= SIDEBAR_CHUNK || sbSearch.trim()) return;
    const chunks = Math.ceil(episodesList.length / SIDEBAR_CHUNK);
    for (let i = 0; i < chunks; i++) {
      const a = episodesList[i * SIDEBAR_CHUNK]?.ep_num || i * SIDEBAR_CHUNK + 1;
      const b = episodesList[Math.min((i + 1) * SIDEBAR_CHUNK - 1, episodesList.length - 1)]?.ep_num || (i + 1) * SIDEBAR_CHUNK;
      const slot = document.createElement('span');
      sbRangesWrap.appendChild(slot);
      sbRangeScope.chip(slot, {
        label: `${a}–${b}`,
        variant: 'input',
        selected: sbRangeIdx === i,
        onclick: () => { sbRangeIdx = i; renderSidebarRanges(); renderSidebarEpisodes(); }
      });
    }
  };

  const renderSidebarEpisodes = () => {
    const q = sbSearch.trim().toLowerCase();
    let list = episodesList;
    if (q) {
      list = episodesList.filter((e) => String(e.ep_num).includes(q) || String(e.name || '').toLowerCase().includes(q));
    } else if (episodesList.length > SIDEBAR_CHUNK) {
      list = episodesList.slice(sbRangeIdx * SIDEBAR_CHUNK, (sbRangeIdx + 1) * SIDEBAR_CHUNK);
    }

    sbListScope?.destroy();
    sbListScope = createScope();
    sbListWrap.innerHTML = '';
    list.forEach((e) => {
      const isCurrent = Number(e.ep_num) === epNum;
      const prog = getEpisodeProgress(animeId, e.ep_num);
      const row = document.createElement('div');
      row.className = 'z-sb-row';
      sbListWrap.appendChild(row);
      sbListScope.mount(M3.ListItem, row, {
        href: href(`/watch/${animeId}/${e.ep_num}`),
        overline: `Episode ${e.ep_num}`,
        headline: e.name || `Episode ${e.ep_num}`,
        supporting: isCurrent ? 'Now playing' : prog.watched ? 'Watched' : '',
        lines: 3,
      });
      const node = row.querySelector('.m3-container');
      if (node) {
        if (isCurrent) node.classList.add('is-active');
        if (prog.watched) node.classList.add('is-watched');
      }
    });

    requestAnimationFrame(() => {
      const activeNode = sbListWrap.querySelector('.is-active');
      activeNode?.scrollIntoView({ block: 'nearest' });
    });
  };

  scope.textField(container.querySelector('#watch-ep-search'), {
    label: 'Filter episodes…',
    value: '',
    oninput: (val) => {
      sbSearch = val;
      renderSidebarRanges();
      renderSidebarEpisodes();
    }
  });

  renderSidebarRanges();
  renderSidebarEpisodes();

  // Populate Watch Metadata & Action Card (Like, Views, Download, Share, Seasons)
  const metaCard = container.querySelector('#watch-meta-card');
  const epTargetKey = `${animeId}_ep_${epNum}`;
  let metaScope = createScope();

  const renderMetaCard = async () => {
    const ratingLabel = maturityLabel(animeInfo);
    metaCard.innerHTML = `
      <div class="b-watch-anime-row">
        <a href="${escapeHtml(href(`/anime/${animeId}`))}" class="b-watch-mini-poster">
          ${animeInfo.poster ? `<img src="${escapeHtml(animeInfo.poster)}" alt="${escapeHtml(animeTitle)}" />` : ''}
        </a>
        <div class="b-watch-anime-text">
          <a href="${escapeHtml(href(`/anime/${animeId}`))}" class="b-watch-anime-title">${escapeHtml(animeTitle)}</a>
          <p class="b-muted">
            ${escapeHtml([animeInfo.format || 'TV', animeInfo.year, animeInfo.status === 'RELEASING' ? 'Airing' : 'Finished'].filter(Boolean).join(' · '))}
            <span ${ratingLabel ? '' : 'hidden'}> · Rated ${escapeHtml(ratingLabel)}</span>
            <span id="watch-views-pill"></span>
          </p>
          ${animeInfo.seasons?.length > 1 ? `
            <div class="b-seasons-strip">
              ${animeInfo.seasons.slice(0, 8).map((s) => `
                <a href="${escapeHtml(href(`/anime/${s.id}`))}" class="b-season-pill ${String(s.id) === String(animeId) ? 'is-current' : ''}">
                  ${escapeHtml(s.relation || getTitle(s))}
                </a>
              `).join('')}
            </div>
          ` : ''}
        </div>
        <div class="b-watch-action-btns">
          <span id="watch-like-btn"></span>
          <span id="watch-dl-btn"></span>
          <span id="watch-share-btn"></span>
        </div>
      </div>
    `;

    // Views & Likes async enrichment
    getEpisodeViews(animeId, epNum).then((views) => {
      const vp = metaCard.querySelector('#watch-views-pill');
      if (vp && views > 0) vp.textContent = ` · ${views.toLocaleString()} views`;
    });

    const likeSlot = metaCard.querySelector('#watch-like-btn');
    let rxState = await getReaction(epTargetKey);
    if (scope.destroyed) return;

    let likeScope = null;
    const mountLike = () => {
      likeScope?.destroy();
      likeScope = createScope();
      likeSlot.innerHTML = '';
      const liked = rxState.reaction === 'like';
      likeScope.button(likeSlot, {
        label: rxState.likes > 0 ? String(rxState.likes) : 'Like',
        variant: liked ? 'filled' : 'tonal',
        size: 'xs',
        onclick: async () => {
          const next = await toggleReaction(epTargetKey, 'episode', 'usr_banime_guest');
          rxState = {
            reaction: next,
            likes: Math.max(0, rxState.likes + (next === 'like' ? 1 : -1))
          };
          mountLike();
        }
      });
    };
    mountLike();
    metaScope.onCleanup(() => likeScope?.destroy());

    metaScope.button(metaCard.querySelector('#watch-dl-btn'), {
      label: 'Download',
      variant: 'tonal',
      size: 'xs',
      onclick: async () => {
        const links = await getDownloadLinks(animeId, epNum, activeAudio);
        openM3Dialog({
          headline: `Download Episode ${epNum}`,
          renderBody: (el) => {
            el.innerHTML = `
              <div class="b-dl-links">
                ${links.map((l) => `
                  <a class="b-dl-row" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer" data-external>
                    <span>${escapeHtml(l.name)}</span>

                  </a>
                `).join('')}
              </div>
            `;
          },
          renderButtons: (el, sc, close) => {
            sc.button(el, { label: 'Close', variant: 'text', onclick: close });
          }
        });
      }
    });

    metaScope.button(metaCard.querySelector('#watch-share-btn'), {
      label: 'Share',
      variant: 'text',
      size: 'xs',
      title: 'Share episode',
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(location.href);
          toast('Episode link copied!');
        } catch {
          toast(location.href);
        }
      }
    });
  };
  renderMetaCard();

  // Desktop tabs under the player instead of stacking everything vertically
  const watchPanels = [...container.querySelectorAll('[data-wpanel]')];
  mountTabBar(
    container.querySelector('#watch-tabs'),
    [
      { name: 'Details', value: 'details' },
      { name: 'Discussion', value: 'discussion' }
    ],
    'details',
    (val) => {
      watchPanels.forEach((p) => { p.hidden = p.dataset.wpanel !== val; });
    },
    scope
  );

  // ───────── Episode Comments / Discussions ─────────
  await mountCommentsSection(container, scope, animeId, epNum);


  scope.onCleanup(() => {
    playerHandle?.destroy();
    controlsScope?.destroy();
    sbRangeScope?.destroy();
    metaScope?.destroy();
  });
}

async function mountCommentsSection(container, scope, animeId, epNum) {
  const composerEl = container.querySelector('#comment-composer');
  const listEl = container.querySelector('#comment-list');
  const headingEl = container.querySelector('#watch-comments-heading');

  let draftText = '';
  let draftGif = '';
  let draftSpoiler = false;
  let threads = [];
  let listScope = null;

  composerEl.innerHTML = `
    <div id="cm-input-slot"></div>
    <div id="cm-gif-preview" class="b-gif-preview" hidden></div>
    <div class="b-cm-footer">
      <label class="b-switch-label"><span id="cm-spoiler-sw"></span> <span>Spoiler</span></label>
      <span id="cm-gif-btn"></span>
      <span class="b-muted" style="font-size:0.78rem">Tip: write <code>04:20</code> for clickable timestamps</span>
      <span id="cm-submit-btn" style="margin-left:auto"></span>
    </div>
  `;

  scope.textField(composerEl.querySelector('#cm-input-slot'), {
    label: 'Share your thoughts on this episode…',
    value: '',
    multiline: true,
    oninput: (v) => { draftText = v; }
  });

  scope.switchControl(composerEl.querySelector('#cm-spoiler-sw'), {
    checked: false,
    onchange: (e) => { draftSpoiler = e.target.checked; }
  });

  const gifPreview = composerEl.querySelector('#cm-gif-preview');
  const updateGifPreview = () => {
    if (!draftGif) {
      gifPreview.hidden = true;
      gifPreview.innerHTML = '';
      return;
    }
    gifPreview.hidden = false;
    gifPreview.innerHTML = `
      <img src="${escapeHtml(draftGif)}" alt="Selected GIF" />
      <button type="button" class="b-gif-remove" aria-label="Remove GIF"></button>
    `;
    gifPreview.querySelector('.b-gif-remove')?.addEventListener('click', () => {
      draftGif = '';
      updateGifPreview();
    });
  };

  scope.button(composerEl.querySelector('#cm-gif-btn'), {
    label: 'GIF',
    variant: 'tonal',
    size: 'xs',
    onclick: () => {
      openM3Dialog({
        headline: 'Choose a Reaction GIF',
        renderBody: (bodyEl, dScope, close) => {
          bodyEl.innerHTML = `
            <div id="gif-q-slot" style="margin-bottom:0.75rem"></div>
            <div id="gif-grid" class="b-gif-grid"></div>
          `;
          const grid = bodyEl.querySelector('#gif-grid');
          const loadGifs = async (q = '') => {
            const urls = await searchGifs(q);
            grid.innerHTML = urls.map((u) => `
              <button type="button" class="b-gif-pick" data-gif="${escapeHtml(u)}">
                <img src="${escapeHtml(u)}" alt="GIF" loading="lazy" />
              </button>
            `).join('');
            grid.querySelectorAll('[data-gif]').forEach((btn) => {
              btn.addEventListener('click', () => {
                draftGif = btn.dataset.gif;
                updateGifPreview();
                close();
              });
            });
          };
          let t = null;
          dScope.textField(bodyEl.querySelector('#gif-q-slot'), {
            label: 'Search GIFs (e.g. hype, laugh, shocked)…',
            value: '',
            oninput: (v) => {
              clearTimeout(t);
              t = setTimeout(() => loadGifs(v), 350);
            }
          });
          loadGifs('');
        },
        renderButtons: (el, dScope, close) => {
          dScope.button(el, { label: 'Close', variant: 'text', onclick: close });
        }
      });
    }
  });

  scope.button(composerEl.querySelector('#cm-submit-btn'), {
    label: 'Post Comment',
    variant: 'filled',
    size: 'xs',
    onclick: async () => {
      if (!draftText.trim() && !draftGif) {
        toast('Write a comment or pick a GIF first');
        return;
      }
      try {
        const created = await postThread({
          animeId,
          epNum,
          text: draftText,
          gif: draftGif,
          spoiler: draftSpoiler,
          user: null
        });
        threads.unshift(created);
        draftText = '';
        draftGif = '';
        const ta = composerEl.querySelector('textarea');
        if (ta) ta.value = '';
        updateGifPreview();
        renderThreadsList();
        toast('Comment posted!');
      } catch (err) {
        toast(err.message || 'Failed to post comment');
      }
    }
  });

  const renderThreadsList = () => {
    listScope?.destroy();
    listScope = createScope();
    if (headingEl) headingEl.textContent = `Episode ${epNum} Discussion (${threads.length})`;

    if (!threads.length) {
      listEl.innerHTML = `<p class="b-muted" style="padding:1rem 0">No comments yet — be the first to start the discussion!</p>`;
      return;
    }

    const hideSpoilersDefault = getSettings().hide_spoilers;
    const curUserId = 'usr_banime_' + (localStorage.getItem('b-anime_anon_id') || '');

    listEl.innerHTML = threads.map((th) => {
      const shouldBlur = th.spoiler && hideSpoilersDefault;
      return `
        <article class="b-thread-item" data-th-id="${escapeHtml(th.id)}">
          <div class="b-thread-avatar">
            ${th.user.avatar
              ? `<img src="${escapeHtml(th.user.avatar)}" alt="" />`
              : `<span>${escapeHtml((th.user.name || 'U')[0].toUpperCase())}</span>`
            }
          </div>
          <div class="b-thread-content">
            <div class="b-thread-meta">
              <strong>${escapeHtml(th.user.name)}</strong>
              <span>${escapeHtml(timeAgo(th.created_at))}</span>
              ${th.spoiler ? `<span class="b-pill b-pill-accent">Spoiler</span>` : ''}
            </div>
            <div class="b-thread-body ${shouldBlur ? 'is-blurred' : ''}">
              ${th.text ? `<p>${renderCommentBodyHtml(th.text)}</p>` : ''}
              ${th.gif ? `<img class="b-thread-gif" src="${escapeHtml(th.gif)}" alt="GIF" loading="lazy" />` : ''}
            </div>
            <div class="b-thread-actions">
              <button type="button" class="b-th-act ${th.reaction === 'like' ? 'is-liked' : ''}" data-like="${escapeHtml(th.id)}">
                 <span>${th.likes || 0}</span>
              </button>
              ${th.user.id === curUserId ? `
                <button type="button" class="b-th-act" data-del="${escapeHtml(th.id)}">
                   Delete
                </button>
              ` : ''}
            </div>
            ${th.replies?.length ? `
              <div class="b-thread-replies">
                ${th.replies.map((rep) => `
                  <div class="b-reply-row">
                    <strong>${escapeHtml(rep.user.name)}</strong>
                    <span class="b-muted">· ${escapeHtml(timeAgo(rep.created_at))}</span>
                    <p>${renderCommentBodyHtml(rep.text)}</p>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        </article>
      `;
    }).join('');

    listEl.querySelectorAll('.b-thread-body.is-blurred').forEach((b) => {
      b.addEventListener('click', () => b.classList.remove('is-blurred'));
    });

    listEl.querySelectorAll('[data-like]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.like;
        const th = threads.find((t) => String(t.id) === String(id));
        if (!th) return;
        const next = await toggleReaction(id, 'thread', curUserId || 'usr_banime_guest');
        th.reaction = next;
        th.likes = Math.max(0, (th.likes || 0) + (next === 'like' ? 1 : -1));
        renderThreadsList();
      });
    });

    listEl.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.del;
        await deleteThread(id);
        threads = threads.filter((t) => String(t.id) !== String(id));
        renderThreadsList();
        toast('Comment deleted');
      });
    });
  };

  threads = await getEpisodeThreads(animeId, epNum);
  if (!scope.destroyed) renderThreadsList();
  scope.onCleanup(() => listScope?.destroy());
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. WATCH HISTORY VIEW
// ═══════════════════════════════════════════════════════════════════════════
export function renderNotFoundPage(container, scope) {
  setDocTitle('Page Not Found');
  container.innerHTML = `
    <div class="b-page">
      <div class="b-empty-state">
        <h1>Lost in another world?</h1>
        <p class="b-muted">We couldn't find that page on b-anime.</p>
        <div id="nf-search" style="margin-top:1rem"></div>
      </div>
    </div>
  `;
  scope.button(container.querySelector('#nf-search'), {
    label: 'Return to Search',
    variant: 'filled',
    href: href('/')
  });
}
