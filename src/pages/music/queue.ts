// The play queue as plain data, so the player store stays thin and the rules
// can be tested on their own. Entries carry a key of their own: the same song
// can sit in the queue twice, and shuffle has to find "this one" again.
import type { Track } from "./api";

export type Repeat = "off" | "all" | "one";
export type Entry = { key: string; track: Track };
/**
 * `entries` is the play order and `index` the current entry. While shuffled,
 * `unshuffled` holds the same entries in the order they were queued, so
 * turning shuffle off puts them back.
 */
export type Queue = { entries: Entry[]; index: number; unshuffled: Entry[] | null };

export const EMPTY_QUEUE: Queue = { entries: [], index: -1, unshuffled: null };

let counter = 0;
export const entryOf = (track: Track): Entry => ({ key: `${Date.now().toString(36)}-${(counter++).toString(36)}`, track });

function shuffled<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export const current = (queue: Queue): Entry | null => queue.entries[queue.index] ?? null;

/** A new queue from a list, starting at `start`; shuffled, the chosen song plays first. */
export function startQueue(tracks: Track[], start: number, shuffle: boolean, random = Math.random): Queue {
  const entries = tracks.map(entryOf);
  const index = Math.min(Math.max(0, start), entries.length - 1);
  const queue = { entries, index, unshuffled: null };
  return shuffle ? shuffleOn(queue, random) : queue;
}

/** The current song stays and leads; everything else follows in a random order. */
export function shuffleOn(queue: Queue, random = Math.random): Queue {
  if (queue.unshuffled) return queue;
  const playing = current(queue);
  const rest = queue.entries.filter((entry) => entry !== playing);
  return { entries: playing ? [playing, ...shuffled(rest, random)] : shuffled(rest, random), index: playing ? 0 : -1, unshuffled: queue.entries };
}

/** Back to the queued order, still on the same song. */
export function shuffleOff(queue: Queue): Queue {
  if (!queue.unshuffled) return queue;
  const playing = current(queue);
  return { entries: queue.unshuffled, index: playing ? queue.unshuffled.indexOf(playing) : -1, unshuffled: null };
}

/** Where a press of "next" goes; null past the end with repeat off. */
export function nextIndex(queue: Queue, repeat: Repeat): number | null {
  if (!queue.entries.length) return null;
  if (queue.index + 1 < queue.entries.length) return queue.index + 1;
  return repeat === "off" ? null : 0;
}

/** Where "previous" goes once the song is past its first seconds no longer applies. */
export function previousIndex(queue: Queue, repeat: Repeat): number {
  if (queue.index > 0) return queue.index - 1;
  return repeat === "all" ? queue.entries.length - 1 : 0;
}

/** Plays right after the current song (in both orders while shuffled). */
export function insertNext(queue: Queue, tracks: Track[]): Queue {
  const added = tracks.map(entryOf);
  const entries = [...queue.entries];
  entries.splice(queue.index + 1, 0, ...added);
  let unshuffled = queue.unshuffled;
  if (unshuffled) {
    const at = unshuffled.indexOf(current(queue)!);
    unshuffled = [...unshuffled];
    unshuffled.splice(at + 1, 0, ...added);
  }
  return { entries, index: queue.index < 0 ? 0 : queue.index, unshuffled };
}

/** Joins the end of the queue. */
export function append(queue: Queue, tracks: Track[]): Queue {
  const added = tracks.map(entryOf);
  return {
    entries: [...queue.entries, ...added],
    index: queue.index < 0 ? 0 : queue.index,
    unshuffled: queue.unshuffled && [...queue.unshuffled, ...added],
  };
}

/** Takes one entry out. The current one cannot be removed here; skip it instead. */
export function remove(queue: Queue, key: string): Queue {
  const at = queue.entries.findIndex((entry) => entry.key === key);
  if (at < 0 || at === queue.index) return queue;
  return {
    entries: queue.entries.filter((entry) => entry.key !== key),
    index: at < queue.index ? queue.index - 1 : queue.index,
    unshuffled: queue.unshuffled && queue.unshuffled.filter((entry) => entry.key !== key),
  };
}

/**
 * Moves an upcoming song (`from`, counted from the one after the current
 * song) to another upcoming place (`to`). Only the play order changes: while
 * shuffled, the order to go back to stays as it was queued.
 */
export function moveUpcoming(queue: Queue, from: number, to: number): Queue {
  const start = queue.index + 1;
  const upcoming = queue.entries.length - start;
  if (from === to || from < 0 || to < 0 || from >= upcoming || to >= upcoming) return queue;
  const entries = [...queue.entries];
  const [entry] = entries.splice(start + from, 1);
  entries.splice(start + to, 0, entry!);
  return { ...queue, entries };
}

/** Clears everything after the current song. */
export function clearUpcoming(queue: Queue): Queue {
  const playing = current(queue);
  if (!playing) return EMPTY_QUEUE;
  return { entries: queue.entries.slice(0, queue.index + 1), index: queue.index, unshuffled: queue.unshuffled && queue.unshuffled.filter((entry) => queue.entries.indexOf(entry) <= queue.index) };
}
