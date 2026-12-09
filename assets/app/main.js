/**
 * b-anime — focused anime search and playback shell.
 * M3 Svelte components are used for all interactive controls.
 */
import { createScope, initSnackbar, toast, escapeHtml } from './ui.js';
import { getTitle, getSettings, getHistory, importHistoryText } from './state.js';
import { searchAnime } from './engine.js';
import { href, initRouter, navigate, onRouteChange } from './router.js';
import { initTheme, setTitle } from './theme.js';
import { renderBrowsePage, renderAnimePage, renderWatchPage, renderNotFoundPage } from './pages.js';

initTheme();
initSnackbar();

const viewHost = document.getElementById('b-anime-view');
const searchHost = document.getElementById('top-search-field');
const dropdown = document.getElementById('top-search-dropdown');
const uploadInput = document.getElementById('history-upload');
const headerScope = createScope();
let pageScope = null;
let searchTimer = 0;
let requestNumber = 0;

function mountButton(slot, label, onClick, variant = 'text') {
  headerScope.button(slot, { label, variant, size: 's', onclick: onClick });
}

function saveTextFile(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportHistory() {
  const rows = getHistory().map((entry) => {
    const id = String(entry.anime_id || entry.id || '');
    const episode = Math.max(1, Number(entry.ep_num) || 1);
    const minute = Math.max(0, Math.floor((Number(entry.progress) || 0) / 60));
    const server = String(entry.server || getSettings().default_server || 'bee');
    return [id, episode, minute, server].join('\t');
  }).filter((line) => line.split('\t')[0]);
  const contents = ['B-ANIME-HISTORY\t1', 'id\tepisode\tminute\tserver', ...rows].join('\n') + '\n';
  saveTextFile('b-anime-history.txt', contents);
  toast(`${rows.length} show${rows.length === 1 ? '' : 's'} exported`);
}

function uploadHistory() {
  uploadInput?.click();
}

uploadInput?.addEventListener('change', async () => {
  const file = uploadInput.files?.[0];
  if (!file) return;
  try {
    const text = typeof file.text === 'function' ? await file.text() : await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read that history file'));
      reader.readAsText(file);
    });
    const result = importHistoryText(text);
    toast(`${result.imported} history entr${result.imported === 1 ? 'y' : 'ies'} imported`);
    if (result.imported) navigate('/browse');
  } catch (error) {
    toast(error?.message || 'Could not read that history file');
  } finally {
    uploadInput.value = '';
  }
});

function buildHeader() {
  if (!searchHost) return;
  searchHost.innerHTML = `
    <label class="z-search-box">
      <input class="z-search-input" id="anime-search" type="search" placeholder="Search anime" aria-label="Search anime" autocomplete="off" spellcheck="false" />
    </label>`;
  const input = searchHost.querySelector('input');
  const uploadSlot = document.getElementById('history-upload-button');
  const downloadSlot = document.getElementById('history-download-button');
  mountButton(uploadSlot, 'Upload', uploadHistory, 'text');
  mountButton(downloadSlot, 'Download', exportHistory, 'text');

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      const query = input.value.trim();
      dropdown.hidden = true;
      navigate(query ? `/browse?q=${encodeURIComponent(query)}` : '/browse');
    } else if (event.key === 'Escape') {
      dropdown.hidden = true;
      input.blur();
    }
  });
  input.addEventListener('input', () => {
    const query = input.value.trim();
    window.clearTimeout(searchTimer);
    if (query.length < 2) {
      dropdown.hidden = true;
      dropdown.innerHTML = '';
      return;
    }
    searchTimer = window.setTimeout(async () => {
      const seq = ++requestNumber;
      try {
        const result = await searchAnime({ query, perPage: 6, page: 1 });
        if (seq !== requestNumber) return;
        const items = (result.results || []).slice(0, 6);
        dropdown.innerHTML = items.length ? items.map((item) => `
          <a class="z-qsearch-row" href="${href(`/anime/${encodeURIComponent(item.id)}`)}">
            <img src="${escapeHtml(item.poster || '')}" alt="" loading="lazy" />
            <span><strong>${escapeHtml(getTitle(item))}</strong><small>${escapeHtml([item.year, item.format, item.rating_tv].filter(Boolean).join(' · '))}</small></span>
          </a>`).join('') : `<p class="z-qsearch-empty">No anime found</p>`;
        dropdown.hidden = false;
      } catch {
        dropdown.hidden = true;
      }
    }, 220);
  });
}

buildHeader();
document.addEventListener('click', (event) => {
  if (!event.target.closest('#top-search-wrap')) dropdown.hidden = true;
});

function showError(error) {
  viewHost.innerHTML = `<section class="b-page-error"><h1>Could not open this page</h1><p>${escapeHtml(error?.message || 'Please try again.')}</p><button type="button" class="b-retry">Back to search</button></section>`;
  viewHost.querySelector('.b-retry')?.addEventListener('click', () => navigate('/browse'));
}

onRouteChange(async (route) => {
  dropdown.hidden = true;
  const input = document.getElementById('anime-search');
  if (input && route.name === 'browse') input.value = route.query.get('q') || '';
  setTitle(route.name === 'anime' ? '' : route.name === 'watch' ? 'Now Playing' : '');
  pageScope?.destroy();
  pageScope = createScope();
  try {
    if (route.name === 'browse') await renderBrowsePage(viewHost, pageScope, route);
    else if (route.name === 'anime') await renderAnimePage(viewHost, pageScope, route);
    else if (route.name === 'watch') await renderWatchPage(viewHost, pageScope, route);
    else await renderNotFoundPage(viewHost, pageScope);
  } catch (error) {
    console.error('[b-anime] route error', error);
    showError(error);
  }
});

initRouter();
const boot = document.getElementById('b-anime-boot');
if (boot) {
  boot.classList.add('is-done');
  setTimeout(() => boot.remove(), 180);
}
window.addEventListener('pagehide', () => {
  pageScope?.destroy();
  headerScope.destroy();
  if (searchTimer) clearTimeout(searchTimer);
});
