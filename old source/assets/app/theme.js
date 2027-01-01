/** b-anime document title and lightweight scroll indicator. */
export function initTheme() {
  document.documentElement.dataset.mode = 'anime';
  document.body?.setAttribute('data-mode', 'anime');
  let ticking = false;
  const update = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const root = document.documentElement;
      const max = Math.max(1, root.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, window.scrollY / max));
      root.style.setProperty('--z-scroll-progress', progress.toFixed(4));
    });
  };
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();
}

export function setTitle(sub = '') {
  document.title = sub ? `${sub} · b-anime` : 'b-anime — anime search & playback';
}
