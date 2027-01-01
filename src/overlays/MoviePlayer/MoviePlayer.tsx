// The movie player, ported from showPlayer in assets/js/b.movies.js: a custom
// HLS player over the whole window. It asks the server for streams, plays the
// first one through the proxy (hls.js, lazily loaded), falls back to the next
// provider on a fatal error or a stall (asking the server once more when all
// have failed), turns English captions on when there are any, and hides its
// chrome while playing. Mounted once in App and driven by
// uiStore.moviePlayer.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  captionBlob,
  captionLabel,
  captions as fetchCaptions,
  createSession,
  episodeCode,
  proxyUrl,
  stream as fetchStreams,
  toggleTarget,
  type Caption,
  type Stream,
} from "../../pages/movies/api";
import { recordRecent } from "../../stores/library";
import { closeMovie, useUi, type MoviePlayerRequest } from "../../stores/ui";
import { Icon } from "../../ui/Icon";
import { usePresence } from "../../ui/motion";
import { CaptionMenu, ControlRow, SEEK_MAX, SeekRow, SourceMenu, TopBar, type Menu, type SourceGroup } from "./controls";
import { loadHls, type HlsInstance } from "./hls";
import "./player.css";

const IDLE_MS = 3000;
// Where caption cues end, as a percentage of the player's height.
const CUE_LINE = 85;
const SKIP = 10;
// A source that has not shown a frame by then counts as failed.
const STALL_MS = 15_000;

const SOURCE_CODENAMES: Record<string, string> = {
  vidsrc: "Nova",
  cinesrc: "Prism",
  vidspark: "Ember",
  vixsrc: "Vortex",
  vidzee: "Zephyr",
  vidrock: "Onyx",
  twoembed: "Echo",
  vidnest: "Haven",
  vidfast: "Comet",
  vidcore: "Pulse",
  vidup: "Drift",
};

// Each p-stream source is its own provider; they are all Flux, numbered.
function groupStreams(streams: Stream[], dead: ReadonlySet<number>): SourceGroup[] {
  const map = new Map<string, SourceGroup>();
  let flux = 0;
  streams.forEach((s, index) => {
    const key = s.provider ?? s.providerName;
    let group = map.get(key);
    if (!group) {
      const name = SOURCE_CODENAMES[key] ?? (++flux > 1 ? `Flux ${flux}` : "Flux");
      group = { codename: name, provider: key, streams: [] };
      map.set(key, group);
    }
    group.streams.push({ index, quality: typeof s.quality === "number" ? `${s.quality}p` : s.quality, dead: dead.has(index) });
  });
  // Mirrors without a quality are numbered rather than all called "auto".
  for (const group of map.values()) {
    let mirror = 0;
    if (group.streams.length > 1) for (const s of group.streams) s.quality ||= `Mirror ${++mirror}`;
  }
  return [...map.values()];
}

type Loader = { visible: boolean; spinner: boolean; text: string };
const HIDDEN: Loader = { visible: false, spinner: false, text: "" };

export const playerTitle = (request: MoviePlayerRequest): string =>
  request.type === "tv" && request.season != null && request.episode != null
    ? `${request.title} ${episodeCode(request.season, request.episode)}`
    : request.title;

export function MoviePlayer() {
  const request = useUi((state) => state.moviePlayer);
  // The player stays up for its exit (paused), still showing what it played.
  const { mounted, closing } = usePresence(Boolean(request));
  const [last, setLast] = useState(request);
  if (request && request !== last) setLast(request);
  const shown = request ?? last;
  if (!mounted || !shown) return null;
  // Keyed per title and episode, so each one gets a fresh video element.
  return <Player key={`${shown.type}:${shown.id}:${shown.season ?? ""}:${shown.episode ?? ""}`} request={shown} closing={closing} />;
}

