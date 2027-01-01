import { beforeEach, describe, expect, it } from "vitest";
import { ChannelType, DEFAULT_CHAT_FEATURES, Permission, type Channel, type ChatUser, type Message, type Ready } from "../../../lib/chat-protocol";
import { backoff } from "./gateway";
import { channelTree, guildUnread, isUnread } from "./selectors";
import { addMessage, applyReady, EMPTY_BUCKET, EMPTY_STATE, KEPT_MESSAGES, mergeMessages, reduce, watchChannel, type ChatState } from "./store";
import { windowRange } from "../messages/MessageList";

const user = (id: number): ChatUser => ({ id, username: `u${id}`, displayName: `U${id}`, bio: "", avatar: null, banner: null, createdAt: 0 });

const channel = (id: number, extra: Partial<Channel> = {}): Channel => ({
  id,
  type: ChannelType.TEXT,
  guildId: 1,
  name: `c${id}`,
  topic: "",
  parentId: null,
  position: id,
  rateLimit: 0,
  overwrites: [],
  recipientIds: [],
  ownerId: null,
  icon: null,
  lastMessageId: 0,
  lastPinAt: 0,
  threadMessageId: 0,
  archived: false,
  messageCount: 0,
  createdAt: 0,
  ...extra,
});

const message = (id: number, extra: Partial<Message> = {}): Message => ({
  id,
  channelId: 10,
  authorId: 2,
  type: 0,
  content: `m${id}`,
  createdAt: id * 1000,
  editedAt: 0,
  pinned: false,
  mentionEveryone: false,
  mentions: [],
  mentionRoles: [],
  attachments: [],
  reactions: [],
  replyTo: 0,
  threadId: 0,
  ...extra,
});

function ready(): Ready {
  return {
    user: user(1),
    status: "online",
    customStatus: "",
    guilds: [
      {
        guild: { id: 1, name: "g", description: "", icon: null, ownerId: 99, systemChannelId: null, createdAt: 0, memberCount: 2 },
        channels: [
          channel(10, { lastMessageId: 5 }),
          channel(11, { overwrites: [{ id: 50, type: "role", allow: 0, deny: Permission.VIEW_CHANNEL }], lastMessageId: 8 }),
          channel(12, { type: ChannelType.CATEGORY, name: "cat" }),
          channel(13, { parentId: 12 }),
        ],
        roles: [{ id: 50, guildId: 1, name: "@everyone", color: 0, hoist: false, mentionable: false, permissions: Permission.VIEW_CHANNEL | Permission.SEND_MESSAGES, position: 0, everyone: true }],
        emojis: [],
        me: { guildId: 1, userId: 1, nick: "", roles: [], joinedAt: 0, timeoutUntil: 0, mute: false, deaf: false },
        voiceStates: [],
      },
    ],
    privateChannels: [],
    users: [user(2)],
    relationships: [],
    presences: [],
    readStates: [{ channelId: 10, lastReadId: 3, mentionCount: 1 }],
    mutes: [],
    privateVoiceStates: [],
    chatMute: null,
    features: DEFAULT_CHAT_FEATURES,
  };
}

let state: ChatState;
beforeEach(() => {
  localStorage.clear();
  state = applyReady(ready(), EMPTY_STATE);
  state = { ...state, messages: { 10: mergeMessages({ ...EMPTY_BUCKET }, [message(4), message(5)]) } };
});

