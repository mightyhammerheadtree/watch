/**
 * zoobra — application shell
 *
 *   • Mode switch: anime (mint / clover) ↔ cinema (blood orange / film)
 *   • Desktop top bar + mobile bottom navigation
 *   • First-visit desktop/mobile chooser (remembered, changeable in Settings)
 *   • Instant search that follows the active mode
 */
import { ICONS, svgIcon } from './icons.js';
import {
  M3,
  createScope,
  mountWithClass,
  escapeHtml,
  initSnackbar,
  openMaturityDialog,
  toast
} from './ui.js';
import {
  MATURITY_LEVELS,
  applyLayout,
  applyMode,
  completeOnboarding,
  getMode,
  getSettings,
  getTitle,
  needsOnboarding,
  setMode,
  subscribe
} from './state.js';
import { searchAnime } from './engine.js';
import { searchCinema } from './movies.js';
import { href, initRouter, navigate, onRouteChange, refreshRoute } from './router.js';
import { cloverSvg, initTheme, MODE_ART, setTitle } from './theme.js';
import {
  renderAnimePage,
  renderBrowsePage,
  renderHistoryPage,
  renderHomePage,
  renderNotFoundPage,
  renderNotificationsPage,
  renderSchedulePage,
  renderSettingsPage,
  renderWatchPage
} from './pages.js';
import {
  renderCinemaBrowsePage,
  renderCinemaHomePage,
  renderCinemaListPage,
  renderCinemaTitlePage
} from './cinema.js';

initTheme();
initSnackbar();

const $ = (sel) => document.querySelector(sel);
const navHost = $('#top-nav');
const viewHost = $('#b-anime-view');
const actionsHost = $('#header-actions');
const modeHost = $('#mode-switch');
const bottomHost = $('#bottom-nav');
const searchWrap = $('#top-search-wrap');
const searchFieldHost = $('#top-search-field');
const searchDropdown = $('#top-search-dropdown');
const brandMark = $('#brand-mark');

// ───────── Navigation per mode ─────────
const ANIME_NAV = [
  { id: 'home', label: 'Home', path: '/', icon: ICONS.home },
  { id: 'browse', label: 'Browse', path: '/browse', icon: ICONS.explore },
  { id: 'schedule', label: 'Schedule', path: '/schedule', icon: ICONS.calendar },
  { id: 'history', label: 'History', path: '/history', icon: ICONS.history },
  { id: 'settings', label: 'Settings', path: '/settings', icon: ICONS.info }
];

const CINEMA_NAV = [
  { id: 'cinema-home', label: 'Home', path: '/movies', icon: ICONS.home },
  { id: 'cinema-movies', label: 'Movies', path: '/movies/browse?kind=movie', icon: ICONS.cinema },
  { id: 'cinema-tv', label: 'TV Shows', path: '/movies/browse?kind=tv', icon: ICONS.tv },
  { id: 'cinema-list', label: 'My List', path: '/movies/list', icon: ICONS.bookmark },
  { id: 'settings', label: 'Settings', path: '/settings', icon: ICONS.info }
];

function navItems() {
  return getMode() === 'cinema' ? CINEMA_NAV : ANIME_NAV;
}

function activeNavId(routeName) {
  if (routeName === 'anime' || routeName === 'watch') return 'browse';
  if (routeName === 'cinema-title') return /\/tv\/[^/]+\/?$/.test(location.pathname) ? 'cinema-tv' : 'cinema-movies';
  if (routeName === 'cinema-browse') {
    const kind = new URLSearchParams(location.search).get('kind') || 'movie';
    return kind === 'tv' ? 'cinema-tv' : 'cinema-movies';
  }
  if (routeName === 'cinema-home') return 'cinema-home';
  if (routeName === 'cinema-list') return 'cinema-list';
  return routeName;
}

// ───────── Brand ─────────
if (brandMark) brandMark.innerHTML = cloverSvg(26);
const brandLink = document.getElementById('top-brand-link');
if (brandLink) brandLink.setAttribute('href', href('/'));

