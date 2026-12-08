/**
 * zoobra — Cinema views (movies & TV)
 *
 * Hulu-style immersive hero, peeking rails, numbered top-10 row and a detail
 * page with trailer, streaming availability, cast and seasons. Every control
 * here is a real m3svelte component (Card, Button, Tabs, Chip, Select,
 * ListItem, Dialog) or links to something that exists — no placeholder buttons.
 */
import { ICONS, svgIcon } from './icons.js';
import {
  M3,
  createScope,
  createCardElement,
  createCardSkeleton,
  createEmptyState,
  createInfoRow,
  escapeHtml,
  mountM3Tabs,
  openM3Dialog,
  toast
} from './ui.js';
import {
  browseCinema,
  getCinemaGenres,
  getCinemaHome,
  getCinemaInfo,
  getCinemaSeason,
  mapTmdbItem,
  myListEntryFromInfo,
  searchCinema
} from './movies.js';
import {
  filterByMaturity,
  getMovieHistory,
  getMyList,
  isInMyList,
  pushMovieHistory,
  toggleMyList
} from './state.js';
import { href, navigate } from './router.js';
import { cloverSvg, setTitle } from './theme.js';

const $ = (root, sel) => root.querySelector(sel);

function posterOf(item) {
  return item?.poster || item?.poster_large || item?.cover_image?.large || '';
}

function backdropOf(item) {
  return item?.banner || item?.banner_image || item?.poster || '';
}

function metaLine(item) {
  return [item?.year, item?.kind === 'movie' ? 'Movie' : item?.kind === 'tv' ? 'Series' : '', item?.runtime ? `${item.runtime} min` : '']
    .filter(Boolean)
    .join(' · ');
}

// ═══════════════════════════════════════════════════════════════════════════
// Hero carousel
// ═══════════════════════════════════════════════════════════════════════════
function mountCinemaHero(host, items, scope) {
  let index = 0;
  let heroScope = null;
  let paused = false;

  const paint = (next) => {
    if (!items.length || scope.destroyed) return;
    index = (next + items.length) % items.length;
    const item = items[index];
    heroScope?.destroy();
    heroScope = createScope();

    host.innerHTML = `
      <section class="z-hero" aria-roledescription="carousel">
        <div class="z-hero-art" style="background-image:url('${escapeHtml(backdropOf(item))}')"></div>
        <div class="z-hero-scrim"></div>
        <div class="z-hero-copy">
          <h1 class="z-hero-title">${escapeHtml(item.title?.english || 'Untitled')}</h1>
          <div class="z-hero-meta">
            ${[item.average_score ? (item.average_score / 10).toFixed(1) : '', item.kind === 'tv' ? 'Series' : 'Movie', item.year ? String(item.year) : '', item.rating_tv || ''].filter(Boolean).map((m) => `<span>${escapeHtml(m)}</span>`).join('')}
          </div>
          <p class="z-hero-desc">${escapeHtml(item.description || 'Stream movies and TV shows in one place.')}</p>
          <div class="z-hero-actions">
            <span class="z-hero-details"></span>
            <span class="z-hero-list"></span>
          </div>
        </div>
        <div class="z-hero-controls">
          <div class="z-hero-dots">
            ${items.map((_, i) => `<button type="button" class="z-hero-dot${i === index ? ' is-active' : ''}" data-slide="${i}" aria-label="Featured title ${i + 1}" aria-current="${i === index ? 'true' : 'false'}"></button>`).join('')}
          </div>
        </div>
      </section>
    `;

    const go = () => navigate(href(`/${item.kind}/${item.id}`));
    heroScope.button($(host, '.z-hero-details'), {
      label: 'Details',
      variant: 'filled',
      size: 'm',
      onclick: go
    });

    const listed = isInMyList(item.kind, item.id);
    heroScope.button($(host, '.z-hero-list'), {
      label: listed ? 'In My List' : 'My List',
      icon: listed ? ICONS.check : ICONS.add,
      variant: 'outlined',
      size: 'm',
      onclick: () => {
        const added = toggleMyList({ ...myListEntryFromInfo(item) });
        toast(added ? 'Added to My List' : 'Removed from My List');
        paint(index);
      }
    });

    host.querySelectorAll('[data-slide]').forEach((dot) => {
      dot.addEventListener('click', () => paint(Number(dot.dataset.slide)));
    });
  };

  paint(0);
  host.addEventListener('mouseenter', () => { paused = true; });
  host.addEventListener('mouseleave', () => { paused = false; });
  const timer = setInterval(() => { if (!paused && items.length > 1) paint(index + 1); }, 9000);
  scope.onCleanup(() => {
    clearInterval(timer);
    heroScope?.destroy();
  });
  return { paint };
}

