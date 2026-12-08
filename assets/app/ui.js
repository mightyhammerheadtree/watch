/**
 * b-anime — m3svelte.js Component Mounting Toolkit, Reusable Cards & Dialogs
 */
import * as M3 from '../m3svelte.js';
import { ICONS, svgIcon } from './icons.js';
import {
  MATURITY_LEVELS,
  getTitle,
  getHistoryEntry,
  getSettings,
  updateSettings
} from './state.js';
import { href, navigate, refreshRoute } from './router.js';
import { cloverSvg } from './theme.js';

export { M3 };

const {
  mount,
  unmount,
  createRawSnippet,
  Button,
  FAB,
  Card,
  Chip,
  ChipChooser,
  ConnectedButtons,
  Dialog,
  Divider,
  Icon,
  LinearProgress,
  ListItem,
  LoadingIndicator,
  SelectOutlined,
  Slider,
  Snackbar,
  Switch,
  Tabs,
  TextFieldOutlined,
  TextFieldOutlinedMultiline,
  VariableTabs,
  snackbar
} = M3;

export { Card, ChipChooser, ConnectedButtons, Icon, ListItem, Divider };

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function timeAgo(ts) {
  if (!ts) return '';
  const ms = typeof ts === 'number' ? ts : new Date(ts).getTime();
  if (isNaN(ms)) return '';
  const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(ms).toLocaleDateString();
}

// ───────── Snippet Builders (Svelte 5 createRawSnippet) ─────────
export function rawSnippet(html, setup) {
  return createRawSnippet(() => ({
    render: () => html,
    setup
  }));
}

export function textSnippet(label) {
  return rawSnippet(`<span>${escapeHtml(label)}</span>`);
}

export function iconOnlySnippet(icon, size = 20) {
  return rawSnippet(svgIcon(icon, size));
}

export function iconTextSnippet(icon, label, size = 18) {
  return rawSnippet(
    `<span class="b-btn-inner">${svgIcon(icon, size)}<span>${escapeHtml(label)}</span></span>`
  );
}

/**
 * Snippet whose `setup(el)` mounts child m3svelte components inside a
 * `display:contents` container and automatically unmounts them on teardown.
 */
export function childrenMountSnippet(mountIntoContainer) {
  return createRawSnippet(() => ({
    render: () => `<div style="display:contents"></div>`,
    setup: (el) => {
      const subScope = createScope();
      mountIntoContainer(el, subScope);
      return () => subScope.destroy();
    }
  }));
}