// ───────── Mode switch (two little pictures + labels) ─────────
let modeScope = null;
function renderModeSwitch() {
  if (!modeHost) return;
  modeScope?.destroy();
  modeScope = createScope();
  const active = getMode();
  modeHost.innerHTML = '';

  const items = [
    { value: 'anime', label: 'Anime' },
    { value: 'cinema', label: 'Movies' }
  ];

  items.forEach((item) => {
    const host = document.createElement('span');
    host.className = 'z-mode-btn-host';
    modeHost.appendChild(host);
    mountWithClass(modeScope, M3.Button, host, {
      variant: active === item.value ? 'filled' : 'text',
      size: 'xs',
      'aria-pressed': active === item.value ? 'true' : 'false',
      'aria-label': item.value === 'cinema' ? 'Switch to movies & TV' : 'Switch to anime',
      title: item.value === 'cinema' ? 'Switch to movies & TV' : 'Switch to anime',
      children: M3.createRawSnippet(() => ({
        render: () => `<span class="z-mode-btn-inner">
          <span class="z-mode-art z-mode-art--${item.value}">${MODE_ART[item.value]}</span>
          <span class="z-mode-label">${item.label}</span>
        </span>`
      })),
      onclick: () => switchMode(item.value)
    }, `z-mode-btn${active === item.value ? ' is-active' : ''}`);
  });
}

function switchMode(next) {
  if (next === getMode()) {
    navigate(next === 'cinema' ? '/movies' : '/');
    return;
  }
  setMode(next);
  applyMode(next);
  clearSearch();
  renderChrome();
  navigate(next === 'cinema' ? '/movies' : '/');
}

// ───────── Desktop nav / header actions / mobile bottom nav ─────────
let chromeScope = null;
let currentRouteName = 'home';

function renderChrome() {
  chromeScope?.destroy();
  chromeScope = createScope();
  const mode = getMode();
  const active = activeNavId(currentRouteName);
  const items = navItems();
  const settings = getSettings();
  const layout = document.documentElement.dataset.layout || 'desktop';

  // Desktop primary nav
  if (navHost) {
    navHost.innerHTML = '';
    items.forEach((item) => {
      const host = document.createElement('span');
      navHost.appendChild(host);
      mountWithClass(chromeScope, M3.Button, host, {
        variant: 'text',
        size: 'xs',
        href: href(item.path),
        'aria-current': active === item.id ? 'page' : undefined,
        children: M3.createRawSnippet(() => ({ render: () => escapeHtml(item.label) }))
      }, `z-nav-btn${active === item.id ? ' is-active' : ''}`);
    });
  }

  // Header actions
  if (actionsHost) {
    actionsHost.innerHTML = '';
    if (layout === 'desktop') {
      const listHref = mode === 'cinema' ? href('/movies/list') : href('/history');
      const listHost = document.createElement('span');
      actionsHost.appendChild(listHost);
      chromeScope.button(listHost, {
        icon: ICONS.bookmark,
        variant: 'text',
        size: 'xs',
        title: mode === 'cinema' ? 'My List' : 'Watch history',
        href: listHref
      });
    }

    if (mode === 'anime' && layout === 'desktop') {
      const notifHost = document.createElement('span');
      actionsHost.appendChild(notifHost);
      chromeScope.button(notifHost, {
        icon: ICONS.notifications,
        variant: 'text',
        size: 'xs',
        title: 'Release notifications',
        href: href('/notification')
      });

      const matHost = document.createElement('span');
      actionsHost.appendChild(matHost);
      const level = MATURITY_LEVELS.find((l) => l.value === settings.maturity_rating);
      chromeScope.button(matHost, {
        label: level?.short || 'All',
        icon: ICONS.shield,
        variant: 'text',
        size: 'xs',
        title: 'Maturity rating filter',
        onclick: () => openMaturityDialog(renderChrome)
      });
    }

    const searchHost = document.createElement('span');
    searchHost.className = 'z-mobile-only';
    actionsHost.appendChild(searchHost);
    chromeScope.button(searchHost, {
      icon: ICONS.search,
      variant: 'text',
      size: 'xs',
      title: 'Search',
      onclick: () => openMobileSearch()
    });

    if (layout === 'desktop') {
      const settingsHost = document.createElement('span');
      actionsHost.appendChild(settingsHost);
      chromeScope.button(settingsHost, {
        icon: ICONS.settings,
        variant: 'text',
        size: 'xs',
        title: 'Settings',
        href: href('/settings')
      });
    }
  }

  // Mobile bottom navigation
  if (bottomHost) {
    bottomHost.innerHTML = '';
    items.forEach((item) => {
      const host = document.createElement('span');
      bottomHost.appendChild(host);
      mountWithClass(chromeScope, M3.Button, host, {
        variant: 'text',
        size: 'xs',
        href: href(item.path),
        'aria-current': active === item.id ? 'page' : undefined,
        children: M3.createRawSnippet(() => ({
          render: () => `<span class="z-bottom-inner">${svgIcon(item.icon, 21)}<span>${escapeHtml(item.label)}</span></span>`
        }))
      }, `z-bottom-btn${active === item.id ? ' is-active' : ''}`);
    });
  }

  document.documentElement.dataset.layout = layout;
}

