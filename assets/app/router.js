/**
 * b-anime — Location-Independent SPA Router
 * Works seamlessly at domain root (/), GitHub Pages subpaths (/watch/), or any subfolder.
 */

let basePath = '';
try {
  // Derive install prefix from this ES module's own URL (.../assets/app/router.js)
  const u = new URL(import.meta.url);
  const m = u.pathname.match(/^(.*)\/assets\/app\/router\.js$/);
  if (m && m[1]) basePath = m[1];
} catch {}

window.__BANIME_BASE__ = basePath;

// Recover GitHub Pages 404 deep-link redirect if present
try {
  const saved = sessionStorage.getItem('zoobra_404_path')
    || sessionStorage.getItem('b-anime_404_path')
    || sessionStorage.getItem('yayaya_404_path')
    || sessionStorage.getItem('animetsu_404_path');
  if (saved) {
    sessionStorage.removeItem('zoobra_404_path');
    sessionStorage.removeItem('b-anime_404_path');
    sessionStorage.removeItem('yayaya_404_path');
    sessionStorage.removeItem('animetsu_404_path');
    const prefixed = basePath + '/';
    if (!basePath || saved.startsWith(prefixed) || saved === basePath) {
      history.replaceState(null, '', saved);
    }
  }
} catch {}

export function getBase() {
  return basePath;
}

export function href(routePath = '/') {
  const clean = routePath.startsWith('/') ? routePath : '/' + routePath;
  return (basePath || '') + clean;
}

function stripBase(pathname) {
  let p = pathname || '/';
  if (basePath && p.startsWith(basePath)) {
    p = p.slice(basePath.length) || '/';
  }
  if (!p.startsWith('/')) p = '/' + p;
  // Strip index.html when opened via /index.html
  if (p === '/index.html') p = '/';
  return p;
}

export function parseRoute() {
  const rawPath = stripBase(location.pathname);
  const query = new URLSearchParams(location.search);

  // Normalize /watch?id=123&ep=2 -> watch route
  if (rawPath === '/watch' || rawPath === '/watch/') {
    const qId = query.get('id');
    const qEp = query.get('ep') || '1';
    if (qId) {
      return { name: 'watch', params: { id: qId, ep: qEp }, query, path: `/watch/${qId}/${qEp}` };
    }
  }

  const segs = rawPath.split('/').filter(Boolean);

  if (segs.length === 0 || segs[0] === 'home') {
    return { name: 'home', params: {}, query, path: '/' };
  }
  if (segs[0] === 'browse' || segs[0] === 'search') {
    return { name: 'browse', params: {}, query, path: '/browse' };
  }
  if (segs[0] === 'schedule') {
    return { name: 'schedule', params: {}, query, path: '/schedule' };
  }
  if (segs[0] === 'anime' && segs[1]) {
    return { name: 'anime', params: { id: decodeURIComponent(segs[1]) }, query, path: `/anime/${segs[1]}` };
  }
  if (segs[0] === 'movies' || segs[0] === 'cinema') {
    const sub = segs[1] || '';
    if (sub === 'browse' || sub === 'search') {
      return { name: 'cinema-browse', params: {}, query, path: '/movies/browse' };
    }
    if (sub === 'list' || sub === 'my-list') {
      return { name: 'cinema-list', params: {}, query, path: '/movies/list' };
    }
    if (sub === 'movie' || sub === 'tv') {
      return { name: 'cinema-title', params: { id: decodeURIComponent(segs[2] || ''), kind: sub }, query, path: `/movies/${sub}/${segs[2] || ''}` };
    }
    if (sub === 'title') {
      return {
        name: 'cinema-title',
        params: { id: decodeURIComponent(segs[2] || ''), kind: segs[3] === 'tv' ? 'tv' : 'movie' },
        query,
        path: `/movies/title/${segs[2] || ''}/${segs[3] || 'movie'}`
      };
    }
    return { name: 'cinema-home', params: {}, query, path: '/movies' };
  }
  if (segs[0] === 'movie' && segs[1]) {
    return { name: 'cinema-title', params: { id: decodeURIComponent(segs[1]), kind: 'movie' }, query, path: `/movie/${segs[1]}` };
  }
  if (segs[0] === 'tv' && segs[1]) {
    return { name: 'cinema-title', params: { id: decodeURIComponent(segs[1]), kind: 'tv' }, query, path: `/tv/${segs[1]}` };
  }
  if (segs[0] === 'watch' && segs[1]) {
    const ep = segs[2] || query.get('ep') || '1';
    return {
      name: 'watch',
      params: { id: decodeURIComponent(segs[1]), ep: decodeURIComponent(ep) },
      query,
      path: `/watch/${segs[1]}/${ep}`
    };
  }
  if (segs[0] === 'history') {
    return { name: 'history', params: {}, query, path: '/history' };
  }
  if (segs[0] === 'notification' || segs[0] === 'notifications') {
    return { name: 'notifications', params: {}, query, path: '/notification' };
  }
  if (segs[0] === 'settings') {
    return { name: 'settings', params: {}, query, path: '/settings' };
  }

  return { name: 'notfound', params: {}, query, path: rawPath };
}

const routeListeners = new Set();

export function onRouteChange(fn) {
  routeListeners.add(fn);
  return () => routeListeners.delete(fn);
}

function notifyRoute() {
  const route = parseRoute();
  for (const fn of routeListeners) {
    try { fn(route); } catch (e) { console.error('[router]', e); }
  }
}

/** Re-render the current route in place (e.g. after a settings change). */
export function refreshRoute() {
  notifyRoute();
}

export function navigate(routePath, { replace = false, scrollTop = true } = {}) {
  const target = routePath.startsWith(basePath + '/') || (basePath && routePath === basePath)
    ? routePath
    : href(routePath);
  if (location.pathname + location.search === target) {
    notifyRoute();
    return;
  }
  if (replace) history.replaceState(null, '', target);
  else history.pushState(null, '', target);
  if (scrollTop) window.scrollTo({ top: 0, behavior: 'instant' });
  notifyRoute();
}

export function initRouter() {
  window.addEventListener('popstate', () => notifyRoute());

  // Intercept internal <a> clicks cleanly
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const anchor = e.target?.closest?.('a[href]');
    if (!anchor) return;
    if (anchor.target && anchor.target !== '_self') return;
    if (anchor.hasAttribute('download') || anchor.hasAttribute('data-external')) return;

    const rawHref = anchor.getAttribute('href') || '';
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('javascript:')) return;

    try {
      const url = new URL(rawHref, location.href);
      if (url.origin !== location.origin) return;
      if (basePath && !url.pathname.startsWith(basePath)) return;
      e.preventDefault();
      const dest = url.pathname + url.search + url.hash;
      if (location.pathname + location.search + location.hash !== dest) {
        history.pushState(null, '', dest);
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      notifyRoute();
    } catch {}
  });

  notifyRoute();
}