// ═══════════════════════════════════════════════════════════════════════════
// Home
// ═══════════════════════════════════════════════════════════════════════════
export async function renderCinemaHomePage(container, scope) {
  setTitle('Movies & TV');
  container.innerHTML = `
    <div class="z-page z-cinema-home">
      <div id="cine-hero"><section class="z-hero-skeleton b-shimmer"></section></div>

      <section class="b-section" id="cine-mylist" hidden>
        <div class="b-section-head">
          <h2>My List</h2>
          <a class="z-link" href="${href('/movies/list')}">View all</a>
        </div>
        <div class="z-grid" id="cine-mylist-grid"></div>
      </section>

      <section class="b-section" id="cine-recent" hidden>
        <div class="b-section-head"><h2>Pick up where you left off</h2></div>
        <div class="z-grid" id="cine-recent-grid"></div>
      </section>

      <section class="b-section">
        <div class="b-section-head"><h2>Discover</h2></div>
        <nav class="z-tabs" id="cine-tabs" aria-label="Discover shelves"></nav>
        <div class="z-grid" id="cine-grid" aria-live="polite"></div>
      </section>
    </div>
  `;

  const heroHost = $(container, '#cine-hero');
  const tabsHost = $(container, '#cine-tabs');
  const grid = $(container, '#cine-grid');
  for (let i = 0; i < 12; i += 1) grid.appendChild(createCardSkeleton());

  // My List + recently viewed stay, but as calm grids.
  const mylist = getMyList().filter((x) => x.kind === 'movie' || x.kind === 'tv');
  const mylistSection = $(container, '#cine-mylist');
  if (mylist.length) {
    mylistSection.hidden = false;
    mylist.slice(0, 8).forEach((item) => $(container, '#cine-mylist-grid').appendChild(createCardElement(item, scope)));
  }

  const recent = getMovieHistory().slice(0, 8);
  const recentSection = $(container, '#cine-recent');
  if (recent.length) {
    recentSection.hidden = false;
    recent.forEach((item) => $(container, '#cine-recent-grid').appendChild(createCardElement(item, scope)));
  }

  let data;
  try {
    data = await getCinemaHome();
  } catch (err) {
    console.error('[zoobra] cinema home', err);
    heroHost.innerHTML = '';
    tabsHost.hidden = true;
    grid.innerHTML = '';
    createEmptyState(grid, {
      icon: ICONS.warning,
      title: 'Cinema catalogue is offline',
      body: 'We could not reach TMDB. Check your connection and try again.',
      actionLabel: 'Retry',
      onAction: () => navigate(href('/movies'))
    }, scope);
    return;
  }
  if (scope.destroyed) return;

  if (data.hero?.length) mountCinemaHero(heroHost, filterByMaturity(data.hero), scope);
  else heroHost.innerHTML = '';

  const get = (key) => filterByMaturity(data.rows?.find((r) => r.key === key)?.items || []);
  const shelves = [
    { value: 'trending', name: 'Trending', items: get('trending') },
    { value: 'movies_popular', name: 'Popular movies', items: get('movies_popular') },
    { value: 'tv_popular', name: 'Popular series', items: get('tv_popular') },
    { value: 'movies_top', name: 'Top rated', items: get('movies_top') },
    { value: 'movies_now', name: 'In theatres', items: get('movies_now') },
    { value: 'tv_airing', name: 'Airing', items: get('tv_airing') },
    { value: 'movies_upcoming', name: 'Coming soon', items: get('movies_upcoming') }
  ].filter((shelf) => shelf.items.length);

  let active = shelves[0]?.value || '';
  const renderShelf = (key) => {
    if (scope.destroyed) return;
    const shelf = shelves.find((s) => s.value === key) || shelves[0];
    if (!shelf) {
      grid.innerHTML = '';
      createEmptyState(grid, { title: 'Nothing to show yet', body: 'TMDB did not return anything for this shelf.' }, scope);
      return;
    }
    active = shelf.value;
    grid.innerHTML = '';
    shelf.items.slice(0, 18).forEach((item) => grid.appendChild(createCardElement(item, scope)));
  };

  let tabsCleanup = null;
  if (shelves.length) {
    tabsCleanup = mountM3Tabs(tabsHost, scope, shelves.map((s) => ({ value: s.value, name: s.name })), active, renderShelf);
    renderShelf(active);
  } else {
    tabsHost.hidden = true;
    renderShelf('');
  }
  scope.onCleanup(() => tabsCleanup?.());
}

