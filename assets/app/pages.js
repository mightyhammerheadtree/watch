/**
 * zoobra — anime views (Home, Browse, Schedule, Details, Watch, History, Settings)
 * Built natively with m3svelte.js components & Material 3 dark tokens.
 */
import { ICONS, svgIcon } from './icons.js';
import {
  Card,
  M3,
  childrenMountSnippet,
  createAnimeCardElement,
  createCardElement,
  createCardSkeleton,
  createChipRow,
  createEmptyState,
  createInfoRow,
  createRail,
  createRailSkeleton,
  createScope,
  escapeHtml,
  formatDuration,
  mountM3Tabs,
  mountWithClass,
  openM3Dialog,
  rawSnippet,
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
  getSchedule,
  getServers,
  hydrateRatings,
  postThread,
  resolveStream,
  searchAnime,
  searchGifs,
  toggleReaction
} from './engine.js';
import {
  MATURITY_LEVELS,
  clearHistory,
  filterByMaturity,
  getAltTitle,
  getEpisodeProgress,
  getHistory,
  getHistoryEntry,
  getSettings,
  getTitle,
  isAllowedByMaturity,
  maturityLabel,
  removeHistoryItem,
  resetSettings,
  subscribe,
  updateSettings
} from './state.js';
import { href, navigate } from './router.js';
import { mountPlayer, renderCommentBodyHtml } from './player.js';
import { cloverSvg, setTitle } from './theme.js';
import {
  completeOnboarding,
  getMovieHistory,
  getMyList,
  getMode,
  isInMyList,
  replayOnboarding,
  setLayout,
  setMode,
  toggleMyList,
  applyLayout,
  applyMode
} from './state.js';

const { ConnectedButtons } = M3;

function setDocTitle(sub) {
  setTitle(sub);
}

