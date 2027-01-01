// The chat's client state: one store, filled by READY and kept current by
// gateway dispatches (reduce) and REST replies (the upsert helpers). Updates
// are immutable with structural sharing: only the records a dispatch touches
// get new identities, so narrow selectors re-render only what changed.
import {
  DEFAULT_CHAT_FEATURES,
  LIMITS,
  type Channel,
  type ChatFeatures,
  type ChatMute,
  type ChatUser,
  type Dispatch,
  type Emoji,
  type Guild,
  type Member,
  type Message,
  type Mute,
  type Presence,
  type ReadState,
  type Ready,
  type Relationship,
  type Role,
  type StatusChoice,
  type VoiceState,
} from "../../../lib/chat-protocol";
import { createStore } from "../../../stores/createStore";

export type MessageBucket = {
  /** Ascending. */
  ids: number[];
  byId: Record<number, Message>;
  /** Older history exists. */
  hasMore: boolean;
  /** After jumping into the past, newer exists. */
  hasNewer: boolean;
  loading: boolean;
  error: string;
  /** Loaded before a reconnect: messages sent, edited or deleted meanwhile are missing, so the next load replaces it. */
  stale: boolean;
};

/** Messages kept for a channel nobody is looking at: enough to show at once when you switch back. */
export const KEPT_MESSAGES = 100;

// Channels a message list is showing (a count each: the main view and the thread panel may share one).
// A channel nobody is looking at keeps only its newest KEPT_MESSAGES, however busy it is.
const watched = new Map<number, number>();

/** Marks a channel as on screen until the returned function is called. */
export function watchChannel(channelId: number): () => void {
  watched.set(channelId, (watched.get(channelId) ?? 0) + 1);
  return () => {
    const count = (watched.get(channelId) ?? 1) - 1;
    if (count > 0) watched.set(channelId, count);
    else watched.delete(channelId);
  };
}

/** The newest `keep` messages of a bucket; older history is fetched again on scroll. */
export function trimBucket(bucket: MessageBucket, keep: number): MessageBucket {
  if (bucket.ids.length <= keep) return bucket;
  const ids = bucket.ids.slice(-keep);
  const byId: Record<number, Message> = {};
  for (const id of ids) byId[id] = bucket.byId[id]!;
  return { ...bucket, ids, byId, hasMore: true };
}

export type PendingMessage = {
  nonce: string;
  channelId: number;
  content: string;
  replyTo: number;
  mentionReply: boolean;
  files: { file: File; spoiler: boolean; width: number; height: number }[];
  failed: boolean;
  createdAt: number;
};

export type ChatState = {
  status: "signed-out" | "connecting" | "ready" | "reconnecting" | "suspended";
  me: ChatUser | null;
  myStatus: StatusChoice;
  myCustomStatus: string;
  users: Record<number, ChatUser>;
  guilds: Record<number, Guild>;
  guildOrder: number[];
  channels: Record<number, Channel>;
  roles: Record<number, Role>;
  members: Record<number, Record<number, Member>>;
  membersLoaded: Record<number, boolean>;
  emojis: Record<number, Emoji>;
  messages: Record<number, MessageBucket>;
  pending: Record<number, PendingMessage[]>;
  presences: Record<number, Presence>;
  typing: Record<number, Record<number, number>>;
  readStates: Record<number, ReadState>;
  relationships: Record<number, Relationship>;
  mutes: Mute[];
  voiceStates: Record<number, VoiceState>;
  /** Open reports per guild; only known for guilds you moderate. */
  openReports: Record<number, number>;
  /** Your breeze staff permissions (0 for most people) and the open staff report count. */
  staffPermissions: number;
  staffOpenReports: number;
  /** Your chat-wide mute from breeze staff, or null. */
  chatMute: ChatMute | null;
  features: ChatFeatures;
};

export const EMPTY_STATE: ChatState = {
  status: "signed-out",
  me: null,
  myStatus: "online",
  myCustomStatus: "",
  users: {},
  guilds: {},
  guildOrder: [],
  channels: {},
  roles: {},
  members: {},
  membersLoaded: {},
  emojis: {},
  messages: {},
  pending: {},
  presences: {},
  typing: {},
  readStates: {},
  relationships: {},
  mutes: [],
  voiceStates: {},
  openReports: {},
  staffPermissions: 0,
  staffOpenReports: 0,
  chatMute: null,
  features: DEFAULT_CHAT_FEATURES,
};

