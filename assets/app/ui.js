/**
 * yayaya — m3svelte.js Component Mounting Toolkit, Reusable Cards & Dialogs
 */
import * as M3 from '../m3svelte.js';
import { ICONS, svgIcon } from './icons.js';
import {
  WATCH_STATUSES,
  getTitle,
  getHistoryEntry,
  getWatchlistEntry,
  upsertWatchlist,
  removeFromWatchlist,
  getUser,
  getAniListOAuthUrl,
  importAniListByUsername,
  loginWithAniListToken,
  syncAniListWatchlist,
  logoutAniList
} from './state.js';
import { href, navigate } from './router.js';

export { M3 };

const {
  mount,
  unmount,
  createRawSnippet,
  Button,
  FAB,
  Card,
  Chip,
  ConnectedButtons,
  Dialog,
  Divider,
  LinearProgress,
  LoadingIndicator,
  NavCMLX,
  NavCMLXItem,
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
    `<span class="y-btn-inner">${svgIcon(icon, size)}<span>${escapeHtml(label)}</span></span>`
  );
}

/**
 *Snippet whose `setup(el)` mounts child m3svelte components inside a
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
  host.id = 'yayaya-snackbar-host';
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

  const hist = getHistoryEntry(id);
  const wl = getWatchlistEntry(id);
  const targetHref = opts.watchDirect
    ? href(`/watch/${id}/${opts.epNum || anime?.ep_num || hist?.ep_num || 1}`)
    : href(`/anime/${id}`);

  const cardWrap = document.createElement('article');
  cardWrap.className = 'y-anime-card';

  const statusLabels = {
    watching: 'Watching',
    planning: 'Planned',
    completed: 'Completed',
    paused: 'On Hold',
    dropped: 'Dropped',
    rewatching: 'Rewatching'
  };

  let progressPercent = 0;
  if (opts.progressPercent !== undefined) {
    progressPercent = opts.progressPercent;
  } else if (hist && hist.duration > 0 && hist.progress > 0) {
    progressPercent = Math.min(100, Math.round((hist.progress / hist.duration) * 100));
  }

  cardWrap.innerHTML = `
    <a class="y-card-link" href="${escapeHtml(targetHref)}" aria-label="${escapeHtml(title)}">
      <div class="y-card-poster-wrap">
        ${poster
          ? `<img class="y-card-poster" src="${escapeHtml(poster)}" alt="${escapeHtml(title)}" loading="lazy" decoding="async" />`
          : `<div class="y-card-poster y-card-poster-empty">${svgIcon(ICONS.tv, 32)}</div>`
        }
        <div class="y-card-badges-top">
          ${score > 0 ? `<span class="y-pill y-pill-score">${svgIcon(ICONS.star, 12)} ${(score / 10).toFixed(1)}</span>` : '<span></span>'}
          ${relationBadge
            ? `<span class="y-pill y-pill-accent">${escapeHtml(relationBadge)}</span>`
            : (wl ? `<span class="y-pill y-pill-saved">${escapeHtml(statusLabels[wl.watch_status] || 'Saved')}</span>` : '')
          }
        </div>
        <div class="y-card-hover-play">
          <span class="y-play-orb">${svgIcon(ICONS.play, 26)}</span>
        </div>
        <div class="y-card-badges-bottom">
          <span class="y-pill y-pill-dark">${escapeHtml(format)}</span>
          ${epBadge ? `<span class="y-pill y-pill-lavender">${escapeHtml(epBadge)}</span>` : ''}
        </div>
        ${progressPercent > 0 ? `<div class="y-card-progress"><div class="y-card-progress-fill" style="width:${progressPercent}%"></div></div>` : ''}
      </div>
      <div class="y-card-meta">
        <h3 class="y-card-title" title="${escapeHtml(title)}">${escapeHtml(title)}</h3>
        <p class="y-card-sub">
          ${opts.subtitle
            ? escapeHtml(opts.subtitle)
            : [year, anime?.status === 'RELEASING' ? 'Airing' : (anime?.status === 'NOT_YET_RELEASED' ? 'Upcoming' : 'Finished')].filter(Boolean).join(' · ')
          }
        </p>
      </div>
    </a>
    <button type="button" class="y-card-quick-bm" title="${wl ? 'Edit in Library' : 'Add to Library'}" aria-label="Save to Library">
      ${svgIcon(wl ? ICONS.bookmarkCheck : ICONS.bookmarkAdd, 18)}
    </button>
  `;

  const img = cardWrap.querySelector('.y-card-poster');
  if (img && img.tagName === 'IMG') {
    if (img.complete) img.classList.add('is-loaded');
    else img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true });
  }

  const bmBtn = cardWrap.querySelector('.y-card-quick-bm');
  bmBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openWatchlistDialog(anime, () => {
      const updated = getWatchlistEntry(id);
      bmBtn.innerHTML = svgIcon(updated ? ICONS.bookmarkCheck : ICONS.bookmarkAdd, 18);
    });
  });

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
      render: () => `<div class="y-dialog-body"></div>`,
      setup: (el) => {
        renderBody?.(el, scope, closeDialog);
      }
    })),
    buttons: createRawSnippet(() => ({
      render: () => `<div class="y-dialog-actions"></div>`,
      setup: (el) => {
        renderButtons?.(el, scope, closeDialog);
      }
    }))
  });

  return closeDialog;
}

// ───────── Watchlist / Library Editor Dialog ─────────
export function openWatchlistDialog(anime, onSaved) {
  const animeId = String(anime?.id || anime?.anime_id || '');
  const existing = getWatchlistEntry(animeId);
  const title = getTitle(anime?.anime_info || anime);
  const maxEps = Number(anime?.total_eps || anime?.anime_info?.episodes || 0);

  let statusVal = existing?.watch_status || 'watching';
  let scoreVal = Number(existing?.score || 0);
  let progressVal = Number(existing?.progress || 0);
  let notesVal = existing?.notes || '';

  openM3Dialog({
    headline: existing ? 'Edit in Library' : 'Add to Library',
    icon: ICONS.bookmark,
    renderBody: (bodyEl, scope) => {
      bodyEl.innerHTML = `
        <p class="y-dialog-subtitle">${escapeHtml(title)}</p>
        <div class="y-form-stack">
          <div id="wl-status-slot"></div>
          <div class="y-slider-field">
            <div class="y-slider-head">
              <span>Score</span>
              <strong id="wl-score-readout">${scoreVal > 0 ? `${scoreVal} / 10` : 'Unscored'}</strong>
            </div>
            <div id="wl-score-slot"></div>
          </div>
          <div id="wl-progress-slot"></div>
          <div id="wl-notes-slot"></div>
        </div>
      `;

      scope.select(bodyEl.querySelector('#wl-status-slot'), {
        label: 'Watch Status',
        value: statusVal,
        options: WATCH_STATUSES.map((s) => ({ value: s.value, text: s.label })),
        onchange: (val) => {
          statusVal = val;
          if (val === 'completed' && maxEps > 0 && progressVal < maxEps) {
            progressVal = maxEps;
            const inp = bodyEl.querySelector('#wl-progress-slot input');
            if (inp) inp.value = String(maxEps);
          }
        }
      });

      const scoreReadout = bodyEl.querySelector('#wl-score-readout');
      scope.mount(Slider, bodyEl.querySelector('#wl-score-slot'), {
        value: scoreVal,
        min: 0,
        max: 10,
        step: 1,
        stops: true,
        oninput: (e) => {
          scoreVal = Number(e.target.value) || 0;
          if (scoreReadout) scoreReadout.textContent = scoreVal > 0 ? `${scoreVal} / 10` : 'Unscored';
        }
      });

      scope.textField(bodyEl.querySelector('#wl-progress-slot'), {
        label: maxEps > 0 ? `Episodes Watched (of ${maxEps})` : 'Episodes Watched',
        value: String(progressVal),
        type: 'number',
        oninput: (v) => {
          progressVal = Math.max(0, parseInt(v || '0', 10) || 0);
        }
      });

      scope.textField(bodyEl.querySelector('#wl-notes-slot'), {
        label: 'Personal Notes',
        value: notesVal,
        multiline: true,
        oninput: (v) => {
          notesVal = v;
        }
      });
    },
    renderButtons: (btnEl, scope, close) => {
      if (existing) {
        const delSlot = document.createElement('span');
        delSlot.style.marginRight = 'auto';
        btnEl.appendChild(delSlot);
        scope.button(delSlot, {
          label: 'Remove',
          icon: ICONS.delete,
          variant: 'text',
          onclick: async () => {
            await removeFromWatchlist(animeId);
            toast(`Removed "${title}" from library`);
            onSaved?.();
            close();
          }
        });
      }

      const cancelSlot = document.createElement('span');
      const saveSlot = document.createElement('span');
      btnEl.append(cancelSlot, saveSlot);

      scope.button(cancelSlot, {
        label: 'Cancel',
        variant: 'text',
        onclick: () => close()
      });

      scope.button(saveSlot, {
        label: 'Save',
        icon: ICONS.check,
        variant: 'filled',
        onclick: async () => {
          await upsertWatchlist(anime?.anime_info || anime, {
            watch_status: statusVal,
            score: scoreVal,
            progress: progressVal,
            notes: notesVal
          });
          toast(`Saved "${title}" to library`, {
            Library: () => navigate('/watchlist')
          });
          onSaved?.();
          close();
        }
      });
    }
  });
}

// ───────── AniList Sync & Import Dialog ─────────
export function openAniListDialog(onUpdated) {
  const user = getUser();

  openM3Dialog({
    headline: user ? 'AniList Sync' : 'Connect or Import AniList',
    icon: ICONS.sync,
    renderBody: (bodyEl, scope, close) => {
      if (user) {
        bodyEl.innerHTML = `
          <div class="y-account-banner">
            ${user.avatar ? `<img src="${escapeHtml(user.avatar)}" alt="" class="y-account-avatar" />` : `<div class="y-account-avatar y-avatar-fallback">${svgIcon(ICONS.person, 24)}</div>`}
            <div>
              <strong>${escapeHtml(user.display_name || user.username)}</strong>
              <p class="y-muted">Connected to AniList · Auto-sync enabled</p>
            </div>
          </div>
          <div id="al-sync-now" style="margin-top:1rem"></div>
        `;
        scope.button(bodyEl.querySelector('#al-sync-now'), {
          label: 'Pull Latest Watchlist from AniList',
          icon: ICONS.sync,
          variant: 'tonal',
          onclick: async () => {
            try {
              const count = await syncAniListWatchlist();
              toast(`Synced ${count} anime from AniList!`);
              onUpdated?.();
              close();
            } catch (err) {
              toast(err.message || 'Sync failed');
            }
          }
        });
        return;
      }

      let usernameVal = '';
      let tokenVal = '';

      bodyEl.innerHTML = `
        <div class="y-form-stack">
          <p class="y-muted" style="margin:0">
            Import any public AniList library instantly by username, or connect with AniList OAuth for two-way live sync.
          </p>
          <div class="y-inline-row">
            <div id="al-user-input" style="flex:1"></div>
            <div id="al-user-btn"></div>
          </div>
          <div id="al-divider"></div>
          <div id="al-oauth-btn"></div>
          <details class="y-details">
            <summary>Have an AniList access token?</summary>
            <div class="y-inline-row" style="margin-top:0.75rem">
              <div id="al-token-input" style="flex:1"></div>
              <div id="al-token-btn"></div>
            </div>
          </details>
        </div>
      `;

      const doImport = async () => {
        if (!usernameVal.trim()) return toast('Enter an AniList username first');
        try {
          toast('Importing from AniList…');
          const count = await importAniListByUsername(usernameVal);
          toast(`Imported ${count} anime from ${usernameVal}!`);
          onUpdated?.();
          close();
        } catch (err) {
          toast(err.message || 'Could not import AniList user');
        }
      };

      scope.textField(bodyEl.querySelector('#al-user-input'), {
        label: 'AniList Username',
        value: '',
        leadingIcon: ICONS.person,
        enter: doImport,
        oninput: (v) => { usernameVal = v; }
      });

      scope.button(bodyEl.querySelector('#al-user-btn'), {
        label: 'Import',
        variant: 'tonal',
        onclick: doImport
      });

      scope.divider(bodyEl.querySelector('#al-divider'));

      scope.button(bodyEl.querySelector('#al-oauth-btn'), {
        label: 'Sign in with AniList OAuth',
        icon: ICONS.openInNew,
        variant: 'filled',
        href: getAniListOAuthUrl()
      });

      const doTokenLogin = async () => {
        if (!tokenVal.trim()) return toast('Paste your access token');
        try {
          const u = await loginWithAniListToken(tokenVal);
          toast(`Welcome, ${u.display_name}!`);
          onUpdated?.();
          close();
        } catch (err) {
          toast(err.message || 'Token login failed');
        }
      };

      scope.textField(bodyEl.querySelector('#al-token-input'), {
        label: 'Paste Access Token',
        value: '',
        enter: doTokenLogin,
        oninput: (v) => { tokenVal = v; }
      });

      scope.button(bodyEl.querySelector('#al-token-btn'), {
        label: 'Connect',
        variant: 'outlined',
        onclick: doTokenLogin
      });
    },
    renderButtons: (btnEl, scope, close) => {
      if (user) {
        const outSlot = document.createElement('span');
        outSlot.style.marginRight = 'auto';
        btnEl.appendChild(outSlot);
        scope.button(outSlot, {
          label: 'Sign Out',
          icon: ICONS.logout,
          variant: 'text',
          onclick: () => {
            logoutAniList();
            toast('Signed out of AniList');
            onUpdated?.();
            close();
          }
        });
      }
      const closeSlot = document.createElement('span');
      btnEl.appendChild(closeSlot);
      scope.button(closeSlot, {
        label: 'Close',
        variant: 'text',
        onclick: () => close()
      });
    }
  });
}