// ───────── Search ─────────
let searchScope = null;
let searchTimer = null;
let searchSeq = 0;

function clearSearch() {
  if (searchTimer) clearTimeout(searchTimer);
  if (searchDropdown) {
    searchDropdown.hidden = true;
    searchDropdown.innerHTML = '';
  }
  const input = searchFieldHost?.querySelector('input');
  if (input) input.value = '';
}

function searchRoute(query) {
  return getMode() === 'cinema'
    ? `/movies/browse?q=${encodeURIComponent(query)}`
    : `/browse?q=${encodeURIComponent(query)}`;
}

async function fetchQuickResults(query) {
  if (getMode() === 'cinema') {
    const res = await searchCinema(query, 1);
    return (res.results || []).slice(0, 6);
  }
  const res = await searchAnime({ query, perPage: 6, page: 1 });
  return (res.results || []).slice(0, 6);
}

function renderResults(host, items, query, scope) {
  host.innerHTML = '';
  if (!items.length) {
    host.hidden = false;
    host.innerHTML = `<p class="z-qsearch-empty">No matches for “${escapeHtml(query)}”</p>`;
    return;
  }
  host.hidden = false;
  items.forEach((item) => {
    const row = document.createElement('div');
    host.appendChild(row);
    scope.mount(M3.ListItem, row, {
      href: href(item.kind ? `/${item.kind}/${item.id}` : `/anime/${item.id}`),
      headline: getTitle(item),
      supporting: [item.year, item.kind === 'movie' ? 'Movie' : item.kind === 'tv' ? 'Series' : (item.format || 'Anime')].filter(Boolean).join(' · '),
      lines: 2,
      leading: M3.createRawSnippet(() => ({
        render: () => `<img class="z-qsearch-thumb" src="${escapeHtml(item.poster || '')}" alt="" loading="lazy" />`
      }))
    });
  });
  const all = document.createElement('div');
  host.appendChild(all);
  scope.mount(M3.ListItem, all, {
    href: href(searchRoute(query)),
    headline: `See all results for “${query}”`,
    leading: M3.createRawSnippet(() => ({ render: () => svgIcon(ICONS.chevronRight, 20) }))
  });
}