export const chatStore = createStore<ChatState>(EMPTY_STATE);
export const useChat = <U,>(select: (state: ChatState) => U): U => chatStore.use(select);

export const EMPTY_BUCKET: MessageBucket = { ids: [], byId: {}, hasMore: true, hasNewer: false, loading: false, error: "", stale: false };

// ---- guild order (the rail), kept per browser ----

const ORDER_KEY = "breeze_chat_guild_order";

function savedOrder(): number[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(ORDER_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter((id): id is number => Number.isInteger(id)) : [];
  } catch {
    return [];
  }
}

export function saveOrder(order: number[]): void {
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify(order));
  } catch {
    // storage blocked: the order lasts this visit
  }
}

/** The saved order, minus guilds you left, plus new ones at the end. */
function reconcileOrder(ids: number[], order = savedOrder()): number[] {
  const present = new Set(ids);
  const kept = order.filter((id) => present.has(id));
  const known = new Set(kept);
  return [...kept, ...ids.filter((id) => !known.has(id))];
}

// ---- small immutable helpers ----

const omit = <T,>(record: Record<number, T>, key: number): Record<number, T> => {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
};

const indexBy = <T,>(list: T[], key: (item: T) => number): Record<number, T> => {
  const out: Record<number, T> = {};
  for (const item of list) out[key(item)] = item;
  return out;
};

function withUsers(users: Record<number, ChatUser>, list: ChatUser[]): Record<number, ChatUser> {
  let next = users;
  for (const user of list) {
    const current = next[user.id];
    if (current && current.displayName === user.displayName && current.avatar === user.avatar && current.banner === user.banner && current.bio === user.bio && current.username === user.username) {
      continue;
    }
    if (next === users) next = { ...users };
    next[user.id] = user;
  }
  return next;
}

// ---- message buckets ----

/**
 * Puts messages into a bucket (dedupe by id, keep ascending order). `keepReactions`
 * marks broadcast copies, whose `me` flags speak for nobody: an existing message
 * keeps its reactions and which poll answers are yours, taking the new vote counts.
 */
export function mergeMessages(bucket: MessageBucket, list: Message[], keepReactions = false): MessageBucket {
  if (!list.length) return bucket;
  const byId = { ...bucket.byId };
  let added = false;
  for (const message of list) {
    const existing = byId[message.id];
    if (!existing) added = true;
    if (existing && keepReactions) {
      const mine = existing.poll?.answers;
      const poll = message.poll && mine ? { ...message.poll, answers: message.poll.answers.map((a) => ({ ...a, me: mine.find((b) => b.id === a.id)?.me ?? false })) } : message.poll;
      byId[message.id] = { ...message, reactions: existing.reactions, poll };
    } else byId[message.id] = message;
  }
  const ids = added ? Object.keys(byId).map(Number).sort((a, b) => a - b) : bucket.ids;
  return { ...bucket, byId, ids };
}

function updateMessage(state: ChatState, channelId: number, messageId: number, update: (message: Message) => Message): ChatState {
  const bucket = state.messages[channelId];
  const message = bucket?.byId[messageId];
  if (!bucket || !message) return state;
  const next = update(message);
  if (next === message) return state;
  return { ...state, messages: { ...state.messages, [channelId]: { ...bucket, byId: { ...bucket.byId, [messageId]: next } } } };
}

function reactionChange(message: Message, emoji: string, delta: 1 | -1, mine: boolean): Message {
  const reactions = [...message.reactions];
  const index = reactions.findIndex((r) => r.emoji === emoji);
  if (index < 0) {
    if (delta < 0) return message;
    reactions.push({ emoji, count: 1, me: mine });
  } else {
    const current = reactions[index]!;
    if (mine && (delta > 0) === current.me) return message; // already applied (our own REST echo)
    const count = current.count + delta;
    if (count <= 0) reactions.splice(index, 1);
    else reactions[index] = { emoji, count, me: mine ? delta > 0 : current.me };
  }
  return { ...message, reactions };
}

// ---- READY ----