// ───────── Lifecycle Scope (tracks & unmounts Svelte 5 instances) ─────────
export function createScope() {
  const instances = [];
  const cleanups = [];
  let destroyed = false;

  return {
    get destroyed() {
      return destroyed;
    },
    mount(Comp, target, props = {}) {
      if (destroyed || !target) return null;
      const inst = mount(Comp, { target, props });
      instances.push(inst);
      return inst;
    },
    onCleanup(fn) {
      if (typeof fn === 'function') cleanups.push(fn);
    },
    button(target, { label = '', icon = null, variant = 'filled', size = 's', square = false, href: linkHref, onclick, title, disabled = false, className = '' } = {}) {
      const iconOnly = Boolean(icon && !label);
      const children = iconOnly
        ? iconOnlySnippet(icon, size === 'xs' ? 18 : size === 'm' ? 22 : 20)
        : icon
          ? iconTextSnippet(icon, label, size === 'm' ? 20 : 18)
          : textSnippet(label);

      const props = {
        variant,
        size,
        square,
        iconType: iconOnly ? 'full' : (icon ? 'left' : 'none'),
        children
      };
      if (linkHref) props.href = linkHref;
      if (onclick) props.onclick = onclick;
      if (title) props.title = title;
      if (title && iconOnly) props['aria-label'] = title;
      if (disabled) props.disabled = true;

      const el = this.mount(Button, target, props);
      if (className) {
        const node = target.querySelector(':scope > .m3-container') || target.lastElementChild;
        String(className).split(/\s+/).filter(Boolean).forEach((cls) => node?.classList.add(cls));
      }
      return el;
    },
    fab(target, { icon, text = '', color = 'primary', size = 'normal', elevation = 'normal', onclick, title } = {}) {
      const props = { color, size, elevation, icon };
      if (text) props.text = text;
      if (onclick) props.onclick = onclick;
      if (title) props.title = title;
      return this.mount(FAB, target, props);
    },
    chip(target, { label, variant = 'input', icon = null, trailingIcon = null, selected = false, elevated = false, onclick, title } = {}) {
      const props = {
        variant,
        selected,
        elevated,
        children: textSnippet(label)
      };
      if (icon) props.icon = icon;
      if (trailingIcon) props.trailingIcon = trailingIcon;
      if (onclick) props.onclick = onclick;
      if (title) props.title = title;
      return this.mount(Chip, target, props);
    },
    switchControl(labelTarget, { checked = false, icons = 'checked', disabled = false, onchange, ariaLabel = '' } = {}) {
      const props = { checked, icons, disabled };
      if (onchange) props.onchange = onchange;
      if (ariaLabel) props['aria-label'] = ariaLabel;
      return this.mount(Switch, labelTarget, props);
    },
    select(target, { label = '', options = [], value = '', width = '100%', onchange, disabled = false } = {}) {
      return this.mount(SelectOutlined, target, {
        label,
        options,
        value,
        width,
        disabled,
        onchange: (e) => onchange?.(e.target.value, e)
      });
    },
    textField(target, { label = '', value = '', leadingIcon = null, trailing = null, enter = null, oninput = null, type = 'text', multiline = false, placeholder } = {}) {
      const Comp = multiline ? TextFieldOutlinedMultiline : TextFieldOutlined;
      const props = { label, value };
      if (!multiline) props.type = type;
      if (leadingIcon) props.leadingIcon = leadingIcon;
      if (trailing) props.trailing = trailing;
      if (enter) props.enter = enter;
      if (oninput) props.oninput = (e) => oninput(e.target.value, e);
      if (placeholder) props['aria-label'] = placeholder;
      return this.mount(Comp, target, props);
    },
    tabs(target, { items = [], tab = '', secondary = false, variable = true, onchange } = {}) {
      const Comp = variable ? VariableTabs : Tabs;
      return this.mount(Comp, target, {
        items,
        tab,
        secondary,
        onchange: (e) => {
          if (e?.target?.value !== undefined) onchange?.(e.target.value, e);
        }
      });
    },
    progress(target, percent = 0, height = 4) {
      return this.mount(LinearProgress, target, {
        percent: Math.max(0, Math.min(100, Number(percent) || 0)),
        height
      });
    },
    loader(target, size = 48, container = true) {
      return this.mount(LoadingIndicator, target, { size, container });
    },
    divider(target, inset = false) {
      return this.mount(Divider, target, { inset });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      while (cleanups.length) {
        const fn = cleanups.pop();
        try { fn(); } catch {}
      }
      while (instances.length) {
        const inst = instances.pop();
        try { unmount(inst); } catch {}
      }
    }
  };
}

// ───────── Global Snackbar Toast ─────────
let snackbarMounted = false;

export function initSnackbar() {
  if (snackbarMounted) return;
  snackbarMounted = true;
  const host = document.createElement('div');
  host.id = 'b-anime-snackbar-host';
  document.body.appendChild(host);
  mount(Snackbar, { target: host });
}

