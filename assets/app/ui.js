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
  maturityLabel,
  updateSettings
} from './state.js';
import { href, refreshRoute } from './router.js';

export { M3 };

const {
  mount,
  unmount,
  createRawSnippet,
  Button,
  FAB,
  Chip,
  Dialog,
  Divider,
  LinearProgress,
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
      if (className) props.class = className;

      return this.mount(Button, target, props);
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

// ───────── Expressive M3 Anime Card Builder ─────────
export function createAnimeCardElement(anime, scope, opts = {}) {
  const id = String(anime?.id || anime?.anime_id || anime?.mal_id || '');
  const title = getTitle(anime);
  const poster = anime?.poster || anime?.cover_image?.large || anime?.img || '';
  const score = Number(anime?.average_score || 0);
  const format = anime?.format || 'TV';
  const year = anime?.year || '';
  const epBadge = opts.epBadge || (anime?.ep_num ? `EP ${anime.ep_num}` : (anime?.total_eps ? `${anime.total_eps} eps` : ''));
  const relationBadge = opts.relationBadge || anime?.relation_type || '';
  const ratingLabel = maturityLabel(anime);

  const hist = getHistoryEntry(id);
  const targetHref = opts.watchDirect
    ? href(`/watch/${id}/${opts.epNum || anime?.ep_num || hist?.ep_num || 1}`)
    : href(`/anime/${id}`);

  const cardWrap = document.createElement('article');
  cardWrap.className = 'b-anime-card';

  let progressPercent = 0;
  if (opts.progressPercent !== undefined) {
    progressPercent = opts.progressPercent;
  } else if (hist && hist.duration > 0 && hist.progress > 0) {
    progressPercent = Math.min(100, Math.round((hist.progress / hist.duration) * 100));
  }

  cardWrap.innerHTML = `
    <a class="b-card-link" href="${escapeHtml(targetHref)}" aria-label="${escapeHtml(title)}">
      <div class="b-card-poster-wrap">
        ${poster
          ? `<img class="b-card-poster" src="${escapeHtml(poster)}" alt="${escapeHtml(title)}" loading="lazy" decoding="async" />`
          : `<div class="b-card-poster b-card-poster-empty">${svgIcon(ICONS.tv, 32)}</div>`
        }
        <div class="b-card-badges-top">
          ${score > 0 ? `<span class="b-pill b-pill-score">${svgIcon(ICONS.star, 12)} ${(score / 10).toFixed(1)}</span>` : '<span></span>'}
          <span class="b-pill b-pill-rating" data-rating-pill data-mal-id="${escapeHtml(id)}" data-rating-exact="${anime?.rating_exact ? '1' : '0'}" ${ratingLabel ? '' : 'hidden'}><span data-rating-label>${escapeHtml(ratingLabel)}</span></span>
        </div>
        <div class="b-card-hover-play">
          <span class="b-play-orb">${svgIcon(ICONS.play, 26)}</span>
        </div>
        <div class="b-card-badges-bottom">
          <span class="b-card-tags">
            <span class="b-pill b-pill-dark">${escapeHtml(format)}</span>
            ${relationBadge ? `<span class="b-pill b-pill-accent">${escapeHtml(relationBadge)}</span>` : ''}
          </span>
          ${epBadge ? `<span class="b-pill b-pill-primary">${escapeHtml(epBadge)}</span>` : ''}
        </div>
        ${progressPercent > 0 ? `<div class="b-card-progress"><div class="b-card-progress-fill" style="width:${progressPercent}%"></div></div>` : ''}
      </div>
      <div class="b-card-meta">
        <h3 class="b-card-title" title="${escapeHtml(title)}">${escapeHtml(title)}</h3>
        <p class="b-card-sub">
          ${opts.subtitle
            ? escapeHtml(opts.subtitle)
            : [year, anime?.status === 'RELEASING' ? 'Airing' : (anime?.status === 'NOT_YET_RELEASED' ? 'Upcoming' : 'Finished')].filter(Boolean).join(' · ')
          }
        </p>
      </div>
    </a>
  `;

  const img = cardWrap.querySelector('.b-card-poster');
  if (img && img.tagName === 'IMG') {
    if (img.complete) img.classList.add('is-loaded');
    else img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true });
  }

  return cardWrap;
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