export function applyReady(ready: Ready, previous: ChatState): ChatState {
  const channels: Record<number, Channel> = {};
  const roles: Record<number, Role> = {};
  const emojis: Record<number, Emoji> = {};
  const members: Record<number, Record<number, Member>> = {};
  const voiceStates: Record<number, VoiceState> = {};
  for (const g of ready.guilds) {
    for (const channel of g.channels) channels[channel.id] = channel;
    for (const role of g.roles) roles[role.id] = role;
    for (const emoji of g.emojis) emojis[emoji.id] = emoji;
    // Members you had loaded stay on screen until the list is fetched again (membersLoaded starts over).
    members[g.guild.id] = { ...previous.members[g.guild.id], [g.me.userId]: g.me };
    for (const state of g.voiceStates) voiceStates[state.userId] = state;
  }
  for (const channel of ready.privateChannels) channels[channel.id] = channel;
  for (const state of ready.privateVoiceStates) voiceStates[state.userId] = state;
  const guildIds = ready.guilds.map((g) => g.guild.id);
  // Keep loaded history of channels that still exist, so a reconnect doesn't blank the screen, but
  // mark it stale: whatever happened while disconnected is missing, and the next load replaces it.
  const messages: Record<number, MessageBucket> = {};
  for (const [id, bucket] of Object.entries(previous.messages)) if (channels[Number(id)]) messages[Number(id)] = { ...bucket, stale: true, loading: false };
  return {
    ...EMPTY_STATE,
    status: "ready",
    me: ready.user,
    myStatus: ready.status,
    myCustomStatus: ready.customStatus,
    // Authors of loaded messages and members stay known; READY only names who matters right now.
    users: withUsers(previous.users, [...ready.users, ready.user, ...ready.relationships.map((r) => r.user)]),
    guilds: indexBy(ready.guilds.map((g) => g.guild), (g) => g.id),
    guildOrder: reconcileOrder(guildIds),
    channels,
    roles,
    members,
    membersLoaded: {},
    emojis,
    messages,
    pending: previous.pending,
    presences: indexBy(ready.presences, (p) => p.userId),
    readStates: indexBy(ready.readStates, (r) => r.channelId),
    relationships: indexBy(ready.relationships, (r) => r.userId),
    mutes: ready.mutes,
    features: ready.features,
    voiceStates,
    chatMute: ready.chatMute,
  };
}

/** A guild's full payload (READY, GUILD_CREATE, create/join replies). */
export function addGuild(state: ChatState, payload: Ready["guilds"][number]): ChatState {
  const id = payload.guild.id;
  const channels = { ...state.channels };
  for (const channel of payload.channels) channels[channel.id] = channel;
  const roles = { ...state.roles };
  for (const role of payload.roles) roles[role.id] = role;
  const emojis = { ...state.emojis };
  for (const emoji of payload.emojis) emojis[emoji.id] = emoji;
  const voiceStates = { ...state.voiceStates };
  for (const voice of payload.voiceStates) voiceStates[voice.userId] = voice;
  const guildOrder = state.guildOrder.includes(id) ? state.guildOrder : [...state.guildOrder, id];
  if (guildOrder !== state.guildOrder) saveOrder(guildOrder);
  return {
    ...state,
    guilds: { ...state.guilds, [id]: payload.guild },
    guildOrder,
    channels,
    roles,
    emojis,
    members: { ...state.members, [id]: { ...state.members[id], [payload.me.userId]: payload.me } },
    voiceStates,
  };
}

function removeGuild(state: ChatState, id: number): ChatState {
  if (!state.guilds[id]) return state;
  const channels: Record<number, Channel> = {};
  const messages: Record<number, MessageBucket> = {};
  for (const channel of Object.values(state.channels)) {
    if (channel.guildId === id) continue;
    channels[channel.id] = channel;
    const bucket = state.messages[channel.id];
    if (bucket) messages[channel.id] = bucket;
  }
  const roles: Record<number, Role> = {};
  for (const role of Object.values(state.roles)) if (role.guildId !== id) roles[role.id] = role;
  const emojis: Record<number, Emoji> = {};
  for (const emoji of Object.values(state.emojis)) if (emoji.guildId !== id) emojis[emoji.id] = emoji;
  const voiceStates: Record<number, VoiceState> = {};
  for (const voice of Object.values(state.voiceStates)) if (voice.guildId !== id) voiceStates[voice.userId] = voice;
  const guildOrder = state.guildOrder.filter((g) => g !== id);
  saveOrder(guildOrder);
  return {
    ...state,
    guilds: omit(state.guilds, id),
    guildOrder,
    channels,
    messages,
    roles,
    emojis,
    voiceStates,
    members: omit(state.members, id),
    membersLoaded: omit(state.membersLoaded, id),
  };
}

