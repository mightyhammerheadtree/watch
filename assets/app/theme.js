/**
 * zoobra — mode & layout theming
 *
 * Two identities live in one shell:
 *   • anime  → dim sage
 *   • cinema → dim clay
 *
 * Both are near-black, AMOLED-based Material 3 surfaces; accents only tint
 * small details. Everything is CSS-token driven so m3svelte components
 * inherit the active identity automatically.
 */
import { applyLayout, applyMode, getMode, getSettings, resolveLayout } from './state.js';

let mq = null;

/** Apply persisted mode + layout, track scroll depth and viewport changes. */
export function initTheme() {
  applyMode(getMode());
  applyLayout();

  try {
    mq = window.matchMedia('(max-width: 860px)');
    const onChange = () => {
      if (getSettings().layout === 'auto') {
        applyLayout();
        window.dispatchEvent(new CustomEvent('zoobra:layout', { detail: { layout: resolveLayout() } }));
      }
    };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else mq.addListener(onChange);
  } catch {}

  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const root = document.documentElement;
      const max = Math.max(1, root.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, window.scrollY / max));
      root.style.setProperty('--z-scroll-progress', progress.toFixed(4));
      root.dataset.scrolled = window.scrollY > 24 ? 'true' : 'false';
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  onScroll();
}

export function modeLabel(mode = getMode()) {
  return mode === 'cinema' ? 'Movies' : 'Anime';
}

/** Document title helper that keeps the zoobra suffix consistent. */
export function setTitle(sub) {
  const base = getMode() === 'cinema' ? 'zoobra — movies & TV' : 'zoobra — anime';
  document.title = sub ? `${sub} · zoobra` : base;
}
