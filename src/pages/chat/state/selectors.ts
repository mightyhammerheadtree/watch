// Derived chat state. Plain functions take the whole state; the hooks memoise
// on the identities of the records they read, so useSyncExternalStore gets
// the same array back until one of those records actually changes.
import { useEffect, useMemo, useState } from "react";
import {
  ALL_PERMISSIONS,
  ChannelType,
  Permission,
  channelPermissions,
  guildPermissions,
  has,
  isPrivate,
  isTextBased,
  memberColor,
  type Channel,
  type Member,
  type Role,
  type Status,
  type VoiceState,
} from "../../../lib/chat-protocol";
import { nameOf, roleColor } from "../common";
import { byPosition } from "./channelOrder";
import { chatStore, useChat, type ChatState } from "./store";

/** What a DM or group DM recipient may do (mirrors the server's PRIVATE_PERMISSIONS). */
export const PRIVATE_PERMISSIONS =
  Permission.VIEW_CHANNEL |
  Permission.SEND_MESSAGES |
  Permission.ADD_REACTIONS |
  Permission.EMBED_LINKS |
  Permission.ATTACH_FILES |
  Permission.READ_MESSAGE_HISTORY |
  Permission.USE_EXTERNAL_EMOJIS |
  Permission.CONNECT |
  Permission.SPEAK |
  Permission.STREAM;

/** One-slot memo: recomputes only when an input changes identity. */
function memo<A extends unknown[], R>(compute: (...args: A) => R): (...args: A) => R {
  let last: A | null = null;
  let result: R;
  return (...args: A) => {
    if (last && last.length === args.length && last.every((value, i) => Object.is(value, args[i]))) return result;
    last = args;
    result = compute(...args);
    return result;
  };
}

/** Per-key memos (one per guild or channel), so two views don't thrash one slot. */
function keyed<R>(make: () => R): (key: number) => R {
  const cache = new Map<number, R>();
  return (key) => {
    let entry = cache.get(key);
    if (!entry) cache.set(key, (entry = make()));
    return entry;
  };
}

const rolesOfMemo = keyed(() => memo((roles: Record<number, Role>, guildId: number) => Object.values(roles).filter((r) => r.guildId === guildId).sort((a, b) => b.position - a.position)));
export const rolesOf = (s: ChatState, guildId: number): Role[] => rolesOfMemo(guildId)(s.roles, guildId);

export const memberOf = (s: ChatState, guildId: number, userId: number): Member | undefined => s.members[guildId]?.[userId];
const meIn = (s: ChatState, guildId: number) => (s.me ? memberOf(s, guildId, s.me.id) : undefined);

export function guildPerms(s: ChatState, guildId: number): number {
  const guild = s.guilds[guildId];
  const me = meIn(s, guildId);
  return guild && me ? guildPermissions(guild, rolesOf(s, guildId), me) : 0;
}

export function channelPerms(s: ChatState, channelId: number): number {
  const channel = s.channels[channelId];
  if (!channel) return 0;
  if (isPrivate(channel)) return PRIVATE_PERMISSIONS;
  if (channel.guildId === null) return 0;
  const guild = s.guilds[channel.guildId];
  const me = meIn(s, channel.guildId);
  if (!guild || !me) return 0;
  const parent = channel.type === ChannelType.THREAD && channel.parentId ? s.channels[channel.parentId] : null;
  return channelPermissions(guild, rolesOf(s, channel.guildId), me, channel, parent);
}

/** Recomputed when the clock passes a timeout's end too, so a timed-out member's controls come back on their own. */
function useClockTick(until: number): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const wait = until - Date.now();
    if (wait <= 0 || wait > 2 ** 31 - 1) return;
    const timer = setTimeout(() => setTick((n) => n + 1), wait + 50);
    return () => clearTimeout(timer);
  }, [until]);
}

export function useChannelPerms(channelId: number): number {
  const perms = useChat((s) => channelPerms(s, channelId));
  const timeout = useChat((s) => {
    const channel = s.channels[channelId];
    return channel?.guildId != null ? (meIn(s, channel.guildId)?.timeoutUntil ?? 0) : 0;
  });
  useClockTick(timeout);
  return perms;
}

