/**
 * yayaya — Application Bootstrap, Adaptive M3 Shell (NavCMLX), Instant Search & Route Dispatcher
 */
import { ICONS, svgIcon } from './icons.js';
import {
  M3,
  childrenMountSnippet,
  createScope,
  escapeHtml,
  initSnackbar,
  openAniListDialog,
  toast
} from './ui.js';
import {
  applyAppearance,
  checkAniListHashCallback,
  getEffectiveTheme,
  getTitle,
  getUser,
  subscribe,
  updateSettings
} from './state.js';
import { getRandomAnime, searchAnime } from './engine.js';
import { href, initRouter, navigate, onRouteChange } from './router.js';
import {
  renderAnimePage,
  renderBrowsePage,
  renderHistoryPage,
  renderHomePage,
  renderNotFoundPage,
  renderNotificationsPage,
  renderSchedulePage,
  renderSettingsPage,
  renderWatchPage,
  renderWatchlistPage
} from './pages.js';

const { NavCMLX, NavCMLXItem, Switch } = M3;

// 1. Apply saved M3 Lavender theme & density immediately
applyAppearance();
initSnackbar();

const shellNavHost = document.getElementById('yayaya-nav');
const viewHost = document.getElementById('yayaya-view');
const randomSlot = document.getElementById('top-random-slot');
const notifSlot = document.getElementById('top-notif-slot');
const accountSlot = document.getElementById('top-account-slot');
const themeSwitchLabel = document.getElementById('top-theme-switch');
const searchInput = document.getElementById('top-search-input');
const searchDropdown = document.getElementById('top-search-dropdown');
const searchClearBtn = document.getElementById('top-search-clear');

// ───────── Adaptive Navigation Rail / Bar / Drawer (m3svelte.js NavCMLX) ─────────
const NAV_ITEMS = [
  { id: 'home', text: 'Home', path: '/', icon: ICONS.home },
  { id: 'browse', text: 'Browse', path: '/browse', icon: ICONS.explore },
  { id: 'schedule', text: 'Schedule', path: '/schedule', icon: ICONS.calendar },
  { id: 'watchlist', text: 'Library', path: '/watchlist', icon: ICONS.bookmark },
  { id: 'history', text: 'History', path: '/history', icon: ICONS.history },
  { id: 'settings', text: 'Settings', path: '/settings', icon: ICONS.settings }
];

let navScope = null;
let currentNavKey = '';

function mountAdaptiveNav(activeRouteName) {
  const mappedKey = (activeRouteName === 'anime' || activeRouteName === 'watch') ? 'browse' : activeRouteName;
  if (mappedKey === currentNavKey && navScope) return;
  currentNavKey = mappedKey;

  navScope?.destroy();
  navScope = createScope();
  shellNavHost.innerHTML = '';

  navScope.mount(NavCMLX, shellNavHost, {
    variant: 'auto',
    children: childrenMountSnippet((el, sub) => {
      NAV_ITEMS.forEach((item) => {
        sub.mount(NavCMLXItem, el, {
          variant: 'auto',
          icon: item.icon,
          text: item.text,
          selected: item.id === mappedKey,
          href: href(item.path)
        });
      });
    })
  });
}

// ───────── Top App Bar Controls (Random, Account, Sun/Moon M3 Switch) ─────────
const topScope = createScope();

topScope.button(randomSlot, {
  label: 'Surprise',
  icon: ICONS.shuffle,
  variant: 'tonal',
  size: 'xs',
  title: 'Watch a random anime',
  onclick: async () => {
    toast('Picking a random anime…');
    const id = await getRandomAnime();
    navigate(`/anime/${id}`);
  }
});

topScope.button(notifSlot, {
  icon: ICONS.notifications,
  variant: 'text',
  size: 'xs',
  title: 'Release Notifications',
  href: href('/notification')
});

let accScope = null;
function renderAccountBtn() {
  accScope?.destroy();
  accScope = createScope();
  accountSlot.innerHTML = '';
  const user = getUser();
  accScope.button(accountSlot, {
    label: user ? user.display_name : '',
    icon: ICONS.person,
    variant: user ? 'tonal' : 'text',
    size: 'xs',
    title: user ? `Connected as ${user.display_name}` : 'Connect or Import AniList',
    onclick: () => openAniListDialog(renderAccountBtn)
  });
}
renderAccountBtn();
subscribe('auth', renderAccountBtn);

let switchScope = null;
function renderThemeSwitch() {
  switchScope?.destroy();
  switchScope = createScope();
  themeSwitchLabel.innerHTML = '';
  const isDark = getEffectiveTheme() === 'dark';
  switchScope.mount(Switch, themeSwitchLabel, {
    checked: isDark,
    icons: 'both',
    uncheckedIcon: ICONS.lightMode,
    checkedIcon: ICONS.darkMode,
    'aria-label': 'Toggle dark lavender theme',
    onchange: (e) => {
      updateSettings({ theme: e.target.checked ? 'dark' : 'light' });
    }
  });
}
renderThemeSwitch();
subscribe('settings', renderThemeSwitch);