// Patch rating badges in place once accurate Jikan TV/MPAA ratings load.
// Cards render instantly with Kitsu-guide fallbacks; this upgrades them.
function hydrateRatingBadges(container) {
  const pills = [...container.querySelectorAll('[data-rating-pill]')];
  if (!pills.length) return;
  // Titles whose Kitsu guide is already a full MAL rating ("PG-13 - Teens 13
  // or older") are accurate on their own — only upgrade the rough ones.
  // Cap the lookup queue: the home screen can show 90+ cards and Jikan is
  // rate-limited, so we only refine the first shelf-and-a-half.
  const ids = [...new Set(
    pills
      .filter((p) => p.dataset.ratingExact !== '1' && p.dataset.malId)
      .map((p) => p.dataset.malId)
  )].slice(0, 32);
  if (!ids.length) return;

  const apply = (id, rec) => {
    if (!rec?.label) return;
    const safeId = (typeof CSS !== 'undefined' && CSS.escape) ? CSS.escape(id) : String(id).replace(/(["\\])/g, '\\$1');
    container.querySelectorAll(`[data-rating-pill][data-mal-id="${safeId}"]`).forEach((pill) => {
      if (!pill.isConnected) return;
      const labelEl = pill.querySelector('[data-rating-label]');
      if (labelEl) labelEl.textContent = rec.label;
      if (rec.level > 0) pill.hidden = false;
      pill.dataset.ratingExact = '1';
    });
  };

  try {
    hydrateRatings(ids, apply);
  } catch {
    // Offline / rate-limited: the fallback labels stay as they are.
  }
}

// One consistent tab bar (m3svelte VariableTabs) used by every section.
function mountTabBar(navEl, items, activeValue, onChange, scope) {
  return mountM3Tabs(navEl, scope, items, activeValue, onChange);
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. HOME VIEW
// ═══════════════════════════════════════════════════════════════════════════
export async function renderHomePage(container, scope) {
  setDocTitle('');
  container.innerHTML = `
    <div class="z-page z-home">
      <div id="home-hero"><section class="z-hero-skeleton b-shimmer"></section></div>
      <div class="z-rail-stack" id="home-rails">
        ${createRailSkeleton('Trending now').outerHTML}
        ${createRailSkeleton('Top rated').outerHTML}
      </div>
    </div>
  `;

  const heroHost = container.querySelector('#home-hero');
  const railsHost = container.querySelector('#home-rails');

  // ── Hero spotlight (Hulu-style immersive art, static copy, real controls) ──
  let heroScope = null;
  let activeSlide = 0;
  let heroPaused = false;
  let spotlights = [];

  const renderHeroSlide = (idx) => {
    if (!spotlights.length || scope.destroyed) return;
    activeSlide = (idx + spotlights.length) % spotlights.length;
    const item = spotlights[activeSlide];
    heroScope?.destroy();
    heroScope = createScope();

    const title = getTitle(item);
    const desc = item.description || 'Every episode in HD, subbed and dubbed, ready when you are.';
    const hist = getHistoryEntry(item.id);
    const watchEp = hist?.ep_num || 1;
    const ratingLabel = maturityLabel(item);

    heroHost.className = 'z-hero-host';
    heroHost.innerHTML = `
      <section class="z-hero z-hero--anime" aria-roledescription="carousel">
        <div class="z-hero-art" style="background-image:url('${escapeHtml(item.banner || item.poster || '')}')"></div>
        <div class="z-hero-scrim"></div>
        <div class="z-hero-copy">
          <p class="z-hero-eyebrow">${svgIcon(ICONS.sparkles, 15)} Spotlight</p>
          ${item.clear_logo
            ? `<img class="z-hero-logo" src="${escapeHtml(item.clear_logo)}" alt="${escapeHtml(title)}" />`
            : `<h1 class="z-hero-title">${escapeHtml(title)}</h1>`}
          <div class="z-hero-meta">
            ${item.average_score ? `<span class="z-chip z-chip--score">${svgIcon(ICONS.star, 13)} ${(item.average_score / 10).toFixed(1)}</span>` : ''}
            <span class="z-chip">${escapeHtml(item.format || 'TV')}</span>
            ${item.year ? `<span class="z-chip">${escapeHtml(item.year)}</span>` : ''}
            ${item.total_eps ? `<span class="z-chip">${escapeHtml(item.total_eps)} eps</span>` : ''}
            <span class="z-chip z-chip--rating" data-rating-pill data-mal-id="${escapeHtml(item.id)}" data-rating-exact="${item.rating_exact ? '1' : '0'}" ${ratingLabel ? '' : 'hidden'}><span data-rating-label>${escapeHtml(ratingLabel)}</span></span>
          </div>
          <p class="z-hero-desc">${escapeHtml(desc)}</p>
          <div class="z-hero-actions">
            <span id="hero-watch"></span>
            <span id="hero-details"></span>
          </div>
        </div>
        <div class="z-hero-controls">
          <span class="z-hero-arrows">
            <span id="hero-prev"></span>
            <span id="hero-next"></span>
          </span>
          <div class="z-hero-dots">
            ${spotlights.map((_, i) => `<button type="button" class="z-hero-dot${i === activeSlide ? ' is-active' : ''}" data-slide="${i}" aria-label="Spotlight ${i + 1}" aria-current="${i === activeSlide ? 'true' : 'false'}"></button>`).join('')}
          </div>
        </div>
      </section>
    `;

    heroScope.button(heroHost.querySelector('#hero-watch'), {
      label: hist ? `Resume ep ${watchEp}` : 'Watch now',
      icon: ICONS.play,
      variant: 'filled',
      size: 'm',
      href: href(`/watch/${item.id}/${watchEp}`)
    });

    heroScope.button(heroHost.querySelector('#hero-details'), {
      label: 'Details',
      icon: ICONS.info,
      variant: 'tonal',
      size: 'm',
      href: href(`/anime/${item.id}`)
    });

    heroScope.button(heroHost.querySelector('#hero-prev'), {
      icon: ICONS.chevronLeft,
      variant: 'tonal',
      size: 'xs',
      title: 'Previous spotlight',
      onclick: () => renderHeroSlide(activeSlide - 1)
    });

    heroScope.button(heroHost.querySelector('#hero-next'), {
      icon: ICONS.chevronRight,
      variant: 'tonal',
      size: 'xs',
      title: 'Next spotlight',
      onclick: () => renderHeroSlide(activeSlide + 1)
    });

    heroHost.querySelectorAll('[data-slide]').forEach((dot) => {
      dot.addEventListener('click', () => renderHeroSlide(Number(dot.dataset.slide)));
    });
  };

  heroHost.addEventListener('mouseenter', () => { heroPaused = true; });
  heroHost.addEventListener('mouseleave', () => { heroPaused = false; });
  const heroTimer = setInterval(() => {
    if (!heroPaused && spotlights.length > 1) renderHeroSlide(activeSlide + 1);
  }, 9000);
  scope.onCleanup(() => {
    clearInterval(heroTimer);
    heroScope?.destroy();
  });

  // ── Rails ──
  let homeData = null;
  let recentData = null;

  const historyItems = () => getHistory().slice(0, 14);

  const renderRails = () => {
    if (scope.destroyed) return;
    railsHost.innerHTML = '';

    const hist = historyItems();
    if (hist.length) {
      railsHost.appendChild(createRail({
        title: 'Continue watching',
        subtitle: 'Jump back into the episode you left',
        seeAllHref: href('/history'),
        scope,
        items: hist.map((h) => ({
          id: String(h.anime_id || h.id),
          title: h.title_obj || h.title || 'Untitled',
          poster: h.img || h.poster || '',
          banner: h.banner || '',
          format: h.format || 'TV',
          ep_num: h.ep_num || 1
        })),
        cardOpts: (item) => {
          const entry = hist.find((h) => String(h.anime_id || h.id) === String(item.id));
          const pct = entry && entry.duration > 0 && entry.progress > 0
            ? Math.min(100, Math.round((entry.progress / entry.duration) * 100))
            : 0;
          return {
            watchDirect: true,
            epNum: item.ep_num,
            epBadge: `EP ${item.ep_num}`,
            progressPercent: pct
          };
        }
      }));
    }

    if (!homeData) return;
    const shelf = (key) => filterByMaturity(homeData[key] || []);
    const trending = shelf('trending');
    const seasonal = shelf('seasonal');
    const top = shelf('top');
    const popular = shelf('popular');
    const upcoming = shelf('upcoming');
    const fresh = (recentData?.results || []).slice(0, 14);

    if (trending.length) {
      railsHost.appendChild(createRail({
        title: 'Trending now',
        subtitle: 'What anime fans are watching this week',
        items: trending.slice(0, 16),
        seeAllHref: href('/browse?sort=TRENDING_DESC'),
        scope
      }));
      railsHost.appendChild(createRail({
        title: 'Top 10 this week',
        items: trending.slice(0, 10),
        ranked: true,
        scope
      }));
    }

    if (fresh.length) {
      railsHost.appendChild(createRail({
        title: 'Fresh episodes',
        subtitle: 'Newest simulcast drops',
        items: fresh,
        seeAllHref: href('/browse'),
        scope,
        cardOpts: (item) => ({
          watchDirect: true,
          epNum: item.ep_num || 1,
          epBadge: `EP ${item.ep_num || 1}`
      })}));
    }

    if (seasonal.length) {
      railsHost.appendChild(createRail({
        title: 'This season',
        subtitle: 'Currently airing',
        items: seasonal.slice(0, 16),
        seeAllHref: href('/browse?status=RELEASING'),
        scope
      }));
    }

    if (top.length) {
      railsHost.appendChild(createRail({
        title: 'Top rated anime',
        items: top.slice(0, 16),
        seeAllHref: href('/browse?sort=SCORE_DESC'),
        scope
      }));
    }

    if (popular.length) {
      railsHost.appendChild(createRail({
        title: 'Popular on zoobra',
        items: popular.slice(0, 16),
        seeAllHref: href('/browse?sort=POPULARITY_DESC'),
        scope
      }));
    }

    if (upcoming.length) {
      railsHost.appendChild(createRail({
        title: 'Upcoming',
        subtitle: 'Not aired yet — set a reminder in your head',
        items: upcoming.slice(0, 16),
        seeAllHref: href('/browse?status=NOT_YET_RELEASED'),
        scope
      }));
    }

    // Genre shortcuts (M3 chips)
    const chipsSection = document.createElement('section');
    chipsSection.className = 'z-rail z-rail--chips';
    chipsSection.innerHTML = `
      <div class="z-rail-head">
        <div class="z-rail-heading"><h2 class="z-rail-title">Browse by genre</h2></div>
      </div>
      <div class="z-chip-row" id="home-genres"></div>
    `;
    railsHost.appendChild(chipsSection);
    createChipRow(chipsSection.querySelector('#home-genres'), scope, BROWSE_GENRES.slice(0, 14), {
      onSelect: (genre) => navigate(href(`/browse?genres=${encodeURIComponent(genre)}`))
    });
  };

  const unsubHistory = subscribe('history', renderRails);
  scope.onCleanup(unsubHistory);

  renderRails();

  getRecent(1, 18).then((data) => {
    recentData = data;
    renderRails();
  }).catch(() => {});

  try {
    homeData = await getHome();
  } catch (err) {
    if (!scope.destroyed) {
      createEmptyState(railsHost, {
        icon: ICONS.warning,
        title: 'Could not reach the anime catalogue',
        body: 'Kitsu is not answering right now. Try again or switch to Movies.',
        actionLabel: 'Retry',
        onAction: () => navigate(href('/'))
      }, scope);
    }
    return;
  }
  if (scope.destroyed) return;

  spotlights = filterByMaturity(homeData.trending?.length ? homeData.trending : homeData.popular || []).slice(0, 7);
  renderHeroSlide(0);
  renderRails();
  hydrateRatingBadges(container);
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
    <div class="b-page b-browse-page">
      <header class="z-page-head">
        <div>
          <p class="z-eyebrow">${state.query ? 'Search' : 'Catalogue'}</p>
          <h1>${state.query ? 'Search results' : 'Browse anime'}</h1>
          <p class="z-page-sub" id="browse-status-text">Loading catalog…</p>
        </div>
        <div class="z-page-head-actions" id="browse-reset-slot">
          <span class="z-filter-toggle" id="browse-filter-toggle"></span>
        </div>
      </header>

      <section class="z-filterbar" aria-label="Filters">
        <div class="b-filter-selects">
          <div id="browse-sort"></div>
          <div id="browse-format"></div>
          <div id="browse-status"></div>
          <div id="browse-season"></div>
          <div id="browse-year"></div>
        </div>
        <div class="z-chip-row" id="browse-genres"></div>
      </section>

      <div class="z-grid" id="browse-grid" style="margin-top:1.35rem"></div>
      <div class="z-loadmore" id="browse-more-wrap" hidden>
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
      grid.innerHTML = '';
      for (let i = 0; i < 10; i++) grid.appendChild(createCardSkeleton());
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
    const list = filterByMaturity(data.results || []);

    if (!append && list.length === 0) {
      statusText.textContent = 'No matching anime found.';
      createEmptyState(grid, {
        icon: ICONS.search,
        title: 'No anime matched those filters',
        body: 'Try relaxing a genre or clearing the year/season filter.',
        actionLabel: 'Reset filters',
        onAction: () => {
          state.genres = [];
          state.year = '';
          state.season = '';
          state.status = '';
          state.format = '';
          state.sort = 'POPULARITY_DESC';
          state.page = 1;
          renderGenreChips();
          runSearch(false);
        }
      }, resultsScope);
      moreWrap.hidden = true;
      return;
    }

    list.forEach((anime) => {
      grid.appendChild(createAnimeCardElement(anime, resultsScope));
    });
    hydrateRatingBadges(container);

    const shown = grid.querySelectorAll('.z-card').length;
    statusText.textContent = data.total
      ? `Showing ${shown} of ${data.total.toLocaleString()} titles`
      : `Showing ${shown} titles`;

    moreWrap.hidden = !data.has_next_page;
  };

  // Mount controls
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

  const browseBar = container.querySelector('.z-filterbar');
  const browseToggleSlot = container.querySelector('#browse-filter-toggle');
  scope.button(browseToggleSlot, {
    label: 'Filters',
    icon: ICONS.tune,
    variant: 'tonal',
    size: 'xs',
    onclick: () => {
      const open = browseBar.classList.toggle('is-open');
      browseToggleSlot.querySelector('.m3-container')?.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  });
  browseToggleSlot.querySelector('.m3-container')?.setAttribute('aria-expanded', 'false');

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
    <div class="b-page b-schedule-page">
      <header class="b-page-header">
        <div>
          <h1>Weekly Schedule</h1>
        </div>
        <div class="b-tz-pill">${svgIcon(ICONS.calendar, 16)} <span id="sched-clock">${escapeHtml(tz)}</span></div>
      </header>

      <div class="b-sched-controls">
        <div id="sched-day-tabs" class="b-tabbar"></div>
        <div id="sched-type-chips" class="b-chip-row"></div>
      </div>

      <div id="sched-list" class="b-sched-list">
        <div class="b-center-loader" id="sched-loader"></div>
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

  const allItems = filterByMaturity(await getSchedule());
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
      createEmptyState(listEl, {
        icon: ICONS.calendar,
        title: 'No scheduled episodes for this filter',
        body: 'Pick another day of the week or switch back to All Releases.',
        actionLabel: 'Reset filter',
        onAction: () => {
          audioFilter = 'all';
          renderFilterChips();
          renderDayList();
        }
      }, listScope);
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
      const ratingLabel = maturityLabel(item);

      const row = document.createElement('article');
      row.className = 'z-sched-row';
      const host = document.createElement('span');
      host.className = 'z-sched-host';
      row.appendChild(host);

      const inner = `
        <span class="b-sched-item ${aired ? 'is-aired' : 'is-upcoming'}">
          <span class="b-sched-time-col">
            <strong class="b-sched-time">${escapeHtml(item.airing_time || 'TBA')}</strong>
            <span class="b-sched-countdown ${aired ? 'aired' : ''}">${escapeHtml(item.delayed || statusBadge)}</span>
          </span>
          <span class="b-sched-poster">
            ${item.poster || item.img ? `<img src="${escapeHtml(item.poster || item.img)}" alt="" loading="lazy" />` : ''}
          </span>
          <span class="b-sched-main">
            <span class="b-sched-title">${escapeHtml(title)}</span>
            <span class="b-sched-tags">
              <span class="z-pill">EP ${escapeHtml(item.episode || 1)}</span>
              <span class="z-pill${item.is_dub ? ' z-pill--accent' : ''}">${item.is_dub ? 'DUB' : 'SUB'}</span>
              ${item.average_score ? `<span class="z-pill z-pill--score">${svgIcon(ICONS.star, 11)} ${(item.average_score / 10).toFixed(1)}</span>` : ''}
              <span class="z-pill z-pill--rating" data-rating-pill data-mal-id="${escapeHtml(item.id)}" data-rating-exact="${item.rating_exact ? '1' : '0'}" ${ratingLabel ? '' : 'hidden'}><span data-rating-label>${escapeHtml(ratingLabel)}</span></span>
            </span>
          </span>
          <span class="z-sched-cta">${svgIcon(aired ? ICONS.play : ICONS.info, 16)}<span>${aired ? 'Watch' : 'Details'}</span></span>
        </span>
      `;

      try {
        mountWithClass(listScope, Card, host, {
          variant: 'filled',
          'aria-label': `${title} — ${aired ? 'watch now' : 'view details'}`,
          children: rawSnippet(`<span class="z-sched-inner">${inner}</span>`),
          onclick: () => navigate(aired ? `/watch/${item.id}/${item.episode || 1}` : `/anime/${item.id}`)
        }, 'z-sched-card');
      } catch {
        host.innerHTML = `<span class="z-sched-inner">${inner}</span>`;
        host.addEventListener('click', () => navigate(aired ? `/watch/${item.id}/${item.episode || 1}` : `/anime/${item.id}`));
      }
      listEl.appendChild(row);
    });
    hydrateRatingBadges(container);
  };

  mountTabBar(
    container.querySelector('#sched-day-tabs'),
    weekDays.map((d) => ({ name: d.label, value: d.key })),
    selectedDayKey,
    (val) => {
      selectedDayKey = val;
      renderDayList();
    },
    scope
  );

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
      icon: ICONS.warning,
      title: "Couldn't load anime details",
      body: 'This ID might not exist or the metadata service timed out.',
      actionLabel: 'Back to home',
      actionHref: href('/')
    }, scope);
    return;
  }

  const title = getTitle(info);
  const altTitle = getAltTitle(info);
  setDocTitle(title);

  const hist = getHistoryEntry(info.id);
  const resumeEp = hist?.ep_num || 1;
  const ratingLabel = maturityLabel(info);
  const ratingAllowed = isAllowedByMaturity(info);
  const statusMap = {
    RELEASING: 'Airing Now',
    NOT_YET_RELEASED: 'Upcoming',
    FINISHED: 'Completed'
  };
  const epCount = episodes.length || info.total_eps || '?';

  container.innerHTML = `
    <div class="b-page b-anime-page">
      <section class="b-detail-hero">
        <div class="b-detail-backdrop" style="background-image:url('${escapeHtml(info.banner || info.poster || '')}')"></div>
        <div class="b-detail-scrim"></div>
        <div class="b-detail-inner">
          <div class="b-detail-poster-wrap">
            ${info.poster
              ? `<img class="b-detail-poster" src="${escapeHtml(info.poster)}" alt="${escapeHtml(title)}" />`
              : `<span class="b-detail-poster z-detail-poster-empty">${cloverSvg(42)}</span>`}
          </div>
          <div class="b-detail-info">
            <div class="z-title-badges">
              ${info.average_score ? `<span class="z-chip z-chip--score">${svgIcon(ICONS.star, 13)} ${(info.average_score / 10).toFixed(1)}</span>` : ''}
              <span class="z-chip z-chip--accent">${escapeHtml(statusMap[info.status] || info.status)}</span>
              <span class="z-chip">${escapeHtml(info.format || 'TV')}</span>
              ${info.season || info.year ? `<span class="z-chip">${escapeHtml([info.season, info.year].filter(Boolean).join(' '))}</span>` : ''}
              <span class="z-chip">${escapeHtml(epCount)} episodes</span>
              <span class="z-chip z-chip--rating" data-rating-pill data-mal-id="${escapeHtml(info.id)}" data-rating-exact="${info.rating_exact ? '1' : '0'}" ${ratingLabel ? '' : 'hidden'}>${svgIcon(ICONS.shield, 12)} <span data-rating-label>${escapeHtml(ratingLabel)}</span></span>
            </div>

            ${info.clear_logo
              ? `<img class="b-detail-logo" src="${escapeHtml(info.clear_logo)}" alt="${escapeHtml(title)}" />`
              : `<h1 class="b-detail-title">${escapeHtml(title)}</h1>`
            }
            ${altTitle ? `<p class="b-detail-alt">${escapeHtml(altTitle)}</p>` : ''}

            <p class="b-detail-lede">${escapeHtml(info.description || 'No synopsis available.')}</p>

            <div class="b-detail-actions">
              <span id="det-watch-btn"></span>
              <span id="det-list-btn"></span>
              <span id="det-share-btn"></span>
            </div>
          </div>
        </div>
      </section>

      <nav class="b-tabbar" id="det-tabs" role="tablist" aria-label="Anime sections"></nav>

      <section class="b-tab-panel" data-panel="episodes">
        <div class="b-panel-toolbar">
          <div>
            <h2 class="b-panel-title">Episodes</h2>
            <p class="b-muted">${escapeHtml(epCount)} available</p>
          </div>
          <div class="b-ep-toolbar">
            <div id="det-ep-search" style="min-width:13rem"></div>
            <div id="det-ep-view-mode"></div>
          </div>
        </div>
        <div class="b-chip-row" id="det-ep-ranges"></div>
        <div id="det-ep-container" class="b-ep-grid"></div>
      </section>

      <section class="b-tab-panel" data-panel="overview" hidden>
        ${!ratingAllowed && ratingLabel ? `
          <div class="b-rating-warn" style="margin-bottom:1rem">
            ${svgIcon(ICONS.shield, 18)}
            <span>This title is rated ${escapeHtml(ratingLabel)} and exceeds your maturity setting.</span>
          </div>
        ` : ''}
        <div class="z-title-columns">
          <div>
            <h2 class="z-rail-title">Synopsis</h2>
            <p class="b-synopsis-full">${escapeHtml(info.description || 'No synopsis available.')}</p>
            <div class="b-detail-genres" id="det-genres" style="margin-top:1rem"></div>
          </div>
          <div class="z-title-facts" id="det-facts"></div>
        </div>
      </section>

      <section class="b-tab-panel" data-panel="related" hidden>
        ${info.relations?.length
          ? `<div class="z-grid" id="det-relations-grid"></div>`
          : `<p class="b-muted">No related seasons or movies listed.</p>`}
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
    icon: ICONS.play,
    variant: 'filled',
    size: 'm',
    href: href(`/watch/${info.id}/${resumeEp}`)
  });

  const animeListed = isInMyList('anime', info.id);
  scope.button(container.querySelector('#det-list-btn'), {
    label: animeListed ? 'In My List' : 'My List',
    icon: animeListed ? ICONS.check : ICONS.add,
    variant: 'tonal',
    size: 'm',
    onclick: () => {
      const added = toggleMyList({
        kind: 'anime',
        id: String(info.id),
        title: getTitle(info),
        poster: info.poster,
        banner: info.banner,
        year: info.year,
        format: info.format,
        score: info.average_score
      });
      toast(added ? 'Added to My List' : 'Removed from My List');
      navigate(location.pathname + location.search);
    }
  });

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

  // Facts — M3 list items, same component as the cinema title page.
  const factsHost = container.querySelector('#det-facts');
  if (factsHost) {
    [
      ['Format', info.format || 'TV', ICONS.tv],
      ['Status', statusMap[info.status] || info.status || '—', ICONS.info],
      ['Season', [info.season, info.year].filter(Boolean).join(' ') || '—', ICONS.calendar],
      ['Episodes', String(epCount), ICONS.gridView],
      ['Runtime', `${info.duration || 24} min`, ICONS.info],
      ['Score', info.average_score ? `${(info.average_score / 10).toFixed(1)} / 10` : '—', ICONS.star],
      ['Rating', ratingLabel || 'Not rated', ICONS.shield]
    ].forEach(([headline, supporting, icon]) => {
      createInfoRow(factsHost, scope, { icon, headline, supporting });
    });
  }

  // Relations + recommendations render once, into their own panels
  const relatedItems = filterByMaturity(info.relations).slice(0, 18);
  const recommendedItems = filterByMaturity(info.recommendations).slice(0, 18);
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
    { value: 'episodes', name: `Episodes (${episodes.length || info.total_eps || '?'})` },
    { value: 'overview', name: 'Overview' },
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
      hydrateRatingBadges(container);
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
            ${prog.watched ? `<span class="b-ep-watched-tag">${svgIcon(ICONS.check, 13)} Watched</span>` : ''}
            ${pct > 0 ? `<div class="b-card-progress"><div class="b-card-progress-fill" style="width:${pct}%"></div></div>` : ''}
          </div>
          <div class="b-ep-body">
            <h4>${escapeHtml(ep.name || `Episode ${ep.ep_num}`)}</h4>
            ${ep.desc ? `<p>${escapeHtml(ep.desc)}</p>` : `<p class="b-muted">${ep.runtime || 24} min</p>`}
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
    epCardScope?.destroy();
  });

  hydrateRatingBadges(container);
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
              <div class="b-watch-toggles" id="watch-quick-toggles"></div>
            </div>

            <div class="b-server-bar">
              <div class="b-audio-switch" id="watch-audio-switch"></div>
              <div class="b-server-chips" id="watch-server-chips"></div>
            </div>
          </section>

          <nav class="b-tabbar" id="watch-tabs" role="tablist" aria-label="Watch sections"></nav>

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
              <span class="b-muted" id="watch-ep-count">…</span>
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
          container.querySelector('#b-anime-player-stage')?.classList.toggle('is-ambient', next);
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
        trailing: rawSnippet(svgIcon(isCurrent ? ICONS.play : prog.watched ? ICONS.check : ICONS.chevronRight, 18))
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
    leadingIcon: ICONS.search,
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
            <span data-rating-pill data-mal-id="${escapeHtml(animeId)}" data-rating-exact="${animeInfo?.rating_exact ? '1' : '0'}" ${ratingLabel ? '' : 'hidden'}> · Rated <span data-rating-label>${escapeHtml(ratingLabel)}</span></span>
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
        icon: ICONS.thumbUp,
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
              <div class="b-dl-links">
                ${links.map((l) => `
                  <a class="b-dl-row" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer" data-external>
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

  hydrateRatingBadges(container);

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
      <button type="button" class="b-gif-remove" aria-label="Remove GIF">${svgIcon(ICONS.close, 16)}</button>
    `;
    gifPreview.querySelector('.b-gif-remove')?.addEventListener('click', () => {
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
                ${svgIcon(ICONS.thumbUp, 14)} <span>${th.likes || 0}</span>
              </button>
              ${th.user.id === curUserId ? `
                <button type="button" class="b-th-act" data-del="${escapeHtml(th.id)}">
                  ${svgIcon(ICONS.delete, 14)} Delete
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
export async function renderHistoryPage(container, scope) {
  setDocTitle('Watch History');
  let filterText = '';
  let listScope = null;

  container.innerHTML = `
    <div class="b-page b-history-page">
      <header class="b-page-header">
        <div>
          <h1>Watch History</h1>
        </div>
        <div id="hist-clear-slot"></div>
      </header>

      <div id="hist-search" style="max-width:24rem;margin-bottom:1.25rem"></div>
      <div class="b-hist-list" id="hist-list"></div>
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
          el.innerHTML = `<p class="b-muted">This removes your saved playback timestamps on this device.</p>`;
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
      createEmptyState(wrap, {
        icon: ICONS.history,
        title: 'No watch history yet',
        body: 'Episodes you watch will automatically save your progress here.',
        actionLabel: 'Explore anime',
        actionHref: href('/')
      }, listScope);
      return;
    }

    wrap.innerHTML = '';
    list.forEach((item) => {
      const title = getTitle(item.title_obj ? { title: item.title_obj } : item);
      const pct = item.duration > 0 ? Math.min(100, Math.round((item.progress / item.duration) * 100)) : 0;
      const watchedCount = item.eps ? Object.values(item.eps).filter((e) => e?.watched).length : 0;

      const row = document.createElement('article');
      row.className = 'b-hist-row';
      row.innerHTML = `
        <a href="${escapeHtml(href(`/watch/${item.anime_id}/${item.ep_num || 1}`))}" class="b-hist-thumb">
          <img src="${escapeHtml(item.banner || item.img || '')}" alt="${escapeHtml(title)}" loading="lazy" />
          <span class="b-pill b-pill-primary b-cw-ep">EP ${escapeHtml(item.ep_num || 1)}</span>
          <div class="b-cw-bar"><div style="width:${pct}%"></div></div>
        </a>
        <div class="b-hist-info">
          <a href="${escapeHtml(href(`/anime/${item.anime_id}`))}" class="b-hist-title">${escapeHtml(title)}</a>
          <p class="b-muted">
            ${formatDuration(item.progress)} / ${formatDuration(item.duration)}
            ${watchedCount > 0 ? ` · ${watchedCount} ep${watchedCount > 1 ? 's' : ''} completed` : ''}
            ${item.updated_at ? ` · ${timeAgo(item.updated_at)}` : ''}
          </p>
        </div>
        <div class="b-hist-actions">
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
// 7. SETTINGS VIEW
// ═══════════════════════════════════════════════════════════════════════════
export async function renderSettingsPage(container, scope) {
  setDocTitle('Settings');
  let innerScope = null;

  const render = () => {
    innerScope?.destroy();
    innerScope = createScope();
    const s = getSettings();

    container.innerHTML = `
      <div class="b-page b-settings-page">
        <header class="b-page-header">
          <div>
              <h1>Settings</h1>
          </div>
          <div id="set-reset-btn"></div>
        </header>

        <div class="b-settings-grid">
          <section class="b-settings-card b-settings-card--wide">
            <h2>Appearance</h2>
            <p class="b-muted">Layout and the experience you see on this device.</p>

            <div class="b-set-row">
              <div>
                <strong>Layout</strong>
                <p class="b-muted">Desktop top bar or the mobile app layout with bottom navigation</p>
              </div>
              <div id="set-layout-group"></div>
            </div>

            <div class="b-set-row">
              <div>
                <strong>Content mode</strong>
                <p class="b-muted">Anime (mint) or movies &amp; TV (blood orange)</p>
              </div>
              <div id="set-mode-group"></div>
            </div>

            <div class="b-set-row">
              <div>
                <strong>Welcome screen</strong>
                <p class="b-muted">Show the desktop/mobile chooser again on this device</p>
              </div>
              <span id="set-onboard-btn"></span>
            </div>
          </section>

          <section class="b-settings-card">
            <h2>Preferences</h2>
            <p class="b-muted">Language and content visibility.</p>

            <div class="b-set-row">
              <div>
                <strong>Title Language</strong>
                <p class="b-muted">Preferred display language for anime titles</p>
              </div>
              <div id="set-lang-select" style="min-width:11rem"></div>
            </div>

            <div class="b-set-row">
              <div>
                <strong>Maturity Rating</strong>
                <p class="b-muted">Only show titles rated at or below this level</p>
              </div>
              <div id="set-maturity-select" style="min-width:11rem"></div>
            </div>
          </section>

          <section class="b-settings-card">
            <h2>Playback &amp; Streaming</h2>
            <p class="b-muted">Configure your default server, audio track, and player automation.</p>

            <div class="b-set-row">
              <div>
                <strong>Default Audio</strong>
                <p class="b-muted">Preferred Japanese SUB or English DUB</p>
              </div>
              <div id="set-audio-group"></div>
            </div>

            <div class="b-set-row">
              <div>
                <strong>Default Stream Server</strong>
                <p class="b-muted">Primary provider used when opening an episode</p>
              </div>
              <div id="set-server-select" style="min-width:11rem"></div>
            </div>

            <div class="b-set-switches" id="set-switches"></div>
          </section>

          <section class="b-settings-card">
            <h2>Network</h2>
            <p class="b-muted">Resilient connectivity and local cache.</p>

            <div class="b-set-switches" id="set-network-switches"></div>

            <div class="b-set-actions-row">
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

    innerScope.mount(ConnectedButtons, container.querySelector('#set-layout-group'), {
      children: childrenMountSnippet((el, sub) => {
        [['auto', 'Auto'], ['desktop', 'Desktop'], ['mobile', 'Mobile']].forEach(([value, label]) => {
          const sp = document.createElement('span');
          el.appendChild(sp);
          sub.button(sp, {
            label,
            variant: s.layout === value ? 'filled' : 'tonal',
            size: 'xs',
            title: value === 'auto' ? 'Follow the screen size' : `${label} layout`,
            onclick: () => {
              setLayout(value);
              applyLayout();
              render();
              toast(`Layout set to ${label}`);
            }
          });
        });
      })
    });

    innerScope.mount(ConnectedButtons, container.querySelector('#set-mode-group'), {
      children: childrenMountSnippet((el, sub) => {
        [['anime', 'Anime'], ['cinema', 'Movies & TV']].forEach(([value, label]) => {
          const sp = document.createElement('span');
          el.appendChild(sp);
          sub.button(sp, {
            label,
            variant: s.mode === value ? 'filled' : 'tonal',
            size: 'xs',
            onclick: () => {
              setMode(value);
              applyMode(value);
              navigate(value === 'cinema' ? '/movies' : '/');
            }
          });
        });
      })
    });

    innerScope.button(container.querySelector('#set-onboard-btn'), {
      label: 'Show chooser',
      icon: ICONS.devices,
      variant: 'tonal',
      size: 'xs',
      onclick: () => {
        replayOnboarding();
        window.dispatchEvent(new CustomEvent('zoobra:onboard'));
      }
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

    innerScope.select(container.querySelector('#set-maturity-select'), {
      label: 'Maturity Rating',
      value: s.maturity_rating,
      options: MATURITY_LEVELS.map((l) => ({ value: l.value, text: l.label })),
      onchange: (v) => {
        updateSettings({ maturity_rating: v });
        toast(`Maturity filter set to ${MATURITY_LEVELS.find((l) => l.value === v)?.label || v}`);
      }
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

    // Playback switches
    const swWrap = container.querySelector('#set-switches');
    [
      { key: 'autoplay', title: 'Autoplay Episodes', sub: 'Start video playback immediately when opening Watch Room' },
      { key: 'autoplay_next', title: 'Auto-Advance Next Episode', sub: 'Automatically jump to the next episode when finished' },
      { key: 'autoskip_intro', title: 'Auto-Skip Intro (OP)', sub: 'Automatically skip opening songs when timestamps exist' },
      { key: 'autoskip_outro', title: 'Auto-Skip Outro (ED)', sub: 'Automatically skip ending credits when timestamps exist' },
      { key: 'ambient_mode', title: 'Ambient Artwork Glow', sub: 'Soft atmospheric glow behind the video player' },
      { key: 'hide_spoilers', title: 'Blur Spoiler Comments', sub: 'Require a click to reveal spoiler-tagged episode comments' },
      { key: 'pause_history', title: 'Pause Watch History', sub: 'Stop recording episodes and timestamps to local history' }
    ].forEach((row) => {
      const labelEl = document.createElement('label');
      labelEl.className = 'b-set-switch-row';
      labelEl.innerHTML = `
        <div>
          <strong>${escapeHtml(row.title)}</strong>
          <p class="b-muted">${escapeHtml(row.sub)}</p>
        </div>
        <span class="sw-slot"></span>
      `;
      swWrap.appendChild(labelEl);
      innerScope.switchControl(labelEl.querySelector('.sw-slot'), {
        checked: Boolean(s[row.key]),
        onchange: (e) => updateSettings({ [row.key]: e.target.checked })
      });
    });

    // Network switches
    const netWrap = container.querySelector('#set-network-switches');
    [
      { key: 'wisp_enabled', title: 'Wisp Fallback', sub: 'Route blocked requests through the Wisp tunnel when a direct fetch fails' }
    ].forEach((row) => {
      const labelEl = document.createElement('label');
      labelEl.className = 'b-set-switch-row';
      labelEl.innerHTML = `
        <div>
          <strong>${escapeHtml(row.title)}</strong>
          <p class="b-muted">${escapeHtml(row.sub)}</p>
        </div>
        <span class="sw-slot"></span>
      `;
      netWrap.appendChild(labelEl);
      innerScope.switchControl(labelEl.querySelector('.sw-slot'), {
        checked: Boolean(s[row.key]),
        onchange: (e) => {
          updateSettings({ [row.key]: e.target.checked });
          toast(e.target.checked ? 'Wisp fallback enabled' : 'Wisp fallback disabled');
        }
      });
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
// 8. NOTIFICATIONS & RELEASE ALERTS VIEW
// ═══════════════════════════════════════════════════════════════════════════
export async function renderNotificationsPage(container, scope) {
  setDocTitle('Notifications');
  container.innerHTML = `
    <div class="b-page b-notifications-page">
      <header class="b-page-header">
        <div>
          <h1>Notifications</h1>
        </div>
        <div id="notif-sched-btn"></div>
      </header>
      <div id="notif-list" class="b-sched-list">
        <div class="b-center-loader" id="notif-loader"></div>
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

  // Highlight shows the user has watched before
  const trackedIds = new Set(getHistory().map((h) => String(h.anime_id)));

  const now = Date.now();
  const recentAired = filterByMaturity(schedule)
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
      isDub: Boolean(item.is_dub),
      ratingLabel: maturityLabel(item)
    });
  }

  for (const r of filterByMaturity(recent.results || [])) {
    if (seen.has(String(r.id))) continue;
    seen.add(String(r.id));
    feed.push({
      id: r.id,
      title: getTitle(r),
      poster: r.poster || '',
      ep: r.ep_num || 1,
      when: r.aired_at ? timeAgo(r.aired_at) : 'Recently',
      tracked: trackedIds.has(String(r.id)),
      isDub: false,
      ratingLabel: maturityLabel(r)
    });
  }

  // Put shows the user follows at the very top!
  feed.sort((a, b) => Number(b.tracked) - Number(a.tracked));

  const listEl = container.querySelector('#notif-list');
  listEl.innerHTML = '';

  if (!feed.length) {
    listEl.innerHTML = `
      <div class="b-empty-state">
        <div class="b-empty-icon">${svgIcon(ICONS.notifications, 36)}</div>
        <h3>All caught up!</h3>
        <p class="b-muted">New episode drops from shows you watch will appear here.</p>
      </div>
    `;
    return;
  }

  feed.slice(0, 20).forEach((n) => {
    const row = document.createElement('article');
    row.className = 'b-sched-item';
    row.innerHTML = `
      <div class="b-sched-time-col">
        <strong class="b-sched-time">${escapeHtml(n.when)}</strong>
        <span class="b-sched-countdown aired">${n.tracked ? 'Following' : 'New Drop'}</span>
      </div>
      <a href="${escapeHtml(href(`/anime/${n.id}`))}" class="b-sched-poster">
        ${n.poster ? `<img src="${escapeHtml(n.poster)}" alt="" loading="lazy" />` : ''}
      </a>
      <div class="b-sched-main">
        <a href="${escapeHtml(href(`/watch/${n.id}/${n.ep}`))}" class="b-sched-title">${escapeHtml(n.title)}</a>
        <div class="b-sched-tags">
          <span class="b-pill b-pill-primary">Episode ${escapeHtml(n.ep)}</span>
          ${n.tracked ? `<span class="b-pill b-pill-accent">In Your History</span>` : ''}
          <span class="b-pill ${n.isDub ? 'b-pill-accent' : 'b-pill-dark'}">${n.isDub ? 'DUB' : 'SUB'}</span>
          <span class="b-pill b-pill-rating" data-rating-pill data-mal-id="${escapeHtml(n.id)}" data-rating-exact="${n.rating_exact ? '1' : '0'}" ${n.ratingLabel ? '' : 'hidden'}><span data-rating-label>${escapeHtml(n.ratingLabel)}</span></span>
        </div>
      </div>
      <div class="b-sched-actions"></div>
    `;
    scope.button(row.querySelector('.b-sched-actions'), {
      label: 'Watch',
      icon: ICONS.play,
      variant: n.tracked ? 'filled' : 'tonal',
      size: 'xs',
      href: href(`/watch/${n.id}/${n.ep}`)
    });
    listEl.appendChild(row);
  });

  hydrateRatingBadges(container);
}

// ═══════════════════════════════════════════════════════════════════════════
// 9. NOT FOUND VIEW
// ═══════════════════════════════════════════════════════════════════════════
export function renderNotFoundPage(container, scope) {
  setDocTitle('Page Not Found');
  container.innerHTML = `
    <div class="b-page">
      <div class="b-empty-state">
        <div class="b-empty-icon">${svgIcon(ICONS.explore, 40)}</div>
        <h1>Lost in another world?</h1>
        <p class="b-muted">We couldn't find that page on zoobra.</p>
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
