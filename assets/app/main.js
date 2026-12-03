/**
 * b-anime — Desktop application shell: top-bar navigation, instant search, route dispatch
 */
import { ICONS, svgIcon } from './icons.js';
import {
  M3,
  childrenMountSnippet,
  createScope,
  escapeHtml,
  initSnackbar,
  openMaturityDialog,
  toast
} from './ui.js';
import {
  MATURITY_LEVELS,
  getSettings,
  getTitle,
  subscribe
} from './state.js';
import { searchAnime } from './engine.js';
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
  renderWatchPage
} from './pages.js';

initSnackbar();

// Sync the Wisp fallback toggle with the WispNet runtime config
function syncWispSetting() {
  try {
    if (window.WispNet?.config) {
      window.WispNet.config.enabled = getSettings().wisp_enabled !== false;
    }
  } catch {}
}
syncWispSetting();
subscribe('settings', syncWispSetting);

const navHost = document.getElementById('top-nav');
const viewHost = document.getElementById('b-anime-view');
const notifSlot = document.getElementById('top-notif-slot');
const maturitySlot = document.getElementById('top-maturity-slot');
const searchInput = document.getElementById('top-search-input');
const searchDropdown = document.getElementById('top-search-dropdown');

// ───────── Top-Bar Primary Navigation (desktop only) ─────────
const NAV_ITEMS = [
  { id: 'home', text: 'Home', path: '/' },
  { id: 'browse', text: 'Browse', path: '/browse' },
  { id: 'schedule', text: 'Schedule', path: '/schedule' },
  { id: 'history', text: 'History', path: '/history' },
  { id: 'settings', text: 'Settings', path: '/settings' }
];

let currentNavKey = '';
function renderTopNav(activeRouteName) {
  const mappedKey = (activeRouteName === 'anime' || activeRouteName === 'watch') ? 'browse' : activeRouteName;
  if (mappedKey === currentNavKey || !navHost) return;
  currentNavKey = mappedKey;
  navHost.innerHTML = NAV_ITEMS.map((item) => `
    <a class="b-topnav-link${item.id === mappedKey ? ' is-active' : ''}" href="${escapeHtml(href(item.path))}"
       ${item.id === mappedKey ? 'aria-current="page"' : ''}>${item.text}</a>
  `).join('');
}

// ───────── Top App Bar Controls (Random, Notifications, Maturity Rating) ─────────
const topScope = createScope();

topScope.button(notifSlot, {
  icon: ICONS.notifications,
  variant: 'text',
  size: 'xs',
  title: 'Release Notifications',
  href: href('/notification')
});

let matScope = null;
function renderMaturityBtn() {
  matScope?.destroy();
  matScope = createScope();
  maturitySlot.innerHTML = '';
  const rating = getSettings().maturity_rating;
  const level = MATURITY_LEVELS.find((l) => l.value === rating);
  matScope.button(maturitySlot, {
    label: level?.short || 'All',
    icon: ICONS.shield,
    variant: 'text',
    size: 'xs',
    title: 'Maturity rating filter',
    onclick: () => openMaturityDialog(renderMaturityBtn)
  });
}
renderMaturityBtn();
subscribe('settings', renderMaturityBtn);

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
        searchDropdown.innerHTML = `<div class="b-qsearch-empty">No quick matches for "${escapeHtml(val)}"</div>`;
        return;
      }
      searchDropdown.hidden = false;
      searchDropdown.innerHTML = `
        ${items.map((a) => `
          <a class="b-qsearch-item" href="${escapeHtml(href(`/anime/${a.id}`))}">
            <img src="${escapeHtml(a.poster || '')}" alt="" loading="lazy" />
            <div class="b-qsearch-meta">
              <strong>${escapeHtml(getTitle(a))}</strong>
              <span>${escapeHtml([a.format || 'TV', a.year, a.average_score ? `★ ${(a.average_score / 10).toFixed(1)}` : ''].filter(Boolean).join(' · '))}</span>
            </div>
          </a>
        `).join('')}
        <a class="b-qsearch-all" href="${escapeHtml(href(`/browse?q=${encodeURIComponent(val)}`))}">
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
      if (searchInput.value) searchInput.value = '';
      else searchInput.blur();
    }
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
  renderTopNav(route.name);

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
    else renderNotFoundPage(viewHost, pageScope);
  } catch (err) {
    console.error('[b-anime] route render error:', err);
  }
});

// Start router & remove initial boot screen
initRouter();
const bootEl = document.getElementById('b-anime-boot');
if (bootEl) {
  bootEl.classList.add('is-done');
  setTimeout(() => bootEl.remove(), 250);
}
