/**
 * yayaya — All Application Views (Home, Browse, Schedule, Anime Details, Watch Room, Library, History, Settings)
 * Built natively with m3svelte.js components & Material 3 Expressive Lavender tokens.
 */
import { ICONS, svgIcon } from './icons.js';
import {
  M3,
  childrenMountSnippet,
  createAnimeCardElement,
  createScope,
  escapeHtml,
  formatDuration,
  openAniListDialog,
  openM3Dialog,
  openWatchlistDialog,
  timeAgo,
  toast
} from './ui.js';
import {
  BROWSE_GENRES,
  STREAM_SERVERS,
  clearEngineCache,
  deleteThread,
  getAnimeEpisodes,
  getAnimeInfo,
  getDownloadLinks,
  getEpisodeThreads,
  getEpisodeViews,
  getHome,
  getReaction,
  getRecent,
  getRecentThreads,
  getSchedule,
  getServers,
  postThread,
  resolveStream,
  searchAnime,
  searchGifs,
  toggleReaction
} from './engine.js';
import {
  WATCH_STATUSES,
  clearHistory,
  getAltTitle,
  getEpisodeProgress,
  getHistory,
  getHistoryEntry,
  getSettings,
  getTitle,
  getUser,
  getWatchlist,
  getWatchlistEntry,
  removeHistoryItem,
  resetSettings,
  subscribe,
  updateSettings,
  upsertWatchlist
} from './state.js';
import { href, navigate } from './router.js';
import { mountPlayer, renderCommentBodyHtml } from './player.js';

const { ConnectedButtons } = M3;

function setDocTitle(sub) {
  document.title = sub ? `${sub} · yayaya` : 'yayaya — watch anime';
}

