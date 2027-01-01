// The music player: one <audio> element for the whole app, so playback goes on
// across pages, and the queue around it. The island's player, the music page
// and the now playing view all read this store and call these actions.
// The queue, repeat, volume and position are saved (breeze_music_player), so a
// reload comes back paused where it left off.
import { artistNames, artUrl, streamUrl, type Track } from "../pages/music/api";
import {
  append, clearUpcoming, current, EMPTY_QUEUE, entryOf, insertNext, moveUpcoming, nextIndex, previousIndex, remove, shuffleOff, shuffleOn,
  startQueue, type Entry, type Queue, type Repeat,
} from "../pages/music/queue";
import { appStorage } from "../lib/storage";
import { createStore } from "./createStore";
import { cleanTrack, recordPlayed } from "./music";

const KEY = "breeze_music_player";
/** "Previous" restarts the song once it has played this long. */
const RESTART_AFTER = 3000;
/** A song that fails to load is skipped after this long. */
const SKIP_AFTER_ERROR = 1500;

export type PlayerState = {
  queue: Queue;
  repeat: Repeat;
  playing: boolean;
  /** Waiting for audio (starting or seeking). */
  buffering: boolean;
  error: string | null;
  /** 0..1 */
  volume: number;
  muted: boolean;
  /** Milliseconds; from the file once it loads, the catalogue's until then. */
  duration: number;
  /** The now playing view. */
  expanded: boolean;
  panel: "lyrics" | "queue";
};

type Saved = { tracks: Track[]; index: number; order: number[] | null; repeat: Repeat; volume: number; muted: boolean; position: number };

function readSaved(): Saved | null {
  try {
    const raw = JSON.parse(appStorage().getItem(KEY) || "null") as Partial<Saved> | null;
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.tracks)) return null;
    const tracks = raw.tracks.map(cleanTrack).filter((track): track is Track => track !== null);
    if (tracks.length !== raw.tracks.length) return null;
    const index = Number.isInteger(raw.index) ? Math.min(Math.max(0, raw.index!), tracks.length - 1) : 0;
    const order =
      Array.isArray(raw.order) && raw.order.length === tracks.length && raw.order.every((i) => Number.isInteger(i) && i >= 0 && i < tracks.length)
        ? raw.order
        : null;
    return {
      tracks,
      index,
      order,
      repeat: raw.repeat === "all" || raw.repeat === "one" ? raw.repeat : "off",
      volume: typeof raw.volume === "number" && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : 1,
      muted: raw.muted === true,
      position: typeof raw.position === "number" && raw.position > 0 ? raw.position : 0,
    };
  } catch {
    return null;
  }
}

const saved = readSaved();

function restoredQueue(): Queue {
  if (!saved || !saved.tracks.length) return EMPTY_QUEUE;
  const entries = saved.tracks.map(entryOf);
  return { entries, index: saved.index, unshuffled: saved.order ? saved.order.map((i) => entries[i]!) : null };
}

export const playerStore = createStore<PlayerState>({
  queue: restoredQueue(),
  repeat: saved?.repeat ?? "off",
  playing: false,
  buffering: false,
  error: null,
  volume: saved?.volume ?? 1,
  muted: saved?.muted ?? false,
  duration: saved ? (saved.tracks[saved.index]?.duration ?? 0) : 0,
  expanded: false,
  panel: "lyrics",
});

/** Playback position in milliseconds; its own store, since it changes several times a second. */
export const positionStore = createStore<number>(saved?.position ?? 0);

export const usePlayer = <U,>(select: (state: PlayerState) => U): U => playerStore.use(select);
export const usePosition = (): number => positionStore.use((position) => position);
export const currentTrack = (state: PlayerState): Track | null => current(state.queue)?.track ?? null;

const set = (patch: Partial<PlayerState>) => playerStore.set((state) => ({ ...state, ...patch }));

function persist() {
  const { queue, repeat, volume, muted } = playerStore.get();
  const data: Saved = {
    tracks: queue.entries.map((entry) => entry.track),
    index: queue.index,
    order: queue.unshuffled ? queue.unshuffled.map((entry) => queue.entries.indexOf(entry)) : null,
    repeat,
    volume,
    muted,
    position: Math.round(positionStore.get()),
  };
  try {
    appStorage().setItem(KEY, JSON.stringify(data));
  } catch {
    // storage full or blocked: the queue still plays this session
  }
}