function Player({ request, closing = false }: { request: MoviePlayerRequest; closing?: boolean }) {
  const { type, id, season, episode } = request;
  const title = playerTitle(request);

  const player = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const hls = useRef<HlsInstance | null>(null);
  const loaded = useRef(false);
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stall = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The server is asked for more sources once, when all it gave have failed.
  const refetched = useRef(false);
  // Where each cue's file put it, before the timing offset moved it.
  const cueTimes = useRef(new WeakMap<TextTrackCue, [number, number]>());
  // The caption the timing offset was set for; another one starts at 0.
  const offsetFor = useRef<string | null>(null);
  const subtitleBlob = useRef<string | null>(null);
  // Set once the viewer picks a track (or "Off"), so late captions leave it be.
  const subtitlePicked = useRef(false);
  // True while English is being turned on, or once it is.
  const autoSubtitle = useRef(false);
  // True while the video plays a source it was handed directly (a file, or
  // native HLS), whose failures only show up as media errors.
  const direct = useRef(false);
  // One session for the player (closing it drops every late response), one
  // per stream attempt and one per subtitle load.
  const [sessions] = useState(() => ({ player: createSession(), stream: createSession(), subtitle: createSession() }));

  const [active, setActive] = useState(true);
  const [loader, setLoader] = useState<Loader>({ visible: true, spinner: true, text: "finding sources..." });
  const [bigPlay, setBigPlay] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seeking, setSeeking] = useState<number | null>(null);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [streamIndex, setStreamIndex] = useState(-1);
  const [dead, setDead] = useState<ReadonlySet<number>>(() => new Set());
  const [subtitle, setSubtitle] = useState<Caption | null>(null);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [subtitleOffset, setSubtitleOffset] = useState(0);
  const [menu, setMenu] = useState<Menu>(null);
  const [expandedSource, setExpandedSource] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  // The document listeners are added once; they read the latest state here.
  const latest = useRef({ streams, captions, subtitle, captionsEnabled, subtitleOffset, menu });
  latest.current = { streams, captions, subtitle, captionsEnabled, subtitleOffset, menu };

  // ---- chrome -----------------------------------------------------------------

  const showControls = () => {
    setActive(true);
    clearTimeout(idle.current);
    const media = video.current;
    if (media && !media.paused && loaded.current) {
      idle.current = setTimeout(() => {
        setActive(false);
        setMenu(null);
      }, IDLE_MS);
    }
  };

  const pinControls = () => {
    setActive(true);
    clearTimeout(idle.current);
  };

  // ---- playback ---------------------------------------------------------------

  const togglePlay = () => {
    const media = video.current;
    if (!media || !loaded.current) return;
    if (media.paused) void media.play().catch(() => {});
    else media.pause();
  };

  const skip = (seconds: number) => {
    const media = video.current;
    if (!media) return;
    media.currentTime = Math.min(media.duration || 0, Math.max(0, media.currentTime + seconds));
    showControls();
  };

  const changeVolume = (delta: number) => {
    const media = video.current;
    if (!media) return;
    media.volume = Math.min(1, Math.max(0, media.volume + delta));
    showControls();
  };

  const setLevel = (level: number) => {
    const media = video.current;
    if (!media) return;
    media.volume = level;
    media.muted = level === 0;
    showControls();
  };

  const toggleMute = () => {
    const media = video.current;
    if (!media) return;
    media.muted = !media.muted;
    showControls();
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void player.current?.requestFullscreen?.().catch(() => {});
  };

  const togglePip = () => {
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => {});
    else void video.current?.requestPictureInPicture?.().catch(() => {});
  };

  const destroyHls = () => {
    hls.current?.destroy();
    hls.current = null;
  };

  const ready = () => {
    loaded.current = true;
    setLoader(HIDDEN);
    void video.current?.play().catch(() => {});
  };

  // streams[index] failed: the next one plays. When none is left the server
  // is asked once more, since slow providers land in its cache after the
  // first answer; after that "stream error" stays on screen.
  const failover = (index: number) => {
    clearTimeout(stall.current);
    setDead((prev) => new Set(prev).add(index));
    if (index + 1 < latest.current.streams.length) {
      playStream(index + 1);
      return;
    }
    const failed = () => setLoader({ visible: true, spinner: false, text: "stream error" });
    if (refetched.current) {
      failed();
      return;
    }
    refetched.current = true;
    destroyHls();
    const mine = sessions.stream.next();
    setLoader({ visible: true, spinner: true, text: "looking for more sources..." });
    fetchStreams(type, id, season, episode).then(
      (result) => {
        if (!sessions.stream.isCurrent(mine)) return;
        const known = new Set(latest.current.streams.map((s) => s.url));
        const fresh = result.streams.filter((s) => !known.has(s.url));
        if (!fresh.length) {
          failed();
          return;
        }
        const merged = [...latest.current.streams, ...fresh];
        latest.current.streams = merged;
        setStreams(merged);
        playStream(index + 1);
      },
      () => {
        if (sessions.stream.isCurrent(mine)) failed();
      },
    );
  };

  // Plays streams[index]. A fatal hls.js error, or no picture within
  // STALL_MS, moves on to the next provider.
  const playStream = (index: number) => {
    const list = latest.current.streams;
    const source = list[index];
    const media = video.current;
    if (!source || !media) return;
    destroyHls();
    const mine = sessions.stream.next();
    loaded.current = false;
    direct.current = false;
    setStreamIndex(index);
    // A new source starts from nothing; the bar must not keep the old one.
    setSeeking(null);
    setTime(0);
    setDuration(0);
    setLoader({ visible: true, spinner: true, text: "loading stream..." });
    setBigPlay(false);

    const next = () => failover(index);
    clearTimeout(stall.current);
    stall.current = setTimeout(() => {
      if (sessions.stream.isCurrent(mine)) next();
    }, STALL_MS);

    // Files go through the proxy too: most hosts send no CORS headers, and
    // some want the stream's own Referer.
    const url = proxyUrl(source.url, source.headers);
    if (source.type === "file") {
      direct.current = true;
      media.src = url;
      ready();
      return;
    }

    loadHls().then(
      (Hls) => {
        if (!sessions.stream.isCurrent(mine)) return;
        if (Hls.isSupported()) {
          const instance = new Hls({ enableWorker: true });
          hls.current = instance;
          instance.loadSource(url);
          instance.attachMedia(media);
          instance.on(Hls.Events.MANIFEST_PARSED, () => {
            if (sessions.stream.isCurrent(mine)) ready();
          });
          instance.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal && sessions.stream.isCurrent(mine)) next();
          });
        } else if (media.canPlayType("application/vnd.apple.mpegurl")) {
          direct.current = true;
          media.src = url;
          ready();
        } else {
          setLoader({ visible: true, spinner: false, text: "hls not supported" });
        }
      },
      (error: unknown) => {
        if (!sessions.stream.isCurrent(mine)) return;
        setLoader({ visible: true, spinner: false, text: error instanceof Error ? error.message : "failed to load player" });
      },
    );
  };

  // Without hls.js (a file stream, or native HLS in Safari) a broken source
  // only shows up as a media error; it falls back the same way.
  const onMediaError = () => {
    if (!direct.current || streamIndex < 0) return;
    direct.current = false;
    failover(streamIndex);
  };

  // ---- subtitles --------------------------------------------------------------

  const clearSubtitles = () => {
    const media = video.current;
    if (media) {
      // Disabling a track does not remove it from textTracks (the legacy
      // `while (textTracks.length)` loop never ended), so walk a copy.
      for (const track of Array.from(media.textTracks)) track.mode = "disabled";
      for (const element of Array.from(media.querySelectorAll("track"))) element.remove();
    }
    if (subtitleBlob.current) URL.revokeObjectURL(subtitleBlob.current);
    subtitleBlob.current = null;
    setSubtitle(null);
  };

  // Moves every cue on the video `offset` seconds from where its file put it
  // (positive is later).
  const shiftCues = (offset: number) => {
    const media = video.current;
    if (!media) return;
    for (const element of Array.from(media.querySelectorAll("track"))) {
      for (const cue of Array.from(element.track.cues ?? [])) {
        let times = cueTimes.current.get(cue);
        if (!times) {
          times = [cue.startTime, cue.endTime];
          cueTimes.current.set(cue, times);
        }
        cue.startTime = Math.max(0, times[0] + offset);
        cue.endTime = Math.max(0, times[1] + offset);
      }
    }
  };

  const changeOffset = (offset: number) => {
    const next = Math.round(offset * 100) / 100;
    latest.current.subtitleOffset = next;
    setSubtitleOffset(next);
    shiftCues(next);
  };

  // Resolves true once the track is on the video.
  const loadSubtitle = async (caption: Caption | null): Promise<boolean> => {
    const mine = sessions.subtitle.next();
    clearSubtitles();
    if (!caption) return false;
    setSubtitle(caption);
    if (caption.url !== offsetFor.current) {
      offsetFor.current = caption.url;
      latest.current.subtitleOffset = 0;
      setSubtitleOffset(0);
    }
    let src: string;
    try {
      src = await captionBlob(caption);
    } catch {
      if (sessions.subtitle.isCurrent(mine)) setSubtitle(null);
      return false;
    }
    if (!sessions.subtitle.isCurrent(mine)) {
      URL.revokeObjectURL(src);
      return false;
    }
    subtitleBlob.current = src;
    const media = video.current;
    if (!media) return false;
    const track = document.createElement("track");
    track.kind = "subtitles";
    track.label = captionLabel(caption);
    track.srclang = caption.language;
    track.src = src;
    track.default = true;
    // Cues sit at the very bottom of the window by default, under the
    // controls and in the letterbox; they are lifted to end at 85% of its
    // height. Cues placed by the file itself keep their line.
    track.addEventListener("load", () => {
      if (typeof VTTCue === "undefined") return;
      for (const cue of Array.from(track.track.cues ?? [])) {
        if (!(cue instanceof VTTCue) || cue.line !== "auto") continue;
        cue.snapToLines = false;
        cue.line = CUE_LINE;
        cue.lineAlign = "end";
      }
      if (latest.current.subtitleOffset) shiftCues(latest.current.subtitleOffset);
    });
    media.append(track);
    track.track.mode = "showing";
    return true;
  };

  const toggleSubtitles = () => {
    subtitlePicked.current = true;
    const { captionsEnabled: on, subtitle: current, captions: all } = latest.current;
    if (on && current) {
      setCaptionsEnabled(false);
      void loadSubtitle(null);
    } else {
      setCaptionsEnabled(true);
      const target = current ?? toggleTarget(all);
      if (target) void loadSubtitle(target);
    }
  };

  // ---- lifecycle --------------------------------------------------------------

  useEffect(() => {
    recordRecent({ kind: type, id: String(id), title: request.title, ...(request.image ? { image: request.image } : {}) });
  }, []);

  // English turns on by itself unless the viewer already chose; a file that
  // fails to load moves on to the next English track.
  const autoEnglish = async () => {
    if (subtitlePicked.current || autoSubtitle.current) return;
    autoSubtitle.current = true;
    const tried = new Set<Caption>();
    // Captions merged in while a file loads are tried too.
    for (;;) {
      const next = latest.current.captions.find((c) => c.language === "en" && !tried.has(c));
      if (!next || subtitlePicked.current) break;
      tried.add(next);
      if (await loadSubtitle(next)) return;
    }
    autoSubtitle.current = false;
  };

  // The streams usually come back before p-stream has found captions, and
  // OpenSubtitles fills in what it lacks, so they are always asked for after.
  // Each request waits at most 8s on the server; while p-stream is still
  // running it is asked again, and the repeat joins that lookup.
  const lateCaptions = (attempts = 4) => {
    const mine = sessions.player.current();
    fetchCaptions(type, id, season, episode).then(
      ({ captions: found, pending }) => {
        if (!sessions.player.isCurrent(mine)) return;
        const known = new Set(latest.current.captions.map((c) => c.url));
        const added = found.filter((c) => !known.has(c.url));
        if (added.length) {
          const merged = [...latest.current.captions, ...added];
          latest.current.captions = merged;
          setCaptions(merged);
          void autoEnglish();
        }
        if (pending && attempts > 1) lateCaptions(attempts - 1);
      },
      () => {},
    );
  };

  // Ask for streams, start the first and turn English captions on.
  useEffect(() => {
    const mine = sessions.player.next();
    fetchStreams(type, id, season, episode).then(
      (result) => {
        if (!sessions.player.isCurrent(mine)) return;
        latest.current.streams = result.streams;
        latest.current.captions = result.captions;
        setStreams(result.streams);
        setCaptions(result.captions);
        if (!result.streams.length) {
          setLoader({ visible: true, spinner: false, text: "no playable stream found" });
          return;
        }
        playStream(0);
        void autoEnglish();
        lateCaptions();
      },
      (error: unknown) => {
        if (!sessions.player.isCurrent(mine)) return;
        setLoader({ visible: true, spinner: false, text: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      sessions.player.invalidate();
      sessions.stream.invalidate();
      sessions.subtitle.invalidate();
      destroyHls();
      clearTimeout(idle.current);
      clearTimeout(stall.current);
      if (subtitleBlob.current) URL.revokeObjectURL(subtitleBlob.current);
      subtitleBlob.current = null;
    };
  }, []);

  // The page behind is out of reach while the player is up. Focus goes to the
  // player itself (not a button, so Space plays and pauses) and returns to
  // whatever opened it.
  useEffect(() => {
    const page = document.getElementById("root");
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const media = video.current;
    page?.setAttribute("inert", "");
    player.current?.focus();
    return () => {
      page?.removeAttribute("inert");
      if (document.fullscreenElement && document.fullscreenElement === player.current) void document.exitFullscreen().catch(() => {});
      if (media && document.pictureInPictureElement === media) void document.exitPictureInPicture().catch(() => {});
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  // Closed and on its way out: the picture stops at once, keys are no longer its.
  const leaving = useRef(closing);
  leaving.current = closing;
  useEffect(() => {
    if (closing) video.current?.pause();
  }, [closing]);

  // Keyboard shortcuts and the fullscreen state. Both listeners go when the
  // player closes (the legacy fullscreenchange listener never did).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (leaving.current || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
      if (event.key === "Escape") {
        if (latest.current.menu) {
          setMenu(null);
          return;
        }
        // In fullscreen the first Escape belongs to the browser.
        if (!document.fullscreenElement) closeMovie();
        return;
      }
      // The sliders keep their own arrow keys.
      if (typing) return;
      switch (event.key) {
        case " ":
        case "k":
          event.preventDefault();
          togglePlay();
          break;
        case "ArrowLeft":
          event.preventDefault();
          skip(-SKIP);
          break;
        case "ArrowRight":
          event.preventDefault();
          skip(SKIP);
          break;
        case "ArrowUp":
          event.preventDefault();
          changeVolume(0.1);
          break;
        case "ArrowDown":
          event.preventDefault();
          changeVolume(-0.1);
          break;
        case "m":
          toggleMute();
          break;
        case "f":
          toggleFullscreen();
          break;
        case "c":
          toggleSubtitles();
          break;
      }
    };
    const onFullscreenChange = () => setFullscreen(document.fullscreenElement === player.current);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, []);

  // ---- render -----------------------------------------------------------------

  const seekValue = seeking ?? (duration ? (time / duration) * SEEK_MAX : 0);
  const shownTime = seeking != null ? (seeking / SEEK_MAX) * duration : time;

  const subtitleItems = [
    { key: "off", caption: null, label: "Off" },
    ...captions.map((caption, index) => ({ key: `${index}:${caption.language}`, caption, label: captionLabel(caption) })),
  ].map((item) => ({
    key: item.key,
    label: item.label,
    active: captionsEnabled && subtitle === item.caption,
    onSelect: () => {
      subtitlePicked.current = true;
      setCaptionsEnabled(true);
      void loadSubtitle(item.caption);
    },
  }));
  const sourceGroups = groupStreams(streams, dead);

  const root = document.getElementById("overlay-root") ?? document.body;
  return createPortal(
    <section
      ref={player}
      className={["movies-player", "surface-dark", active ? "is-active" : "", closing ? "is-closing" : ""].filter(Boolean).join(" ")}
      inert={closing}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      onMouseMove={showControls}
      onTouchStart={showControls}
    >
      <video
        ref={video}
        playsInline
        crossOrigin="anonymous"
        onPlay={() => {
          setPlaying(true);
          setBigPlay(false);
          showControls();
        }}
        onPause={() => {
          setPlaying(false);
          if (loaded.current && !leaving.current) setBigPlay(true);
          pinControls();
        }}
        onEnded={() => {
          setBigPlay(true);
          pinControls();
        }}
        onWaiting={() => {
          if (loaded.current) setLoader({ visible: true, spinner: true, text: "" });
        }}
        onPlaying={() => {
          clearTimeout(stall.current);
          if (loaded.current) setLoader(HIDDEN);
        }}
        onLoadedData={() => clearTimeout(stall.current)}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onDurationChange={(event) => setDuration(event.currentTarget.duration || 0)}
        onVolumeChange={(event) => {
          setVolume(event.currentTarget.volume);
          setMuted(event.currentTarget.muted);
        }}
        onError={onMediaError}
      />
      <div
        className="mp-overlay"
        onClick={() => {
          if (menu) setMenu(null);
          else togglePlay();
        }}
      />
      {loader.visible && (
        <div className="mp-loader" role="status">
          {loader.spinner && <div className="mp-spinner" />}
          <span className="mp-loader-text">{loader.text}</span>
        </div>
      )}
      {bigPlay && (
        <button type="button" className="mp-big-play sl-press squish" aria-label="Play" onClick={togglePlay}>
          <Icon name="play" size={30} />
        </button>
      )}
      <TopBar title={title} onClose={closeMovie} />
      <div className="mp-bottom">
        <SeekRow
          time={shownTime}
          duration={duration}
          value={seekValue}
          onInput={(value) => {
            setSeeking(value);
            showControls();
          }}
          onCommit={(value) => {
            const media = video.current;
            if (media) {
              const target = (value / SEEK_MAX) * (media.duration || 0);
              media.currentTime = target;
              // Shown at once, not when the next timeupdate arrives.
              setTime(target);
            }
            setSeeking(null);
          }}
        />
        <ControlRow
          playing={playing}
          onTogglePlay={togglePlay}
          onSkip={skip}
          volume={volume}
          muted={muted}
          onToggleMute={toggleMute}
          onVolume={setLevel}
          hasSubtitles={captions.length > 0}
          hasSources={sourceGroups.length > 0}
          menu={menu}
          onMenu={(next) => {
            setMenu(next);
            if (next !== "src") setExpandedSource(null);
            showControls();
          }}
          onPip={togglePip}
          fullscreen={fullscreen}
          onFullscreen={toggleFullscreen}
        />
      </div>
      {menu === "subs" && (
        <CaptionMenu
          enabled={captionsEnabled}
          onToggle={() => {
            subtitlePicked.current = true;
            const next = !captionsEnabled;
            setCaptionsEnabled(next);
            if (!next) {
              void loadSubtitle(null);
            } else {
              const target = toggleTarget(captions);
              if (target) void loadSubtitle(target);
            }
          }}
          items={subtitleItems}
          offset={subtitle ? subtitleOffset : null}
          onOffset={changeOffset}
        />
      )}
      {menu === "src" && (
        <SourceMenu
          groups={sourceGroups}
          activeIndex={streamIndex}
          expanded={expandedSource}
          onExpand={setExpandedSource}
          onSelect={(index) => {
            playStream(index);
            setMenu(null);
          }}
        />
      )}
    </section>,
    root,
  );
}