function mountHeaderSearch() {
  if (!searchFieldHost) return;
  searchScope?.destroy();
  searchScope = createScope();
  searchFieldHost.innerHTML = '';
  const modeLabel = getMode() === 'cinema' ? 'movies & TV' : 'anime';

  searchScope.mount(M3.TextFieldOutlined, searchFieldHost, {
    label: `Search ${modeLabel}`,
    leadingIcon: ICONS.search,
    enter: () => {
      const input = searchFieldHost.querySelector('input');
      const value = input?.value?.trim() || '';
      clearSearch();
      navigate(value ? searchRoute(value) : (getMode() === 'cinema' ? '/movies/browse' : '/browse'));
    },
    oninput: (e) => {
      const value = (e?.target?.value ?? searchFieldHost.querySelector('input')?.value ?? '').trim();
      if (searchTimer) clearTimeout(searchTimer);
      if (value.length < 2) {
        if (searchDropdown) {
          searchDropdown.hidden = true;
          searchDropdown.innerHTML = '';
        }
        return;
      }
      searchTimer = setTimeout(async () => {
        const seq = ++searchSeq;
        try {
          const items = await fetchQuickResults(value);
          if (seq !== searchSeq) return;
          renderResults(searchDropdown, items, value, searchScope);
        } catch {}
      }, 240);
    }
  });

  const input = searchFieldHost.querySelector('input');
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (searchTimer) clearTimeout(searchTimer);
      if (searchDropdown) {
        searchDropdown.hidden = true;
        searchDropdown.innerHTML = '';
      }
      if (input.value) input.value = '';
      else input.blur();
    }
  });
}

document.addEventListener('click', (e) => {
  if (!e.target?.closest?.('#top-search-wrap')) {
    if (searchDropdown) {
      searchDropdown.hidden = true;
      searchDropdown.innerHTML = '';
    }
  }
});

let closeMobileSearch = null;

function openMobileSearch() {
  const host = document.getElementById('mobile-search-host');
  if (!host) return;
  host.innerHTML = `
    <div class="z-sheet" role="dialog" aria-modal="true" aria-label="Search zoobra">
      <div class="z-sheet-head">
        <h2>Search</h2>
        <span class="z-sheet-close"></span>
      </div>
      <div class="z-sheet-field" id="msearch-field"></div>
      <div class="z-sheet-results" id="msearch-results"></div>
    </div>
  `;
  const scope = createScope();
  const field = host.querySelector('#msearch-field');
  const results = host.querySelector('#msearch-results');
  const close = () => {
    scope.destroy();
    host.innerHTML = '';
    document.documentElement.classList.remove('z-sheet-open', 'z-locked');
    if (closeMobileSearch === close) closeMobileSearch = null;
  };
  closeMobileSearch = close;
  document.documentElement.classList.add('z-sheet-open', 'z-locked');
  host.querySelector('.z-sheet')?.addEventListener('click', (e) => {
    if (e.target === host.querySelector('.z-sheet')) close();
  });
  scope.button(host.querySelector('.z-sheet-close'), {
    icon: ICONS.close,
    variant: 'text',
    size: 's',
    title: 'Close search',
    onclick: close
  });
  host.querySelector('.z-sheet-close')?.addEventListener('click', close);

  let timer = null;
  const modeLabel = getMode() === 'cinema' ? 'movies & TV' : 'anime';
  scope.mount(M3.TextFieldOutlined, field, {
    label: `Search ${modeLabel}`,
    leadingIcon: ICONS.search,
    enter: () => {
      const value = field.querySelector('input')?.value?.trim() || '';
      if (!value) return;
      close();
      navigate(searchRoute(value));
    },
    oninput: (e) => {
      const value = (e?.target?.value ?? field.querySelector('input')?.value ?? '').trim();
      if (timer) clearTimeout(timer);
      if (value.length < 2) {
        results.innerHTML = '';
        return;
      }
      timer = setTimeout(async () => {
        try {
          const items = await fetchQuickResults(value);
          renderResults(results, items, value, scope);
        } catch {}
      }, 220);
    }
  });

  setTimeout(() => field.querySelector('input')?.focus(), 40);
}

