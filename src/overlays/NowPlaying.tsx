// The now playing view: the song's cover, its controls and either its lyrics
// or the queue, over the whole window, on a slowly drifting blur of the cover.
// Opened from the island's player (or the music page when that is turned off);
// it closes with Escape or the chevron, and when the route changes. Always
// dark, like the other players.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useRoute } from "../app/router";
import { artUrl, downloadTrack, formatTime } from "../pages/music/api";
import { accentFrom, type Accent } from "../pages/music/palette";
import { Lyrics } from "../pages/music/Lyrics";
import { MenuButton } from "../pages/music/Menu";
import { Art, ArtistLinks, toast, trackItems } from "../pages/music/parts";
import { toggleLike, useMusicLibrary, isLiked } from "../stores/music";
import {
  clearQueue, currentTrack, cycleRepeat, jumpTo, moveInQueue, next, pause, previous, removeFromQueue, seek, setExpanded, setPanel, setVolume,
  toggleMute, togglePlay, toggleShuffle, usePlayer, usePosition, type PlayerState,
} from "../stores/player";
import { useUi } from "../stores/ui";
import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { usePresence } from "../ui/motion";
import { Range } from "../ui/Range";
import { Segmented } from "../ui/Segmented";
import type { Track } from "../pages/music/api";
import "./now-playing.css";

const PANELS: { value: PlayerState["panel"]; label: string }[] = [
  { value: "lyrics", label: "lyrics" },
  { value: "queue", label: "queue" },
];

export function NowPlaying() {
  const expanded = usePlayer((state) => state.expanded);
  const track = usePlayer(currentTrack);
  const { mounted, closing } = usePresence(expanded && track !== null);
  const [shown, setShown] = useState<Track | null>(track);
  if (track && track !== shown) setShown(track);

  // A movie takes over the sound.
  const moviePlaying = useUi((state) => state.moviePlayer !== null);
  useEffect(() => {
    if (moviePlaying) pause();
  }, [moviePlaying]);

  // Following a link out of the view (an artist, an album) closes it.
  const route = useRoute();
  const lastRoute = useRef(route);
  useEffect(() => {
    if (lastRoute.current !== route) setExpanded(false);
    lastRoute.current = route;
  }, [route]);

  if (!mounted || !shown) return null;
  // Outside #root, which the game player makes inert while a game is up: the
  // view opens from the game's bar and has to take focus and keys over it.
  return createPortal(<View track={shown} closing={closing} />, document.getElementById("overlay-root") ?? document.body);
}

