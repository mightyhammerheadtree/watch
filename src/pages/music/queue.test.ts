import type { Track } from "./api";
import { append, clearUpcoming, current, insertNext, moveUpcoming, nextIndex, previousIndex, remove, shuffleOff, shuffleOn, startQueue } from "./queue";

const track = (id: string): Track => ({ id, title: `song ${id}`, artists: [], album: { id: "", title: "" }, art: "", duration: 1000, explicit: false, isrc: "" });
const ids = (entries: { track: Track }[]) => entries.map((entry) => entry.track.id);
const list = ["1", "2", "3", "4", "5"].map(track);
// A fixed "random" that reverses the order, so the shuffle is predictable.
const reverse = () => 0.999;

it("shuffling keeps the playing song first, and turning it off returns to the queued order on the same song", () => {
  const queue = startQueue(list, 2, false);
  const shuffled = shuffleOn(queue, reverse);
  expect(current(shuffled)!.track.id).toBe("3");
  expect(shuffled.index).toBe(0);
  expect(ids(shuffled.entries).sort()).toEqual(["1", "2", "3", "4", "5"]);

  const moved = { ...shuffled, index: 2 };
  const back = shuffleOff(moved);
  expect(ids(back.entries)).toEqual(["1", "2", "3", "4", "5"]);
  expect(current(back)!.key).toBe(current(moved)!.key);
});

it("finds the same entry again when a song is queued twice", () => {
  const twice = startQueue([track("1"), track("2"), track("1")], 2, false);
  const back = shuffleOff(shuffleOn(twice, reverse));
  expect(back.index).toBe(2);
});

it("play next lands straight after the current song in both orders while shuffled", () => {
  const shuffled = shuffleOn(startQueue(list, 0, false), reverse);
  const queued = insertNext(shuffled, [track("9")]);
  expect(queued.entries[queued.index + 1]!.track.id).toBe("9");
  const back = shuffleOff(queued);
  expect(back.entries[back.index + 1]!.track.id).toBe("9");
});

it("adding to the end keeps the unshuffled order in step", () => {
  const added = append(shuffleOn(startQueue(list, 0, false), reverse), [track("9")]);
  expect(ids(shuffleOff(added).entries).at(-1)).toBe("9");
});

it("removing a song before the current one keeps the current one playing", () => {
  const queue = startQueue(list, 3, false);
  const removed = remove(queue, queue.entries[1]!.key);
  expect(current(removed)!.track.id).toBe("4");
  expect(remove(removed, current(removed)!.key)).toBe(removed);
});

it("next stops at the end unless repeating; previous wraps only with repeat all", () => {
  const last = startQueue(list, 4, false);
  expect(nextIndex(last, "off")).toBeNull();
  expect(nextIndex(last, "all")).toBe(0);
  expect(nextIndex(last, "one")).toBe(0);
  const first = startQueue(list, 0, false);
  expect(previousIndex(first, "off")).toBe(0);
  expect(previousIndex(first, "all")).toBe(4);
});

it("reorders only what is coming up, and leaves the order to unshuffle to alone", () => {
  const queue = startQueue(list, 1, false);
  const moved = moveUpcoming(queue, 2, 0);
  expect(ids(moved.entries)).toEqual(["1", "2", "5", "3", "4"]);
  expect(current(moved)!.track.id).toBe("2");
  expect(moveUpcoming(queue, 0, 3)).toBe(queue);

  const shuffled = shuffleOn(queue, reverse);
  const reordered = moveUpcoming(shuffled, 0, 3);
  expect(ids(reordered.unshuffled!)).toEqual(ids(shuffled.unshuffled!));
  expect(ids(shuffleOff(reordered).entries)).toEqual(["1", "2", "3", "4", "5"]);
});

it("clearing keeps what has played and the current song", () => {
  const cleared = clearUpcoming(startQueue(list, 1, false));
  expect(ids(cleared.entries)).toEqual(["1", "2"]);
  expect(current(cleared)!.track.id).toBe("2");
});