function openTrailerDialog(anime) {
  if (!anime?.trailer_embed) {
    toast('No trailer available for this title');
    return;
  }
  openM3Dialog({
    headline: `${getTitle(anime)} — Trailer`,
    icon: ICONS.movie,
    renderBody: (el) => {
      el.innerHTML = `
        <div class="y-trailer-box">
          <iframe src="${escapeHtml(anime.trailer_embed)}" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>
        </div>
      `;
    },
    renderButtons: (el, scope, close) => {
      scope.button(el, { label: 'Close', variant: 'tonal', onclick: close });
    }
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. HOME VIEW
// ═══════════════════════════════════════════════════════════════════════════
export async function renderHomePage(container, scope) {
  setDocTitle('');
  container.innerHTML = `
    <div class="y-page y-home-page">
      <section class="y-hero-skeleton y-shimmer" id="home-hero"></section>
      <section id="home-continue" hidden></section>
      <section class="y-quick-genres" id="home-genres"></section>
      <section class="y-section" id="home-trending">
        <div class="y-section-head">
          <div>
            <span class="y-eyebrow">Right Now</span>
            <h2>Trending Anime</h2>
          </div>
          <div id="home-trending-more"></div>
        </div>
        <div class="y-poster-grid y-skeleton-grid" id="home-trending-grid">
          ${Array.from({ length: 6 }).map(() => `<div class="y-card-skel y-shimmer"></div>`).join('')}
        </div>
      </section>

      <section class="y-section" id="home-recent">
        <div class="y-section-head">
          <div>
            <span class="y-eyebrow">Just Dropped</span>
            <h2>Fresh Episodes</h2>
          </div>
          <div id="home-schedule-btn"></div>
        </div>
        <div class="y-poster-grid" id="home-recent-grid">
          ${Array.from({ length: 6 }).map(() => `<div class="y-card-skel y-shimmer"></div>`).join('')}
        </div>
      </section>

      <section class="y-section" id="home-discover">
        <div class="y-section-head y-section-head-tabs">
          <div>
            <span class="y-eyebrow">Curated Shelves</span>
            <h2>Discover More</h2>
          </div>
          <div id="home-discover-tabs" class="y-tabs-wrap"></div>
        </div>
        <div class="y-poster-grid" id="home-discover-grid"></div>
      </section>

      <section class="y-section" id="home-community" hidden>
        <div class="y-section-head">
          <div>
            <span class="y-eyebrow">Viewer Chatter</span>
            <h2>Recent Episode Discussions</h2>
          </div>
        </div>
        <div class="y-community-grid" id="home-community-grid"></div>
      </section>
    </div>
  `;

  // Quick Genre Chips
  const genreStrip = container.querySelector('#home-genres');
  const featuredGenres = ['Action', 'Fantasy', 'Romance', 'Comedy', 'Sci-Fi', 'Thriller', 'Mystery', 'Slice of Life', 'Supernatural', 'Sports'];
  featuredGenres.forEach((g) => {
    const slot = document.createElement('span');
    genreStrip.appendChild(slot);
    scope.chip(slot, {
      label: g,
      variant: 'assist',
      elevated: true,
      onclick: () => navigate(`/browse?genres=${encodeURIComponent(g)}`)
    });
  });

  scope.button(container.querySelector('#home-trending-more'), {
    label: 'Browse All',
    icon: ICONS.chevronRight,
    variant: 'text',
    href: href('/browse?sort=trending')
  });

  scope.button(container.querySelector('#home-schedule-btn'), {
    label: 'Airing Schedule',
    icon: ICONS.calendar,
    variant: 'tonal',
    size: 'xs',
    href: href('/schedule')
  });

  // Render Continue Watching shelf from local Watch History
  const continueSection = container.querySelector('#home-continue');
  let cwScope = null;
  const renderContinueWatching = () => {
    cwScope?.destroy();
    const hist = getHistory().slice(0, 8);
    if (!hist.length) {
      continueSection.hidden = true;
      continueSection.innerHTML = '';
      return;
    }
    cwScope = createScope();
    continueSection.hidden = false;
    continueSection.className = 'y-section';
    continueSection.innerHTML = `
      <div class="y-section-head">
        <div>
          <span class="y-eyebrow">Pick Up Where You Left Off</span>
          <h2>Continue Watching</h2>
        </div>
        <div id="cw-history-link"></div>
      </div>
      <div class="y-cw-row" id="cw-row"></div>
    `;
    cwScope.button(continueSection.querySelector('#cw-history-link'), {
      label: 'Full History',
      icon: ICONS.history,
      variant: 'text',
      size: 'xs',
      href: href('/history')
    });
    const row = continueSection.querySelector('#cw-row');
    hist.forEach((item) => {
      const pct = item.duration > 0 ? Math.min(100, Math.round((item.progress / item.duration) * 100)) : 0;
      const title = getTitle(item.title_obj ? { title: item.title_obj } : item);
      const el = document.createElement('div');
      el.className = 'y-cw-card';
      el.innerHTML = `
        <a href="${escapeHtml(href(`/watch/${item.anime_id}/${item.ep_num || 1}`))}" class="y-cw-thumb-wrap">
          <img src="${escapeHtml(item.banner || item.img || '')}" alt="${escapeHtml(title)}" loading="lazy" />
          <div class="y-cw-overlay">
            <span class="y-play-orb y-play-orb-sm">${svgIcon(ICONS.play, 22)}</span>
          </div>
          <span class="y-pill y-pill-lavender y-cw-ep">EP ${escapeHtml(item.ep_num || 1)}</span>
          <span class="y-cw-time">${formatDuration(item.progress)} / ${formatDuration(item.duration)}</span>
          <div class="y-cw-bar"><div style="width:${pct}%"></div></div>
        </a>
        <div class="y-cw-info">
          <a href="${escapeHtml(href(`/anime/${item.anime_id}`))}" class="y-cw-title">${escapeHtml(title)}</a>
          <button type="button" class="y-cw-remove" title="Remove from Continue Watching" aria-label="Remove">${svgIcon(ICONS.close, 16)}</button>
        </div>
      `;
      el.querySelector('.y-cw-remove')?.addEventListener('click', (e) => {
        e.preventDefault();
        removeHistoryItem(item.anime_id);
        toast('Removed from Continue Watching');
      });
      row.appendChild(el);
    });
  };

  renderContinueWatching();
  const unsubHist = subscribe('history', renderContinueWatching);
  scope.onCleanup(() => {
    unsubHist();
    cwScope?.destroy();
  });

  // Fetch Home + Recent + Community in parallel
  const [homeData, recentData, recentThreads] = await Promise.all([
    getHome(),
    getRecent(1, 12),
    getRecentThreads()
  ]);
  if (scope.destroyed) return;

  // 1. Hero Spotlight Carousel
  const heroContainer = container.querySelector('#home-hero');
  heroContainer.classList.remove('y-hero-skeleton', 'y-shimmer');
  const spotlights = (homeData.trending?.length ? homeData.trending : homeData.popular || []).slice(0, 7);

  let heroScope = null;
  let activeSlide = 0;
  let heroPaused = false;

  const renderHeroSlide = (idx) => {
    if (!spotlights.length || scope.destroyed) return;
    activeSlide = (idx + spotlights.length) % spotlights.length;
    const item = spotlights[activeSlide];
    heroScope?.destroy();
    heroScope = createScope();

    const title = getTitle(item);
    const desc = item.description || 'Stream all episodes in crisp HD with subbed and dubbed audio options on yayaya.';
    const hist = getHistoryEntry(item.id);
    const watchEp = hist?.ep_num || 1;

    heroContainer.className = 'y-hero-card';
    heroContainer.innerHTML = `
      <div class="y-hero-backdrop" style="background-image:url('${escapeHtml(item.banner || item.poster || '')}')"></div>
      <div class="y-hero-scrim"></div>
      <div class="y-hero-content">
        <div class="y-hero-chips">
          <span class="y-pill y-pill-spotlight">${svgIcon(ICONS.sparkles, 13)} #${activeSlide + 1} Spotlight</span>
          ${item.average_score ? `<span class="y-pill y-pill-score">${svgIcon(ICONS.star, 12)} ${(item.average_score / 10).toFixed(1)}</span>` : ''}
          <span class="y-pill y-pill-dark">${escapeHtml(item.format || 'TV')}</span>
          ${item.year ? `<span class="y-pill y-pill-dark">${escapeHtml(item.year)}</span>` : ''}
          ${item.total_eps ? `<span class="y-pill y-pill-dark">${escapeHtml(item.total_eps)} eps</span>` : ''}
        </div>

        ${item.clear_logo
          ? `<img class="y-hero-logo" src="${escapeHtml(item.clear_logo)}" alt="${escapeHtml(title)}" />`
          : `<h1 class="y-hero-title">${escapeHtml(title)}</h1>`
        }

        <p class="y-hero-desc">${escapeHtml(desc)}</p>

        <div class="y-hero-actions">
          <span id="hero-watch"></span>
          <span id="hero-details"></span>
          <span id="hero-library"></span>
          ${item.trailer_embed ? `<span id="hero-trailer"></span>` : ''}
        </div>
      </div>

      <div class="y-hero-nav">
        <div class="y-hero-dots">
          ${spotlights.map((_, i) => `<button type="button" class="y-hero-dot ${i === activeSlide ? 'is-active' : ''}" data-slide="${i}" aria-label="Spotlight ${i + 1}"></button>`).join('')}
        </div>
        <div class="y-hero-arrows">
          <span id="hero-prev"></span>
          <span id="hero-next"></span>
        </div>
      </div>
    `;

    heroScope.button(heroContainer.querySelector('#hero-watch'), {
      label: hist ? `Resume Ep ${watchEp}` : 'Watch Now',
      icon: ICONS.play,
      variant: 'filled',
      size: 'm',
      href: href(`/watch/${item.id}/${watchEp}`)
    });

    heroScope.button(heroContainer.querySelector('#hero-details'), {
      label: 'Details',
      icon: ICONS.info,
      variant: 'tonal',
      size: 'm',
      href: href(`/anime/${item.id}`)
    });

    const savedWl = getWatchlistEntry(item.id);
    heroScope.button(heroContainer.querySelector('#hero-library'), {
      label: savedWl ? 'Saved' : 'Library',
      icon: savedWl ? ICONS.bookmarkCheck : ICONS.bookmarkAdd,
      variant: 'outlined',
      size: 'm',
      onclick: () => openWatchlistDialog(item, () => renderHeroSlide(activeSlide))
    });

    if (item.trailer_embed) {
      heroScope.button(heroContainer.querySelector('#hero-trailer'), {
        label: 'Trailer',
        icon: ICONS.movie,
        variant: 'text',
        size: 'm',
        onclick: () => openTrailerDialog(item)
      });
    }

    heroScope.button(heroContainer.querySelector('#hero-prev'), {
      icon: ICONS.chevronLeft,
      variant: 'tonal',
      size: 'xs',
      title: 'Previous spotlight',
      onclick: () => renderHeroSlide(activeSlide - 1)
    });

    heroScope.button(heroContainer.querySelector('#hero-next'), {
      icon: ICONS.chevronRight,
      variant: 'tonal',
      size: 'xs',
      title: 'Next spotlight',
      onclick: () => renderHeroSlide(activeSlide + 1)
    });

    heroContainer.querySelectorAll('[data-slide]').forEach((dot) => {
      dot.addEventListener('click', () => renderHeroSlide(Number(dot.dataset.slide)));
    });
  };

  renderHeroSlide(0);
  heroContainer.addEventListener('mouseenter', () => { heroPaused = true; });
  heroContainer.addEventListener('mouseleave', () => { heroPaused = false; });

  const heroInterval = setInterval(() => {
    if (!heroPaused && spotlights.length > 1) renderHeroSlide(activeSlide + 1);
  }, 7500);

  scope.onCleanup(() => {
    clearInterval(heroInterval);
    heroScope?.destroy();
  });

  // 2. Trending Grid
  const trendingGrid = container.querySelector('#home-trending-grid');
  trendingGrid.classList.remove('y-skeleton-grid');
  trendingGrid.innerHTML = '';
  (homeData.trending || []).slice(0, 12).forEach((anime) => {
    trendingGrid.appendChild(createAnimeCardElement(anime, scope));
  });

  // 3. Fresh Episodes Grid (watchDirect = true)
  const recentGrid = container.querySelector('#home-recent-grid');
  recentGrid.innerHTML = '';
  (recentData.results || []).slice(0, 12).forEach((item) => {
    recentGrid.appendChild(
      createAnimeCardElement(item, scope, {
        watchDirect: true,
        epNum: item.ep_num || 1,
        epBadge: `EP ${item.ep_num || 1}`,
        subtitle: item.aired_at ? `Updated ${timeAgo(item.aired_at)}` : 'New Episode'
      })
    );
  });

  // 4. Discover Shelves with m3svelte.js VariableTabs
  const discoverGrid = container.querySelector('#home-discover-grid');
  let shelfScope = null;
  const shelves = {
    seasonal: homeData.seasonal || [],
    top: homeData.top || [],
    popular: homeData.popular || [],
    upcoming: homeData.upcoming || []
  };

  const renderShelf = (key) => {
    shelfScope?.destroy();
    shelfScope = createScope();
    discoverGrid.innerHTML = '';
    const items = (shelves[key] || []).slice(0, 12);
    items.forEach((anime) => {
      discoverGrid.appendChild(createAnimeCardElement(anime, shelfScope));
    });
  };

  scope.tabs(container.querySelector('#home-discover-tabs'), {
    tab: 'seasonal',
    secondary: true,
    items: [
      { name: 'This Season', value: 'seasonal' },
      { name: 'Top Rated', value: 'top' },
      { name: 'All-Time Popular', value: 'popular' },
      { name: 'Upcoming', value: 'upcoming' }
    ],
    onchange: (val) => renderShelf(val)
  });
  renderShelf('seasonal');
  scope.onCleanup(() => shelfScope?.destroy());

  // 5. Community Discussions Strip
  if (recentThreads.length > 0) {
    const commSec = container.querySelector('#home-community');
    const commGrid = container.querySelector('#home-community-grid');
    commSec.hidden = false;
    commGrid.innerHTML = recentThreads.slice(0, 6).map((th) => `
      <a class="y-comm-card" href="${escapeHtml(href(`/watch/${th.anime_id}/${th.ep_num || 1}`))}">
        <div class="y-comm-head">
          <span class="y-comm-user">${escapeHtml(th.user.name)}</span>
          <span class="y-pill y-pill-lavender">EP ${escapeHtml(th.ep_num)}</span>
          <span class="y-comm-time">${escapeHtml(timeAgo(th.created_at))}</span>
        </div>
        <p class="y-comm-body">${th.spoiler ? '<em>[Spoiler tagged comment — click to view]</em>' : escapeHtml(th.text || 'Shared a reaction GIF')}</p>
      </a>
    `).join('');
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. BROWSE & ADVANCED SEARCH VIEW
// ═══════════════════════════════════════════════════════════════════════════
export async function renderBrowsePage(container, scope, route) {
  const q = route.query;
  const state = {
    query: q.get('q') || q.get('query') || '',
    sort: q.get('sort') || 'POPULARITY_DESC',
    format: q.get('format') || '',
    status: q.get('status') || '',
    season: q.get('season') || '',
    year: q.get('year') || '',
    genres: (q.get('genres') || '').split(',').map((s) => s.trim()).filter(Boolean),
    page: 1
  };

  setDocTitle(state.query ? `Search "${state.query}"` : 'Browse Anime');

  const curYear = new Date().getFullYear();
  const yearOptions = [{ value: '', text: 'Any Year' }];
  for (let y = curYear + 1; y >= 1980; y--) {
    yearOptions.push({ value: String(y), text: String(y) });
  }

  container.innerHTML = `
    <div class="y-page y-browse-page">
      <header class="y-page-header">
        <div>
          <span class="y-eyebrow">Catalog Explorer</span>
          <h1>Browse &amp; Search</h1>
        </div>
        <div id="browse-reset-slot"></div>
      </header>

      <section class="y-filter-deck">
        <div class="y-filter-search-row">
          <div id="browse-search-field" class="y-filter-search-box"></div>
        </div>
        <div class="y-filter-selects">
          <div id="browse-sort"></div>
          <div id="browse-format"></div>
          <div id="browse-status"></div>
          <div id="browse-season"></div>
          <div id="browse-year"></div>
        </div>
        <div class="y-genre-chips" id="browse-genres"></div>
      </section>

      <div class="y-results-bar">
        <span id="browse-status-text" class="y-muted">Loading catalog…</span>
      </div>

      <div class="y-poster-grid" id="browse-grid"></div>
      <div class="y-load-more-wrap" id="browse-more-wrap" hidden>
        <span id="browse-more-btn"></span>
      </div>
    </div>
  `;

  let resultsScope = null;
  let genreScope = null;
  let debounceTimer = null;
  let fetchSeq = 0;

  const syncUrl = () => {
    const params = new URLSearchParams();
    if (state.query.trim()) params.set('q', state.query.trim());
    if (state.sort && state.sort !== 'POPULARITY_DESC') params.set('sort', state.sort);
    if (state.format) params.set('format', state.format);
    if (state.status) params.set('status', state.status);
    if (state.season) params.set('season', state.season);
    if (state.year) params.set('year', state.year);
    if (state.genres.length) params.set('genres', state.genres.join(','));
    const qs = params.toString();
    history.replaceState(null, '', href(`/browse${qs ? `?${qs}` : ''}`));
  };

  const renderGenreChips = () => {
    genreScope?.destroy();
    genreScope = createScope();
    const wrap = container.querySelector('#browse-genres');
    wrap.innerHTML = '';
    BROWSE_GENRES.forEach((g) => {
      const selected = state.genres.some((x) => x.toLowerCase() === g.toLowerCase());
      const slot = document.createElement('span');
      wrap.appendChild(slot);
      genreScope.chip(slot, {
        label: g,
        variant: 'input',
        selected,
        onclick: () => {
          if (selected) {
            state.genres = state.genres.filter((x) => x.toLowerCase() !== g.toLowerCase());
          } else {
            state.genres = [...state.genres, g];
          }
          state.page = 1;
          renderGenreChips();
          runSearch(false);
        }
      });
    });
  };

  const runSearch = async (append = false) => {
    const mySeq = ++fetchSeq;
    syncUrl();
    const grid = container.querySelector('#browse-grid');
    const statusText = container.querySelector('#browse-status-text');
    const moreWrap = container.querySelector('#browse-more-wrap');

    if (!append) {
      resultsScope?.destroy();
      resultsScope = createScope();
      grid.innerHTML = Array.from({ length: 10 }).map(() => `<div class="y-card-skel y-shimmer"></div>`).join('');
      moreWrap.hidden = true;
    }

    const data = await searchAnime({
      query: state.query,
      sort: state.sort,
      format: state.format,
      status: state.status,
      season: state.season,
      year: state.year,
      genres: state.genres,
      page: state.page,
      perPage: 20
    });

    if (scope.destroyed || mySeq !== fetchSeq) return;

    if (!append) grid.innerHTML = '';
    const list = data.results || [];

    if (!append && list.length === 0) {
      statusText.textContent = 'No matching anime found.';
      grid.innerHTML = `
        <div class="y-empty-state">
          <div class="y-empty-icon">${svgIcon(ICONS.search, 36)}</div>
          <h3>No anime matched those filters</h3>
          <p class="y-muted">Try relaxing a genre or clearing the year/season filter.</p>
        </div>
      `;
      moreWrap.hidden = true;
      return;
    }

    list.forEach((anime) => {
      grid.appendChild(createAnimeCardElement(anime, resultsScope));
    });

    const shown = grid.querySelectorAll('.y-anime-card').length;
    statusText.textContent = data.total
      ? `Showing ${shown} of ${data.total.toLocaleString()} titles`
      : `Showing ${shown} titles`;

    moreWrap.hidden = !data.has_next_page;
  };

  // Mount controls
  scope.textField(container.querySelector('#browse-search-field'), {
    label: 'Search anime titles…',
    value: state.query,
    leadingIcon: ICONS.search,
    enter: () => {
      clearTimeout(debounceTimer);
      state.page = 1;
      runSearch(false);
    },
    oninput: (val) => {
      state.query = val;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        state.page = 1;
        runSearch(false);
      }, 320);
    }
  });

  scope.select(container.querySelector('#browse-sort'), {
    label: 'Sort By',
    value: state.sort,
    options: [
      { value: 'POPULARITY_DESC', text: 'Most Popular' },
      { value: 'SCORE_DESC', text: 'Top Rated' },
      { value: 'TRENDING_DESC', text: 'Currently Airing' },
      { value: 'START_DATE_DESC', text: 'Newest Releases' }
    ],
    onchange: (v) => { state.sort = v; state.page = 1; runSearch(false); }
  });

  scope.select(container.querySelector('#browse-format'), {
    label: 'Format',
    value: state.format,
    options: [
      { value: '', text: 'All Formats' },
      { value: 'TV', text: 'TV Series' },
      { value: 'MOVIE', text: 'Movie' },
      { value: 'ONA', text: 'ONA' },
      { value: 'OVA', text: 'OVA' },
      { value: 'SPECIAL', text: 'Special' }
    ],
    onchange: (v) => { state.format = v; state.page = 1; runSearch(false); }
  });

  scope.select(container.querySelector('#browse-status'), {
    label: 'Status',
    value: state.status,
    options: [
      { value: '', text: 'Any Status' },
      { value: 'RELEASING', text: 'Airing Now' },
      { value: 'FINISHED', text: 'Finished' },
      { value: 'NOT_YET_RELEASED', text: 'Upcoming' }
    ],
    onchange: (v) => { state.status = v; state.page = 1; runSearch(false); }
  });

  scope.select(container.querySelector('#browse-season'), {
    label: 'Season',
    value: state.season,
    options: [
      { value: '', text: 'Any Season' },
      { value: 'WINTER', text: 'Winter' },
      { value: 'SPRING', text: 'Spring' },
      { value: 'SUMMER', text: 'Summer' },
      { value: 'FALL', text: 'Fall' }
    ],
    onchange: (v) => { state.season = v; state.page = 1; runSearch(false); }
  });

  scope.select(container.querySelector('#browse-year'), {
    label: 'Year',
    value: state.year,
    options: yearOptions,
    onchange: (v) => { state.year = v; state.page = 1; runSearch(false); }
  });

  scope.button(container.querySelector('#browse-reset-slot'), {
    label: 'Reset Filters',
    icon: ICONS.close,
    variant: 'tonal',
    size: 'xs',
    onclick: () => navigate('/browse')
  });

  scope.button(container.querySelector('#browse-more-btn'), {
    label: 'Load More Anime',
    icon: ICONS.add,
    variant: 'tonal',
    size: 'm',
    onclick: () => {
      state.page += 1;
      runSearch(true);
    }
  });

  renderGenreChips();
  runSearch(false);

  scope.onCleanup(() => {
    clearTimeout(debounceTimer);
    resultsScope?.destroy();
    genreScope?.destroy();
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. WEEKLY AIRING SCHEDULE VIEW
// ═══════════════════════════════════════════════════════════════════════════
export async function renderSchedulePage(container, scope) {
  setDocTitle('Airing Schedule');

  let tz = 'Local';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local'; } catch {}

  container.innerHTML = `
    <div class="y-page y-schedule-page">
      <header class="y-page-header">
        <div>
          <span class="y-eyebrow">Simulcast Calendar</span>
          <h1>Weekly Schedule</h1>
        </div>
        <div class="y-tz-pill">${svgIcon(ICONS.calendar, 16)} <span id="sched-clock">${escapeHtml(tz)}</span></div>
      </header>

      <div class="y-sched-controls">
        <div id="sched-day-tabs" class="y-tabs-wrap"></div>
        <div id="sched-type-chips" class="y-chip-row"></div>
      </div>

      <div id="sched-list" class="y-sched-list">
        <div class="y-center-loader" id="sched-loader"></div>
      </div>
    </div>
  `;

  scope.loader(container.querySelector('#sched-loader'), 48, true);

  const updateClock = () => {
    const el = container.querySelector('#sched-clock');
    if (el) {
      el.textContent = `${tz} · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    }
  };
  updateClock();
  const clockTimer = setInterval(updateClock, 15000);
  scope.onCleanup(() => clearInterval(clockTimer));

  // Build 7-day tabs centered on current week (Sun..Sat)
  const today = new Date();
  const todayKey = today.toLocaleDateString('en-CA');
  const startOfWeek = new Date(today);
  startOfWeek.setHours(0, 0, 0, 0);
  startOfWeek.setDate(today.getDate() - today.getDay());

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const weekDays = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(startOfWeek);
    d.setDate(startOfWeek.getDate() + i);
    const key = d.toLocaleDateString('en-CA');
    weekDays.push({
      key,
      dow: i,
      label: `${dayNames[i]} ${d.getDate()}${key === todayKey ? ' •' : ''}`
    });
  }

  let selectedDayKey = weekDays.find((d) => d.key === todayKey)?.key || weekDays[0].key;
  let audioFilter = 'all'; // 'all' | 'sub' | 'dub'
  let listScope = null;
  let filterChipScope = null;

  const allItems = await getSchedule();
  if (scope.destroyed) return;

  const renderFilterChips = () => {
    filterChipScope?.destroy();
    filterChipScope = createScope();
    const wrap = container.querySelector('#sched-type-chips');
    wrap.innerHTML = '';
    [
      { id: 'all', label: 'All Releases' },
      { id: 'sub', label: 'Subtitled' },
      { id: 'dub', label: 'Dubbed' }
    ].forEach((opt) => {
      const s = document.createElement('span');
      wrap.appendChild(s);
      filterChipScope.chip(s, {
        label: opt.label,
        variant: 'input',
        selected: audioFilter === opt.id,
        onclick: () => {
          audioFilter = opt.id;
          renderFilterChips();
          renderDayList();
        }
      });
    });
  };

  const renderDayList = () => {
    listScope?.destroy();
    listScope = createScope();
    const listEl = container.querySelector('#sched-list');
    listEl.innerHTML = '';

    const selDayObj = weekDays.find((d) => d.key === selectedDayKey);
    let dayItems = allItems.filter((item) => {
      const k = new Date(item.airing_at).toLocaleDateString('en-CA');
      return k === selectedDayKey;
    });

    // Fallback match by day-of-week if exact date slice has none
    if (!dayItems.length && selDayObj) {
      dayItems = allItems.filter((item) => new Date(item.airing_at).getDay() === selDayObj.dow);
    }

    if (audioFilter === 'sub') dayItems = dayItems.filter((x) => !x.is_dub);
    if (audioFilter === 'dub') dayItems = dayItems.filter((x) => x.is_dub);

    if (!dayItems.length) {
      listEl.innerHTML = `
        <div class="y-empty-state">
          <div class="y-empty-icon">${svgIcon(ICONS.calendar, 36)}</div>
          <h3>No scheduled episodes for this filter</h3>
          <p class="y-muted">Pick another day of the week or switch back to All Releases.</p>
        </div>
      `;
      return;
    }

    const nowMs = Date.now();
    dayItems.forEach((item) => {
      const title = getTitle(item);
      const aired = item.airing_at <= nowMs;
      const diffMin = Math.round((item.airing_at - nowMs) / 60000);
      let statusBadge = aired ? 'Aired' : '';
      if (!aired) {
        if (diffMin < 60) statusBadge = `in ${diffMin}m`;
        else if (diffMin < 1440) statusBadge = `in ${Math.floor(diffMin / 60)}h ${diffMin % 60}m`;
        else statusBadge = new Date(item.airing_at).toLocaleDateString([], { weekday: 'short' });
      }

      const row = document.createElement('article');
      row.className = `y-sched-item ${aired ? 'is-aired' : 'is-upcoming'}`;
      row.innerHTML = `
        <div class="y-sched-time-col">
          <strong class="y-sched-time">${escapeHtml(item.airing_time || 'TBA')}</strong>
          <span class="y-sched-countdown ${aired ? 'aired' : ''}">${escapeHtml(item.delayed || statusBadge)}</span>
        </div>
        <a href="${escapeHtml(href(`/anime/${item.id}`))}" class="y-sched-poster">
          <img src="${escapeHtml(item.poster || item.img || '')}" alt="${escapeHtml(title)}" loading="lazy" />
        </a>
        <div class="y-sched-main">
          <a href="${escapeHtml(href(`/anime/${item.id}`))}" class="y-sched-title">${escapeHtml(title)}</a>
          <div class="y-sched-tags">
            <span class="y-pill y-pill-lavender">Episode ${escapeHtml(item.episode || 1)}</span>
            <span class="y-pill ${item.is_dub ? 'y-pill-accent' : 'y-pill-dark'}">${item.is_dub ? 'DUB' : 'SUB'}</span>
            ${item.average_score ? `<span class="y-pill y-pill-score">${svgIcon(ICONS.star, 11)} ${(item.average_score / 10).toFixed(1)}</span>` : ''}
          </div>
        </div>
        <div class="y-sched-actions"></div>
      `;
      listScope.button(row.querySelector('.y-sched-actions'), {
        label: aired ? 'Watch' : 'Details',
        icon: aired ? ICONS.play : ICONS.info,
        variant: aired ? 'filled' : 'tonal',
        size: 'xs',
        href: aired ? href(`/watch/${item.id}/${item.episode || 1}`) : href(`/anime/${item.id}`)
      });
      listEl.appendChild(row);
    });
  };

  scope.tabs(container.querySelector('#sched-day-tabs'), {
    tab: selectedDayKey,
    items: weekDays.map((d) => ({ name: d.label, value: d.key })),
    onchange: (val) => {
      selectedDayKey = val;
      renderDayList();
    }
  });

  renderFilterChips();
  renderDayList();

  scope.onCleanup(() => {
    listScope?.destroy();
    filterChipScope?.destroy();
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. ANIME DETAILS VIEW
// ═══════════════════════════════════════════════════════════════════════════
export async function renderAnimePage(container, scope, route) {
  const animeId = route.params.id;
  container.innerHTML = `
    <div class="y-page y-anime-page">
      <div class="y-center-loader" id="anime-loader"></div>
    </div>
  `;
  scope.loader(container.querySelector('#anime-loader'), 52, true);

  const [info, episodes] = await Promise.all([
    getAnimeInfo(animeId),
    getAnimeEpisodes(animeId)
  ]);
  if (scope.destroyed) return;

  if (!info) {
    container.innerHTML = `
      <div class="y-page">
        <div class="y-empty-state">
          <div class="y-empty-icon">${svgIcon(ICONS.warning, 36)}</div>
          <h3>Couldn't load anime details</h3>
          <p class="y-muted">This ID might not exist or the metadata service timed out.</p>
          <div id="err-back-home" style="margin-top:1rem"></div>
        </div>
      </div>
    `;
    scope.button(container.querySelector('#err-back-home'), {
      label: 'Back to Home',
      icon: ICONS.home,
      variant: 'filled',
      href: href('/')
    });
    return;
  }

  const title = getTitle(info);
  const altTitle = getAltTitle(info);
  setDocTitle(title);

  const hist = getHistoryEntry(info.id);
  const resumeEp = hist?.ep_num || 1;
  const statusMap = {
    RELEASING: 'Airing Now',
    NOT_YET_RELEASED: 'Upcoming',
    FINISHED: 'Completed'
  };

  container.innerHTML = `
    <div class="y-page y-anime-page">
      <section class="y-detail-hero">
        <div class="y-detail-backdrop" style="background-image:url('${escapeHtml(info.banner || info.poster || '')}')"></div>
        <div class="y-detail-scrim"></div>
        <div class="y-detail-inner">
          <div class="y-detail-poster-wrap">
            <img class="y-detail-poster" src="${escapeHtml(info.poster || '')}" alt="${escapeHtml(title)}" />
          </div>
          <div class="y-detail-info">
            <div class="y-hero-chips">
              ${info.average_score ? `<span class="y-pill y-pill-score">${svgIcon(ICONS.star, 13)} ${(info.average_score / 10).toFixed(1)}</span>` : ''}
              <span class="y-pill y-pill-lavender">${escapeHtml(statusMap[info.status] || info.status)}</span>
              <span class="y-pill y-pill-dark">${escapeHtml(info.format || 'TV')}</span>
              ${info.season || info.year ? `<span class="y-pill y-pill-dark">${escapeHtml([info.season, info.year].filter(Boolean).join(' '))}</span>` : ''}
              <span class="y-pill y-pill-dark">${escapeHtml(episodes.length || info.total_eps || '?')} Episodes · ${escapeHtml(info.duration || 24)}m</span>
            </div>

            ${info.clear_logo
              ? `<img class="y-detail-logo" src="${escapeHtml(info.clear_logo)}" alt="${escapeHtml(title)}" />`
              : `<h1 class="y-detail-title">${escapeHtml(title)}</h1>`
            }
            ${altTitle ? `<p class="y-detail-alt">${escapeHtml(altTitle)}</p>` : ''}

            <div class="y-detail-actions">
              <span id="det-watch-btn"></span>
              <span id="det-wl-btn"></span>
              ${info.trailer_embed ? `<span id="det-trailer-btn"></span>` : ''}
              <span id="det-share-btn"></span>
            </div>

            <div class="y-detail-genres" id="det-genres"></div>

            <div class="y-synopsis-box">
              <p id="det-desc" class="y-synopsis is-clamped">${escapeHtml(info.description || 'No synopsis available.')}</p>
              ${(info.description || '').length > 320 ? `<button type="button" class="y-link-btn" id="det-desc-toggle">Read more</button>` : ''}
            </div>
          </div>
        </div>
      </section>

      ${info.relations?.length ? `
        <section class="y-section">
          <div class="y-section-head">
            <div>
              <span class="y-eyebrow">Franchise &amp; Chronology</span>
              <h2>Related Seasons &amp; Movies</h2>
            </div>
          </div>
          <div class="y-poster-grid y-poster-grid-sm" id="det-relations-grid"></div>
        </section>
      ` : ''}

      <section class="y-section" id="det-episodes-sec">
        <div class="y-section-head y-ep-header">
          <div>
            <span class="y-eyebrow">Stream</span>
            <h2>Episodes (${episodes.length})</h2>
          </div>
          <div class="y-ep-toolbar">
            <div id="det-ep-search" style="min-width:13rem"></div>
            <div id="det-ep-view-mode"></div>
          </div>
        </div>
        <div class="y-chip-row" id="det-ep-ranges"></div>
        <div id="det-ep-container" class="y-ep-grid"></div>
      </section>

      ${info.recommendations?.length ? `
        <section class="y-section">
          <div class="y-section-head">
            <div>
              <span class="y-eyebrow">Recommendations</span>
              <h2>More Like This</h2>
            </div>
          </div>
          <div class="y-poster-grid" id="det-recs-grid"></div>
        </section>
      ` : ''}
    </div>
  `;

  // Primary Watch / Resume button
  scope.button(container.querySelector('#det-watch-btn'), {
    label: hist ? `Resume Episode ${resumeEp}` : 'Watch Episode 1',
    icon: ICONS.play,
    variant: 'filled',
    size: 'm',
    href: href(`/watch/${info.id}/${resumeEp}`)
  });

  // Library button (live updates when edited)
  const wlSlot = container.querySelector('#det-wl-btn');
  let wlBtnScope = null;
  const mountWlBtn = () => {
    wlBtnScope?.destroy();
    wlBtnScope = createScope();
    wlSlot.innerHTML = '';
    const entry = getWatchlistEntry(info.id);
    const labelObj = WATCH_STATUSES.find((s) => s.value === entry?.watch_status);
    wlBtnScope.button(wlSlot, {
      label: entry ? (labelObj?.label || 'In Library') : 'Add to Library',
      icon: entry ? ICONS.bookmarkCheck : ICONS.bookmarkAdd,
      variant: entry ? 'tonal' : 'outlined',
      size: 'm',
      onclick: () => openWatchlistDialog(info, mountWlBtn)
    });
  };
  mountWlBtn();
  scope.onCleanup(() => wlBtnScope?.destroy());

  if (info.trailer_embed) {
    scope.button(container.querySelector('#det-trailer-btn'), {
      label: 'Trailer',
      icon: ICONS.movie,
      variant: 'outlined',
      size: 'm',
      onclick: () => openTrailerDialog(info)
    });
  }

  scope.button(container.querySelector('#det-share-btn'), {
    icon: ICONS.share,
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

  // Synopsis expand toggle
  const descToggle = container.querySelector('#det-desc-toggle');
  const descEl = container.querySelector('#det-desc');
  descToggle?.addEventListener('click', () => {
    const clamped = descEl.classList.toggle('is-clamped');
    descToggle.textContent = clamped ? 'Read more' : 'Show less';
  });

  // Relations
  if (info.relations?.length) {
    const relGrid = container.querySelector('#det-relations-grid');
    info.relations.slice(0, 10).forEach((rel) => {
      relGrid.appendChild(createAnimeCardElement(rel, scope, { relationBadge: rel.relation_type }));
    });
  }

  // Episodes browser (with range chunks of 50 + search + grid/list toggle)
  const CHUNK = 50;
  let epRangeIdx = Math.floor((resumeEp - 1) / CHUNK);
  let epFilter = '';
  let epLayout = episodes.length > 36 ? 'compact' : 'grid'; // 'grid' | 'compact'
  let rangeScope = null;
  let modeScope = null;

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
          icon: ICONS.gridView,
          variant: epLayout === 'grid' ? 'filled' : 'tonal',
          size: 'xs',
          title: 'Rich episode cards',
          onclick: () => { epLayout = 'grid'; renderModeButtons(); renderEpisodes(); }
        });
        sub.button(s2, {
          icon: ICONS.viewList,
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
      epContainer.innerHTML = `<p class="y-muted">No matching episodes.</p>`;
      return;
    }

    if (epLayout === 'compact') {
      epContainer.className = 'y-ep-number-grid';
      epContainer.innerHTML = visible.map((ep) => {
        const prog = getEpisodeProgress(info.id, ep.ep_num);
        return `
          <a class="y-ep-num-tile ${prog.watched ? 'is-watched' : ''} ${ep.ep_num === resumeEp && hist ? 'is-current' : ''}"
             href="${escapeHtml(href(`/watch/${info.id}/${ep.ep_num}`))}"
             title="${escapeHtml(ep.name || `Episode ${ep.ep_num}`)}">
            <span>${ep.ep_num}</span>
          </a>
        `;
      }).join('');
      return;
    }

    epContainer.className = 'y-ep-grid';
    epContainer.innerHTML = visible.map((ep) => {
      const prog = getEpisodeProgress(info.id, ep.ep_num);
      const pct = prog.duration > 0 ? Math.min(100, Math.round((prog.progress / prog.duration) * 100)) : 0;
      const thumb = ep.img || info.banner || info.poster || '';
      return `
        <a class="y-ep-card ${prog.watched ? 'is-watched' : ''}" href="${escapeHtml(href(`/watch/${info.id}/${ep.ep_num}`))}">
          <div class="y-ep-thumb">
            ${thumb ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy" />` : ''}
            <span class="y-pill y-pill-lavender y-ep-num-badge">EP ${ep.ep_num}</span>
            ${prog.watched ? `<span class="y-ep-watched-tag">${svgIcon(ICONS.check, 13)} Watched</span>` : ''}
            ${pct > 0 ? `<div class="y-card-progress"><div class="y-card-progress-fill" style="width:${pct}%"></div></div>` : ''}
          </div>
          <div class="y-ep-body">
            <h4>${escapeHtml(ep.name || `Episode ${ep.ep_num}`)}</h4>
            ${ep.desc ? `<p>${escapeHtml(ep.desc)}</p>` : `<p class="y-muted">${ep.runtime || 24} min</p>`}
          </div>
        </a>
      `;
    }).join('');
  };

  scope.textField(container.querySelector('#det-ep-search'), {
    label: 'Jump to episode…',
    value: '',
    leadingIcon: ICONS.search,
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
  });

  // Recommendations
  if (info.recommendations?.length) {
    const recGrid = container.querySelector('#det-recs-grid');
    info.recommendations.slice(0, 12).forEach((rec) => {
      recGrid.appendChild(createAnimeCardElement(rec, scope));
    });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. WATCH ROOM VIEW (Native HLS/MP4 + Multi-Server + Episodes + Comments)
// ═══════════════════════════════════════════════════════════════════════════
export async function renderWatchPage(container, scope, route) {
  const animeId = route.params.id;
  const epNum = Math.max(1, Number(route.params.ep) || 1);
  const settings = getSettings();

  let activeAudio = route.query.get('audio') || settings.source_type || 'sub';
  let activeServer = route.query.get('server') || settings.default_server || 'bee';
  let theaterMode = false;

  container.innerHTML = `
    <div class="y-page y-watch-page" id="watch-root">
      <div class="y-watch-layout">
        <div class="y-watch-primary">
          <div class="y-player-ambient-wrap ${settings.ambient_mode ? 'is-ambient' : ''}" id="yayaya-player-stage">
            <div class="y-ambient-glow" id="watch-ambient-glow"></div>
            <div class="y-player-box" id="watch-player-box">
              <div class="y-center-loader" id="watch-player-loader"></div>
            </div>
          </div>

          <section class="y-watch-deck">
            <div class="y-watch-deck-top">
              <div class="y-ep-nav-btns">
                <span id="watch-prev-btn"></span>
                <div class="y-now-playing-label">
                  <span class="y-eyebrow">Now Playing</span>
                  <strong id="watch-ep-title">Episode ${epNum}</strong>
                </div>
                <span id="watch-next-btn"></span>
              </div>
              <div class="y-watch-toggles" id="watch-quick-toggles"></div>
            </div>

            <div class="y-server-bar">
              <div class="y-audio-switch" id="watch-audio-switch"></div>
              <div class="y-server-chips" id="watch-server-chips"></div>
            </div>
          </section>

          <section class="y-watch-meta-card" id="watch-meta-card">
            <div class="y-shimmer" style="height:5.5rem;border-radius:var(--m3-shape-large)"></div>
          </section>

          <section class="y-comments-section" id="watch-comments">
            <div class="y-section-head">
              <div>
                <span class="y-eyebrow">Community</span>
                <h2 id="watch-comments-heading">Episode ${epNum} Discussion</h2>
              </div>
            </div>
            <div class="y-comment-composer" id="comment-composer"></div>
            <div class="y-comment-list" id="comment-list"></div>
          </section>
        </div>

        <aside class="y-watch-sidebar">
          <div class="y-ep-panel">
            <div class="y-ep-panel-head">
              <h3>Episodes</h3>
              <span class="y-muted" id="watch-ep-count">…</span>
            </div>
            <div id="watch-ep-search" class="y-ep-panel-search"></div>
            <div id="watch-ep-ranges" class="y-chip-row y-ep-panel-ranges"></div>
            <div id="watch-ep-list" class="y-ep-panel-list"></div>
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
    playerHandle?.destroy();
    playerHandle = null;

    const box = container.querySelector('#watch-player-box');
    box.innerHTML = `<div class="y-center-loader" id="watch-stream-spin"></div>`;
    const spinScope = createScope();
    spinScope.loader(box.querySelector('#watch-stream-spin'), 48, true);

    const curSettings = getSettings();
    const res = await resolveStream(animeId, epNum, activeAudio, activeServer, {
      startAt: savedProg.progress,
      autoplay: curSettings.autoplay,
      autoskip_intro: curSettings.autoskip_intro,
      autoskip_outro: curSettings.autoskip_outro
    });
    spinScope.destroy();
    if (scope.destroyed || seq !== streamSeq) return;

    // If initial server failed (e.g. Bee has no stream for this ep), auto-try Cloud -> Mega -> Zoro!
    if ((!res || !res.ok) && tryAutoFallback) {
      const fallbackOrder = ['cloud', 'mega', 'zoro', 'adp'].filter((s) => s !== activeServer);
      for (const candidate of fallbackOrder) {
        const fb = await resolveStream(animeId, epNum, activeAudio, candidate, {
          startAt: savedProg.progress,
          autoplay: curSettings.autoplay,
          autoskip_intro: curSettings.autoskip_intro,
          autoskip_outro: curSettings.autoskip_outro
        });
        if (scope.destroyed || seq !== streamSeq) return;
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

  const mountResolvedStream = (streamObj) => {
    const box = container.querySelector('#watch-player-box');
    const maxEp = episodesList.length || Number(animeInfo?.total_eps) || 9999;
    playerHandle = mountPlayer(box, {
      stream: streamObj,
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
      onStreamError: () => {
        const order = servers.map((s) => s.id);
        const nextIdx = (order.indexOf(activeServer) + 1) % order.length;
        activeServer = order[nextIdx];
        renderServerControls();
        toast(`Trying ${servers[nextIdx].name} server…`);
        loadStream(false);
      }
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
      icon: ICONS.skipPrev,
      variant: 'tonal',
      size: 'xs',
      disabled: epNum <= 1,
      title: 'Previous episode',
      onclick: () => goEpisode(epNum - 1)
    });

    controlsScope.button(nextSlot, {
      icon: ICONS.skipNext,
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
        icon: ICONS.cinema,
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
          container.querySelector('#yayaya-player-stage')?.classList.toggle('is-ambient', next);
          renderServerControls();
        }
      }
    ].forEach((t) => {
      const s = document.createElement('span');
      togglesWrap.appendChild(s);
      controlsScope.chip(s, {
        label: t.label,
        icon: t.icon || null,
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
          icon: ICONS.subtitles,
          variant: activeAudio === 'sub' ? 'filled' : 'tonal',
          size: 'xs',
          onclick: () => {
            if (activeAudio === 'sub') return;
            activeAudio = 'sub';
            updateSettings({ source_type: 'sub' });
            renderServerControls();
            loadStream(true);
          }
        });
        sub.button(sDub, {
          label: 'DUB',
          icon: ICONS.mic,
          variant: activeAudio === 'dub' ? 'filled' : 'tonal',
          size: 'xs',
          onclick: () => {
            if (activeAudio === 'dub') return;
            activeAudio = 'dub';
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
        icon: ICONS.dns,
        variant: 'input',
        selected: activeServer === srv.id,
        title: srv.tip,
        onclick: () => {
          if (activeServer === srv.id) return;
          activeServer = srv.id;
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
  const epCountEl = container.querySelector('#watch-ep-count');
  if (epCountEl) epCountEl.textContent = `${episodesList.length} eps`;

  const SIDEBAR_CHUNK = 50;
  let sbRangeIdx = Math.floor((epNum - 1) / SIDEBAR_CHUNK);
  let sbSearch = '';
  let sbRangeScope = null;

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

    sbListWrap.innerHTML = list.map((e) => {
      const isCurrent = Number(e.ep_num) === epNum;
      const prog = getEpisodeProgress(animeId, e.ep_num);
      return `
        <a href="${escapeHtml(href(`/watch/${animeId}/${e.ep_num}`))}"
           class="y-sb-ep ${isCurrent ? 'is-active' : ''} ${prog.watched ? 'is-watched' : ''}"
           data-ep="${e.ep_num}">
          <span class="y-sb-ep-num">${e.ep_num}</span>
          <span class="y-sb-ep-name">${escapeHtml(e.name || `Episode ${e.ep_num}`)}</span>
          ${isCurrent ? `<span class="y-sb-playing">${svgIcon(ICONS.play, 16)}</span>` : (prog.watched ? `<span class="y-sb-check">${svgIcon(ICONS.check, 14)}</span>` : '')}
        </a>
      `;
    }).join('');

    requestAnimationFrame(() => {
      const activeNode = sbListWrap.querySelector('.is-active');
      activeNode?.scrollIntoView({ block: 'nearest' });
    });
  };

  scope.textField(container.querySelector('#watch-ep-search'), {
    label: 'Filter episodes…',
    value: '',
    leadingIcon: ICONS.search,
    oninput: (val) => {
      sbSearch = val;
      renderSidebarRanges();
      renderSidebarEpisodes();
    }
  });

  renderSidebarRanges();
  renderSidebarEpisodes();

  // Populate Watch Metadata & Action Card (Like, Views, Download, Library, Share, Seasons)
  const metaCard = container.querySelector('#watch-meta-card');
  const epTargetKey = `${animeId}_ep_${epNum}`;
  let metaScope = createScope();

  const renderMetaCard = async () => {
    metaCard.innerHTML = `
      <div class="y-watch-anime-row">
        <a href="${escapeHtml(href(`/anime/${animeId}`))}" class="y-watch-mini-poster">
          ${animeInfo.poster ? `<img src="${escapeHtml(animeInfo.poster)}" alt="${escapeHtml(animeTitle)}" />` : ''}
        </a>
        <div class="y-watch-anime-text">
          <a href="${escapeHtml(href(`/anime/${animeId}`))}" class="y-watch-anime-title">${escapeHtml(animeTitle)}</a>
          <p class="y-muted">
            ${escapeHtml([animeInfo.format || 'TV', animeInfo.year, animeInfo.status === 'RELEASING' ? 'Airing' : 'Finished'].filter(Boolean).join(' · '))}
            <span id="watch-views-pill"></span>
          </p>
          ${animeInfo.seasons?.length > 1 ? `
            <div class="y-seasons-strip">
              ${animeInfo.seasons.slice(0, 8).map((s) => `
                <a href="${escapeHtml(href(`/anime/${s.id}`))}" class="y-season-pill ${String(s.id) === String(animeId) ? 'is-current' : ''}">
                  ${escapeHtml(s.relation || getTitle(s))}
                </a>
              `).join('')}
            </div>
          ` : ''}
        </div>
        <div class="y-watch-action-btns">
          <span id="watch-like-btn"></span>
          <span id="watch-dl-btn"></span>
          <span id="watch-wl-btn"></span>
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
        icon: ICONS.thumbUp,
        variant: liked ? 'filled' : 'tonal',
        size: 'xs',
        onclick: async () => {
          const next = await toggleReaction(epTargetKey, 'episode', getUser()?.id || 'usr_yayaya_guest');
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
      icon: ICONS.download,
      variant: 'tonal',
      size: 'xs',
      onclick: async () => {
        const links = await getDownloadLinks(animeId, epNum, activeAudio);
        openM3Dialog({
          headline: `Download Episode ${epNum}`,
          icon: ICONS.download,
          renderBody: (el) => {
            el.innerHTML = `
              <div class="y-dl-links">
                ${links.map((l) => `
                  <a class="y-dl-row" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer" data-external>
                    <span>${escapeHtml(l.name)}</span>
                    ${svgIcon(ICONS.openInNew, 18)}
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

    const wlSaved = getWatchlistEntry(animeId);
    metaScope.button(metaCard.querySelector('#watch-wl-btn'), {
      label: wlSaved ? 'Saved' : 'Library',
      icon: wlSaved ? ICONS.bookmarkCheck : ICONS.bookmarkAdd,
      variant: 'outlined',
      size: 'xs',
      onclick: () => openWatchlistDialog(animeInfo)
    });

    metaScope.button(metaCard.querySelector('#watch-share-btn'), {
      icon: ICONS.share,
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
    <div id="cm-gif-preview" class="y-gif-preview" hidden></div>
    <div class="y-cm-footer">
      <label class="y-switch-label"><span id="cm-spoiler-sw"></span> <span>Spoiler</span></label>
      <span id="cm-gif-btn"></span>
      <span class="y-muted y-hide-xs" style="font-size:0.78rem">Tip: write <code>04:20</code> for clickable timestamps</span>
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
      <button type="button" class="y-gif-remove" aria-label="Remove GIF">${svgIcon(ICONS.close, 16)}</button>
    `;
    gifPreview.querySelector('.y-gif-remove')?.addEventListener('click', () => {
      draftGif = '';
      updateGifPreview();
    });
  };

  scope.button(composerEl.querySelector('#cm-gif-btn'), {
    label: 'GIF',
    icon: ICONS.gif,
    variant: 'tonal',
    size: 'xs',
    onclick: () => {
      openM3Dialog({
        headline: 'Choose a Reaction GIF',
        icon: ICONS.gif,
        renderBody: (bodyEl, dScope, close) => {
          bodyEl.innerHTML = `
            <div id="gif-q-slot" style="margin-bottom:0.75rem"></div>
            <div id="gif-grid" class="y-gif-grid"></div>
          `;
          const grid = bodyEl.querySelector('#gif-grid');
          const loadGifs = async (q = '') => {
            const urls = await searchGifs(q);
            grid.innerHTML = urls.map((u) => `
              <button type="button" class="y-gif-pick" data-gif="${escapeHtml(u)}">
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
            leadingIcon: ICONS.search,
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
    icon: ICONS.comment,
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
          user: getUser()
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
      listEl.innerHTML = `<p class="y-muted" style="padding:1rem 0">No comments yet — be the first to start the discussion!</p>`;
      return;
    }

    const hideSpoilersDefault = getSettings().hide_spoilers;
    const curUserId = getUser()?.id || ('usr_yayaya_' + (localStorage.getItem('yayaya_anon_id') || ''));

    listEl.innerHTML = threads.map((th) => {
      const shouldBlur = th.spoiler && hideSpoilersDefault;
      return `
        <article class="y-thread-item" data-th-id="${escapeHtml(th.id)}">
          <div class="y-thread-avatar">
            ${th.user.avatar
              ? `<img src="${escapeHtml(th.user.avatar)}" alt="" />`
              : `<span>${escapeHtml((th.user.name || 'U')[0].toUpperCase())}</span>`
            }
          </div>
          <div class="y-thread-content">
            <div class="y-thread-meta">
              <strong>${escapeHtml(th.user.name)}</strong>
              <span>${escapeHtml(timeAgo(th.created_at))}</span>
              ${th.spoiler ? `<span class="y-pill y-pill-accent">Spoiler</span>` : ''}
            </div>
            <div class="y-thread-body ${shouldBlur ? 'is-blurred' : ''}">
              ${th.text ? `<p>${renderCommentBodyHtml(th.text)}</p>` : ''}
              ${th.gif ? `<img class="y-thread-gif" src="${escapeHtml(th.gif)}" alt="GIF" loading="lazy" />` : ''}
            </div>
            <div class="y-thread-actions">
              <button type="button" class="y-th-act ${th.reaction === 'like' ? 'is-liked' : ''}" data-like="${escapeHtml(th.id)}">
                ${svgIcon(ICONS.thumbUp, 14)} <span>${th.likes || 0}</span>
              </button>
              ${th.user.id === curUserId ? `
                <button type="button" class="y-th-act" data-del="${escapeHtml(th.id)}">
                  ${svgIcon(ICONS.delete, 14)} Delete
                </button>
              ` : ''}
            </div>
            ${th.replies?.length ? `
              <div class="y-thread-replies">
                ${th.replies.map((rep) => `
                  <div class="y-reply-row">
                    <strong>${escapeHtml(rep.user.name)}</strong>
                    <span class="y-muted">· ${escapeHtml(timeAgo(rep.created_at))}</span>
                    <p>${renderCommentBodyHtml(rep.text)}</p>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        </article>
      `;
    }).join('');

    listEl.querySelectorAll('.y-thread-body.is-blurred').forEach((b) => {
      b.addEventListener('click', () => b.classList.remove('is-blurred'));
    });

    listEl.querySelectorAll('[data-like]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.like;
        const th = threads.find((t) => String(t.id) === String(id));
        if (!th) return;
        const next = await toggleReaction(id, 'thread', curUserId || 'usr_yayaya_guest');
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
// 6. MY LIBRARY / WATCHLIST VIEW
// ═══════════════════════════════════════════════════════════════════════════
export async function renderWatchlistPage(container, scope) {
  setDocTitle('My Library');

  let activeTab = 'all';
  let searchQuery = '';
  let sortMode = 'updated';
  let gridScope = null;
  let headerScope = null;

  container.innerHTML = `
    <div class="y-page y-library-page">
      <section class="y-library-hero" id="lib-hero"></section>

      <div class="y-lib-controls">
        <div id="lib-tabs" class="y-tabs-wrap"></div>
        <div class="y-lib-filters">
          <div id="lib-search" style="flex:1;min-width:13rem"></div>
          <div id="lib-sort" style="min-width:11rem"></div>
        </div>
      </div>

      <div class="y-lib-grid" id="lib-grid"></div>
    </div>
  `;

  const renderHero = () => {
    headerScope?.destroy();
    headerScope = createScope();
    const list = getWatchlist();
    const user = getUser();
    const totalEps = list.reduce((acc, x) => acc + (Number(x.progress) || 0), 0);
    const scored = list.filter((x) => Number(x.score) > 0);
    const meanScore = scored.length
      ? (scored.reduce((acc, x) => acc + Number(x.score), 0) / scored.length).toFixed(1)
      : '—';

    const hero = container.querySelector('#lib-hero');
    hero.innerHTML = `
      <div class="y-lib-hero-left">
        ${user?.avatar
          ? `<img src="${escapeHtml(user.avatar)}" alt="" class="y-lib-avatar" />`
          : `<div class="y-lib-avatar y-avatar-fallback">${svgIcon(ICONS.bookmark, 28)}</div>`
        }
        <div>
          <span class="y-eyebrow">${user ? 'AniList Connected' : 'Local Library'}</span>
          <h1>${escapeHtml(user ? `${user.display_name}'s Library` : 'My Anime Library')}</h1>
        </div>
      </div>
      <div class="y-lib-stats">
        <div class="y-stat-chip"><strong>${list.length}</strong><span>Saved</span></div>
        <div class="y-stat-chip"><strong>${totalEps}</strong><span>Eps Seen</span></div>
        <div class="y-stat-chip"><strong>${meanScore}</strong><span>Avg Score</span></div>
      </div>
      <div id="lib-anilist-btn"></div>
    `;

    headerScope.button(hero.querySelector('#lib-anilist-btn'), {
      label: user ? 'AniList Sync' : 'Import / Sync AniList',
      icon: ICONS.sync,
      variant: user ? 'tonal' : 'filled',
      size: 's',
      onclick: () => openAniListDialog(() => { renderHero(); renderList(); })
    });
  };

  const renderList = () => {
    gridScope?.destroy();
    gridScope = createScope();
    const grid = container.querySelector('#lib-grid');
    let items = getWatchlist();

    if (activeTab !== 'all') {
      items = items.filter((x) => x.watch_status === activeTab);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      items = items.filter((x) => getTitle(x.anime_info || x).toLowerCase().includes(q));
    }

    items = items.slice().sort((a, b) => {
      if (sortMode === 'score') return (Number(b.score) || 0) - (Number(a.score) || 0);
      if (sortMode === 'title') return getTitle(a.anime_info || a).localeCompare(getTitle(b.anime_info || b));
      if (sortMode === 'progress') return (Number(b.progress) || 0) - (Number(a.progress) || 0);
      return new Date(b.updated_at || 0) - new Date(a.updated_at || 0);
    });

    if (!items.length) {
      grid.innerHTML = `
        <div class="y-empty-state" style="grid-column:1/-1">
          <div class="y-empty-icon">${svgIcon(ICONS.bookmarkAdd, 36)}</div>
          <h3>${getWatchlist().length ? 'Nothing in this status tab' : 'Your library is empty'}</h3>
          <p class="y-muted">Bookmark shows while browsing or import your AniList collection in one click.</p>
          <div id="lib-empty-cta" style="margin-top:1rem;display:flex;gap:0.75rem;justify-content:center;flex-wrap:wrap"></div>
        </div>
      `;
      const cta = grid.querySelector('#lib-empty-cta');
      const s1 = document.createElement('span');
      const s2 = document.createElement('span');
      cta.append(s1, s2);
      gridScope.button(s1, { label: 'Browse Anime', icon: ICONS.explore, variant: 'filled', href: href('/browse') });
      gridScope.button(s2, { label: 'Import AniList', icon: ICONS.sync, variant: 'tonal', onclick: () => openAniListDialog(() => { renderHero(); renderList(); }) });
      return;
    }

    grid.innerHTML = '';
    items.forEach((entry) => {
      const info = entry.anime_info || { id: entry.anime_id, title: { english: 'Anime' } };
      const title = getTitle(info);
      const poster = info.poster || info.cover_image?.large || '';
      const totalEps = Number(info.episodes) || 0;
      const prog = Number(entry.progress) || 0;
      const pct = totalEps > 0 ? Math.min(100, Math.round((prog / totalEps) * 100)) : 0;
      const stLabel = WATCH_STATUSES.find((s) => s.value === entry.watch_status)?.label || entry.watch_status;

      const card = document.createElement('article');
      card.className = 'y-lib-card';
      card.innerHTML = `
        <a href="${escapeHtml(href(`/anime/${entry.anime_id}`))}" class="y-lib-poster">
          ${poster ? `<img src="${escapeHtml(poster)}" alt="${escapeHtml(title)}" loading="lazy" />` : `<div class="y-card-poster-empty">${svgIcon(ICONS.tv, 28)}</div>`}
        </a>
        <div class="y-lib-body">
          <div class="y-lib-badges">
            <span class="y-pill y-pill-lavender">${escapeHtml(stLabel)}</span>
            ${entry.score > 0 ? `<span class="y-pill y-pill-score">${svgIcon(ICONS.star, 12)} ${entry.score}/10</span>` : ''}
          </div>
          <a href="${escapeHtml(href(`/anime/${entry.anime_id}`))}" class="y-lib-title">${escapeHtml(title)}</a>
          <div class="y-lib-prog-row">
            <span>Progress: <strong>${prog}</strong>${totalEps ? ` / ${totalEps}` : ' eps'}</span>
            <button type="button" class="y-plus-ep" title="Increment +1 episode">+1 EP</button>
          </div>
          ${totalEps > 0 ? `<div class="y-lib-bar"><div style="width:${pct}%"></div></div>` : ''}
          ${entry.notes ? `<p class="y-lib-notes">"${escapeHtml(entry.notes)}"</p>` : ''}
          <div class="y-lib-actions">
            <span class="lib-watch-slot"></span>
            <span class="lib-edit-slot"></span>
          </div>
        </div>
      `;

      card.querySelector('.y-plus-ep')?.addEventListener('click', async () => {
        const nextProg = totalEps > 0 ? Math.min(totalEps, prog + 1) : prog + 1;
        const autoComplete = totalEps > 0 && nextProg >= totalEps ? 'completed' : entry.watch_status;
        await upsertWatchlist(info, { progress: nextProg, watch_status: autoComplete });
      });

      gridScope.button(card.querySelector('.lib-watch-slot'), {
        label: prog > 0 ? `Ep ${Math.min(totalEps || 9999, prog + 1)}` : 'Watch',
        icon: ICONS.play,
        variant: 'filled',
        size: 'xs',
        href: href(`/watch/${entry.anime_id}/${Math.max(1, prog || 1)}`)
      });

      gridScope.button(card.querySelector('.lib-edit-slot'), {
        label: 'Edit',
        icon: ICONS.tune,
        variant: 'tonal',
        size: 'xs',
        onclick: () => openWatchlistDialog(info)
      });

      grid.appendChild(card);
    });
  };

  scope.tabs(container.querySelector('#lib-tabs'), {
    tab: 'all',
    items: [
      { name: 'All', value: 'all' },
      ...WATCH_STATUSES.map((s) => ({ name: s.label, value: s.value }))
    ],
    onchange: (val) => { activeTab = val; renderList(); }
  });

  scope.textField(container.querySelector('#lib-search'), {
    label: 'Filter library…',
    value: '',
    leadingIcon: ICONS.search,
    oninput: (v) => { searchQuery = v; renderList(); }
  });

  scope.select(container.querySelector('#lib-sort'), {
    label: 'Sort By',
    value: 'updated',
    options: [
      { value: 'updated', text: 'Recently Updated' },
      { value: 'score', text: 'My Score' },
      { value: 'progress', text: 'Progress' },
      { value: 'title', text: 'Title A–Z' }
    ],
    onchange: (v) => { sortMode = v; renderList(); }
  });

  renderHero();
  renderList();

  const unsubWl = subscribe('watchlist', () => { renderHero(); renderList(); });
  const unsubAuth = subscribe('auth', () => { renderHero(); renderList(); });

  scope.onCleanup(() => {
    unsubWl();
    unsubAuth();
    gridScope?.destroy();
    headerScope?.destroy();
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 7. WATCH HISTORY VIEW
// ═══════════════════════════════════════════════════════════════════════════
export async function renderHistoryPage(container, scope) {
  setDocTitle('Watch History');
  let filterText = '';
  let listScope = null;

  container.innerHTML = `
    <div class="y-page y-history-page">
      <header class="y-page-header">
        <div>
          <span class="y-eyebrow">Playback Log</span>
          <h1>Watch History</h1>
        </div>
        <div id="hist-clear-slot"></div>
      </header>

      <div id="hist-search" style="max-width:24rem;margin-bottom:1.25rem"></div>
      <div class="y-hist-list" id="hist-list"></div>
    </div>
  `;

  scope.button(container.querySelector('#hist-clear-slot'), {
    label: 'Clear History',
    icon: ICONS.delete,
    variant: 'tonal',
    size: 'xs',
    onclick: () => {
      if (!getHistory().length) return toast('History is already empty');
      openM3Dialog({
        headline: 'Clear all watch history?',
        icon: ICONS.delete,
        renderBody: (el) => {
          el.innerHTML = `<p class="y-muted">This removes your saved playback timestamps on this device. Your Library is not affected.</p>`;
        },
        renderButtons: (el, sc, close) => {
          const s1 = document.createElement('span');
          const s2 = document.createElement('span');
          el.append(s1, s2);
          sc.button(s1, { label: 'Cancel', variant: 'text', onclick: close });
          sc.button(s2, {
            label: 'Clear All',
            variant: 'filled',
            onclick: () => {
              clearHistory();
              toast('Watch history cleared');
              close();
            }
          });
        }
      });
    }
  });

  scope.textField(container.querySelector('#hist-search'), {
    label: 'Filter history…',
    value: '',
    leadingIcon: ICONS.search,
    oninput: (v) => { filterText = v; renderRows(); }
  });

  const renderRows = () => {
    listScope?.destroy();
    listScope = createScope();
    const wrap = container.querySelector('#hist-list');
    let list = getHistory();
    if (filterText.trim()) {
      const q = filterText.trim().toLowerCase();
      list = list.filter((x) => getTitle(x.title_obj ? { title: x.title_obj } : x).toLowerCase().includes(q));
    }

    if (!list.length) {
      wrap.innerHTML = `
        <div class="y-empty-state">
          <div class="y-empty-icon">${svgIcon(ICONS.history, 36)}</div>
          <h3>No watch history yet</h3>
          <p class="y-muted">Episodes you watch will automatically save your progress here.</p>
          <div id="hist-go-home" style="margin-top:1rem"></div>
        </div>
      `;
      listScope.button(wrap.querySelector('#hist-go-home'), {
        label: 'Explore Anime',
        icon: ICONS.explore,
        variant: 'filled',
        href: href('/')
      });
      return;
    }

    wrap.innerHTML = '';
    list.forEach((item) => {
      const title = getTitle(item.title_obj ? { title: item.title_obj } : item);
      const pct = item.duration > 0 ? Math.min(100, Math.round((item.progress / item.duration) * 100)) : 0;
      const watchedCount = item.eps ? Object.values(item.eps).filter((e) => e?.watched).length : 0;

      const row = document.createElement('article');
      row.className = 'y-hist-row';
      row.innerHTML = `
        <a href="${escapeHtml(href(`/watch/${item.anime_id}/${item.ep_num || 1}`))}" class="y-hist-thumb">
          <img src="${escapeHtml(item.banner || item.img || '')}" alt="${escapeHtml(title)}" loading="lazy" />
          <span class="y-pill y-pill-lavender y-cw-ep">EP ${escapeHtml(item.ep_num || 1)}</span>
          <div class="y-cw-bar"><div style="width:${pct}%"></div></div>
        </a>
        <div class="y-hist-info">
          <a href="${escapeHtml(href(`/anime/${item.anime_id}`))}" class="y-hist-title">${escapeHtml(title)}</a>
          <p class="y-muted">
            ${formatDuration(item.progress)} / ${formatDuration(item.duration)}
            ${watchedCount > 0 ? ` · ${watchedCount} ep${watchedCount > 1 ? 's' : ''} completed` : ''}
            ${item.updated_at ? ` · ${timeAgo(item.updated_at)}` : ''}
          </p>
        </div>
        <div class="y-hist-actions">
          <span class="hist-resume"></span>
          <span class="hist-del"></span>
        </div>
      `;

      listScope.button(row.querySelector('.hist-resume'), {
        label: 'Resume',
        icon: ICONS.play,
        variant: 'filled',
        size: 'xs',
        href: href(`/watch/${item.anime_id}/${item.ep_num || 1}`)
      });

      listScope.button(row.querySelector('.hist-del'), {
        icon: ICONS.close,
        variant: 'text',
        size: 'xs',
        title: 'Remove',
        onclick: () => {
          removeHistoryItem(item.anime_id);
          toast('Removed from history');
        }
      });

      wrap.appendChild(row);
    });
  };

  renderRows();
  const unsub = subscribe('history', renderRows);
  scope.onCleanup(() => {
    unsub();
    listScope?.destroy();
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 8. SETTINGS & APPEARANCE VIEW
// ═══════════════════════════════════════════════════════════════════════════
export async function renderSettingsPage(container, scope) {
  setDocTitle('Settings');
  let innerScope = null;

  const render = () => {
    innerScope?.destroy();
    innerScope = createScope();
    const s = getSettings();
    const wispStatus = window.WispNet?.status?.() || { enabled: false, servers: [] };

    container.innerHTML = `
      <div class="y-page y-settings-page">
        <header class="y-page-header">
          <div>
            <span class="y-eyebrow">Preferences</span>
            <h1>Settings</h1>
          </div>
          <div id="set-reset-btn"></div>
        </header>

        <div class="y-settings-grid">
          <section class="y-settings-card">
            <h2>Appearance &amp; Material 3 Lavender</h2>
            <p class="y-muted">Customize yayaya's Material 3 lavender palette, density, and language.</p>

            <div class="y-set-row">
              <div>
                <strong>Color Mode</strong>
                <p class="y-muted">Light lavender, dark lavender, or follow device</p>
              </div>
              <div id="set-theme-group"></div>
            </div>

            <div class="y-set-row">
              <div>
                <strong>Component Density</strong>
                <p class="y-muted">Adjusts Material 3 <code>--density</code> spacing across controls</p>
              </div>
              <div id="set-density-group"></div>
            </div>

            <div class="y-set-row">
              <div>
                <strong>Title Language</strong>
                <p class="y-muted">Preferred display language for anime titles</p>
              </div>
              <div id="set-lang-select" style="min-width:11rem"></div>
            </div>
          </section>

          <section class="y-settings-card">
            <h2>Playback &amp; Streaming</h2>
            <p class="y-muted">Configure your default server, audio track, and player automation.</p>

            <div class="y-set-row">
              <div>
                <strong>Default Audio</strong>
                <p class="y-muted">Preferred Japanese SUB or English DUB</p>
              </div>
              <div id="set-audio-group"></div>
            </div>

            <div class="y-set-row">
              <div>
                <strong>Default Stream Server</strong>
                <p class="y-muted">Primary provider used when opening an episode</p>
              </div>
              <div id="set-server-select" style="min-width:11rem"></div>
            </div>

            <div class="y-set-switches" id="set-switches"></div>
          </section>

          <section class="y-settings-card">
            <h2>Sync, Cache &amp; Wisp Network</h2>
            <p class="y-muted">Manage AniList sync, local cache, and resilient Wisp fallback status.</p>

            <div class="y-wisp-box">
              <div>
                <strong>Wisp Fallback Tunnel</strong>
                <p class="y-muted">
                  ${wispStatus.enabled ? 'Active · Automatically routes blocked API/image requests over Wisp.' : 'Disabled'}
                </p>
                <div class="y-wisp-servers">
                  ${(wispStatus.servers || []).map((sv) => `
                    <span class="y-pill ${sv.cooling ? 'y-pill-accent' : 'y-pill-lavender'}">
                      ${escapeHtml(sv.url.replace(/^wss?:\/\//, '').replace(/\/.*$/, ''))} · ${sv.cooling ? 'Cooling' : 'Ready'}
                    </span>
                  `).join('')}
                </div>
              </div>
            </div>

            <div class="y-set-actions-row">
              <span id="set-anilist-btn"></span>
              <span id="set-clear-cache-btn"></span>
            </div>
          </section>
        </div>
      </div>
    `;

    innerScope.button(container.querySelector('#set-reset-btn'), {
      label: 'Reset Defaults',
      variant: 'text',
      size: 'xs',
      onclick: () => {
        resetSettings();
        toast('Settings restored to defaults');
        render();
      }
    });

    // Theme ConnectedButtons
    innerScope.mount(ConnectedButtons, container.querySelector('#set-theme-group'), {
      children: childrenMountSnippet((el, sub) => {
        [
          { id: 'light', label: 'Light', icon: ICONS.lightMode },
          { id: 'dark', label: 'Dark', icon: ICONS.darkMode },
          { id: 'system', label: 'Auto' }
        ].forEach((opt) => {
          const sp = document.createElement('span');
          el.appendChild(sp);
          sub.button(sp, {
            label: opt.label,
            icon: opt.icon || null,
            variant: s.theme === opt.id ? 'filled' : 'tonal',
            size: 'xs',
            onclick: () => { updateSettings({ theme: opt.id }); render(); }
          });
        });
      })
    });

    // Density ConnectedButtons
    innerScope.mount(ConnectedButtons, container.querySelector('#set-density-group'), {
      children: childrenMountSnippet((el, sub) => {
        [
          { val: 0, label: 'Default' },
          { val: -1, label: 'Compact' },
          { val: -2, label: 'Dense' }
        ].forEach((opt) => {
          const sp = document.createElement('span');
          el.appendChild(sp);
          sub.button(sp, {
            label: opt.label,
            variant: Number(s.density) === opt.val ? 'filled' : 'tonal',
            size: 'xs',
            onclick: () => { updateSettings({ density: opt.val }); render(); }
          });
        });
      })
    });

    innerScope.select(container.querySelector('#set-lang-select'), {
      label: 'Title Language',
      value: s.title_lang,
      options: [
        { value: 'english', text: 'English' },
        { value: 'romaji', text: 'Romaji' },
        { value: 'native', text: 'Native (日本語)' }
      ],
      onchange: (v) => updateSettings({ title_lang: v })
    });

    innerScope.mount(ConnectedButtons, container.querySelector('#set-audio-group'), {
      children: childrenMountSnippet((el, sub) => {
        ['sub', 'dub'].forEach((aud) => {
          const sp = document.createElement('span');
          el.appendChild(sp);
          sub.button(sp, {
            label: aud.toUpperCase(),
            variant: s.source_type === aud ? 'filled' : 'tonal',
            size: 'xs',
            onclick: () => { updateSettings({ source_type: aud }); render(); }
          });
        });
      })
    });

    innerScope.select(container.querySelector('#set-server-select'), {
      label: 'Server',
      value: s.default_server,
      options: STREAM_SERVERS.map((srv) => ({ value: srv.id, text: `${srv.name} — ${srv.tip.split('·')[0].trim()}` })),
      onchange: (v) => updateSettings({ default_server: v })
    });

    // Switches
    const swWrap = container.querySelector('#set-switches');
    [
      { key: 'autoplay', title: 'Autoplay Episodes', sub: 'Start video playback immediately when opening Watch Room' },
      { key: 'autoplay_next', title: 'Auto-Advance Next Episode', sub: 'Automatically jump to the next episode when finished' },
      { key: 'autoskip_intro', title: 'Auto-Skip Intro (OP)', sub: 'Automatically skip opening songs when timestamps exist' },
      { key: 'autoskip_outro', title: 'Auto-Skip Outro (ED)', sub: 'Automatically skip ending credits when timestamps exist' },
      { key: 'ambient_mode', title: 'Ambient Lavender / Artwork Glow', sub: 'Soft atmospheric glow behind the video player' },
      { key: 'hide_spoilers', title: 'Blur Spoiler Comments', sub: 'Require a click to reveal spoiler-tagged episode comments' },
      { key: 'pause_history', title: 'Pause Watch History', sub: 'Stop recording episodes and timestamps to local history' }
    ].forEach((row) => {
      const labelEl = document.createElement('label');
      labelEl.className = 'y-set-switch-row';
      labelEl.innerHTML = `
        <div>
          <strong>${escapeHtml(row.title)}</strong>
          <p class="y-muted">${escapeHtml(row.sub)}</p>
        </div>
        <span class="sw-slot"></span>
      `;
      swWrap.appendChild(labelEl);
      innerScope.switchControl(labelEl.querySelector('.sw-slot'), {
        checked: Boolean(s[row.key]),
        onchange: (e) => updateSettings({ [row.key]: e.target.checked })
      });
    });

    innerScope.button(container.querySelector('#set-anilist-btn'), {
      label: getUser() ? 'Manage AniList Account' : 'Connect / Import AniList',
      icon: ICONS.sync,
      variant: 'filled',
      size: 'xs',
      onclick: () => openAniListDialog(render)
    });

    innerScope.button(container.querySelector('#set-clear-cache-btn'), {
      label: 'Purge Metadata Cache',
      icon: ICONS.delete,
      variant: 'tonal',
      size: 'xs',
      onclick: () => {
        clearEngineCache();
        toast('Cached anime metadata & logos cleared!');
      }
    });
  };

  render();
  scope.onCleanup(() => innerScope?.destroy());
}

// ═══════════════════════════════════════════════════════════════════════════
// 9. NOTIFICATIONS & RELEASE ALERTS VIEW
// ═══════════════════════════════════════════════════════════════════════════
export async function renderNotificationsPage(container, scope) {
  setDocTitle('Notifications');
  container.innerHTML = `
    <div class="y-page y-notifications-page">
      <header class="y-page-header">
        <div>
          <span class="y-eyebrow">Release Feed</span>
          <h1>Notifications</h1>
        </div>
        <div id="notif-sched-btn"></div>
      </header>
      <div id="notif-list" class="y-sched-list">
        <div class="y-center-loader" id="notif-loader"></div>
      </div>
    </div>
  `;

  scope.loader(container.querySelector('#notif-loader'), 48, true);
  scope.button(container.querySelector('#notif-sched-btn'), {
    label: 'Full Schedule',
    icon: ICONS.calendar,
    variant: 'tonal',
    size: 'xs',
    href: href('/schedule')
  });

  const [schedule, recent] = await Promise.all([
    getSchedule(),
    getRecent(1, 16)
  ]);
  if (scope.destroyed) return;

  const trackedIds = new Set([
    ...getWatchlist().map((w) => String(w.anime_id)),
    ...getHistory().map((h) => String(h.anime_id))
  ]);

  const now = Date.now();
  const recentAired = schedule
    .filter((s) => s.airing_at <= now && now - s.airing_at < 72 * 3600 * 1000)
    .sort((a, b) => b.airing_at - a.airing_at);

  const feed = [];
  const seen = new Set();

  for (const item of recentAired) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    feed.push({
      id: item.id,
      title: getTitle(item),
      poster: item.poster || item.img || '',
      ep: item.episode || 1,
      when: timeAgo(item.airing_at),
      tracked: trackedIds.has(String(item.id)),
      isDub: Boolean(item.is_dub)
    });
  }

  for (const r of (recent.results || [])) {
    if (seen.has(String(r.id))) continue;
    seen.add(String(r.id));
    feed.push({
      id: r.id,
      title: getTitle(r),
      poster: r.poster || '',
      ep: r.ep_num || 1,
      when: r.aired_at ? timeAgo(r.aired_at) : 'Recently',
      tracked: trackedIds.has(String(r.id)),
      isDub: false
    });
  }

  // Put shows the user follows at the very top!
  feed.sort((a, b) => Number(b.tracked) - Number(a.tracked));

  const listEl = container.querySelector('#notif-list');
  listEl.innerHTML = '';

  if (!feed.length) {
    listEl.innerHTML = `
      <div class="y-empty-state">
        <div class="y-empty-icon">${svgIcon(ICONS.notifications, 36)}</div>
        <h3>All caught up!</h3>
        <p class="y-muted">Add airing shows to your Library to highlight new episode drops right here.</p>
      </div>
    `;
    return;
  }

  feed.slice(0, 20).forEach((n) => {
    const row = document.createElement('article');
    row.className = 'y-sched-item';
    row.innerHTML = `
      <div class="y-sched-time-col">
        <strong class="y-sched-time">${escapeHtml(n.when)}</strong>
        <span class="y-sched-countdown aired">${n.tracked ? 'Following' : 'New Drop'}</span>
      </div>
      <a href="${escapeHtml(href(`/anime/${n.id}`))}" class="y-sched-poster">
        ${n.poster ? `<img src="${escapeHtml(n.poster)}" alt="" loading="lazy" />` : ''}
      </a>
      <div class="y-sched-main">
        <a href="${escapeHtml(href(`/watch/${n.id}/${n.ep}`))}" class="y-sched-title">${escapeHtml(n.title)}</a>
        <div class="y-sched-tags">
          <span class="y-pill y-pill-lavender">Episode ${escapeHtml(n.ep)}</span>
          ${n.tracked ? `<span class="y-pill y-pill-saved">In Your List</span>` : ''}
          <span class="y-pill ${n.isDub ? 'y-pill-accent' : 'y-pill-dark'}">${n.isDub ? 'DUB' : 'SUB'}</span>
        </div>
      </div>
      <div class="y-sched-actions"></div>
    `;
    scope.button(row.querySelector('.y-sched-actions'), {
      label: 'Watch',
      icon: ICONS.play,
      variant: n.tracked ? 'filled' : 'tonal',
      size: 'xs',
      href: href(`/watch/${n.id}/${n.ep}`)
    });
    listEl.appendChild(row);
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 10. NOT FOUND VIEW
// ═══════════════════════════════════════════════════════════════════════════
export function renderNotFoundPage(container, scope) {
  setDocTitle('Page Not Found');
  container.innerHTML = `
    <div class="y-page">
      <div class="y-empty-state">
        <div class="y-empty-icon">${svgIcon(ICONS.explore, 40)}</div>
        <h1>Lost in another world?</h1>
        <p class="y-muted">We couldn't find that page on yayaya.</p>
        <div id="nf-home" style="margin-top:1rem"></div>
      </div>
    </div>
  `;
  scope.button(container.querySelector('#nf-home'), {
    label: 'Return Home',
    icon: ICONS.home,
    variant: 'filled',
    href: href('/')
  });
}