function View({ track, closing }: { track: Track; closing: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const panel = usePlayer((state) => state.panel);
  const liked = useMusicLibrary((library) => isLiked(library, track.id));
  const cover = useCover(artUrl(track.art));
  // The cover's colour stands in for the accent: the play button, the bars,
  // shuffle and repeat, the selected tab and a liked heart.
  const theme = cover?.accent
    ? ({ "--accent": cover.accent.fill, "--accent-ink": cover.accent.fill, "--on-accent": cover.accent.ink } as React.CSSProperties)
    : undefined;

  // Focus moves in, and back to whatever opened the view when it closes.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.current?.querySelector<HTMLElement>("[data-np-close]")?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setExpanded(false);
      return;
    }
    // Space plays and pauses, unless it is pressing a control.
    const target = event.target as HTMLElement;
    if (event.key === " " && !target.closest("button, a, input, [role='menu'], [role='radiogroup']")) {
      event.preventDefault();
      togglePlay();
    }
  };

  return (
    <div
      ref={root}
      className={["np", "surface-dark", closing ? "is-closing" : ""].filter(Boolean).join(" ")}
      style={theme}
      role="dialog"
      aria-modal="true"
      aria-label="now playing"
      tabIndex={-1}
      inert={closing}
      onKeyDown={onKeyDown}
    >
      <Backdrop cover={cover} />
      <header className="np-top">
        <IconButton icon="chevron-down" label="close" data-np-close="" onClick={() => setExpanded(false)} />
        <Segmented size="sm" label="Show" value={panel} options={PANELS} onChange={setPanel} />
      </header>
      <div className="np-body">
        <section className="np-main">
          <Art src={track.art} className="np-cover" />
          <div className="np-meta">
            <div className="np-meta-text">
              <h2 className="np-title">
                {track.title}
                {track.explicit && <span className="music-explicit" aria-label="explicit">e</span>}
              </h2>
              <ArtistLinks artists={track.artists} className="np-artists" />
            </div>
            <button
              type="button"
              className={["music-heart", "np-heart", liked ? "is-liked" : ""].filter(Boolean).join(" ")}
              aria-pressed={liked}
              aria-label={liked ? "remove from liked songs" : "add to liked songs"}
              title={liked ? "remove from liked songs" : "add to liked songs"}
              onClick={() => toggleLike(track)}
            >
              <Icon name="heart" size={20} />
            </button>
            <IconButton
              icon="download"
              label="download"
              size="sm"
              data-np-download=""
              onClick={() => {
                downloadTrack(track);
                toast("downloading");
              }}
            />
            <MenuButton label={`more for ${track.title}`} items={() => trackItems(track)} />
          </div>
          <Progress />
          <Controls />
          <Volume />
        </section>
        <section className="np-side" aria-label={panel}>
          {panel === "lyrics" ? <Lyrics key={track.id} track={track} /> : <QueuePanel />}
        </section>
      </div>
    </div>
  );
}