export function useGuildPerms(guildId: number): number {
  const perms = useChat((s) => guildPerms(s, guildId));
  useClockTick(useChat((s) => meIn(s, guildId)?.timeoutUntil ?? 0));
  return perms;
}

export type ChannelTree = { category: Channel | null; channels: Channel[] }[];

const treeMemo = keyed(() =>
  memo((channels: Record<number, Channel>, roles: Record<number, Role>, me: Member | undefined, guild: ChatState["guilds"][number] | undefined, guildId: number): ChannelTree => {
    if (!guild || !me) return [];
    const guildRoles = Object.values(roles).filter((r) => r.guildId === guildId);
    const all = Object.values(channels).filter((c) => c.guildId === guildId && c.type !== ChannelType.THREAD);
    const visible = (c: Channel) => has(channelPermissions(guild, guildRoles, me, c), Permission.VIEW_CHANNEL);
    const categories = all.filter((c) => c.type === ChannelType.CATEGORY).sort(byPosition);
    const children = (parentId: number | null) => all.filter((c) => c.type !== ChannelType.CATEGORY && c.parentId === parentId && visible(c)).sort(byPosition);
    const tree: ChannelTree = [];
    const loose = children(null);
    if (loose.length) tree.push({ category: null, channels: loose });
    const manager = has(guildPermissions(guild, guildRoles, me), Permission.MANAGE_CHANNELS);
    for (const category of categories) {
      const list = children(category.id);
      // An empty category shows only to those who can fill it, or when it is visible itself.
      if (list.length || (visible(category) && manager)) tree.push({ category, channels: list });
    }
    return tree;
  }),
);

export function channelTree(s: ChatState, guildId: number): ChannelTree {
  return treeMemo(guildId)(s.channels, s.roles, meIn(s, guildId), s.guilds[guildId], guildId);
}
export const useChannelTree = (guildId: number): ChannelTree => useChat((s) => channelTree(s, guildId));

const threadsMemo = keyed(() =>
  memo((channels: Record<number, Channel>, channelId: number) =>
    Object.values(channels)
      .filter((c) => c.type === ChannelType.THREAD && c.parentId === channelId && !c.archived)
      .sort((a, b) => b.lastMessageId - a.lastMessageId || b.id - a.id),
  ),
);
export const useThreads = (channelId: number): Channel[] => useChat((s) => threadsMemo(channelId)(s.channels, channelId));

const dmMemo = memo((channels: Record<number, Channel>) =>
  Object.values(channels)
    .filter(isPrivate)
    .sort((a, b) => Math.max(b.lastMessageId, b.createdAt / 1e13) - Math.max(a.lastMessageId, a.createdAt / 1e13) || b.id - a.id),
);
export const dmList = (s: ChatState): Channel[] => dmMemo(s.channels);
export const useDmList = (): Channel[] => useChat(dmList);

/** The other side of a DM, or null. */
export function dmPartner(s: ChatState, channel: Channel): number | null {
  if (channel.type !== ChannelType.DM) return null;
  return channel.recipientIds.find((id) => id !== s.me?.id) ?? null;
}

export function channelLabel(s: ChatState, channel: Channel): string {
  if (channel.type === ChannelType.DM) return nameOf(s.users[dmPartner(s, channel) ?? 0]);
  if (channel.type === ChannelType.GROUP_DM) {
    if (channel.name) return channel.name;
    const names = channel.recipientIds.filter((id) => id !== s.me?.id).map((id) => nameOf(s.users[id]));
    return names.join(", ") || "Unnamed group";
  }
  return channel.name;
}

export function isMuted(s: ChatState, kind: "guild" | "channel", id: number): boolean {
  return s.mutes.some((m) => m.kind === kind && m.id === id);
}

/** Something newer than your read position. (Sending acks your own message, so it never counts.) */
export function isUnread(s: ChatState, channelId: number): boolean {
  const channel = s.channels[channelId];
  if (!channel || !isTextBased(channel) || !channel.lastMessageId) return false;
  return channel.lastMessageId > (s.readStates[channelId]?.lastReadId ?? 0);
}

export const mentionCount = (s: ChatState, channelId: number): number => s.readStates[channelId]?.mentionCount ?? 0;

