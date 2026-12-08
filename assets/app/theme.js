/**
 * zoobra — mode & layout theming, brand marks and decorative motifs
 *
 * Two identities live in one shell:
 *   • anime  → mint green with a very light four-leaf-clover motif
 *   • cinema → blood orange / burnt orange, film-strip motif
 *
 * Both are dark, AMOLED-based Material 3 surfaces; accents tint rather than
 * flood. Everything here is CSS-token driven so m3svelte components inherit
 * the active identity automatically.
 */
import { applyLayout, applyMode, getMode, getSettings, resolveLayout } from './state.js';

// ───────── Four-leaf clover ─────────
export function cloverSvg(size = 24, className = '') {
  return `<svg class="z-clover ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <g fill="currentColor">
      <circle cx="12" cy="7.1" r="3.45"/>
      <circle cx="16.9" cy="12" r="3.45"/>
      <circle cx="12" cy="16.9" r="3.45"/>
      <circle cx="7.1" cy="12" r="3.45"/>
    </g>
    <circle cx="12" cy="12" r="1.5" fill="var(--z-clover-notch, #000)"/>
    <path d="M12 15.2c.15 2.6 1.1 4.4 2.9 5.9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`;
}

// ───────── Mode-switch art (the two little "images" in the toggle) ─────────
export const MODE_ART = {
  anime: `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="zArtAnime" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#0C2A21"/>
        <stop offset="0.55" stop-color="#123B2E"/>
        <stop offset="1" stop-color="#07110E"/>
      </linearGradient>
      <radialGradient id="zArtAnimeGlow" cx="0.7" cy="0.25" r="0.9">
        <stop offset="0" stop-color="#8CF0C4" stop-opacity="0.55"/>
        <stop offset="1" stop-color="#8CF0C4" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="48" height="48" rx="12" fill="url(#zArtAnime)"/>
    <rect width="48" height="48" rx="12" fill="url(#zArtAnimeGlow)"/>
    <g fill="#8CF0C4" opacity="0.95">
      <circle cx="24" cy="17.5" r="5.4"/>
      <circle cx="30.5" cy="24" r="5.4"/>
      <circle cx="24" cy="30.5" r="5.4"/>
      <circle cx="17.5" cy="24" r="5.4"/>
    </g>
    <circle cx="24" cy="24" r="2.3" fill="#08201A"/>
    <path d="M9 38.5h30" stroke="#8CF0C4" stroke-opacity="0.35" stroke-width="2" stroke-linecap="round"/>
  </svg>`,
  cinema: `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="zArtCine" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#3A120C"/>
        <stop offset="0.55" stop-color="#4A1710"/>
        <stop offset="1" stop-color="#140604"/>
      </linearGradient>
      <radialGradient id="zArtCineGlow" cx="0.3" cy="0.2" r="0.9">
        <stop offset="0" stop-color="#FF6A3D" stop-opacity="0.5"/>
        <stop offset="1" stop-color="#FF6A3D" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="48" height="48" rx="12" fill="url(#zArtCine)"/>
    <rect width="48" height="48" rx="12" fill="url(#zArtCineGlow)"/>
    <g fill="#FF7A4D">
      <rect x="15" y="14" width="18" height="20" rx="3.2" opacity="0.92"/>
      <rect x="18.6" y="18" width="10.8" height="7.2" rx="1.4" fill="#3A120C" opacity="0.85"/>
    </g>
    <g fill="#FF9A72" opacity="0.9">
      <rect x="8.5" y="17" width="4" height="4" rx="1.2"/>
      <rect x="8.5" y="23" width="4" height="4" rx="1.2"/>
      <rect x="8.5" y="29" width="4" height="4" rx="1.2"/>
      <rect x="35.5" y="17" width="4" height="4" rx="1.2"/>
      <rect x="35.5" y="23" width="4" height="4" rx="1.2"/>
      <rect x="35.5" y="29" width="4" height="4" rx="1.2"/>
    </g>
    <path d="M22.2 21.4l5.3 3.3-5.3 3.3z" fill="#FFE0D3"/>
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