// The seek bar follows playback, except while it is held: then it shows where
// the drag is and seeks once, on release, instead of on every step.
function Progress() {
  const position = usePosition();
  const duration = usePlayer((state) => state.duration);
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? position;
  const commit = () => {
    if (drag === null) return;
    seek(drag);
    setDrag(null);
  };
  return (
    <div className="np-progress">
      <Range
        className="np-seek"
        aria-label="Seek"
        min={0}
        max={Math.max(1, Math.round(duration))}
        step={1000}
        value={Math.min(Math.round(shown), Math.round(duration) || 0)}
        onChange={(event) => setDrag(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <div className="np-times num">
        <span>{formatTime(shown)}</span>
        <span>-{formatTime(Math.max(0, duration - shown))}</span>
      </div>
    </div>
  );
}

function Controls() {
  const playing = usePlayer((state) => state.playing);
  const buffering = usePlayer((state) => state.buffering);
  const shuffle = usePlayer((state) => state.queue.unshuffled !== null);
  const repeat = usePlayer((state) => state.repeat);
  const error = usePlayer((state) => state.error);
  return (
    <>
      <div className="np-controls">
        <IconButton icon="shuffle" label={shuffle ? "shuffle on" : "shuffle off"} className={shuffle ? "is-on" : ""} aria-pressed={shuffle} onClick={toggleShuffle} />
        <IconButton icon="skip-back" label="previous" iconSize={22} onClick={previous} />
        <button
          type="button"
          className={["np-play", "sl", "squish", buffering && playing ? "is-buffering" : ""].filter(Boolean).join(" ")}
          aria-label={playing ? "pause" : "play"}
          title={playing ? "pause" : "play"}
          onClick={togglePlay}
        >
          <Icon name={playing ? "pause" : "play"} size={26} />
        </button>
        <IconButton icon="skip-forward" label="next" iconSize={22} onClick={next} />
        <IconButton
          icon={repeat === "one" ? "repeat-one" : "repeat"}
          label={repeat === "off" ? "repeat off" : repeat === "all" ? "repeating the queue" : "repeating this song"}
          className={repeat !== "off" ? "is-on" : ""}
          aria-pressed={repeat !== "off"}
          onClick={cycleRepeat}
        />
      </div>
      {error && <p className="np-error">{error}</p>}
    </>
  );
}

function Volume() {
  const volume = usePlayer((state) => state.volume);
  const muted = usePlayer((state) => state.muted);
  return (
    <div className="np-volume">
      <IconButton icon={muted || volume === 0 ? "volume-off" : "volume-high"} label={muted ? "unmute" : "mute"} size="sm" onClick={toggleMute} />
      <Range aria-label="Volume" min={0} max={100} value={muted ? 0 : Math.round(volume * 100)} onChange={(event) => setVolume(Number(event.target.value) / 100)} />
    </div>
  );
}

// A drag in progress: which upcoming row moved, where it would land, and how
// far it has travelled (px). Rows are one height, so places are row steps.
type Drag = { key: string; from: number; to: number; dy: number };

/** How close to the list's edge (px) a drag scrolls it. */
const DRAG_EDGE = 48;

function QueuePanel() {
  const queue = usePlayer((state) => state.queue);
  const repeat = usePlayer((state) => state.repeat);
  const playing = queue.entries[queue.index];
  const upcoming = queue.entries.slice(queue.index + 1);
  const scroller = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const start = useRef({ y: 0, scroll: 0, row: 52 });
  // After a keyboard move the moved row's handle keeps focus.
  const [refocus, setRefocus] = useState<string | null>(null);
  useEffect(() => {
    if (!refocus) return;
    scroller.current?.querySelector<HTMLElement>(`[data-np-grip="${refocus}"]`)?.focus();
    setRefocus(null);
  }, [refocus, queue]);

  const begin = (event: React.PointerEvent<HTMLButtonElement>, key: string, from: number) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const row = event.currentTarget.closest("li")?.getBoundingClientRect().height || 52;
    start.current = { y: event.clientY, scroll: scroller.current?.scrollTop ?? 0, row };
    setDrag({ key, from, to: from, dy: 0 });
  };

  const move = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const list = scroller.current;
    if (list) {
      // Near an edge, the list scrolls under the drag.
      const box = list.getBoundingClientRect();
      if (event.clientY < box.top + DRAG_EDGE) list.scrollTop -= 8;
      else if (event.clientY > box.bottom - DRAG_EDGE) list.scrollTop += 8;
    }
    const dy = event.clientY - start.current.y + ((list?.scrollTop ?? 0) - start.current.scroll);
    const to = Math.min(upcoming.length - 1, Math.max(0, drag.from + Math.round(dy / start.current.row)));
    setDrag({ ...drag, to, dy });
  };

  const end = () => {
    if (!drag) return;
    if (drag.to !== drag.from) moveInQueue(drag.from, drag.to);
    setDrag(null);
  };

  // The rows between the old and new place step aside by one row.
  const offset = (index: number): number => {
    if (!drag) return 0;
    if (index === drag.from) return drag.dy;
    if (drag.from < drag.to && index > drag.from && index <= drag.to) return -start.current.row;
    if (drag.to < drag.from && index >= drag.to && index < drag.from) return start.current.row;
    return 0;
  };

  return (
    <div ref={scroller} className={["np-queue", drag ? "is-dragging" : ""].filter(Boolean).join(" ")}>
      {playing && (
        <>
          <h3 className="np-queue-title">now playing</h3>
          <QueueRow track={playing.track} current />
        </>
      )}
      <div className="np-queue-head">
        <h3 className="np-queue-title">up next</h3>
        {upcoming.length > 0 && (
          <button type="button" className="np-clear sl" onClick={clearQueue}>
            clear
          </button>
        )}
      </div>
      {upcoming.length ? (
        <ol className="np-queue-list">
          {upcoming.map((entry, index) => (
            <li
              key={entry.key}
              className={drag?.key === entry.key ? "is-dragged" : undefined}
              style={drag ? { transform: `translateY(${offset(index)}px)` } : undefined}
            >
              <QueueRow
                track={entry.track}
                onPlay={() => jumpTo(entry.key)}
                onRemove={() => removeFromQueue(entry.key)}
                grip={
                  <button
                    type="button"
                    className="np-grip"
                    data-np-grip={entry.key}
                    aria-label={`move ${entry.track.title}; arrow keys move it up or down`}
                    title="drag to reorder"
                    onClick={(event) => event.stopPropagation()}
                    onPointerDown={(event) => begin(event, entry.key, index)}
                    onPointerMove={move}
                    onPointerUp={end}
                    onPointerCancel={() => setDrag(null)}
                    onKeyDown={(event) => {
                      const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                      if (!step) return;
                      event.preventDefault();
                      moveInQueue(index, index + step);
                      setRefocus(entry.key);
                    }}
                  >
                    <Icon name="menu" size={16} />
                  </button>
                }
              />
            </li>
          ))}
        </ol>
      ) : (
        <p className="np-note">{repeat === "all" && queue.entries.length > 1 ? "the queue starts over after this song" : "nothing queued after this song"}</p>
      )}
    </div>
  );
}