// ---- the audio element --------------------------------------------------------

let element: HTMLAudioElement | null = null;
/** The entry whose file the element holds. */
let loadedKey: string | null = null;
/** Where to start once the restored song's file is loaded. */
let resumeAt = saved?.position ?? 0;
let skipTimer: ReturnType<typeof setTimeout> | undefined;

/** The one audio element; created on first use. Also read by the lyrics view for exact timing. */
export function audio(): HTMLAudioElement {
  if (element) return element;
  const el = new Audio();
  el.preload = "auto";
  el.volume = playerStore.get().volume;
  el.muted = playerStore.get().muted;
  el.addEventListener("play", () => set({ playing: true, error: null }));
  el.addEventListener("pause", () => {
    set({ playing: false });
    persist();
  });
  el.addEventListener("waiting", () => set({ buffering: true }));
  el.addEventListener("seeking", () => set({ buffering: true }));
  el.addEventListener("playing", () => set({ buffering: false }));
  el.addEventListener("canplay", () => set({ buffering: false }));
  el.addEventListener("seeked", () => set({ buffering: false }));
  el.addEventListener("timeupdate", () => positionStore.set(el.currentTime * 1000));
  el.addEventListener("durationchange", () => {
    if (Number.isFinite(el.duration) && el.duration > 0) set({ duration: el.duration * 1000 });
  });
  el.addEventListener("loadedmetadata", () => {
    if (resumeAt > 0) {
      el.currentTime = resumeAt / 1000;
      resumeAt = 0;
    }
  });
  el.addEventListener("ended", onEnded);
  el.addEventListener("error", () => {
    if (!el.getAttribute("src")) return;
    set({ playing: false, buffering: false, error: "this song could not be played" });
    clearTimeout(skipTimer);
    const state = playerStore.get();
    const next = nextIndex(state.queue, state.repeat === "one" ? "off" : state.repeat);
    if (next !== null && next !== state.queue.index) skipTimer = setTimeout(() => playIndex(next), SKIP_AFTER_ERROR);
  });
  element = el;
  installMediaSession();
  return el;
}

function load(entry: Entry, autoplay: boolean) {
  const el = audio();
  clearTimeout(skipTimer);
  if (loadedKey !== entry.key) {
    loadedKey = entry.key;
    el.src = streamUrl(entry.track);
    positionStore.set(resumeAt);
    set({ duration: entry.track.duration, error: null, buffering: autoplay });
    describe(entry.track);
    recordPlayed(entry.track);
  }
  if (autoplay) {
    el.play().catch((error: unknown) => {
      // A newer load interrupts an older play(); that is not a failure.
      if (error instanceof DOMException && error.name === "AbortError") return;
      set({ playing: false, buffering: false });
    });
  }
}

function playIndex(index: number) {
  const { queue } = playerStore.get();
  const entry = queue.entries[index];
  if (!entry) return;
  resumeAt = 0;
  set({ queue: { ...queue, index } });
  load(entry, true);
  persist();
}

function onEnded() {
  const state = playerStore.get();
  if (state.repeat === "one") {
    audio().currentTime = 0;
    void audio().play();
    return;
  }
  const next = nextIndex(state.queue, state.repeat);
  if (next === null) {
    // The end of the queue: stop on the last song, rewound.
    audio().currentTime = 0;
    positionStore.set(0);
    persist();
    return;
  }
  playIndex(next);
}

// ---- actions --------------------------------------------------------------------

/** Replaces the queue with `tracks` and plays from `start`. */
export function playTracks(tracks: Track[], start = 0, options: { shuffle?: boolean } = {}): void {
  if (!tracks.length) return;
  const shuffle = options.shuffle ?? playerStore.get().queue.unshuffled !== null;
  const queue = startQueue(tracks, options.shuffle && start === 0 ? Math.floor(Math.random() * tracks.length) : start, shuffle);
  resumeAt = 0;
  set({ queue });
  load(current(queue)!, true);
  persist();
}