// ───────── Instant Header Search with Live Poster Popover & `/` Shortcut ─────────
let searchTimer = null;
let searchSeq = 0;

function closeSearchDropdown() {
  if (searchDropdown) {
    searchDropdown.hidden = true;
    searchDropdown.innerHTML = '';
  }
}

if (searchInput) {
  const brandLink = document.getElementById('top-brand-link');
  if (brandLink) brandLink.setAttribute('href', href('/'));

  searchInput.addEventListener('input', () => {
    const val = searchInput.value.trim();
    if (searchClearBtn) searchClearBtn.hidden = !val;
    clearTimeout(searchTimer);
    if (val.length < 2) {
      closeSearchDropdown();
      return;
    }
    searchTimer = setTimeout(async () => {
      const seq = ++searchSeq;
      const res = await searchAnime({ query: val, perPage: 6, page: 1 });
      if (seq !== searchSeq) return;
      const items = (res.results || []).slice(0, 6);
      if (!items.length) {
        searchDropdown.hidden = false;
        searchDropdown.innerHTML = `<div class="y-qsearch-empty">No quick matches for "${escapeHtml(val)}"</div>`;
        return;
      }
      searchDropdown.hidden = false;
      searchDropdown.innerHTML = `
        ${items.map((a) => `
          <a class="y-qsearch-item" href="${escapeHtml(href(`/anime/${a.id}`))}">
            <img src="${escapeHtml(a.poster || '')}" alt="" loading="lazy" />
            <div class="y-qsearch-meta">
              <strong>${escapeHtml(getTitle(a))}</strong>
              <span>${escapeHtml([a.format || 'TV', a.year, a.average_score ? `★ ${(a.average_score / 10).toFixed(1)}` : ''].filter(Boolean).join(' · '))}</span>
            </div>
          </a>
        `).join('')}
        <a class="y-qsearch-all" href="${escapeHtml(href(`/browse?q=${encodeURIComponent(val)}`))}">
          See all results for "${escapeHtml(val)}" ${svgIcon(ICONS.chevronRight, 16)}
        </a>
      `;
    }, 240);
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const val = searchInput.value.trim();
      closeSearchDropdown();
      searchInput.blur();
      navigate(val ? `/browse?q=${encodeURIComponent(val)}` : '/browse');
    } else if (e.key === 'Escape') {
      closeSearchDropdown();
      searchInput.blur();
    }
  });

  searchClearBtn?.addEventListener('click', () => {
    searchInput.value = '';
    searchClearBtn.hidden = true;
    closeSearchDropdown();
    searchInput.focus();
  });

  document.addEventListener('click', (e) => {
    if (!e.target?.closest?.('#top-search-wrap')) closeSearchDropdown();
  });

  // Press `/` anywhere outside inputs to focus quick search
  window.addEventListener('keydown', (e) => {
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });
}

// ───────── Route Dispatcher ─────────
let pageScope = null;

onRouteChange(async (route) => {
  closeSearchDropdown();
  mountAdaptiveNav(route.name);

  pageScope?.destroy();
  pageScope = createScope();

  try {
    if (route.name === 'home') await renderHomePage(viewHost, pageScope);
    else if (route.name === 'browse') await renderBrowsePage(viewHost, pageScope, route);
    else if (route.name === 'schedule') await renderSchedulePage(viewHost, pageScope);
    else if (route.name === 'anime') await renderAnimePage(viewHost, pageScope, route);
    else if (route.name === 'watch') await renderWatchPage(viewHost, pageScope, route);
    else if (route.name === 'watchlist') await renderWatchlistPage(viewHost, pageScope);
    else if (route.name === 'history') await renderHistoryPage(viewHost, pageScope);
    else if (route.name === 'notifications') await renderNotificationsPage(viewHost, pageScope);
    else if (route.name === 'settings') await renderSettingsPage(viewHost, pageScope);
    else renderNotFoundPage(viewHost, pageScope);
  } catch (err) {
    console.error('[yayaya] route render error:', err);
  }
});

// Handle AniList OAuth hash callback if returning from AniList login
checkAniListHashCallback().then((u) => {
  if (u) toast(`Connected AniList as ${u.display_name}!`);
});

// Start router & remove initial boot screen
initRouter();
const bootEl = document.getElementById('yayaya-boot');
if (bootEl) {
  bootEl.classList.add('is-done');
  setTimeout(() => bootEl.remove(), 350);
}