type QueueRowProps = { track: Track; current?: boolean; onPlay?: () => void; onRemove?: () => void; grip?: React.ReactNode };

function QueueRow({ track, current, onPlay, onRemove, grip }: QueueRowProps) {
  return (
    <div className={["np-queue-row", current ? "is-current" : "sl-press"].filter(Boolean).join(" ")} onClick={onPlay}>
      <Art src={track.art} size={40} />
      <span className="np-queue-text">
        <span className="np-queue-name">{track.title}</span>
        <span className="np-queue-artist">{track.artists.map((a) => a.name).join(", ")}</span>
      </span>
      <span className="np-queue-time num">{track.duration ? formatTime(track.duration) : ""}</span>
      {onRemove && (
        <IconButton
          icon="x"
          label={`remove ${track.title} from the queue`}
          size="sm"
          iconSize={16}
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
        />
      )}
      {grip}
    </div>
  );
}

// The cover is read once, into small canvases: a blurred copy for the
// backdrop, so the moving layers are plain images the compositor can turn
// and slide without re-blurring every frame, and a sharp one for the accent.
const BLUR_SIZE = 64;
const SAMPLE_SIZE = 32;

type Cover = { src: string; blurred: string; raw: boolean; accent: Accent | null };

function useCover(src: string): Cover | null {
  const [cover, setCover] = useState<Cover | null>(null);
  useEffect(() => {
    if (!src) return;
    let live = true;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!live) return;
      const blur = document.createElement("canvas");
      blur.width = blur.height = BLUR_SIZE;
      const sample = document.createElement("canvas");
      sample.width = sample.height = SAMPLE_SIZE;
      const blurCtx = blur.getContext("2d");
      const sampleCtx = sample.getContext("2d", { willReadFrequently: true });
      if (!blurCtx || !sampleCtx) return;
      blurCtx.filter = "blur(5px) saturate(1.5)";
      // Drawn past the edges, so the blur does not fade out to transparent.
      blurCtx.drawImage(img, -12, -12, BLUR_SIZE + 24, BLUR_SIZE + 24);
      sampleCtx.drawImage(img, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
      try {
        setCover({
          src,
          blurred: blur.toDataURL("image/png"),
          raw: false,
          accent: accentFrom(sampleCtx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data),
        });
      } catch {
        // A cross-origin cover without CORS taints the canvas: blur in CSS
        // instead, and keep the app's accent.
        setCover({ src, blurred: src, raw: true, accent: null });
      }
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  return cover && cover.src === src ? cover : null;
}

function Backdrop({ cover }: { cover: Cover | null }) {
  return (
    <div className="np-backdrop" aria-hidden="true">
      {cover && (
        <div key={cover.src} className={["np-backdrop-layers", cover.raw ? "is-raw" : ""].filter(Boolean).join(" ")}>
          {["a", "b", "c"].map((name) => (
            <span key={name} className={`np-blob is-${name}`} style={{ backgroundImage: `url("${cover.blurred}")` }} />
          ))}
        </div>
      )}
    </div>
  );
}
