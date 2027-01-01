/** Location-independent SPA router for the static b-anime app. */
let basePath = '';
try {
  const moduleUrl = new URL(import.meta.url);
  const match = moduleUrl.pathname.match(/^(.*)\/assets\/app\/router\.js$/);
  if (match?.[1]) basePath = match[1];
} catch {}
window.__BANIME_BASE__ = basePath;

try {
  const saved = sessionStorage.getItem('b-anime_404_path') || sessionStorage.getItem('zoobra_404_path');
  if (saved) {
    sessionStorage.removeItem('b-anime_404_path');
    sessionStorage.removeItem('zoobra_404_path');
    if (!basePath || saved.startsWith(`${basePath}/`) || saved === basePath) history.replaceState(null, '', saved);
  }
} catch {}

export function getBase() { return basePath; }
export function href(path = '/') {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${basePath}${clean}`;
}

function stripBase(pathname = '/') {
  let path = pathname || '/';
  if (basePath && path.startsWith(basePath)) path = path.slice(basePath.length) || '/';
  if (!path.startsWith('/')) path = `/${path}`;
  if (path === '/index.html') return '/';
  return path;
}

export function parseRoute() {
  const path = stripBase(location.pathname);
  const query = new URLSearchParams(location.search);
  const parts = path.split('/').filter(Boolean);
  if (!parts.length) return { name: 'browse', params: {}, query, path: '/' };
  if (parts[0] === 'browse' || parts[0] === 'search') return { name: 'browse', params: {}, query, path: '/browse' };
  if (parts[0] === 'anime' && parts[1]) return { name: 'anime', params: { id: decodeURIComponent(parts[1]) }, query, path: `/anime/${parts[1]}` };
  if (parts[0] === 'watch' && parts[1]) {
    const ep = parts[2] || query.get('ep') || '1';
    return { name: 'watch', params: { id: decodeURIComponent(parts[1]), ep: decodeURIComponent(ep) }, query, path: `/watch/${parts[1]}/${ep}` };
  }
  return { name: 'notfound', params: {}, query, path };
}

const listeners = new Set();
export function onRouteChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function notify() {
  const route = parseRoute();
  listeners.forEach((fn) => { try { fn(route); } catch (error) { console.error('[router]', error); } });
}
export function refreshRoute() { notify(); }
export function navigate(path, { replace = false, scrollTop = true } = {}) {
  const target = path.startsWith(`${basePath}/`) || (basePath && path === basePath) ? path : href(path);
  if (`${location.pathname}${location.search}` === target) { notify(); return; }
  if (replace) history.replaceState(null, '', target);
  else history.pushState(null, '', target);
  if (scrollTop) window.scrollTo({ top: 0, behavior: 'instant' });
  notify();
}
export function initRouter() {
  window.addEventListener('popstate', notify);
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.target?.closest?.('a[href]');
    if (!anchor || (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download') || anchor.hasAttribute('data-external')) return;
    const raw = anchor.getAttribute('href') || '';
    if (!raw || raw.startsWith('#') || raw.startsWith('mailto:') || raw.startsWith('javascript:')) return;
    try {
      const url = new URL(raw, location.href);
      if (url.origin !== location.origin || (basePath && !url.pathname.startsWith(basePath))) return;
      event.preventDefault();
      const destination = `${url.pathname}${url.search}${url.hash}`;
      if (`${location.pathname}${location.search}${location.hash}` !== destination) {
        history.pushState(null, '', destination);
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      notify();
    } catch {}
  });
  notify();
}