function removeChannel(state: ChatState, id: number): ChatState {
  if (!state.channels[id]) return state;
  return {
    ...state,
    channels: omit(state.channels, id),
    messages: omit(state.messages, id),
    pending: omit(state.pending, id),
    typing: omit(state.typing, id),
  };
}

function setMember(state: ChatState, member: Member): ChatState {
  const guild = state.members[member.guildId] ?? {};
  return { ...state, members: { ...state.members, [member.guildId]: { ...guild, [member.userId]: member } } };
}

/** A message the server confirmed: into its bucket (if loaded), out of pending, channel bumped. */
export function addMessage(state: ChatState, message: Message & { author?: ChatUser; nonce?: string }, fromDispatch: boolean): ChatState {
  let next = state;
  if (message.author) next = { ...next, users: withUsers(next.users, [message.author]) };
  const { author: _author, nonce, ...plain } = message;
  const bucket = next.messages[plain.channelId];
  if (bucket && !bucket.hasNewer) {
    const merged = mergeMessages(bucket, [plain], fromDispatch);
    next = { ...next, messages: { ...next.messages, [plain.channelId]: watched.has(plain.channelId) ? merged : trimBucket(merged, KEPT_MESSAGES) } };
  }
  if (nonce && next.pending[plain.channelId]?.some((p) => p.nonce === nonce)) {
    next = { ...next, pending: { ...next.pending, [plain.channelId]: next.pending[plain.channelId]!.filter((p) => p.nonce !== nonce) } };
  }
  const channel = next.channels[plain.channelId];
  if (channel && channel.lastMessageId < plain.id) {
    next = { ...next, channels: { ...next.channels, [channel.id]: { ...channel, lastMessageId: plain.id } } };
  }
  const typing = next.typing[plain.channelId];
  if (typing?.[plain.authorId]) next = { ...next, typing: { ...next.typing, [plain.channelId]: omit(typing, plain.authorId) } };
  return next;
}

// ---- dispatches ----

