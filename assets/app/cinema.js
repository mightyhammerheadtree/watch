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
  createChipRow,
  createScope,
  createCardElement,
  createCardSkeleton,
  createEmptyState,
  createInfoRow,
  createRail,
  createRailSkeleton,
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
          <p class="z-hero-eyebrow">${svgIcon(ICONS.localMovies, 16)} Featured on zoobra</p>
          <h1 class="z-hero-title">${escapeHtml(item.title?.english || 'Untitled')}</h1>
          <div class="z-hero-meta">
            ${item.average_score ? `<span class="z-chip z-chip--score">${svgIcon(ICONS.star, 13)} ${(item.average_score / 10).toFixed(1)}</span>` : ''}
            <span class="z-chip">${escapeHtml(item.kind === 'tv' ? 'Series' : 'Movie')}</span>
            ${item.year ? `<span class="z-chip">${escapeHtml(item.year)}</span>` : ''}
            ${item.rating_tv ? `<span class="z-chip z-chip--rating">${escapeHtml(item.rating_tv)}</span>` : ''}
          </div>
          <p class="z-hero-desc">${escapeHtml(item.description || 'Stream movies and TV shows in one place.')}</p>
          <div class="z-hero-actions">
            <span class="z-hero-details"></span>
            <span class="z-hero-list"></span>
          </div>
        </div>
        <div class="z-hero-controls">
          <span class="z-hero-arrows">
            <span class="z-hero-prev"></span>
            <span class="z-hero-next"></span>
          </span>
          <div class="z-hero-dots">
            ${items.map((_, i) => `<button type="button" class="z-hero-dot${i === index ? ' is-active' : ''}" data-slide="${i}" aria-label="Featured title ${i + 1}" aria-current="${i === index ? 'true' : 'false'}"></button>`).join('')}
          </div>
        </div>
      </section>
    `;

    const go = () => navigate(href(`/${item.kind}/${item.id}`));
    heroScope.button($(host, '.z-hero-details'), {
      label: 'Details',
      icon: ICONS.info,
      variant: 'filled',
      size: 'm',
      onclick: go
    });

    const listed = isInMyList(item.kind, item.id);
    heroScope.button($(host, '.z-hero-list'), {
      label: listed ? 'In My List' : 'My List',
      icon: listed ? ICONS.check : ICONS.add,
      variant: 'tonal',
      size: 'm',
      onclick: () => {
        const added = toggleMyList({ ...myListEntryFromInfo(item) });
        toast(added ? 'Added to My List' : 'Removed from My List');
        paint(index);
      }
    });

    heroScope.button($(host, '.z-hero-prev'), {
      icon: ICONS.chevronLeft,
      variant: 'tonal',
      size: 'xs',
      title: 'Previous featured title',
      onclick: () => paint(index - 1)
    });
    heroScope.button($(host, '.z-hero-next'), {
      icon: ICONS.chevronRight,
      variant: 'tonal',
      size: 'xs',
      title: 'Next featured title',
      onclick: () => paint(index + 1)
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
      <div class="z-rail-stack" id="cine-rails">${createRailSkeleton('Trending this week').outerHTML}</div>
    </div>
  `;

  const railsHost = $(container, '#cine-rails');
  let data;
  try {
    data = await getCinemaHome();
  } catch (err) {
    console.error('[zoobra] cinema home', err);
    $(container, '#cine-hero').innerHTML = '';
    railsHost.innerHTML = '';
    createEmptyState(railsHost, {
      icon: ICONS.warning,
      title: 'Cinema catalogue is offline',
      body: 'We could not reach TMDB. Check your connection and try again.',
      actionLabel: 'Retry',
      onAction: () => navigate(href('/movies'))
    }, scope);
    return;
  }
  if (scope.destroyed) return;

  const heroHost = $(container, '#cine-hero');
  if (data.hero?.length) {
    mountCinemaHero(heroHost, filterByMaturity(data.hero), scope);
  } else {
    heroHost.innerHTML = '';
  }

  railsHost.innerHTML = '';
  const rows = data.rows;

  // My List first when it has entries — cinema's "continue watching".
  const mylist = getMyList().filter((x) => x.kind === 'movie' || x.kind === 'tv');
  if (mylist.length) {
    railsHost.appendChild(createRail({
      title: 'My List',
      subtitle: `${mylist.length} saved`,
      items: mylist,
      seeAllHref: href('/movies/list'),
      scope
    }));
  }

  const recentlyViewed = getMovieHistory().slice(0, 12);
  if (recentlyViewed.length) {
    railsHost.appendChild(createRail({
      title: 'Pick up where you left off',
      items: recentlyViewed,
      scope
    }));
  }

  const get = (key) => filterByMaturity(rows.find((r) => r.key === key)?.items || []);

  const trending = get('trending');
  if (trending.length) {
    railsHost.appendChild(createRail({ title: 'Trending this week', items: trending, scope }));
    railsHost.appendChild(createRail({
      title: 'Top 10 today',
      subtitle: 'Most watched on zoobra right now',
      items: trending.slice(0, 10),
      ranked: true,
      scope
    }));
  }

  const defs = [
    ['movies_popular', 'Popular movies', '/movies/browse?kind=movie'],
    ['tv_popular', 'Popular series', '/movies/browse?kind=tv'],
    ['movies_now', 'In theatres now', '/movies/browse?kind=movie&sort=newest'],
    ['tv_airing', 'Airing this week', '/movies/browse?kind=tv&sort=newest'],
    ['movies_top', 'Top rated movies', '/movies/browse?kind=movie&sort=rating'],
    ['tv_top', 'Top rated series', '/movies/browse?kind=tv&sort=rating'],
    ['movies_upcoming', 'Coming soon', '/movies/browse?kind=movie&sort=newest']
  ];

  defs.forEach(([key, title, seeAll]) => {
    const items = get(key);
    if (items.length) railsHost.appendChild(createRail({ title, items, seeAllHref: href(seeAll), scope }));
  });

  // Genre shortcuts — chips are real m3svelte Chips.
  const chipsSection = document.createElement('section');
  chipsSection.className = 'z-rail z-rail--chips';
  chipsSection.innerHTML = `
    <div class="z-rail-head"><div class="z-rail-heading"><h2 class="z-rail-title">Browse by genre</h2></div></div>
    <div class="z-chip-row" id="cine-genres"></div>
  `;
  railsHost.appendChild(chipsSection);
  const genres = await getCinemaGenres();
  if (scope.destroyed) return;
  createChipRow($(chipsSection, '#cine-genres'), scope, (genres.movies || []).slice(0, 14), {
    onSelect: (id) => navigate(href(`/movies/browse?kind=movie&genre=${encodeURIComponent(id)}`))
  });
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
    variant: 'tonal',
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
            ${posterOf(info) ? `<img src="${escapeHtml(posterOf(info))}" alt="" />` : `<span>${cloverSvg(40)}</span>`}
          </div>
          <div class="z-title-copy">
            <p class="z-eyebrow">${escapeHtml(info.kind === 'tv' ? 'Series' : 'Movie')}${info.year ? ` · ${escapeHtml(info.year)}` : ''}${runtimeText ? ` · ${escapeHtml(runtimeText)}` : ''}</p>
            <h1>${escapeHtml(info.title.english)}</h1>
            ${info.tagline ? `<p class="z-title-tagline">${escapeHtml(info.tagline)}</p>` : ''}
            <div class="z-title-badges">
              ${info.average_score ? `<span class="z-chip z-chip--score">${svgIcon(ICONS.star, 13)} ${(info.average_score / 10).toFixed(1)}</span>` : ''}
              ${info.rating_tv ? `<span class="z-chip z-chip--rating">${escapeHtml(info.rating_tv)}</span>` : ''}
              ${info.status_text ? `<span class="z-chip">${escapeHtml(info.status_text)}</span>` : ''}
              ${info.vote_count ? `<span class="z-chip">${Number(info.vote_count).toLocaleString()} votes</span>` : ''}
            </div>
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
          <div class="z-rail-stack" id="cine-more"></div>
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
    variant: 'tonal',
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
    ['Release', info.release_date || '—', ICONS.calendar],
    ['Runtime', runtimeText || '—', ICONS.tune],
    ['Status', info.status_text || '—', ICONS.info]
  ];
  if (info.kind === 'tv' && info.network) factRows.push(['Network', info.network, ICONS.tv]);
  if (info.crew?.director) factRows.push(['Director', info.crew.director, ICONS.person]);
  if (info.crew?.creator) factRows.push(['Creator', info.crew.creator, ICONS.person]);
  if (info.genres.length) factRows.push(['Genres', info.genres.join(' · '), ICONS.tune]);
  if (info.original_language) factRows.push(['Language', info.original_language.toUpperCase(), ICONS.info]);

  factRows.forEach(([headline, supporting, icon]) => {
    createInfoRow(facts, scope, { icon, headline, supporting });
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
  if (similar.length) moreHost.appendChild(createRail({ title: 'Similar titles', items: similar, scope }));
  if (recs.length) moreHost.appendChild(createRail({ title: 'Recommended for you', items: recs, scope }));
  if (!similar.length && !recs.length) {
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
      <div class="z-rail-stack" id="list-more"></div>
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
    $(container, '#list-more').appendChild(createRail({ title: 'Recently viewed', items: recent, scope }));
  }
}
