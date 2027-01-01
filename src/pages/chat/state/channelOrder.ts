// Sidebar order of a server's channels, and the position math behind
// drag-to-reorder. Pure: no store access, so it is unit-tested on its own.
import { ChannelType, type Channel } from "../../../lib/chat-protocol";

/** Sidebar order among siblings: position, then text before voice, then age. */
export const byPosition = (a: Channel, b: Channel): number =>
  a.position - b.position || (a.type === ChannelType.VOICE ? 1 : 0) - (b.type === ChannelType.VOICE ? 1 : 0) || a.id - b.id;

/** Where a dragged channel lands: next to a sibling, or at the end of a category (null: uncategorised). */
export type ChannelDrop = { kind: "before" | "after"; targetId: number } | { kind: "into"; parentId: number | null };

/** One entry of `PATCH guilds/:id/channels`. */
export type ChannelOrderEntry = { id: number; position: number; parentId: number | null };

/**
 * The reorder request for dropping `dragId` at `drop`: every channel of the
 * affected sibling group(s) with a fresh 0..n-1 position, or null when the
 * drop is invalid or changes nothing. Categories only reorder among
 * categories; channels move next to a channel or into a category.
 */
export function planChannelMove(channels: Channel[], guildId: number, dragId: number, drop: ChannelDrop): ChannelOrderEntry[] | null {
  const all = channels.filter((c) => c.guildId === guildId && c.type !== ChannelType.THREAD);
  const dragged = all.find((c) => c.id === dragId);
  if (!dragged) return null;
  const isCategory = (c: Channel) => c.type === ChannelType.CATEGORY;
  const siblings = (parentId: number | null) => all.filter((c) => c.id !== dragId && !isCategory(c) && c.parentId === parentId).sort(byPosition);

  let parentId: number | null = null;
  let list: Channel[];
  let at: number;
  if (isCategory(dragged)) {
    if (drop.kind === "into") return null;
    list = all.filter((c) => c.id !== dragId && isCategory(c)).sort(byPosition);
    at = list.findIndex((c) => c.id === drop.targetId);
    if (at < 0) return null;
  } else if (drop.kind === "into") {
    parentId = drop.parentId;
    if (parentId !== null && !all.some((c) => c.id === parentId && isCategory(c))) return null;
    list = siblings(parentId);
    at = list.length;
  } else {
    const target = all.find((c) => c.id === drop.targetId);
    if (!target || isCategory(target)) return null;
    parentId = target.parentId;
    list = siblings(parentId);
    at = list.findIndex((c) => c.id === target.id);
  }
  if (drop.kind === "after") at++;
  const moved = [...list.slice(0, at), dragged, ...list.slice(at)];

  const order = moved.map((c, position) => ({ id: c.id, position, parentId }));
  if (dragged.parentId !== parentId) {
    order.push(...siblings(dragged.parentId).map((c, position) => ({ id: c.id, position, parentId: dragged.parentId })));
    return order;
  }
  const current = [...list, dragged].sort(byPosition);
  return moved.every((c, i) => c.id === current[i]!.id) ? null : order; // null: dropped where it already is
}