/** Remembers a value until one of its dependencies changes identity. */
function depsMemo<R>(): (deps: unknown[], compute: () => R) => R {
  let last: unknown[] | null = null;
  let value: R;
  return (deps, compute) => {
    if (last && last.length === deps.length && last.every((d, i) => Object.is(d, deps[i]))) return value;
    last = deps;
    value = compute();
    return value;
  };
}

const guildUnreadMemo = keyed(() => depsMemo<{ unread: boolean; mentions: number }>());
export function guildUnread(s: ChatState, guildId: number): { unread: boolean; mentions: number } {
  const deps = [s.channels, s.readStates, s.mutes, s.roles, s.guilds[guildId], s.me ? s.members[guildId]?.[s.me.id] : undefined];
  return guildUnreadMemo(guildId)(deps, () => {
    let unread = false;
    let mentions = 0;
    const guildMuted = isMuted(s, "guild", guildId);
    for (const channel of Object.values(s.channels)) {
      if (channel.guildId !== guildId || !isTextBased(channel)) continue;
      if (!has(channelPerms(s, channel.id), Permission.VIEW_CHANNEL)) continue;
      mentions += mentionCount(s, channel.id);
      if (!guildMuted && !isMuted(s, "channel", channel.id) && isUnread(s, channel.id)) unread = true;
    }
    return { unread, mentions };
  });
}

const dmUnreadMemo = depsMemo<{ channelId: number; mentions: number }[]>();
/** DMs with something unread (each counts as a mention, like Discord). */
export const dmUnread = (s: ChatState) =>
  dmUnreadMemo([s.channels, s.readStates, s.mutes], () =>
    dmList(s)
      .filter((c) => isUnread(s, c.id) && !isMuted(s, "channel", c.id))
      .map((c) => ({ channelId: c.id, mentions: Math.max(1, mentionCount(s, c.id)) })),
  );

export function presenceOf(s: ChatState, userId: number): Status {
  if (userId === s.me?.id) return s.myStatus === "invisible" ? "offline" : s.myStatus;
  return s.presences[userId]?.status ?? "offline";
}

export function isBlocked(s: ChatState, userId: number): boolean {
  return s.relationships[userId]?.type === 2;
}

const voiceMemo = keyed(() => memo((states: Record<number, VoiceState>, channelId: number) => Object.values(states).filter((v) => v.channelId === channelId).sort((a, b) => a.userId - b.userId)));
export const voiceUsers = (s: ChatState, channelId: number): VoiceState[] => voiceMemo(channelId)(s.voiceStates, channelId);

const typingMemo = keyed(() =>
  memo((map: Record<number, number> | undefined, meId: number | undefined, tick: number) =>
    Object.entries(map ?? {})
      .filter(([id, until]) => Number(id) !== meId && until > tick)
      .map(([id]) => Number(id)),
  ),
);
/** Who is typing in a channel (not you); expired entries fall off on their own timer. */
export function useTypingUsers(channelId: number): number[] {
  const map = useChat((s) => s.typing[channelId]);
  const meId = useChat((s) => s.me?.id);
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (!map) return;
    const next = Math.min(...Object.values(map).filter((until) => until > Date.now()));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setTick(Date.now()), next - Date.now() + 20);
    return () => clearTimeout(timer);
  }, [map, tick]);
  return useMemo(() => typingMemo(channelId)(map, meId, tick), [channelId, map, meId, tick]);
}

export function useMemberColor(guildId: number | null, userId: number): string | undefined {
  return useChat((s) => {
    if (guildId === null) return undefined;
    const member = memberOf(s, guildId, userId);
    return member ? roleColor(memberColor(rolesOf(s, guildId), member)) : undefined;
  });
}

/** Where a channel lives, for routes: "dm" or its guild id (a thread's guild too). */
export function spaceOf(s: ChatState, channelId: number): "dm" | number {
  const channel = s.channels[channelId];
  return channel?.guildId ?? "dm";
}

/** The first channel you can read in a guild, for #/chat/<guild> without a channel. */
export function firstTextChannel(s: ChatState, guildId: number): number | null {
  for (const group of channelTree(s, guildId)) {
    for (const channel of group.channels) if (channel.type === ChannelType.TEXT || channel.type === ChannelType.ANNOUNCEMENT) return channel.id;
  }
  return null;
}

export { ALL_PERMISSIONS, chatStore };