// ───────── First-visit layout chooser ─────────
let onboardScope = null;
function openOnboarding() {
  const host = document.getElementById('onboarding-host');
  if (!host) return;
  onboardScope?.destroy();
  onboardScope = createScope();
  const scope = onboardScope;
  document.documentElement.classList.add('z-locked');
  host.innerHTML = `
    <div class="z-onboard" role="dialog" aria-modal="true" aria-labelledby="z-onboard-title">
      <div class="z-onboard-inner">
        <span class="z-onboard-mark">${cloverSvg(40)}</span>
        <h1 id="z-onboard-title">Welcome to zoobra</h1>
        <p class="z-onboard-sub">Anime and movies in one place. How are you watching today?</p>
        <div class="z-onboard-choices">
          <div class="z-onboard-choice" data-choice="desktop"></div>
          <div class="z-onboard-choice" data-choice="mobile"></div>
        </div>
        <p class="z-onboard-note">You can switch any time in <strong>Settings → Appearance</strong>.</p>
      </div>
    </div>
  `;

  const choices = [
    {
      value: 'desktop',
      title: 'Desktop',
      body: 'Wide shelves, a full top bar and bigger artwork. Best on a laptop, monitor or TV browser.',
      art: `<svg viewBox="0 0 96 64" aria-hidden="true"><rect x="6" y="8" width="84" height="44" rx="6" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M34 56h28" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M48 52v4" stroke="currentColor" stroke-width="2.4"/><rect x="14" y="16" width="26" height="16" rx="3" fill="currentColor" opacity=".25"/><rect x="44" y="16" width="14" height="16" rx="3" fill="currentColor" opacity=".18"/><rect x="62" y="16" width="20" height="7" rx="3" fill="currentColor" opacity=".3"/></svg>`
    },
    {
      value: 'mobile',
      title: 'Mobile',
      body: 'Compact header, bottom navigation and thumb-friendly rows. Best on a phone.',
      art: `<svg viewBox="0 0 96 64" aria-hidden="true"><rect x="34" y="4" width="28" height="56" rx="7" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M44 9h8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><rect x="39" y="17" width="18" height="20" rx="3" fill="currentColor" opacity=".25"/><path d="M40 50h16M40 54h10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" opacity=".6"/></svg>`
    }
  ];

  choices.forEach((choice) => {
    const hostEl = host.querySelector(`[data-choice="${choice.value}"]`);
    const cardHost = document.createElement('span');
    cardHost.className = 'z-onboard-card-host';
    hostEl.appendChild(cardHost);
    mountWithClass(scope, M3.Card, cardHost, {
      variant: 'elevated',
      children: M3.createRawSnippet(() => ({
        render: () => `<span class="z-onboard-card-inner">
          <span class="z-onboard-art">${choice.art}</span>
          <span class="z-onboard-name">${escapeHtml(choice.title)}</span>
          <span class="z-onboard-body">${escapeHtml(choice.body)}</span>
          <span class="z-onboard-cta">Use ${escapeHtml(choice.title.toLowerCase())} layout</span>
        </span>`
      })),
      onclick: () => {
        if (onboardScope !== scope) return;
        onboardScope = null;
        completeOnboarding(choice.value);
        applyLayout();
        scope.destroy();
        host.innerHTML = '';
        document.documentElement.classList.remove('z-locked');
        renderChrome();
        if (currentRouteName === 'settings') refreshRoute();
        toast(`${choice.title} layout saved — change it in Settings → Appearance`);
      }
    }, 'z-onboard-card');
  });

  setTimeout(() => host.querySelector('.z-onboard-card')?.focus?.(), 60);
}

// ───────── Settings → shell reactions ─────────
const unsubSettings = subscribe('settings', () => {
  applyMode(getMode());
  renderModeSwitch();
  renderChrome();
});
const unsubList = subscribe('mylist', () => {
  // Badges/hearts inside cards read this on next render.
});

window.addEventListener('zoobra:layout', () => renderChrome());
window.addEventListener('zoobra:onboard', () => openOnboarding());