export function toast(message, actions = {}, closable = false, timeout = 3600) {
  initSnackbar();
  try {
    snackbar(message, actions, closable, timeout);
  } catch (e) {
    console.log('[toast]', message);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Cards — one M3 Card component renders anime AND cinema posters
// ═══════════════════════════════════════════════════════════════════════════
export function routeForItem(item, opts = {}) {
  if (!item) return href('/');
  const kind = item.kind || item.media_type;
  const id = String(item.id || item.tmdb_id || item.mal_id || '');
  if (opts.watchDirect) {
    if (kind === 'movie' || kind === 'tv') return href(`/${kind}/${id}`);
    return href(`/watch/${id}/${opts.epNum || item.ep_num || 1}`);
  }
  if (kind === 'movie' || kind === 'tv') return href(`/${kind}/${id}`);
  return href(`/anime/${id}`);
}

function itemPoster(item) {
  return item?.poster || item?.poster_large || item?.cover_image?.large || item?.img || '';
}

function itemSubtitle(item, opts) {
  if (opts.subtitle) return opts.subtitle;
  const bits = [];
  if (item?.year) bits.push(item.year);
  const kind = item?.kind || item?.media_type;
  if (kind === 'movie') bits.push('Movie');
  else if (kind === 'tv') bits.push('Series');
  else if (item?.status === 'RELEASING') bits.push('Airing');
  else if (item?.status === 'NOT_YET_RELEASED') bits.push('Upcoming');
  if (!kind && item?.format) bits.push(item.format);
  if (item?.runtime && !kind) bits.push(`${item.runtime}m`);
  return bits.filter(Boolean).join(' · ');
}

function cardMarkup(item, opts) {
  const title = getTitle(item);
  const poster = itemPoster(item);
  const score = Number(item?.average_score || 0);
  const relationBadge = opts.relationBadge || '';
  const epBadge = opts.epBadge || (item?.ep_num ? `EP ${item.ep_num}` : '');
  const progress = Math.max(0, Math.min(100, Number(opts.progressPercent) || 0));

  return `
    <div class="z-card-frame">
      <div class="z-card-poster">
        ${poster
          ? `<img src="${escapeHtml(poster)}" alt="${escapeHtml(title)}" loading="lazy" decoding="async" />`
          : `<span class="z-card-poster-empty"></span>`}
        <div class="z-card-top">
          ${score > 0 ? `<span class="z-badge">${(score / 10).toFixed(1)}</span>` : '<span></span>'}
          ${relationBadge
            ? `<span class="z-badge z-badge-accent">${escapeHtml(relationBadge)}</span>`
            : epBadge ? `<span class="z-badge">${escapeHtml(epBadge)}</span>` : ''}
        </div>
        ${progress > 0 ? `<span class="z-card-progress"><i style="width:${progress}%"></i></span>` : ''}
      </div>
      <div class="z-card-meta">
        <h3 class="z-card-title" title="${escapeHtml(title)}">${escapeHtml(title)}</h3>
        <p class="z-card-sub">${escapeHtml(itemSubtitle(item, opts))}</p>
      </div>
    </div>
  `;
}

/**
 * Poster card used by every grid/rail in both modes.
 * Rendered by m3svelte's Card (ripple, focus ring, elevation and hover are the
 * real M3 behaviours) with the poster markup as its children.
 */
export function createCardElement(item, scope, opts = {}) {
  const title = getTitle(item);
  const wrap = document.createElement('article');
  wrap.className = `z-card${opts.className ? ` ${opts.className}` : ''}`;
  wrap.setAttribute('role', 'listitem');
  wrap.dataset.kind = item?.kind || item?.media_type || 'anime';
  wrap.dataset.id = String(item?.id || '');

  const host = document.createElement('span');
  host.className = 'z-card-host';
  wrap.appendChild(host);

  const go = () => {
    if (opts.onSelect) opts.onSelect(item);
    else navigate(routeForItem(item, opts));
  };

  const isAnime = !['movie', 'tv'].includes(item?.kind || item?.media_type || '');
  const history = opts.progressPercent === undefined && isAnime ? getHistoryEntry(item?.id) : null;
  const progressPercent = opts.progressPercent !== undefined
    ? opts.progressPercent
    : (history && history.duration > 0 && history.progress > 0
      ? Math.min(100, Math.round((history.progress / history.duration) * 100))
      : 0);

  const html = cardMarkup(item, { ...opts, progressPercent });

  try {
    mountWithClass(scope, Card, host, {
      variant: 'elevated',
      'aria-label': `${title} — open details`,
      children: rawSnippet(html),
      onclick: go
    }, 'z-m3-card');
  } catch (err) {
    // Never leave a hole in a grid: fall back to a plain anchor card.
    host.innerHTML = `<a class="z-m3-card z-m3-card--fallback" href="${escapeHtml(routeForItem(item, opts))}">${html}</a>`;
    host.querySelector('a')?.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      go();
    });
  }

  const img = host.querySelector('img');
  if (img) {
    if (img.complete) img.classList.add('is-loaded');
    else img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true });
    // Broken poster: leave a calm grey tile instead of a blank frame.
    img.addEventListener('error', () => {
      const posterBox = img.closest('.z-card-poster');
      img.remove();
      if (posterBox && !posterBox.querySelector('.z-card-poster-empty')) {
        const empty = document.createElement('span');
        empty.className = 'z-card-poster-empty';
        posterBox.prepend(empty);
      }
    }, { once: true });
  }
  return wrap;
}

