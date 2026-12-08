/**
 * zoobra — mode & layout theming, brand marks and decorative motifs
 *
 * Two identities live in one shell:
 *   • anime  → dim sage with a small four-leaf-clover mark
 *   • cinema → dim clay, film-frame mark
 *
 * Both are near-black, AMOLED-based Material 3 surfaces; accents only tint
 * small details. Everything here is CSS-token driven so m3svelte components
 * inherit the active identity automatically.
 */
import { applyLayout, applyMode, getMode, getSettings, resolveLayout } from './state.js';

// ───────── Four-leaf clover ─────────
export function cloverSvg(size = 24, className = '') {
  return `<svg class="z-clover ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <g fill="currentColor">
      <circle cx="12" cy="7.2" r="3.4"/>
      <circle cx="16.8" cy="12" r="3.4"/>
      <circle cx="12" cy="16.8" r="3.4"/>
      <circle cx="7.2" cy="12" r="3.4"/>
    </g>
    <circle cx="12" cy="12" r="1.6" fill="var(--z-clover-notch, #000)"/>
  </svg>`;
}

// ───────── Mode-switch marks (flat, single-colour) ─────────
export const MODE_ART = {
  anime: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor">
    <circle cx="12" cy="7.4" r="3.1"/>
    <circle cx="16.6" cy="12" r="3.1"/>
    <circle cx="12" cy="16.6" r="3.1"/>
    <circle cx="7.4" cy="12" r="3.1"/>
    <circle cx="12" cy="12" r="1.4" fill="var(--z-clover-notch, #000)"/>
  </svg>`,
  cinema: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
    <rect x="3.2" y="5.4" width="17.6" height="13.2" rx="2.4"/>
    <path d="M10 9.2l4.6 2.8-4.6 2.8z" fill="currentColor" stroke="none"/>
  </svg>`
};

// ───────── Boot / runtime theming ─────────
let mq = null;

/** Apply persisted mode + layout and keep them in sync with the viewport. */
export function initTheme() {
  applyMode(getMode());
  applyLayout();

  try {
    mq = window.matchMedia('(max-width: 860px)');
    const onChange = () => {
      if (getSettings().layout === 'auto') {
        applyLayout();
        // Let listeners re-render chrome that differs between layouts.
        window.dispatchEvent(new CustomEvent('zoobra:layout', { detail: { layout: resolveLayout() } }));
      }
    };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else mq.addListener(onChange);
  } catch {}

  // Sticky header turns solid once the page scrolls past the hero.
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const scrolled = window.scrollY > 24;
      document.documentElement.dataset.scrolled = scrolled ? 'true' : 'false';
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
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