// ───────── Route dispatch ─────────
let pageScope = null;

// Shared routes (settings, history, notifications, 404) keep whatever mode is
// active; only mode-specific sections force their identity.
function routeMode(route) {
  const name = String(route.name);
  if (name.startsWith('cinema')) return 'cinema';
  if (['home', 'browse', 'schedule', 'anime', 'watch'].includes(name)) return 'anime';
  return getMode();
}

function renderRouteError(err) {
  viewHost.innerHTML = `
    <div class="z-page-error">
      <span class="z-page-error-mark">${cloverSvg(36)}</span>
      <h1>Something went sideways</h1>
      <p>${escapeHtml(err?.message || 'This page could not be loaded.')}</p>
      <span class="z-page-error-action"></span>
    </div>
  `;
  const host = viewHost.querySelector('.z-page-error-action');
  pageScope?.button(host, {
    label: 'Try again',
    variant: 'filled',
    size: 's',
    onclick: () => navigate(location.pathname + location.search)
  });
}

onRouteChange(async (route) => {
  // The saved identity wins on the bare home URL: a cinema visitor reloading
  // the app lands on the movie home instead of being flipped to anime.
  if (route.name === 'home' && getMode() === 'cinema') {
    navigate('/movies', { replace: true });
    return;
  }
  // Any navigation dismisses a full-screen mobile sheet.
  try { closeMobileSearch?.(); } catch {}
  closeMobileSearch = null;
  if (searchDropdown) {
    searchDropdown.hidden = true;
    searchDropdown.innerHTML = '';
  }

  // Accent identity follows the section you are in.
  const mode = routeMode(route);
  if (getMode() !== mode) {
    setMode(mode);
    applyMode(mode);
    renderModeSwitch();
    mountHeaderSearch();
  }

  currentRouteName = route.name;
  renderChrome();
  setTitle('');

  pageScope?.destroy();
  pageScope = createScope();

  try {
    if (route.name === 'home') await renderHomePage(viewHost, pageScope);
    else if (route.name === 'browse') await renderBrowsePage(viewHost, pageScope, route);
    else if (route.name === 'schedule') await renderSchedulePage(viewHost, pageScope);
    else if (route.name === 'anime') await renderAnimePage(viewHost, pageScope, route);
    else if (route.name === 'watch') await renderWatchPage(viewHost, pageScope, route);
    else if (route.name === 'history') await renderHistoryPage(viewHost, pageScope);
    else if (route.name === 'notifications') await renderNotificationsPage(viewHost, pageScope);
    else if (route.name === 'settings') await renderSettingsPage(viewHost, pageScope);
    else if (route.name === 'cinema-home') await renderCinemaHomePage(viewHost, pageScope);
    else if (route.name === 'cinema-browse') await renderCinemaBrowsePage(viewHost, pageScope, route);
    else if (route.name === 'cinema-title') await renderCinemaTitlePage(viewHost, pageScope, route);
    else if (route.name === 'cinema-list') await renderCinemaListPage(viewHost, pageScope);
    else await renderNotFoundPage(viewHost, pageScope);
  } catch (err) {
    console.error('[zoobra] route render error:', err);
    renderRouteError(err);
  }
});

// ───────── Boot ─────────
renderModeSwitch();
mountHeaderSearch();
renderChrome();
initRouter();

if (needsOnboarding()) {
  openOnboarding();
} else {
  document.documentElement.dataset.layout = document.documentElement.dataset.layout || 'desktop';
}

const bootEl = document.getElementById('b-anime-boot');
if (bootEl) {
  bootEl.classList.add('is-done');
  setTimeout(() => bootEl.remove(), 260);
}

// Keep the shell tidy on unload
window.addEventListener('pagehide', () => {
  modeScope?.destroy();
  chromeScope?.destroy();
  searchScope?.destroy();
  unsubSettings?.();
  unsubList?.();
});