describe("chat reducer", () => {
  it("swaps a pending message for the confirmed one by nonce", () => {
    state = {
      ...state,
      pending: { 10: [{ nonce: "n1", channelId: 10, content: "hi", replyTo: 0, mentionReply: true, files: [], failed: false, createdAt: 0 }] },
    };
    const next = reduce(state, { t: "MESSAGE_CREATE", d: { ...message(6, { authorId: 1 }), guildId: 1, author: user(1), nonce: "n1" } });
    expect(next.pending[10]).toEqual([]);
    expect(next.messages[10]!.ids).toEqual([4, 5, 6]);
    expect(next.channels[10]!.lastMessageId).toBe(6);
    // The REST echo of the same message changes nothing.
    expect(addMessage(next, { ...message(6, { authorId: 1 }), nonce: "n1" }, false).messages[10]!.ids).toEqual([4, 5, 6]);
  });

  it("replaces feature flags from gateway broadcasts", () => {
    const next = reduce(state, { t: "FEATURES_UPDATE", d: { ...DEFAULT_CHAT_FEATURES, images: false } });
    expect(next.features.images).toBe(false);
    expect(next.features.files).toBe(true);
  });

  it("counts reactions and knows which are yours; updates keep them", () => {
    let next = reduce(state, { t: "REACTION_ADD", d: { messageId: 5, channelId: 10, userId: 1, emoji: "🔥" } });
    next = reduce(next, { t: "REACTION_ADD", d: { messageId: 5, channelId: 10, userId: 2, emoji: "🔥" } });
    expect(next.messages[10]!.byId[5]!.reactions).toEqual([{ emoji: "🔥", count: 2, me: true }]);
    next = reduce(next, { t: "MESSAGE_UPDATE", d: message(5, { content: "edited", editedAt: 1 }) });
    expect(next.messages[10]!.byId[5]!.content).toBe("edited");
    expect(next.messages[10]!.byId[5]!.reactions).toEqual([{ emoji: "🔥", count: 2, me: true }]);
    next = reduce(next, { t: "REACTION_REMOVE", d: { messageId: 5, channelId: 10, userId: 1, emoji: "🔥" } });
    expect(next.messages[10]!.byId[5]!.reactions).toEqual([{ emoji: "🔥", count: 1, me: false }]);
  });

  it("a broadcast poll update takes the new counts but keeps which answer is yours", () => {
    const poll = (votes: [number, number], me: [boolean, boolean]) => ({
      question: "q",
      answers: [0, 1].map((id) => ({ id, text: `a${id}`, emoji: null, votes: votes[id]!, me: me[id]! })),
      allowMulti: false,
      expiresAt: 0,
      endedAt: 0,
      totalVotes: votes[0] + votes[1],
    });
    let next: ChatState = { ...state, messages: { 10: mergeMessages(state.messages[10]!, [message(5, { type: 26, poll: poll([1, 0], [true, false]) })]) } };
    // Someone else voted for answer 1; their broadcast carries me: false everywhere.
    next = reduce(next, { t: "MESSAGE_UPDATE", d: message(5, { type: 26, poll: poll([1, 1], [false, false]) }) });
    expect(next.messages[10]!.byId[5]!.poll!.answers.map((a) => [a.votes, a.me])).toEqual([[1, true], [1, false]]);
  });

  it("deleting a message turns replies to it into 'deleted'", () => {
    state = { ...state, messages: { 10: mergeMessages(state.messages[10]!, [message(7, { type: 19, replyTo: 5, reply: { id: 5, authorId: 2, content: "m5", attachments: 0 } })]) } };
    const next = reduce(state, { t: "MESSAGE_DELETE", d: { id: 5, channelId: 10 } });
    expect(next.messages[10]!.ids).toEqual([4, 7]);
    expect(next.messages[10]!.byId[7]!.reply).toBeNull();
  });

  it("drops offline presences and left voice states instead of keeping them", () => {
    let next = reduce(state, { t: "PRESENCE_UPDATE", d: { userId: 2, status: "online", customStatus: "" } });
    expect(next.presences[2]?.status).toBe("online");
    next = reduce(next, { t: "PRESENCE_UPDATE", d: { userId: 2, status: "offline", customStatus: "" } });
    expect(next.presences[2]).toBeUndefined();
    const voice = { userId: 2, channelId: 13, guildId: 1, selfMute: false, selfDeaf: false, selfVideo: false, selfStream: false, mute: false, deaf: false };
    next = reduce(next, { t: "VOICE_STATE_UPDATE", d: voice });
    expect(next.voiceStates[2]).toEqual(voice);
    next = reduce(next, { t: "VOICE_STATE_UPDATE", d: { ...voice, channelId: 0 } });
    expect(next.voiceStates[2]).toBeUndefined();
  });

  it("leaving a guild removes its channels, roles and history", () => {
    const next = reduce(state, { t: "GUILD_DELETE", d: { id: 1 } });
    expect(next.guilds).toEqual({});
    expect(next.channels).toEqual({});
    expect(next.messages).toEqual({});
    expect(next.guildOrder).toEqual([]);
  });

  it("typing from you is ignored; a message from someone clears their typing", () => {
    let next = reduce(state, { t: "TYPING_START", d: { channelId: 10, userId: 1, at: 0 } });
    expect(next.typing[10]).toBeUndefined();
    next = reduce(next, { t: "TYPING_START", d: { channelId: 10, userId: 2, at: 0 } });
    expect(next.typing[10]?.[2]).toBeGreaterThan(Date.now());
    next = reduce(next, { t: "MESSAGE_CREATE", d: { ...message(9), guildId: 1, author: user(2) } });
    expect(next.typing[10]?.[2]).toBeUndefined();
  });
});

