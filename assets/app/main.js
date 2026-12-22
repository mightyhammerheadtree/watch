/**
 * b-anime — focused anime search and playback shell.
 * M3 Svelte components are used for all interactive controls.
 */
import { createScope, initSnackbar, toast, escapeHtml } from './ui.js';
import { getTitle, getSettings, getHistory, importHistoryText } from './state.js';
import { configureNetwork, getServers, searchAnime } from './engine.js';
import Net from './net.js';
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
    const savedServer = String(entry.server || getSettings().default_server || 'reanime');
    const server = savedServer === 'bee' ? 'reanime' : savedServer === 'kissa' ? 'mkissa' : savedServer;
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

function buildSettingsDrawer() {
  const drawer = document.getElementById('settings-drawer');
  const backdrop = document.getElementById('settings-backdrop');
  const content = document.getElementById('settings-content');
  const close = () => { drawer.hidden = true; backdrop.hidden = true; };
  const open = () => { drawer.hidden = false; backdrop.hidden = false; document.querySelector('#network-backend')?.focus(); };
  mountButton(document.getElementById('settings-button'), 'Settings', open, 'text');
  document.getElementById('settings-close')?.addEventListener('click', close);
  backdrop?.addEventListener('click', close);
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !drawer.hidden) close(); });

  const settings = getSettings();
  content.innerHTML = `
    <section class="set-block"><h3>Network</h3>
      <label class="setting-label" for="network-backend">Connection mode</label>
      <select id="network-backend"><option value="auto">Automatic · direct, then Pulsar/Wisp</option><option value="direct">Direct where allowed · tunnels for blocked sources</option><option value="pulsar">Pulsar tunnel</option><option value="wisp">Wisp relay</option></select>
      <p class="setting-help">Automatic mode falls back to Pulsar and Wisp if direct requests fail. Anime source APIs prefer the tunnel routes in automatic mode.</p>
      <label class="setting-label" for="pulsar-host">Pulsar server</label><input id="pulsar-host" type="text" autocomplete="off" />
      <label class="setting-label" for="pulsar-port">Pulsar port</label><input id="pulsar-port" type="number" min="1" max="65535" />
      <label class="setting-label" for="wisp-url">Wisp relay URL</label><input id="wisp-url" type="url" autocomplete="off" />
      <p class="setting-help">Relay availability, provider restrictions and browser/network policy can affect whether a tunnel connects.</p>
      <div class="settings-actions"><button type="button" id="network-test">Test tunnel</button><span id="network-status" role="status"></span></div>
    </section>
    <section class="set-block"><h3>Playback</h3><label class="setting-label" for="default-server">Preferred server</label><select id="default-server"></select>
      <p class="setting-help">The player iframe runs on the provider’s site. Parent-app tunnels do not automatically proxy requests made inside an iframe.</p>
    </section>
    <section class="set-block"><h3>History</h3><p class="setting-help">Export and import watch progress using the buttons in the top bar.</p></section>`;
  const set = (patch) => {
    const next = updateSettings(patch);
    configureNetwork(next);
    return next;
  };
  const backend = content.querySelector('#network-backend');
  const host = content.querySelector('#pulsar-host');
  const port = content.querySelector('#pulsar-port');
  const wisp = content.querySelector('#wisp-url');
  const server = content.querySelector('#default-server');
  backend.value = settings.backend || 'auto';
  host.value = settings.pulsarHost || '216.250.119.217';
  port.value = String(settings.pulsarPort || 4393);
  wisp.value = settings.wispUrl || 'wss://truffled.lol/wisp/';
  server.innerHTML = STREAM_SERVER_OPTIONS;
  server.value = settings.default_server || 'reanime';
  backend.addEventListener('change', () => set({ backend: backend.value }));
  host.addEventListener('change', () => set({ pulsarHost: host.value.trim() || '216.250.119.217' }));
  port.addEventListener('change', () => set({ pulsarPort: Number(port.value) || 4393 }));
  wisp.addEventListener('change', () => set({ wispUrl: wisp.value.trim() || 'wss://truffled.lol/wisp/' }));
  server.addEventListener('change', () => set({ default_server: server.value }));
  content.querySelector('#network-test')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    const status = content.querySelector('#network-status');
    status.textContent = 'Connecting…';
    const mode = backend.value === 'auto' ? 'pulsar' : backend.value;
    if (mode === 'direct') { status.textContent = 'Direct mode selected'; button.disabled = false; return; }
    const ok = await Net.warmup(mode);
    status.textContent = ok ? `${mode} tunnel connected` : `${mode} could not connect; check relay/network availability`;
    button.disabled = false;
  });
}

const STREAM_SERVER_OPTIONS = getServers()
  .map((server) => `<option value="${escapeHtml(server.id)}">${escapeHtml(server.name)}</option>`)
  .join('');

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

configureNetwork(getSettings());
document.getElementById('brand-home')?.addEventListener('click', () => navigate('/browse'));
buildHeader();
buildSettingsDrawer();
document.addEventListener('error', (event) => {
  const img = event.target;
  if (!(img instanceof HTMLImageElement) || img.dataset.netRetry) return;
  const original = img.currentSrc || img.src;
  try {
    const parsed = new URL(original, location.href);
    if (parsed.origin === location.origin || ['data:', 'blob:'].includes(parsed.protocol)) return;
  } catch { return; }
  img.dataset.netRetry = 'pending';
  Net.loadImage(original).then((blobUrl) => {
    if (img.isConnected) { img.dataset.netRetry = 'done'; img.src = blobUrl; }
  }).catch(() => { img.dataset.netRetry = 'failed'; });
}, true);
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
