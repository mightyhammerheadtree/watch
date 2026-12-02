/**
 * b-anime — Material 3 Video Player (Native HLS/MP4 + Embed Iframe Controller)
 */
import { ICONS, svgIcon } from './icons.js';
import { createScope, escapeHtml, formatDuration, toast } from './ui.js';
import { getSettings, saveWatchProgress } from './state.js';

let hlsLoadPromise = null;

function loadHlsLibrary() {
  if (window.Hls) return Promise.resolve(window.Hls);
  if (hlsLoadPromise) return hlsLoadPromise;
  hlsLoadPromise = new Promise((resolve, reject) => {
    const scriptUrl = new URL('../hls.min.js', import.meta.url).href;
    const s = document.createElement('script');
    s.src = scriptUrl;
    s.onload = () => (window.Hls ? resolve(window.Hls) : reject(new Error('Hls global missing')));
    s.onerror = () => reject(new Error('Failed to load hls.min.js'));
    document.head.appendChild(s);
  });
  return hlsLoadPromise;
}

function parseTimestamp(str) {
  if (!str || typeof str !== 'string') return null;
  const parts = str.trim().split(':').map(Number);
  if (parts.some(isNaN)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

let activeSeekFn = null;

export function seekActivePlayer(seconds) {
  const sec = Number(seconds);
  if (isNaN(sec) || sec < 0) return;
  if (activeSeekFn) {
    activeSeekFn(sec);
    const el = document.getElementById('b-anime-player-stage');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast(`Jumped to ${formatDuration(sec)}`);
  }
}

export function renderCommentBodyHtml(rawText) {
  const safe = escapeHtml(rawText || '');
  return safe.replace(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g, (match) => {
    const sec = parseTimestamp(match);
    if (sec === null) return match;
    return `<button type="button" class="b-ts-chip" data-seek="${sec}">${match}</button>`;
  });
}

// Global click delegation for .b-ts-chip timestamps in comments
document.addEventListener('click', (e) => {
  const btn = e.target?.closest?.('[data-seek]');
  if (!btn) return;
  const sec = Number(btn.getAttribute('data-seek'));
  if (!isNaN(sec)) {
    e.preventDefault();
    seekActivePlayer(sec);
  }
});

/**
 * Mounts either a native M3 HLS/MP4 player or a managed embed iframe into `container`.
 * Returns a `{ destroy() }` handle.
 */
export function mountPlayer(container, {
  stream,
  anime,
  epNum,
  startAt = 0,
  poster = '',
  onEnded,
  onPrev,
  onNext,
  onStreamError
}) {
  const scope = createScope();
  container.innerHTML = '';

  if (!stream || !stream.ok || !stream.url) {
    container.innerHTML = `
      <div class="b-player-empty">
        <div class="b-player-emptb-icon">${svgIcon(ICONS.warning, 36)}</div>
        <h3>${escapeHtml(stream?.error || 'Stream unavailable on this server')}</h3>
        <p class="b-muted">Try switching to another server (Cloud, ADP, Mega, or Zoro) or toggling SUB / DUB below.</p>
        <div id="b-player-fallback-btn" style="margin-top:0.75rem"></div>
      </div>
    `;
    if (onStreamError) {
      scope.button(container.querySelector('#b-player-fallback-btn'), {
        label: 'Try Next Server Automatically',
        icon: ICONS.sync,
        variant: 'filled',
        onclick: () => onStreamError()
      });
    }
    return { destroy: () => scope.destroy() };
  }

  // ───────── MODE A: Embed Iframe Player (Cloud / ADP / Mega / Zoro) ─────────
  if (stream.mode === 'iframe') {
    const wrap = document.createElement('div');
    wrap.className = 'b-iframe-wrap';

    const iframe = document.createElement('iframe');
    iframe.className = 'b-player-iframe';
    iframe.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'origin';

    const lowerUrl = stream.url.toLowerCase();
    if (lowerUrl.includes('vidhawk') || lowerUrl.includes('tryembed')) {
      iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-presentation');
    } else if (lowerUrl.includes('anixo')) {
      iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-presentation allow-popups');
    }

    iframe.src = stream.url;
    wrap.appendChild(iframe);
    container.appendChild(wrap);

    let playhead = Math.max(10, Number(startAt) || 0);
    let duration = (Number(anime?.duration) || 24) * 60;

    // Save initial entry in watch history
    saveWatchProgress(anime, epNum, playhead, duration, false);

    const onMessage = (e) => {
      let d = e.data;
      if (!d) return;
      if (typeof d === 'string') {
        try { d = JSON.parse(d); } catch { return; }
      }
      if (!d || typeof d !== 'object') return;

      // MegaPlay / MegaCloud time & complete
      if (d.event === 'time' || d.type === 'watching-log' || d.channel === 'megacloud') {
        const cur = Number(d.time ?? d.currentTime ?? d.data?.time ?? d.data?.currentTime);
        const dur = Number(d.duration ?? d.data?.duration);
        if (!isNaN(cur) && cur >= 0) playhead = cur;
        if (!isNaN(dur) && dur > 60) duration = dur;
        saveWatchProgress(anime, epNum, playhead, duration, false);
      }
      if (d.event === 'complete' || (d.channel === 'megacloud' && d.event === 'complete')) {
        saveWatchProgress(anime, epNum, duration, duration, true);
        if (getSettings().autoplay_next) onEnded?.();
      }

      // FlixCloud / ReAnime time & ended
      if (typeof d.currentTime === 'number') {
        playhead = d.currentTime;
        if (typeof d.duration === 'number' && d.duration > 60) duration = d.duration;
        saveWatchProgress(anime, epNum, playhead, duration, false);
      }
      const isEnded = String(d.playerStatus || d.event || d.status || '').toLowerCase() === 'ended';
      if (isEnded) {
        saveWatchProgress(anime, epNum, duration, duration, true);
        if (getSettings().autoplay_next) onEnded?.();
      }

      // ADP (AniEmbed) events
      if (d.source === 'aniembed') {
        if ((d.name === 'progress' || d.name === 'pause') && d.data) {
          const cur = Number(d.data.time ?? d.data.currentTime);
          const dur = Number(d.data.duration);
          if (!isNaN(cur) && cur >= 0) playhead = cur;
          if (!isNaN(dur) && dur > 60) duration = dur;
          saveWatchProgress(anime, epNum, playhead, duration, false);
        }
        if (d.name === 'ended') {
          saveWatchProgress(anime, epNum, duration, duration, true);
          if (getSettings().autoplay_next) onEnded?.();
        }
        if (d.name === 'next') onNext?.();
        if (d.name === 'previous') onPrev?.();
      }
    };

    window.addEventListener('message', onMessage);

    const pollTimer = setInterval(() => {
      try {
        if (lowerUrl.includes('flixcloud') || lowerUrl.includes('reanime')) {
          iframe.contentWindow?.postMessage({ command: 'getTime' }, '*');
        } else {
          playhead = Math.min(duration - 5, playhead + 5);
          saveWatchProgress(anime, epNum, playhead, duration, false);
        }
      } catch {}
    }, 5000);

    activeSeekFn = (sec) => {
      try {
        iframe.contentWindow?.postMessage({ command: 'seek', value: sec }, '*');
        iframe.contentWindow?.postMessage({ event: 'seek', time: sec, value: sec }, '*');
        iframe.contentWindow?.postMessage(JSON.stringify({ command: 'seek', value: sec }), '*');
      } catch {}
    };

    scope.onCleanup(() => {
      window.removeEventListener('message', onMessage);
      clearInterval(pollTimer);
      if (activeSeekFn) activeSeekFn = null;
    });

    return { destroy: () => scope.destroy() };
  }

  // ───────── MODE B: Native Material 3 Expressive HTML5 + HLS.js Video Player ─────────
  const settings = getSettings();
  const skips = stream.skips || null;
  const subtitles = Array.isArray(stream.subtitles) ? stream.subtitles : [];

  const root = document.createElement('div');
  root.className = 'b-native-player is-ui-visible';
  root.tabIndex = 0;

  root.innerHTML = `
    <video class="b-video-el" playsinline crossorigin="anonymous" preload="metadata" ${poster ? `poster="${escapeHtml(poster)}"` : ''}></video>
    <div class="b-video-spinner" id="b-vid-spinner"></div>

    <div class="b-skip-float" id="b-skip-float" hidden></div>

    <div class="b-player-hud">
      <div class="b-timeline-wrap" id="b-timeline">
        <div class="b-timeline-track">
          <div class="b-timeline-buf" id="b-tl-buf"></div>
          <div class="b-timeline-skip" id="b-tl-intro" hidden></div>
          <div class="b-timeline-skip" id="b-tl-outro" hidden></div>
          <div class="b-timeline-fill" id="b-tl-fill"></div>
          <div class="b-timeline-thumb" id="b-tl-thumb"></div>
        </div>
        <div class="b-timeline-tip" id="b-tl-tip">0:00</div>
      </div>

      <div class="b-controls-bar">
        <div class="b-controls-left">
          <button type="button" class="b-ctl-btn" id="b-ctl-play" aria-label="Play or Pause">${svgIcon(ICONS.play, 24)}</button>
          <button type="button" class="b-ctl-btn b-hide-xs" id="b-ctl-rw" title="Back 10s">${svgIcon(ICONS.replay10, 20)}</button>
          <button type="button" class="b-ctl-btn b-hide-xs" id="b-ctl-ff" title="Forward 10s">${svgIcon(ICONS.forward10, 20)}</button>
          <div class="b-vol-group">
            <button type="button" class="b-ctl-btn" id="b-ctl-mute" aria-label="Mute">${svgIcon(ICONS.volumeUp, 20)}</button>
            <input type="range" class="b-vol-slider b-hide-xs" id="b-ctl-vol" min="0" max="1" step="0.02" value="1" aria-label="Volume" />
          </div>
          <span class="b-time-label" id="b-time-label">0:00 / 0:00</span>
        </div>

        <div class="b-controls-right">
          ${subtitles.length ? `
            <select class="b-ctl-select" id="b-ctl-subs" title="Subtitles" aria-label="Subtitles">
              <option value="-1">CC Off</option>
              ${subtitles.map((s, idx) => `<option value="${idx}" ${s.default ? 'selected' : ''}>${escapeHtml(s.label)}</option>`).join('')}
            </select>
          ` : ''}
          <select class="b-ctl-select" id="b-ctl-qual" title="Quality" aria-label="Quality" hidden>
            <option value="-1">Auto</option>
          </select>
          <select class="b-ctl-select b-hide-xs" id="b-ctl-speed" title="Playback Speed" aria-label="Speed">
            <option value="0.5">0.5×</option>
            <option value="0.75">0.75×</option>
            <option value="1" selected>1×</option>
            <option value="1.25">1.25×</option>
            <option value="1.5">1.5×</option>
            <option value="2">2×</option>
          </select>
          <button type="button" class="b-ctl-btn b-hide-xs" id="b-ctl-pip" title="Picture in Picture">${svgIcon(ICONS.pip, 20)}</button>
          <button type="button" class="b-ctl-btn" id="b-ctl-fs" title="Fullscreen">${svgIcon(ICONS.fullscreen, 22)}</button>
        </div>
      </div>
    </div>
  `;

  container.appendChild(root);

  const video = root.querySelector('video');
  const spinnerSlot = root.querySelector('#b-vid-spinner');
  scope.loader(spinnerSlot, 44, true);

  // Add subtitle <track> elements
  subtitles.forEach((s, i) => {
    const tr = document.createElement('track');
    tr.kind = 'subtitles';
    tr.label = s.label || `Track ${i + 1}`;
    tr.srclang = s.lang || 'en';
    tr.src = s.url;
    if (s.default) tr.default = true;
    video.appendChild(tr);
  });

  const playBtn = root.querySelector('#b-ctl-play');
  const rwBtn = root.querySelector('#b-ctl-rw');
  const ffBtn = root.querySelector('#b-ctl-ff');
  const muteBtn = root.querySelector('#b-ctl-mute');
  const volInput = root.querySelector('#b-ctl-vol');
  const timeLabel = root.querySelector('#b-time-label');
  const timeline = root.querySelector('#b-timeline');
  const tlBuf = root.querySelector('#b-tl-buf');
  const tlFill = root.querySelector('#b-tl-fill');
  const tlThumb = root.querySelector('#b-tl-thumb');
  const tlTip = root.querySelector('#b-tl-tip');
  const tlIntro = root.querySelector('#b-tl-intro');
  const tlOutro = root.querySelector('#b-tl-outro');
  const skipFloat = root.querySelector('#b-skip-float');
  const subsSelect = root.querySelector('#b-ctl-subs');
  const qualSelect = root.querySelector('#b-ctl-qual');
  const speedSelect = root.querySelector('#b-ctl-speed');
  const pipBtn = root.querySelector('#b-ctl-pip');
  const fsBtn = root.querySelector('#b-ctl-fs');

  let hls = null;
  let hideHudTimer = null;
  let activeSkipTarget = null;
  let lastSavedSec = -10;
  let resumedOnce = false;

  const bumpHud = () => {
    root.classList.add('is-ui-visible');
    clearTimeout(hideHudTimer);
    if (!video.paused) {
      hideHudTimer = setTimeout(() => root.classList.remove('is-ui-visible'), 2800);
    }
  };

  root.addEventListener('mousemove', bumpHud);
  root.addEventListener('touchstart', bumpHud, { passive: true });

  const togglePlay = () => {
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  };

  video.addEventListener('click', togglePlay);
  video.addEventListener('dblclick', () => toggleFs());
  playBtn.addEventListener('click', togglePlay);
  rwBtn.addEventListener('click', () => { video.currentTime = Math.max(0, video.currentTime - 10); });
  ffBtn.addEventListener('click', () => { video.currentTime = Math.min(video.duration || 99999, video.currentTime + 10); });

  video.addEventListener('play', () => {
    playBtn.innerHTML = svgIcon(ICONS.pause, 24);
    bumpHud();
  });
  video.addEventListener('pause', () => {
    playBtn.innerHTML = svgIcon(ICONS.play, 24);
    root.classList.add('is-ui-visible');
  });
  video.addEventListener('waiting', () => { spinnerSlot.hidden = false; });
  video.addEventListener('playing', () => { spinnerSlot.hidden = true; });
  video.addEventListener('canplay', () => { spinnerSlot.hidden = true; });

  muteBtn.addEventListener('click', () => {
    video.muted = !video.muted;
    muteBtn.innerHTML = svgIcon(video.muted || video.volume === 0 ? ICONS.volumeOff : ICONS.volumeUp, 20);
  });
  volInput.addEventListener('input', () => {
    video.volume = Number(volInput.value);
    video.muted = video.volume === 0;
    muteBtn.innerHTML = svgIcon(video.muted ? ICONS.volumeOff : ICONS.volumeUp, 20);
  });

  speedSelect.addEventListener('change', () => {
    video.playbackRate = Number(speedSelect.value) || 1;
  });

  if (subsSelect) {
    subsSelect.addEventListener('change', () => {
      const idx = Number(subsSelect.value);
      for (let i = 0; i < video.textTracks.length; i++) {
        video.textTracks[i].mode = i === idx ? 'showing' : 'disabled';
      }
    });
  }

  pipBtn.addEventListener('click', async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (video.requestPictureInPicture) await video.requestPictureInPicture();
    } catch {}
  });

  const toggleFs = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.requestFullscreen();
    } catch {}
  };
  fsBtn.addEventListener('click', toggleFs);

  const onFsChange = () => {
    fsBtn.innerHTML = svgIcon(document.fullscreenElement ? ICONS.fullscreenExit : ICONS.fullscreen, 22);
  };
  document.addEventListener('fullscreenchange', onFsChange);

  // Scrubber interaction
  const scrubFromEvent = (clientX) => {
    const rect = timeline.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / (rect.width || 1)));
    return ratio * (video.duration || 0);
  };

  let draggingScrub = false;
  timeline.addEventListener('pointerdown', (e) => {
    draggingScrub = true;
    timeline.setPointerCapture?.(e.pointerId);
    if (video.duration) video.currentTime = scrubFromEvent(e.clientX);
  });
  timeline.addEventListener('pointermove', (e) => {
    const sec = scrubFromEvent(e.clientX);
    const rect = timeline.getBoundingClientRect();
    const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / (rect.width || 1)) * 100));
    tlTip.style.left = `${pct}%`;
    tlTip.textContent = formatDuration(sec);
    if (draggingScrub && video.duration) video.currentTime = sec;
  });
  timeline.addEventListener('pointerup', () => { draggingScrub = false; });

  // Mount Skip Intro / Outro M3 Button inside floating container
  let skipBtnScope = null;
  function showSkipButton(label, targetTime) {
    if (activeSkipTarget === targetTime) return;
    activeSkipTarget = targetTime;
    skipBtnScope?.destroy();
    skipFloat.innerHTML = '';
    skipFloat.hidden = false;
    skipBtnScope = createScope();
    skipBtnScope.button(skipFloat, {
      label,
      icon: ICONS.skipNext,
      variant: 'filled',
      size: 's',
      onclick: () => {
        video.currentTime = targetTime;
        skipFloat.hidden = true;
      }
    });
  }

  function hideSkipButton() {
    if (activeSkipTarget === null) return;
    activeSkipTarget = null;
    skipFloat.hidden = true;
    skipBtnScope?.destroy();
    skipBtnScope = null;
  }

  video.addEventListener('loadedmetadata', () => {
    spinnerSlot.hidden = true;
    const dur = video.duration || 0;
    if (!resumedOnce && startAt > 5 && dur > 0 && startAt < dur - 20) {
      resumedOnce = true;
      video.currentTime = startAt;
      toast(`Resumed at ${formatDuration(startAt)}`);
    }
    if (dur > 0 && skips) {
      if (skips.intro && skips.intro.end > skips.intro.start) {
        tlIntro.hidden = false;
        tlIntro.style.left = `${(skips.intro.start / dur) * 100}%`;
        tlIntro.style.width = `${((skips.intro.end - skips.intro.start) / dur) * 100}%`;
      }
      if (skips.outro && skips.outro.end > skips.outro.start) {
        tlOutro.hidden = false;
        tlOutro.style.left = `${(skips.outro.start / dur) * 100}%`;
        tlOutro.style.width = `${((skips.outro.end - skips.outro.start) / dur) * 100}%`;
      }
    }
    // Enable default subtitle track if any
    if (subtitles.length) {
      const defIdx = subtitles.findIndex((s) => s.default);
      const targetIdx = defIdx !== -1 ? defIdx : 0;
      for (let i = 0; i < video.textTracks.length; i++) {
        video.textTracks[i].mode = i === targetIdx ? 'showing' : 'disabled';
      }
    }
  });

  video.addEventListener('timeupdate', () => {
    const cur = video.currentTime || 0;
    const dur = video.duration || 0;
    if (dur > 0) {
      const pct = (cur / dur) * 100;
      tlFill.style.width = `${pct}%`;
      tlThumb.style.left = `${pct}%`;
      timeLabel.textContent = `${formatDuration(cur)} / ${formatDuration(dur)}`;

      if (video.buffered.length > 0) {
        const bufEnd = video.buffered.end(video.buffered.length - 1);
        tlBuf.style.width = `${Math.min(100, (bufEnd / dur) * 100)}%`;
      }
    }

    // Intro / Outro skip check
    const curSettings = getSettings();
    const inIntro = skips?.intro && cur >= skips.intro.start && cur < skips.intro.end - 1;
    const inOutro = skips?.outro && cur >= skips.outro.start && cur < skips.outro.end - 1;

    if (inIntro) {
      if (curSettings.autoskip_intro) video.currentTime = skips.intro.end;
      else showSkipButton('Skip Intro', skips.intro.end);
    } else if (inOutro) {
      if (curSettings.autoskip_outro) video.currentTime = skips.outro.end;
      else showSkipButton('Skip Outro', skips.outro.end);
    } else {
      hideSkipButton();
    }

    // Throttled progress persistence every 5s
    if (Math.abs(cur - lastSavedSec) >= 5 && cur > 3) {
      lastSavedSec = cur;
      saveWatchProgress(anime, epNum, cur, dur || 1440, false);
    }
  });

  video.addEventListener('ended', () => {
    saveWatchProgress(anime, epNum, video.duration || 1440, video.duration || 1440, true);
    if (getSettings().autoplay_next) onEnded?.();
  });

  // Keyboard shortcuts when player focused (or document keydown when not typing in input)
  const onKeyDown = (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === ' ' || e.key.toLowerCase() === 'k') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') {
      e.preventDefault();
      video.currentTime = Math.max(0, video.currentTime - 10);
    } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
      e.preventDefault();
      video.currentTime = Math.min(video.duration || 99999, video.currentTime + 10);
    } else if (e.key.toLowerCase() === 'm') {
      e.preventDefault();
      muteBtn.click();
    } else if (e.key.toLowerCase() === 'f') {
      e.preventDefault();
      toggleFs();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  activeSeekFn = (sec) => {
    video.currentTime = sec;
    if (video.paused) video.play().catch(() => {});
  };

  // Attach HLS or MP4 source
  (async () => {
    try {
      if (stream.mode === 'hls') {
        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = stream.url;
        } else {
          const Hls = await loadHlsLibrary();
          if (scope.destroyed) return;
          if (Hls.isSupported()) {
            hls = new Hls({
              enableWorker: true,
              // Faster first frame: start on a size-appropriate rendition and
              // keep a small forward buffer instead of pre-fetching 30s.
              capLevelToPlayerSize: true,
              startLevel: -1,
              maxBufferLength: 18,
              maxMaxBufferLength: 40,
              backBufferLength: 20,
              maxBufferSize: 40 * 1000 * 1000,
              abrEwmaDefaultEstimate: 800000
            });
            hls.loadSource(stream.url);
            hls.attachMedia(video);
            hls.on(Hls.Events.MANIFEST_PARSED, (_, data) => {
              if (data.levels && data.levels.length > 1) {
                qualSelect.hidden = false;
                qualSelect.innerHTML = `<option value="-1">Auto</option>` +
                  data.levels.map((lvl, idx) => `<option value="${idx}">${lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`}</option>`).join('');
                qualSelect.onchange = () => {
                  hls.currentLevel = Number(qualSelect.value);
                };
              }
              if (settings.autoplay) video.play().catch(() => {});
            });
            let mediaRecovered = false;
            hls.on(Hls.Events.ERROR, (_, err) => {
              if (!err.fatal) return;
              if (err.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) {
                mediaRecovered = true;
                hls.recoverMediaError();
              } else {
                hls.destroy();
                onStreamError?.();
              }
            });
            return;
          }
          video.src = stream.url;
        }
      } else {
        // Direct MP4 (with optional quality sources)
        video.src = stream.url;
        if (Array.isArray(stream.sources) && stream.sources.length > 1) {
          qualSelect.hidden = false;
          qualSelect.innerHTML = stream.sources
            .map((s, idx) => `<option value="${idx}">${escapeHtml(s.quality || `Source ${idx + 1}`)}</option>`)
            .join('');
          qualSelect.onchange = () => {
            const picked = stream.sources[Number(qualSelect.value)];
            if (picked?.url) {
              const t = video.currentTime;
              video.src = picked.url;
              video.currentTime = t;
              video.play().catch(() => {});
            }
          };
        }
        video.addEventListener('error', () => onStreamError?.(), { once: true });
      }
      if (settings.autoplay) video.play().catch(() => {});
    } catch {
      onStreamError?.();
    }
  })();

  scope.onCleanup(() => {
    clearTimeout(hideHudTimer);
    document.removeEventListener('fullscreenchange', onFsChange);
    window.removeEventListener('keydown', onKeyDown);
    skipBtnScope?.destroy();
    if (hls) {
      try { hls.destroy(); } catch {}
    }
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {}
    if (activeSeekFn) activeSeekFn = null;
  });

  return { destroy: () => scope.destroy() };
}