describe("chat selectors", () => {
  it("hides channels you can't view and nests the rest under categories", () => {
    const tree = channelTree(state, 1);
    expect(tree.map((g) => [g.category?.id ?? null, g.channels.map((c) => c.id)])).toEqual([
      [null, [10]],
      [12, [13]],
    ]);
  });

  it("unread and mentions skip channels you can't see and muted ones", () => {
    expect(isUnread(state, 10)).toBe(true);
    expect(guildUnread(state, 1)).toEqual({ unread: true, mentions: 1 });
    const muted = { ...state, mutes: [{ kind: "guild" as const, id: 1 }] };
    // Muted: no unread dot, but mentions still count.
    expect(guildUnread(muted, 1)).toEqual({ unread: false, mentions: 1 });
    const read = { ...state, readStates: { 10: { channelId: 10, lastReadId: 5, mentionCount: 0 } } };
    // Channel 11 is unread too, but hidden from you.
    expect(guildUnread(read, 1)).toEqual({ unread: false, mentions: 0 });
  });
});

describe("history window and reconnects", () => {
  it("keeps at most 120 messages in the DOM", () => {
    expect(windowRange(5000, null)).toEqual([4880, 5000]);
    expect(windowRange(5000, 10)).toEqual([10, 130]);
    expect(windowRange(5000, 4990)).toEqual([4880, 5000]);
    expect(windowRange(30, null)).toEqual([0, 30]);
  });

  it("backs off 1s, 2s, 4s … up to 30s", () => {
    const mid = () => 0.5;
    expect([0, 1, 2, 3, 4, 5, 6].map((n) => backoff(n, mid))).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  });

  it("a reconnect keeps loaded history (marked stale), message authors and loaded members", () => {
    const stranger = user(7);
    const loaded: ChatState = {
      ...state,
      users: { ...state.users, 7: stranger },
      members: { 1: { ...state.members[1], 7: { guildId: 1, userId: 7, nick: "", roles: [], joinedAt: 0, timeoutUntil: 0, mute: false, deaf: false } } },
      membersLoaded: { 1: true },
    };
    const next = applyReady(ready(), loaded);
    expect(next.messages[10]!.ids).toEqual([4, 5]);
    expect(next.messages[10]!.stale).toBe(true);
    expect(next.users[7]).toEqual(stranger);
    expect(Object.keys(next.members[1]!).map(Number).sort()).toEqual([1, 7]);
    expect(next.membersLoaded).toEqual({});
  });

  it("a channel nobody is looking at keeps only its newest messages; one on screen keeps them all", () => {
    const flood = (from: ChatState) => {
      let next = from;
      for (let id = 6; id < 6 + KEPT_MESSAGES + 20; id++) next = reduce(next, { t: "MESSAGE_CREATE", d: { ...message(id), guildId: 1, author: user(2) } });
      return next.messages[10]!;
    };
    const unwatched = flood(state);
    expect(unwatched.ids).toHaveLength(KEPT_MESSAGES);
    expect(unwatched.ids.at(-1)).toBe(5 + KEPT_MESSAGES + 20);
    expect(unwatched.hasMore).toBe(true);
    const unwatch = watchChannel(10);
    expect(flood(state).ids).toHaveLength(2 + KEPT_MESSAGES + 20);
    unwatch();
  });
});