// ═══════════════════════════════════════════════════════════════════════════
// Browse & search
// ═══════════════════════════════════════════════════════════════════════════
export async function renderCinemaBrowsePage(container, scope, route) {
  const q = route.query;
  const state = {
    kind: q.get('kind') === 'tv' ? 'tv' : 'movie',
    query: q.get('q') || '',
    genre: q.get('genre') || '',
    sort: q.get('sort') || 'popular',
    year: q.get('year') || '',
    page: 1,
    totalPages: 1,
    items: []
  };
  const isSeries = state.kind === 'tv';
  setTitle(state.query ? `Search “${state.query}”` : isSeries ? 'TV shows' : 'Movies');

  container.innerHTML = `
    <div class="z-page z-cinema-browse">
      <header class="z-page-head">
        <div>
          <h1>${state.query ? 'Search results' : isSeries ? 'TV shows' : 'Movies'}</h1>
          <p class="z-page-sub" id="cine-statustext">Loading…</p>
        </div>
        <div class="z-page-head-actions" id="cine-head-actions">
          <span class="z-filter-toggle" id="cine-filter-toggle"></span>
        </div>
      </header>

      <nav class="z-tabs" id="cine-kind-tabs" aria-label="Content type"></nav>

      <section class="z-filterbar" id="cine-filterbar" aria-label="Filters">
        <div class="z-filter" id="cine-genre"></div>
        <div class="z-filter" id="cine-sort"></div>
        <div class="z-filter" id="cine-year"></div>
        <div class="z-filter-reset" id="cine-reset"></div>
      </section>

      <div class="z-grid" id="cine-grid"></div>
      <div class="z-loadmore" id="cine-loadmore"></div>
    </div>
  `;

  const grid = $(container, '#cine-grid');
  const loadHost = $(container, '#cine-loadmore');
  const statusText = $(container, '#cine-statustext');

  const genres = await getCinemaGenres();
  if (scope.destroyed) return;
  const genreList = isSeries ? genres.series : genres.movies;

  const updateQuery = (patch, { push = true } = {}) => {
    const params = new URLSearchParams();
    const next = { ...state, ...patch, page: patch.page || 1 };
    if (next.query) params.set('q', next.query);
    params.set('kind', next.kind);
    if (next.genre) params.set('genre', next.genre);
    if (next.sort && next.sort !== 'popular') params.set('sort', next.sort);
    if (next.year) params.set('year', next.year);
    const url = `/movies/browse?${params.toString()}`;
    if (push) navigate(url);
    else history.replaceState(null, '', href(url));
  };

  mountM3Tabs($(container, '#cine-kind-tabs'), scope, [
    { value: 'movie', name: 'Movies' },
    { value: 'tv', name: 'TV Shows' }
  ], state.kind, (value) => {
    if (value === state.kind) return;
    state.kind = value;
    updateQuery({ kind: value, genre: '' });
  });

  scope.select($(container, '#cine-genre'), {
    label: 'Genre',
    value: state.genre,
    options: [{ value: '', text: 'All genres' }, ...genreList],
    onchange: (value) => updateQuery({ genre: value })
  });

  scope.select($(container, '#cine-sort'), {
    label: 'Sort',
    value: state.sort,
    options: [
      { value: 'popular', text: 'Most popular' },
      { value: 'rating', text: 'Top rated' },
      { value: 'newest', text: 'Newest first' },
      { value: 'oldest', text: 'Oldest first' },
      { value: 'revenue', text: 'Highest grossing' }
    ],
    onchange: (value) => updateQuery({ sort: value })
  });

  const years = [{ value: '', text: 'Any year' }];
  const thisYear = new Date().getFullYear();
  for (let y = thisYear + 2; y >= 1950; y--) years.push({ value: String(y), text: String(y) });
  scope.select($(container, '#cine-year'), {
    label: 'Year',
    value: state.year,
    options: years,
    onchange: (value) => updateQuery({ year: value })
  });

  const cineBar = $(container, '#cine-filterbar');
  const cineToggleSlot = $(container, '#cine-filter-toggle');
  scope.button(cineToggleSlot, {
    label: 'Filters',
    icon: ICONS.tune,
    variant: 'outlined',
    size: 'xs',
    onclick: () => {
      const open = cineBar.classList.toggle('is-open');
      cineToggleSlot.querySelector('.m3-container')?.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  });
  cineToggleSlot.querySelector('.m3-container')?.setAttribute('aria-expanded', 'false');

  const hasFilters = Boolean(state.genre || state.year || state.sort !== 'popular' || state.query);
  scope.button($(container, '#cine-reset'), {
    label: 'Clear',
    icon: ICONS.close,
    variant: 'text',
    size: 'xs',
    disabled: !hasFilters,
    onclick: () => navigate(href(`/movies/browse?kind=${state.kind}`))
  });

  const renderGrid = () => {
    grid.innerHTML = '';
    if (!state.items.length) {
      createEmptyState(grid, {
        icon: ICONS.search,
        title: 'Nothing matched those filters',
        body: 'Try a different genre, year or spelling.',
        actionLabel: 'Clear filters',
        onAction: () => navigate(href(`/movies/browse?kind=${state.kind}`))
      }, scope);
      return;
    }
    state.items.forEach((item) => grid.appendChild(createCardElement(item, scope)));
  };

  const load = async (page = 1, append = false) => {
    if (!append) {
      grid.innerHTML = '';
      for (let i = 0; i < 10; i++) grid.appendChild(createCardSkeleton());
    }
    loadHost.innerHTML = '';
    try {
      let result;
      if (state.query) {
        result = await searchCinema(state.query, page);
        // Client-side filter for type/genre/year since TMDB search has no filters.
        const filtered = result.results.filter((item) => {
          if (state.kind && item.kind !== state.kind) return false;
          if (state.year && String(item.year) !== String(state.year)) return false;
          if (state.genre && !(item.genre_ids || []).map(String).includes(String(state.genre))) return false;
          return true;
        });
        state.items = append ? [...state.items, ...filtered] : filtered;
        state.totalPages = Math.ceil((result.total || filtered.length) / 20) || 1;
        statusText.textContent = `${(result.total || filtered.length).toLocaleString()} results for “${state.query}”`;
      } else {
        result = await browseCinema({
          kind: state.kind,
          genre: state.genre,
          year: state.year,
          sort: state.sort,
          page
        });
        const filtered = filterByMaturity(result.results);
        state.items = append ? [...state.items, ...filtered] : filtered;
        state.totalPages = result.totalPages;
        statusText.textContent = `${(result.total || filtered.length).toLocaleString()} ${isSeries ? 'series' : 'movies'} · page ${page} of ${state.totalPages}`;
      }
      renderGrid();
      if (state.page < state.totalPages && state.items.length) {
        scope.button(loadHost, {
          label: 'Load more',
          icon: ICONS.expandMore,
          variant: 'tonal',
          size: 's',
          onclick: () => {
            state.page += 1;
            load(state.page, true);
          }
        });
      }
    } catch (err) {
      console.error('[zoobra] cinema browse', err);
      if (!append) {
        grid.innerHTML = '';
        createEmptyState(grid, {
          icon: ICONS.warning,
          title: 'Could not load this catalogue',
          body: 'TMDB did not answer. Try again in a moment.',
          actionLabel: 'Retry',
          onAction: () => load(1, false)
        }, scope);
      }
    }
  };

  await load(1, false);
}

// ═══════════════════════════════════════════════════════════════════════════
// Title detail
// ═══════════════════════════════════════════════════════════════════════════
export async function renderCinemaTitlePage(container, scope, route) {
  const id = route.params?.id;
  const kind = route.params?.kind === 'tv' || route.query.get('type') === 'tv' ? 'tv' : 'movie';
  setTitle('Title');

  container.innerHTML = `
    <div class="z-page z-cinema-title">
      <div class="z-title-loading" id="cine-title-loading">
        <span class="z-loading-mark">${cloverSvg(34)}</span>
        <p>Loading ${kind === 'tv' ? 'series' : 'movie'}…</p>
      </div>
    </div>
  `;

  let info;
  try {
    info = await getCinemaInfo(id, kind);
  } catch (err) {
    container.innerHTML = '';
    createEmptyState(container, {
      icon: ICONS.warning,
      title: 'Title unavailable',
      body: 'We could not load this title from TMDB.',
      actionLabel: 'Back to movies',
      actionHref: href('/movies')
    }, scope);
    return;
  }
  if (scope.destroyed) return;

  setTitle(info.title.english);
  pushMovieHistory(myListEntryFromInfo(info));

  const listed = isInMyList(info.kind, info.id);
  const runtimeText = info.kind === 'movie'
    ? (info.runtime ? `${Math.floor(info.runtime / 60)}h ${info.runtime % 60}m` : '')
    : (info.seasons_count ? `${info.seasons_count} season${info.seasons_count > 1 ? 's' : ''}` : '');

  container.innerHTML = `
    <article class="z-title">
      <div class="z-title-hero" style="background-image:url('${escapeHtml(backdropOf(info))}')">
        <div class="z-title-hero-scrim"></div>
        <div class="z-title-hero-inner">
          <div class="z-title-poster">
            ${posterOf(info) ? `<img src="${escapeHtml(posterOf(info))}" alt="" />` : ''}
          </div>
          <div class="z-title-copy">
            <h1>${escapeHtml(info.title.english)}</h1>
            <p class="z-hero-meta">
              ${[info.kind === 'tv' ? 'Series' : 'Movie', info.year ? String(info.year) : '', runtimeText, info.average_score ? (info.average_score / 10).toFixed(1) : '', info.rating_tv || '', info.status_text || ''].filter(Boolean).map((m) => `<span>${escapeHtml(m)}</span>`).join('')}
            </p>
            ${info.tagline ? `<p class="z-title-tagline">${escapeHtml(info.tagline)}</p>` : ''}
            <p class="z-title-desc">${escapeHtml(info.description || 'No synopsis yet.')}</p>
            <div class="z-title-actions" id="cine-title-actions"></div>
          </div>
        </div>
      </div>

      <div class="z-title-content">
        <nav class="z-tabs" id="cine-title-tabs" aria-label="Title sections"></nav>

        <section class="z-title-panel" data-zpanel="overview">
          <div class="z-title-columns">
            <div class="z-title-facts" id="cine-facts"></div>
            <div class="z-title-side">
              <h2 class="z-rail-title">Where to watch</h2>
              <div class="z-providers" id="cine-providers"></div>
              <div class="z-title-links" id="cine-links"></div>
            </div>
          </div>
          <h2 class="z-rail-title z-title-cast-head">Cast</h2>
          <div class="z-cast" id="cine-cast"></div>
        </section>

        ${info.kind === 'tv' && info.seasons_list.length ? `
          <section class="z-title-panel" data-zpanel="episodes" hidden>
            <div class="z-season-bar" id="cine-season-select"></div>
            <div class="z-episode-list" id="cine-episodes"></div>
          </section>` : ''}

        <section class="z-title-panel" data-zpanel="more" hidden>
          <div class="z-grid" id="cine-more"></div>
        </section>
      </div>
    </article>
  `;

  // ── Actions ──
  const actions = $(container, '#cine-title-actions');
  if (info.trailer) {
    scope.button(actions, {
      label: 'Watch trailer',
      icon: ICONS.play,
      variant: 'filled',
      size: 'm',
      onclick: () => openTrailerDialog(info)
    });
  } else if (info.providers.link) {
    scope.button(actions, {
      label: 'Where to watch',
      icon: ICONS.openInNew,
      variant: 'filled',
      size: 'm',
      onclick: () => window.open(info.providers.link, '_blank', 'noopener')
    });
  }
  scope.button(actions, {
    label: listed ? 'In My List' : 'My List',
    icon: listed ? ICONS.check : ICONS.add,
    variant: 'outlined',
    size: 'm',
    onclick: () => {
      const added = toggleMyList(myListEntryFromInfo(info));
      toast(added ? 'Added to My List' : 'Removed from My List');
      navigate(location.pathname + location.search);
    }
  });
  scope.button(actions, {
    label: 'Share',
    icon: ICONS.share,
    variant: 'text',
    size: 'm',
    onclick: async () => {
      const url = location.href;
      try {
        await navigator.clipboard.writeText(url);
        toast('Link copied');
      } catch {
        toast(url);
      }
    }
  });

  // ── Facts (M3 ListItems) ──
  const facts = $(container, '#cine-facts');
  const factRows = [
    ['Release', info.release_date || '—'],
    ['Runtime', runtimeText || '—'],
    ['Status', info.status_text || '—']
  ];
  if (info.kind === 'tv' && info.network) factRows.push(['Network', info.network]);
  if (info.crew?.director) factRows.push(['Director', info.crew.director]);
  if (info.crew?.creator) factRows.push(['Creator', info.crew.creator]);
  if (info.genres.length) factRows.push(['Genres', info.genres.join(' · ')]);
  if (info.original_language) factRows.push(['Language', info.original_language.toUpperCase()]);

  factRows.forEach(([headline, supporting]) => {
    createInfoRow(facts, scope, { headline, supporting });
  });

  // ── Providers (real links) ──
  const providerHost = $(container, '#cine-providers');
  const providerGroups = [
    ['Stream', info.providers.flatrate],
    ['Rent', info.providers.rent],
    ['Buy', info.providers.buy]
  ];
  const seenProviders = new Set();
  let providerCount = 0;
  providerGroups.forEach(([label, list]) => {
    list.forEach((p) => {
      if (!p?.provider_name || seenProviders.has(p.provider_id)) return;
      seenProviders.add(p.provider_id);
      providerCount += 1;
      const link = document.createElement('a');
      link.className = 'z-provider';
      link.href = info.providers.link || `https://www.themoviedb.org/${info.kind}/${info.id}/watch`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('data-external', '');
      link.innerHTML = `
        ${p.logo_path ? `<img src="https://image.tmdb.org/t/p/w92${escapeHtml(p.logo_path)}" alt="" loading="lazy" />` : ''}
        <span><strong>${escapeHtml(p.provider_name)}</strong><em>${escapeHtml(label)}</em></span>
      `;
      providerHost.appendChild(link);
    });
  });
  if (!providerCount) {
    providerHost.innerHTML = `<p class="z-muted">No streaming availability listed for your region yet.</p>`;
  }

  const links = $(container, '#cine-links');
  if (info.imdb) {
    scope.button(links, {
      label: 'View on IMDb',
      icon: ICONS.openInNew,
      variant: 'text',
      size: 'xs',
      href: info.imdb
    });
    const a = links.querySelector('a');
    if (a) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.setAttribute('data-external', '');
    }
  }

  // ── Cast ──
  const castHost = $(container, '#cine-cast');
  if (info.cast.length) {
    info.cast.forEach((person) => {
      const el = document.createElement('article');
      el.className = 'z-cast-card';
      el.innerHTML = `
        <div class="z-cast-photo">${person.photo ? `<img src="${escapeHtml(person.photo)}" alt="" loading="lazy" />` : svgIcon(ICONS.person, 28)}</div>
        <strong>${escapeHtml(person.name)}</strong>
        <span>${escapeHtml(person.character || '')}</span>
      `;
      castHost.appendChild(el);
    });
  } else {
    castHost.innerHTML = `<p class="z-muted">Cast information is not available.</p>`;
  }

  // ── Tabs ──
  const tabItems = [{ value: 'overview', name: 'Overview' }];
  if (info.kind === 'tv' && info.seasons_list.length) tabItems.push({ value: 'episodes', name: 'Episodes' });
  tabItems.push({ value: 'more', name: 'More like this' });

  const panels = [...container.querySelectorAll('[data-zpanel]')];
  mountM3Tabs($(container, '#cine-title-tabs'), scope, tabItems, 'overview', (value) => {
    panels.forEach((panel) => { panel.hidden = panel.dataset.zpanel !== value; });
  });

  // ── Episodes ──
  if (info.kind === 'tv' && info.seasons_list.length) {
    const seasonHost = $(container, '#cine-season-select');
    const episodeHost = $(container, '#cine-episodes');
    const firstSeason = info.seasons_list[0];

    let epScope = null;
    scope.onCleanup(() => epScope?.destroy());
    const loadSeason = async (seasonNumber) => {
      epScope?.destroy();
      epScope = createScope();
      episodeHost.innerHTML = '<p class="z-muted">Loading episodes…</p>';
      try {
        const episodes = await getCinemaSeason(info.id, seasonNumber);
        episodeHost.innerHTML = '';
        if (!episodes.length) {
          episodeHost.innerHTML = '<p class="z-muted">No episodes listed for this season.</p>';
          return;
        }
        episodes.forEach((ep) => {
          const row = document.createElement('div');
          episodeHost.appendChild(row);
          epScope.mount(M3.ListItem, row, {
            headline: `${ep.number}. ${ep.name}`,
            supporting: [ep.air_date, ep.runtime ? `${ep.runtime} min` : '', ep.overview].filter(Boolean).join(' · '),
            lines: 2,
            leading: M3.createRawSnippet(() => ({
              render: () => `<span class="z-ep-num">${ep.number}</span>`
            }))
          });
        });
      } catch {
        episodeHost.innerHTML = '<p class="z-muted">Episodes are unavailable right now.</p>';
      }
    };

    scope.select(seasonHost, {
      label: 'Season',
      value: String(firstSeason.number),
      options: info.seasons_list.map((s) => ({ value: String(s.number), text: `${s.name}${s.episodes ? ` · ${s.episodes} eps` : ''}` })),
      onchange: (value) => loadSeason(Number(value))
    });
    loadSeason(firstSeason.number);
  }

  // ── More like this ──
  const moreHost = $(container, '#cine-more');
  const similar = filterByMaturity(info.similar);
  const recs = filterByMaturity(info.recommendations);
  const seen = new Set();
  const more = [...similar, ...recs].filter((item) => {
    const key = `${item.kind || 'movie'}-${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  more.slice(0, 18).forEach((item) => moreHost.appendChild(createCardElement(item, scope)));
  if (!more.length) {
    createEmptyState(moreHost, {
      icon: ICONS.search,
      title: 'No close matches yet',
      body: 'Browse the catalogue to find something similar.',
      actionLabel: 'Browse movies',
      actionHref: href('/movies/browse?kind=movie')
    }, scope);
  }
}

function openTrailerDialog(info) {
  openM3Dialog({
    headline: `${info.title.english} — trailer`,
    icon: ICONS.play,
    renderBody: (bodyEl) => {
      bodyEl.innerHTML = `
        <div class="z-trailer">
          <iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(info.trailer.key)}?autoplay=1&rel=0"
                  title="${escapeHtml(info.trailer.name)}" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>
        </div>
      `;
    },
    renderButtons: (btnEl, dialogScope, close) => {
      dialogScope.button(btnEl, { label: 'Close', variant: 'tonal', onclick: close });
    }
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// My List
// ═══════════════════════════════════════════════════════════════════════════
export async function renderCinemaListPage(container, scope) {
  setTitle('My List');
  const items = getMyList().filter((x) => x.kind === 'movie' || x.kind === 'tv');

  container.innerHTML = `
    <div class="z-page z-cinema-list">
      <header class="z-page-head">
        <div>
          <h1>My List</h1>
          <p class="z-page-sub">${items.length} saved title${items.length === 1 ? '' : 's'} — synced on this device.</p>
        </div>
        <div class="z-page-head-actions" id="list-actions"></div>
      </header>
      <div class="z-grid" id="list-grid"></div>
      <section class="b-section" id="list-recent" hidden>
        <div class="b-section-head"><h2>Recently viewed</h2></div>
        <div class="z-grid" id="list-more"></div>
      </section>
    </div>
  `;

  const grid = $(container, '#list-grid');
  if (!items.length) {
    createEmptyState(grid, {
      icon: ICONS.bookmark,
      title: 'Your list is empty',
      body: 'Tap “My List” on any movie or show to keep it here.',
      actionLabel: 'Browse movies',
      actionHref: href('/movies/browse?kind=movie')
    }, scope);
  } else {
    items.forEach((entry) => {
      grid.appendChild(createCardElement({
        kind: entry.kind,
        id: String(entry.id),
        title: entry.title,
        poster: entry.poster,
        banner: entry.banner,
        year: entry.year,
        format: entry.format || (entry.kind === 'tv' ? 'TV' : 'MOVIE'),
        average_score: entry.score || 0
      }, scope));
    });
  }

  // Recently viewed cinema titles
  const recent = getMovieHistory().filter((x) => !items.some((i) => String(i.id) === String(x.id) && i.kind === x.kind));
  if (recent.length) {
    $(container, '#list-recent').hidden = false;
    recent.slice(0, 18).forEach((item) => $(container, '#list-more').appendChild(createCardElement(item, scope)));
  }
}