export function togglePlay(): void {
  const entry = current(playerStore.get().queue);
  if (!entry) return;
  const el = audio();
  if (loadedKey !== entry.key) {
    load(entry, true);
    return;
  }
  if (el.paused) void el.play().catch(() => set({ playing: false }));
  else el.pause();
}

export function pause(): void {
  element?.pause();
}

export function next(): void {
  const state = playerStore.get();
  const index = nextIndex(state.queue, state.repeat);
  if (index !== null) playIndex(index);
}

export function previous(): void {
  const state = playerStore.get();
  if (!current(state.queue)) return;
  if (positionStore.get() > RESTART_AFTER || (state.queue.index === 0 && state.repeat !== "all")) {
    seek(0);
    return;
  }
  playIndex(previousIndex(state.queue, state.repeat));
}

/** Milliseconds. */
export function seek(ms: number): void {
  const entry = current(playerStore.get().queue);
  if (!entry) return;
  const target = Math.max(0, Math.min(ms, playerStore.get().duration || ms));
  positionStore.set(target);
  if (loadedKey !== entry.key) {
    // Not loaded yet (a restored queue): remember it for when it is.
    resumeAt = target;
    return;
  }
  audio().currentTime = target / 1000;
}

export function jumpTo(key: string): void {
  const index = playerStore.get().queue.entries.findIndex((entry) => entry.key === key);
  if (index >= 0) playIndex(index);
}

export function setVolume(volume: number): void {
  const clamped = Math.min(1, Math.max(0, volume));
  if (element) {
    element.volume = clamped;
    element.muted = false;
  }
  set({ volume: clamped, muted: false });
  persist();
}

export function toggleMute(): void {
  const muted = !playerStore.get().muted;
  if (element) element.muted = muted;
  set({ muted });
  persist();
}

export function toggleShuffle(): void {
  const { queue } = playerStore.get();
  set({ queue: queue.unshuffled ? shuffleOff(queue) : shuffleOn(queue) });
  persist();
}

export function cycleRepeat(): void {
  const order: Repeat[] = ["off", "all", "one"];
  set({ repeat: order[(order.indexOf(playerStore.get().repeat) + 1) % order.length] });
  persist();
}

/** "Play next": straight after the current song. Starts playing when nothing is queued. */
export function queueNext(tracks: Track[]): void {
  const { queue } = playerStore.get();
  if (!current(queue)) return playTracks(tracks);
  set({ queue: insertNext(queue, tracks) });
  persist();
}

/** "Add to queue": after everything already queued. */
export function queueLast(tracks: Track[]): void {
  const { queue } = playerStore.get();
  if (!current(queue)) return playTracks(tracks);
  set({ queue: append(queue, tracks) });
  persist();
}

export function removeFromQueue(key: string): void {
  set({ queue: remove(playerStore.get().queue, key) });
  persist();
}

/** Reorders what is coming up; positions count from the song after the current one. */
export function moveInQueue(from: number, to: number): void {
  set({ queue: moveUpcoming(playerStore.get().queue, from, to) });
  persist();
}

export function clearQueue(): void {
  set({ queue: clearUpcoming(playerStore.get().queue) });
  persist();
}

export function setExpanded(expanded: boolean, panel?: PlayerState["panel"]): void {
  set(panel ? { expanded, panel } : { expanded });
}

export function setPanel(panel: PlayerState["panel"]): void {
  set({ panel });
}

// ---- media session: lock screen, media keys, the browser's media hub ---------------

function describe(track: Track) {
  if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
  const art = artUrl(track.art);
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: artistNames(track.artists),
    album: track.album.title,
    artwork: art ? [{ src: new URL(art, document.baseURI).href, sizes: "640x640", type: "image/jpeg" }] : [],
  });
}

function installMediaSession() {
  if (!("mediaSession" in navigator)) return;
  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ["play", () => togglePlay()],
    ["pause", () => pause()],
    ["previoustrack", () => previous()],
    ["nexttrack", () => next()],
    ["seekto", (details) => details.seekTime !== undefined && seek(details.seekTime * 1000)],
  ];
  for (const [action, handler] of handlers) {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // an action this browser does not know
    }
  }
}

// Leaving or reloading keeps the position for next time.
window.addEventListener("pagehide", persist);