export function reduce(state: ChatState, dispatch: Dispatch): ChatState {
  const meId = state.me?.id ?? 0;
  switch (dispatch.t) {
    case "READY":
      return applyReady(dispatch.d, state);
    case "USER_UPDATE": {
      const users = withUsers(state.users, [dispatch.d]);
      const relationship = state.relationships[dispatch.d.id];
      return {
        ...state,
        users,
        me: dispatch.d.id === meId ? dispatch.d : state.me,
        relationships: relationship ? { ...state.relationships, [dispatch.d.id]: { ...relationship, user: dispatch.d } } : state.relationships,
      };
    }
    case "GUILD_CREATE":
      return addGuild(state, dispatch.d);
    case "GUILD_UPDATE":
      return state.guilds[dispatch.d.id] ? { ...state, guilds: { ...state.guilds, [dispatch.d.id]: dispatch.d } } : state;
    case "GUILD_DELETE":
      return removeGuild(state, dispatch.d.id);
    case "CHANNEL_CREATE":
    case "CHANNEL_UPDATE":
      if (dispatch.d.guildId !== null && !state.guilds[dispatch.d.guildId]) return state;
      return { ...state, channels: { ...state.channels, [dispatch.d.id]: dispatch.d } };
    case "CHANNEL_DELETE":
      return removeChannel(state, dispatch.d.id);
    case "ROLE_CREATE":
    case "ROLE_UPDATE":
      return { ...state, roles: { ...state.roles, [dispatch.d.id]: dispatch.d } };
    case "ROLE_DELETE": {
      const guildMembers = state.members[dispatch.d.guildId];
      let members = state.members;
      if (guildMembers) {
        const next: Record<number, Member> = {};
        for (const member of Object.values(guildMembers)) {
          next[member.userId] = member.roles.includes(dispatch.d.id) ? { ...member, roles: member.roles.filter((r) => r !== dispatch.d.id) } : member;
        }
        members = { ...state.members, [dispatch.d.guildId]: next };
      }
      return { ...state, roles: omit(state.roles, dispatch.d.id), members };
    }
    case "MEMBER_ADD": {
      const { user, ...member } = dispatch.d;
      return { ...setMember(state, member), users: withUsers(state.users, [user]) };
    }
    case "MEMBER_UPDATE":
      return setMember(state, dispatch.d);
    case "MEMBER_REMOVE": {
      const guild = state.members[dispatch.d.guildId];
      return guild ? { ...state, members: { ...state.members, [dispatch.d.guildId]: omit(guild, dispatch.d.userId) } } : state;
    }
    case "BAN_ADD":
    case "BAN_REMOVE":
      return state;
    case "EMOJIS_UPDATE": {
      const emojis: Record<number, Emoji> = {};
      for (const emoji of Object.values(state.emojis)) if (emoji.guildId !== dispatch.d.guildId) emojis[emoji.id] = emoji;
      for (const emoji of dispatch.d.emojis) emojis[emoji.id] = emoji;
      return { ...state, emojis };
    }
    case "MESSAGE_CREATE":
      return addMessage(state, dispatch.d, true);
    case "MESSAGE_UPDATE": {
      const bucket = state.messages[dispatch.d.channelId];
      if (!bucket?.byId[dispatch.d.id]) return state;
      return { ...state, messages: { ...state.messages, [dispatch.d.channelId]: mergeMessages(bucket, [dispatch.d], true) } };
    }
    case "MESSAGE_DELETE": {
      const bucket = state.messages[dispatch.d.channelId];
      if (!bucket?.byId[dispatch.d.id]) return state;
      const byId = { ...omit(bucket.byId, dispatch.d.id) };
      // Replies to it now point at nothing.
      for (const id of bucket.ids) {
        const message = byId[id];
        if (message?.replyTo === dispatch.d.id) byId[id] = { ...message, reply: null };
      }
      return { ...state, messages: { ...state.messages, [dispatch.d.channelId]: { ...bucket, byId, ids: bucket.ids.filter((id) => id !== dispatch.d.id) } } };
    }
    case "REACTION_ADD":
    case "REACTION_REMOVE": {
      const { channelId, messageId, emoji, userId } = dispatch.d;
      return updateMessage(state, channelId, messageId, (m) => reactionChange(m, emoji, dispatch.t === "REACTION_ADD" ? 1 : -1, userId === meId));
    }
    case "REACTION_CLEAR":
      return updateMessage(state, dispatch.d.channelId, dispatch.d.messageId, (m) => ({
        ...m,
        reactions: dispatch.d.emoji === null ? [] : m.reactions.filter((r) => r.emoji !== dispatch.d.emoji),
      }));
    case "TYPING_START": {
      if (dispatch.d.userId === meId) return state;
      const now = Date.now();
      // Drop the ones that ran out so the record holds only who is typing.
      const channel = Object.fromEntries(Object.entries(state.typing[dispatch.d.channelId] ?? {}).filter(([, until]) => until > now));
      // Our own clock: the server's may differ.
      return { ...state, typing: { ...state.typing, [dispatch.d.channelId]: { ...channel, [dispatch.d.userId]: now + LIMITS.typingMs } } };
    }
    case "PRESENCE_UPDATE":
      if (dispatch.d.userId === meId) return state;
      return {
        ...state,
        presences: dispatch.d.status === "offline" ? omit(state.presences, dispatch.d.userId) : { ...state.presences, [dispatch.d.userId]: dispatch.d },
      };
    case "RELATIONSHIP_ADD":
      return {
        ...state,
        relationships: { ...state.relationships, [dispatch.d.userId]: dispatch.d },
        users: withUsers(state.users, [dispatch.d.user]),
      };
    case "RELATIONSHIP_REMOVE":
      return { ...state, relationships: omit(state.relationships, dispatch.d.userId) };
    case "READ_STATE_UPDATE":
      return { ...state, readStates: { ...state.readStates, [dispatch.d.channelId]: dispatch.d } };
    case "MUTES_UPDATE":
      return { ...state, mutes: dispatch.d };
    case "STATUS_UPDATE":
      return { ...state, myStatus: dispatch.d.status, myCustomStatus: dispatch.d.customStatus };
    case "VOICE_STATE_UPDATE":
      return {
        ...state,
        voiceStates: dispatch.d.channelId === 0 ? omit(state.voiceStates, dispatch.d.userId) : { ...state.voiceStates, [dispatch.d.userId]: dispatch.d },
      };
    case "REPORTS_UPDATE":
      return { ...state, openReports: { ...state.openReports, [dispatch.d.guildId]: dispatch.d.open } };
    case "STAFF_REPORTS_UPDATE":
      return { ...state, staffOpenReports: dispatch.d.open };
    case "WARNING_ADD":
      // Shown as a notice by the gateway; nothing to keep.
      return state;
    case "CHAT_MUTE_UPDATE":
      return { ...state, chatMute: dispatch.d.mute };
    case "FEATURES_UPDATE":
      return { ...state, features: dispatch.d };
  }
}

export { omit, withUsers };