/** Back-compat alias: the same card renders anime and cinema. */
export const createAnimeCardElement = createCardElement;

export function createCardSkeleton() {
  const el = document.createElement('article');
  el.className = 'z-card z-card--skeleton';
  el.innerHTML = `<span class="z-card-host"><div class="z-skel-poster b-shimmer"></div><div class="z-skel-line b-shimmer"></div></span>`;
  return el;
}

// ═══════════════════════════════════════════════════════════════════════════
// Rails (Hulu-style peeking shelves) — arrows are real M3 icon buttons
// ═══════════════════════════════════════════════════════════════════════════
export function mountM3Tabs(target, scope, items, activeValue, onChange) {
  if (!target) return () => {};
  target.innerHTML = '';
  const host = document.createElement('span');
  host.className = 'z-tabs-host';
  target.appendChild(host);

  let current = activeValue;
  const choose = (value) => {
    if (!value || value === current) return;
    current = value;
    onChange?.(value);
  };

  const fallback = () => {
    host.innerHTML = '';
    const row = document.createElement('div');
    row.className = 'z-tablite';
    row.setAttribute('role', 'tablist');
    items.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `z-tablite-btn${item.value === current ? ' is-active' : ''}`;
      btn.dataset.tab = item.value;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', item.value === current ? 'true' : 'false');
      btn.textContent = item.name;
      row.appendChild(btn);
    });
    row.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tab]');
      if (!btn) return;
      row.querySelectorAll('[data-tab]').forEach((b) => {
        const on = b === btn;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      choose(btn.dataset.tab);
    });
    host.appendChild(row);
  };

  try {
    scope.mount(VariableTabs, host, {
      items: items.map((item) => ({ value: item.value, name: item.name })),
      tab: activeValue,
      onchange: (e) => {
        const value = e?.target?.value;
        if (value) choose(value);
      }
    });
    // Radios are visually hidden; make the visible labels drive them too.
    host.querySelectorAll('label[for]').forEach((label) => {
      label.addEventListener('click', () => {
        const input = host.querySelector(`input[id="${cssEscape(label.getAttribute('for') || '')}"]`);
        if (input?.value) choose(input.value);
      });
    });
    if (!host.querySelector('label')) fallback();
  } catch {
    fallback();
  }

  return (next) => {
    current = next;
    const input = host.querySelector(`input[value="${cssEscape(String(next))}"]`);
    if (input) input.checked = true;
    host.querySelectorAll('.z-tablite-btn').forEach((b) => {
      const on = b.dataset.tab === String(next);
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  };
}

export function createEmptyState(container, { icon = null, title = '', body = '', actionLabel = '', onAction = null, actionHref = '' } = {}, scope) {
  container.innerHTML = `
    <div class="z-empty">
      ${icon ? `<span class="z-empty-icon">${svgIcon(icon, 22)}</span>` : ''}
      <h2>${escapeHtml(title)}</h2>
      ${body ? `<p>${escapeHtml(body)}</p>` : ''}
      <span class="z-empty-action"></span>
    </div>
  `;
  const slot = container.querySelector('.z-empty-action');
  if (actionLabel && scope) {
    if (actionHref) scope.button(slot, { label: actionLabel, variant: 'filled', size: 's', href: actionHref });
    else if (onAction) scope.button(slot, { label: actionLabel, variant: 'filled', size: 's', onclick: onAction });
  }
  return container;
}


export function createInfoRow(container, scope, { icon = null, headline = '', supporting = '', trailing = '', href: linkHref = '', onclick = null }) {
  const host = document.createElement('div');
  host.className = 'z-info-row';
  container.appendChild(host);
  const props = {
    headline,
    supporting,
    lines: supporting ? 2 : 1,
    leading: icon ? rawSnippet(svgIcon(icon, 22)) : undefined
  };
  if (trailing) props.trailing = trailing;
  if (linkHref) props.href = linkHref;
  if (onclick) props.onclick = onclick;
  scope.mount(ListItem, host, props);
  return host;
}

export function createLoaderBlock(container, label = 'Loading…', size = 36) {
  container.innerHTML = `
    <div class="z-loading-block">
      <span class="z-loading-mark">${cloverSvg(30)}</span>
      <p>${escapeHtml(label)}</p>
    </div>
  `;
  return container;
}

/** Mount a component and tag its rendered root, keeping M3's own classes. */
export function mountWithClass(scope, Comp, target, props = {}, className = '') {
  const inst = scope.mount(Comp, target, props);
  const el = target.querySelector(':scope > .m3-container') || target.querySelector('.m3-container') || target.firstElementChild;
  if (el && className) {
    String(className).split(/\s+/).filter(Boolean).forEach((cls) => el.classList.add(cls));
  }
  return inst;
}

export function cssEscape(value) {
  const str = String(value ?? '');
  try {
    if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(str);
  } catch {}
  return str.replace(/(["\\])/g, '\\$1');
}

// ───────── Modal Dialog Helper (m3svelte.js Dialog) ─────────
export function openM3Dialog({ headline, icon = null, renderBody, renderButtons, onClose }) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const scope = createScope();

  let closed = false;
  const closeDialog = () => {
    if (closed) return;
    closed = true;
    scope.destroy();
    host.remove();
    onClose?.();
  };

  scope.mount(Dialog, host, {
    open: true,
    headline,
    ...(icon ? { icon } : {}),
    ontoggle: (e) => {
      if (e.newState === 'closed') closeDialog();
    },
    children: createRawSnippet(() => ({
      render: () => `<div class="b-dialog-body"></div>`,
      setup: (el) => {
        renderBody?.(el, scope, closeDialog);
      }
    })),
    buttons: createRawSnippet(() => ({
      render: () => `<div class="b-dialog-actions"></div>`,
      setup: (el) => {
        renderButtons?.(el, scope, closeDialog);
      }
    }))
  });

  return closeDialog;
}

// ───────── Maturity Rating Picker Dialog ─────────
export function openMaturityDialog(onChanged) {
  const current = getSettings().maturity_rating;

  openM3Dialog({
    headline: 'Maturity Rating',
    icon: ICONS.shield,
    renderBody: (bodyEl, scope, close) => {
      bodyEl.innerHTML = `
        <p class="b-muted" style="margin:0 0 1rem">
          Only show titles rated at or below this level. Titles above it are hidden from shelves, search, and schedules.
        </p>
        <div class="b-mat-options" id="mat-options"></div>
      `;
      // Plain wrapping buttons — ConnectedButtons forces a single
      // overflow:hidden row that clips the long "All Ratings" label.
      const row = bodyEl.querySelector('#mat-options');
      MATURITY_LEVELS.forEach((lvl) => {
        const sp = document.createElement('span');
        row.appendChild(sp);
        scope.button(sp, {
          label: lvl.label,
          variant: current === lvl.value ? 'filled' : 'tonal',
          size: 's',
          onclick: () => {
            updateSettings({ maturity_rating: lvl.value });
            toast(`Maturity filter set to ${lvl.label}`);
            onChanged?.();
            close();
            refreshRoute();
          }
        });
      });
    },
    renderButtons: (btnEl, scope, close) => {
      scope.button(btnEl, { label: 'Close', variant: 'text', onclick: close });
    }
  });
}
