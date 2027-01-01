// Everything the chat UI can do. Each action calls the REST API, applies the
// entity it gets back right away (the gateway's copy of the same change
// arrives later and is idempotent), and throws Error(reason) on failure.
import {
  LIMITS,
  type AuditEntry,
  type AutoModConfig,
  type Ban,
  type Channel,
  type ChannelType,
  type ChatUser,
  type Guild,
  type Invite,
  type InvitePreview,
  type Member,
  type Message,
  type Mute,
  type Report,
  type Overwrite,
  type ReadState,
  type Ready,
  type Relationship,
  type Role,
  type StatusChoice,
  type VoiceToken,
  type Warning,
} from "../../../lib/chat-protocol";
import { ChatApiError, del, get, patch, post, put } from "./api";
import type { ChannelOrderEntry } from "./channelOrder";
import { send } from "./gateway";
import { addGuild, addMessage, chatStore, EMPTY_BUCKET, KEPT_MESSAGES, mergeMessages, omit, saveOrder, trimBucket, withUsers, type ChatState, type PendingMessage } from "./store";

export { connectChat, disconnectChat, onDispatch, onGatewayReady } from "./gateway";

type WithAuthor = Message & { author: ChatUser };
type GuildPayload = Ready["guilds"][number];

const set = (update: (s: ChatState) => ChatState) => chatStore.set(update);

function putChannel(channel: Channel) {
  set((s) => ({ ...s, channels: { ...s.channels, [channel.id]: channel } }));
}

function putMember(member: Member) {
  set((s) => ({ ...s, members: { ...s.members, [member.guildId]: { ...s.members[member.guildId], [member.userId]: member } } }));
}

function putGuild(guild: Guild) {
  set((s) => (s.guilds[guild.id] ? { ...s, guilds: { ...s.guilds, [guild.id]: guild } } : s));
}

// ---- messages ----

const PAGE = 50;

/** Loads history: the newest page when nothing (or only stale history) is loaded, or older/newer/around a message. */
export async function loadMessages(channelId: number, around?: { before?: number; after?: number; around?: number }): Promise<void> {
  const bucket = chatStore.get().messages[channelId];
  if (!around && bucket?.ids.length && !bucket.stale) return;
  if (bucket?.loading) return;
  set((s) => ({ ...s, messages: { ...s.messages, [channelId]: { ...(s.messages[channelId] ?? EMPTY_BUCKET), loading: true, error: "" } } }));
  const query = new URLSearchParams({ limit: String(PAGE) });
  if (around?.before) query.set("before", String(around.before));
  if (around?.after) query.set("after", String(around.after));
  if (around?.around) query.set("around", String(around.around));
  try {
    const list = await get<WithAuthor[]>(`channels/${channelId}/messages?${query}`);
    set((s) => {
      const users = withUsers(s.users, list.map((m) => m.author));
      const plain = list.map(({ author: _author, ...m }) => m);
      const current = s.messages[channelId] ?? EMPTY_BUCKET;
      const lastId = s.channels[channelId]?.lastMessageId ?? 0;
      let next: typeof current;
      if (around?.around) {
        // A jump replaces the loaded window: the gap to the present is reloaded on the way down.
        const fresh = mergeMessages({ ...EMPTY_BUCKET }, plain);
        const newest = fresh.ids.at(-1) ?? 0;
        next = { ...fresh, hasMore: true, hasNewer: newest < lastId };
      } else if (around?.after) {
        const merged = mergeMessages(current, plain);
        next = { ...merged, hasNewer: list.length >= PAGE && (merged.ids.at(-1) ?? 0) < lastId };
      } else if (current.stale && !around) {
        // After a reconnect: the newest page replaces what was loaded, so nothing missed meanwhile is left out.
        const fresh = mergeMessages({ ...EMPTY_BUCKET }, plain);
        next = { ...fresh, hasMore: list.length >= PAGE };
      } else {
        const merged = mergeMessages(current, plain);
        next = { ...merged, hasMore: list.length >= PAGE };
      }
      return { ...s, users, messages: { ...s.messages, [channelId]: { ...next, loading: false, error: "" } } };
    });
  } catch (error) {
    set((s) => ({
      ...s,
      messages: { ...s.messages, [channelId]: { ...(s.messages[channelId] ?? EMPTY_BUCKET), loading: false, error: error instanceof Error ? error.message : "couldn't load messages" } },
    }));
  }
}

let nonceCounter = 0;
const newNonce = () => `${Date.now().toString(36)}-${(nonceCounter++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

async function deliver(pending: PendingMessage): Promise<Message> {
  const payload: Record<string, unknown> = { content: pending.content, nonce: pending.nonce };
  if (pending.replyTo) {
    payload.replyTo = pending.replyTo;
    if (!pending.mentionReply) payload.mentionReply = false;
  }
  let body: FormData | Record<string, unknown> = payload;
  if (pending.files.length) {
    const form = new FormData();
    form.append("payload_json", JSON.stringify({ ...payload, attachments: pending.files.map((f) => ({ spoiler: f.spoiler, width: f.width, height: f.height })) }));
    for (const f of pending.files) form.append("files", f.file, f.file.name);
    body = form;
  }
  const setFailed = (failed: boolean) =>
    set((s) => ({
      ...s,
      pending: { ...s.pending, [pending.channelId]: (s.pending[pending.channelId] ?? []).map((p) => (p.nonce === pending.nonce ? { ...p, failed } : p)) },
    }));
  setFailed(false);
  try {
    const message = await post<WithAuthor & { nonce?: string }>(`channels/${pending.channelId}/messages`, body);
    set((s) => addMessage(s, { ...message, nonce: pending.nonce }, false));
    return message;
  } catch (error) {
    // Refused (AutoMod, permissions): retrying can't help, so the draft goes back to the composer instead.
    if (error instanceof ChatApiError && error.status === 403) discardPending(pending.channelId, pending.nonce);
    else setFailed(true);
    throw error;
  }
}

/** Sends right away as a pending copy; the server's reply (or the gateway echo) swaps it for the real one. */
export async function sendMessage(
  channelId: number,
  content: string,
  opts: { replyTo?: number; mentionReply?: boolean; files?: { file: File; spoiler: boolean; width: number; height: number }[] } = {},
): Promise<Message | undefined> {
  const text = content.trim();
  const files = opts.files ?? [];
  if (!text && !files.length) return;
  if ([...text].length > LIMITS.messageLength) throw new Error(`messages are up to ${LIMITS.messageLength} characters`);
  if (files.length > LIMITS.attachments) throw new Error(`up to ${LIMITS.attachments} files per message`);
  const tooBig = files.find((f) => f.file.size > LIMITS.attachmentBytes);
  if (tooBig) throw new Error(`"${tooBig.file.name}" is over ${LIMITS.attachmentBytes / 1024 / 1024} MB`);
  const pending: PendingMessage = {
    nonce: newNonce(),
    channelId,
    content: text,
    replyTo: opts.replyTo ?? 0,
    mentionReply: opts.mentionReply !== false,
    files,
    failed: false,
    createdAt: Date.now(),
  };
  unreadHolds.delete(channelId);
  set((s) => ({ ...s, pending: { ...s.pending, [channelId]: [...(s.pending[channelId] ?? []), pending] } }));
  return deliver(pending);
}
export async function createPoll(
  channelId: number,
  poll: { question: string; answers: string[]; allowMulti: boolean; durationMinutes: number },
): Promise<Message> {
  const message = await post<WithAuthor>(`channels/${channelId}/polls`, poll);
  set((s) => addMessage(s, message, false));
  return message;
}

export async function votePoll(channelId: number, messageId: number, answerId: number): Promise<void> {
  applyMessage(await post<WithAuthor>(`channels/${channelId}/messages/${messageId}/poll-votes`, { answerId }));
}

export async function endPoll(channelId: number, messageId: number): Promise<void> {
  applyMessage(await post<WithAuthor>(`channels/${channelId}/messages/${messageId}/poll-end`, {}));
}


export async function retrySend(channelId: number, nonce: string): Promise<void> {
  const pending = chatStore.get().pending[channelId]?.find((p) => p.nonce === nonce);
  if (pending) await deliver(pending);
}

export function discardPending(channelId: number, nonce: string): void {
  set((s) => ({ ...s, pending: { ...s.pending, [channelId]: (s.pending[channelId] ?? []).filter((p) => p.nonce !== nonce) } }));
}

function applyMessage(message: Message & { author?: ChatUser }) {
  set((s) => {
    const bucket = s.messages[message.channelId];
    if (!bucket?.byId[message.id]) return s;
    const { author, ...plain } = message;
    return {
      ...s,
      users: author ? withUsers(s.users, [author]) : s.users,
      messages: { ...s.messages, [message.channelId]: mergeMessages(bucket, [plain]) },
    };
  });
}

export async function editMessage(channelId: number, id: number, content: string): Promise<void> {
  applyMessage(await patch<Message>(`channels/${channelId}/messages/${id}`, { content }));
}

export async function deleteMessage(channelId: number, id: number): Promise<void> {
  await del(`channels/${channelId}/messages/${id}`);
  set((s) => {
    const bucket = s.messages[channelId];
    if (!bucket?.byId[id]) return s;
    return { ...s, messages: { ...s.messages, [channelId]: { ...bucket, byId: omit(bucket.byId, id), ids: bucket.ids.filter((m) => m !== id) } } };
  });
}

const reactionPath = (channelId: number, id: number, emoji: string) => `channels/${channelId}/messages/${id}/reactions/${encodeURIComponent(emoji)}`;

function localReaction(channelId: number, id: number, emoji: string, add: boolean) {
  set((s) => {
    const bucket = s.messages[channelId];
    const message = bucket?.byId[id];
    if (!bucket || !message) return s;
    const reactions = [...message.reactions];
    const index = reactions.findIndex((r) => r.emoji === emoji);
    const current = index >= 0 ? reactions[index]! : null;
    if (add) {
      if (current?.me) return s;
      if (current) reactions[index] = { ...current, count: current.count + 1, me: true };
      else reactions.push({ emoji, count: 1, me: true });
    } else {
      if (!current?.me) return s;
      if (current.count <= 1) reactions.splice(index, 1);
      else reactions[index] = { ...current, count: current.count - 1, me: false };
    }
    return { ...s, messages: { ...s.messages, [channelId]: { ...bucket, byId: { ...bucket.byId, [id]: { ...message, reactions } } } } };
  });
}

export async function addReaction(channelId: number, id: number, emoji: string): Promise<void> {
  localReaction(channelId, id, emoji, true);
  try {
    await put(`${reactionPath(channelId, id, emoji)}/@me`);
  } catch (error) {
    localReaction(channelId, id, emoji, false);
    throw error;
  }
}

export async function removeReaction(channelId: number, id: number, emoji: string, userId?: number): Promise<void> {
  const mine = userId === undefined || userId === chatStore.get().me?.id;
  if (mine) localReaction(channelId, id, emoji, false);
  try {
    await del(`${reactionPath(channelId, id, emoji)}/${mine ? "@me" : userId}`);
  } catch (error) {
    if (mine) localReaction(channelId, id, emoji, true);
    throw error;
  }
}

export async function clearReactions(channelId: number, id: number, emoji?: string): Promise<void> {
  await del(emoji ? reactionPath(channelId, id, emoji) : `channels/${channelId}/messages/${id}/reactions`);
}

export async function fetchReactionUsers(channelId: number, id: number, emoji: string): Promise<ChatUser[]> {
  const users = await get<ChatUser[]>(reactionPath(channelId, id, emoji));
  set((s) => ({ ...s, users: withUsers(s.users, users) }));
  return users;
}

export async function setPinned(channelId: number, id: number, pinned: boolean): Promise<void> {
  await (pinned ? put : del)(`channels/${channelId}/pins/${id}`);
}

export async function fetchPins(channelId: number): Promise<WithAuthor[]> {
  const list = await get<WithAuthor[]>(`channels/${channelId}/pins`);
  set((s) => ({ ...s, users: withUsers(s.users, list.map((m) => m.author)) }));
  return list;
}

const lastTyping = new Map<number, number>();
export function sendTyping(channelId: number): void {
  const time = Date.now();
  if (time - (lastTyping.get(channelId) ?? 0) < 8000) return;
  lastTyping.set(channelId, time);
  void post(`channels/${channelId}/typing`).catch(() => {});
}

/** Typing stops being announced once the message goes out. */
export const clearTyping = (channelId: number) => lastTyping.delete(channelId);

// "Mark unread" holds a channel unread until you act in it again; the
// at-bottom auto-ack would otherwise undo it at once.
const unreadHolds = new Set<number>();
const ackTimers = new Map<number, ReturnType<typeof setTimeout>>();

export function ackChannel(channelId: number): void {
  if (unreadHolds.has(channelId)) return;
  const s = chatStore.get();
  const channel = s.channels[channelId];
  if (!channel?.lastMessageId) return;
  const read = s.readStates[channelId];
  if (read && read.lastReadId >= channel.lastMessageId && read.mentionCount === 0) return;
  const messageId = channel.lastMessageId;
  // Shown read at once; the server confirms (and other devices follow).
  set((state) => ({ ...state, readStates: { ...state.readStates, [channelId]: { channelId, lastReadId: messageId, mentionCount: 0 } } }));
  clearTimeout(ackTimers.get(channelId));
  ackTimers.set(
    channelId,
    setTimeout(() => {
      ackTimers.delete(channelId);
      void post<ReadState>(`channels/${channelId}/ack`, { messageId }).catch(() => {});
    }, 400),
  );
}

/** Marks a channel unread from a message on (Discord's "Mark Unread"). */
export function markUnread(channelId: number, messageId: number): void {
  const bucket = chatStore.get().messages[channelId];
  const index = bucket?.ids.indexOf(messageId) ?? -1;
  const before = index > 0 ? bucket!.ids[index - 1]! : 0;
  unreadHolds.add(channelId);
  clearTimeout(ackTimers.get(channelId));
  void post<ReadState>(`channels/${channelId}/ack`, { messageId: before })
    .then((state) => set((s) => ({ ...s, readStates: { ...s.readStates, [channelId]: state } })))
    .catch(() => {});
}

/** Leaving a channel: drop all but the newest history, so memory stays flat however much you browse. */
export function trimChannel(channelId: number): void {
  unreadHolds.delete(channelId);
  trimHistory(channelId, KEPT_MESSAGES);
}

/** Keeps a channel's newest `keep` messages; one you jumped back into the past in is dropped whole. */
export function trimHistory(channelId: number, keep: number): void {
  set((s) => {
    const bucket = s.messages[channelId];
    if (!bucket) return s;
    if (bucket.hasNewer) return { ...s, messages: omit(s.messages, channelId) };
    const trimmed = trimBucket(bucket, keep);
    return trimmed === bucket ? s : { ...s, messages: { ...s.messages, [channelId]: trimmed } };
  });
}

export async function searchMessages(q: {
  query: string;
  guildId?: number;
  channelId?: number;
  authorId?: number;
  has?: "file" | "image" | "link";
  offset?: number;
}): Promise<{ total: number; messages: WithAuthor[] }> {
  const params = new URLSearchParams({ q: q.query });
  if (q.guildId) params.set("guildId", String(q.guildId));
  if (q.channelId) params.set("channelId", String(q.channelId));
  if (q.authorId) params.set("authorId", String(q.authorId));
  if (q.has) params.set("has", q.has);
  if (q.offset) params.set("offset", String(q.offset));
  const result = await get<{ total: number; messages: WithAuthor[] }>(`search?${params}`);
  set((s) => ({ ...s, users: withUsers(s.users, result.messages.map((m) => m.author)) }));
  return result;
}

// ---- threads ----

export async function createThread(channelId: number, name: string, messageId?: number): Promise<Channel> {
  const thread = await post<Channel>(`channels/${channelId}/threads`, messageId ? { name, messageId } : { name });
  putChannel(thread);
  return thread;
}

export async function fetchArchivedThreads(channelId: number): Promise<Channel[]> {
  return get<Channel[]>(`channels/${channelId}/threads/archived`);
}

// ---- guilds ----

function takeGuild(payload: GuildPayload): number {
  set((s) => addGuild(s, payload));
  return payload.guild.id;
}

export async function createGuild(name: string, icon?: Blob): Promise<number> {
  const id = takeGuild(await post<GuildPayload>("guilds", { name }));
  if (icon) await setGuildIcon(id, icon).catch(() => {});
  return id;
}

export async function updateGuild(guildId: number, changes: { name?: string; description?: string; systemChannelId?: number | null; ownerId?: number }): Promise<void> {
  putGuild(await patch<Guild>(`guilds/${guildId}`, changes));
}

export async function setGuildIcon(guildId: number, image: Blob | null): Promise<void> {
  putGuild(await (image ? put<Guild>(`guilds/${guildId}/icon`, image) : del<Guild>(`guilds/${guildId}/icon`)));
}

export async function deleteGuild(guildId: number): Promise<void> {
  await del(`guilds/${guildId}`);
}

export async function leaveGuild(guildId: number): Promise<void> {
  await del(`guilds/${guildId}/members/@me`);
}

export function moveGuild(guildId: number, toIndex: number): void {
  set((s) => {
    const order = s.guildOrder.filter((id) => id !== guildId);
    order.splice(Math.max(0, Math.min(order.length, toIndex)), 0, guildId);
    saveOrder(order);
    return { ...s, guildOrder: order };
  });
}

const membersLoading = new Set<number>();
export async function loadMembers(guildId: number): Promise<void> {
  if (chatStore.get().membersLoaded[guildId] || membersLoading.has(guildId)) return;
  membersLoading.add(guildId);
  try {
    // Built aside and swapped in whole, so members who left since the last load don't linger.
    const fresh: Record<number, Member> = {};
    let after = 0;
    for (;;) {
      const page = await get<(Member & { user: ChatUser })[]>(`guilds/${guildId}/members?after=${after}&limit=${LIMITS.memberPage}`);
      for (const { user: _user, ...member } of page) fresh[member.userId] = member;
      set((s) => ({ ...s, users: withUsers(s.users, page.map((m) => m.user)) }));
      if (page.length < LIMITS.memberPage) break;
      after = page.at(-1)!.userId;
    }
    set((s) => (s.guilds[guildId] ? { ...s, members: { ...s.members, [guildId]: fresh }, membersLoaded: { ...s.membersLoaded, [guildId]: true } } : s));
  } finally {
    membersLoading.delete(guildId);
  }
}

export async function updateMember(
  guildId: number,
  userId: number,
  changes: { nick?: string; roles?: number[]; timeoutUntil?: number; mute?: boolean; deaf?: boolean; channelId?: number | null },
  reason?: string,
): Promise<void> {
  putMember(await patch<Member>(`guilds/${guildId}/members/${userId}`, changes, reason));
}

export async function setMyNick(guildId: number, nick: string): Promise<void> {
  putMember(await patch<Member>(`guilds/${guildId}/members/@me`, { nick }));
}

export async function kickMember(guildId: number, userId: number, reason?: string): Promise<void> {
  await del(`guilds/${guildId}/members/${userId}`, reason);
}

/** `network`: also ban the devices and networks (IPs, for a week) they used, so new accounts can't rejoin. */
export async function banMember(guildId: number, userId: number, reason: string, deleteMessageSeconds: number, network: { devices?: boolean; ips?: boolean } = {}): Promise<void> {
  await put(`guilds/${guildId}/bans/${userId}`, { reason, deleteMessageSeconds, banDevices: network.devices === true, banIps: network.ips === true });
}

export async function unbanMember(guildId: number, userId: number, reason?: string): Promise<void> {
  await del(`guilds/${guildId}/bans/${userId}`, reason);
}

// ---- moderation ----

export type AuditPage = { entries: AuditEntry[]; users: ChatUser[] };

export async function fetchAuditLog(guildId: number, filter: { userId?: number; action?: string; before?: number } = {}): Promise<AuditPage> {
  const query = new URLSearchParams({ limit: "50" });
  if (filter.userId) query.set("userId", String(filter.userId));
  if (filter.action) query.set("action", filter.action);
  if (filter.before) query.set("before", String(filter.before));
  const page = await get<AuditPage>(`guilds/${guildId}/audit-log?${query}`);
  set((s) => ({ ...s, users: withUsers(s.users, page.users) }));
  return page;
}

export const fetchAutoMod = (guildId: number) => get<AutoModConfig>(`guilds/${guildId}/automod`);
export const saveAutoMod = (guildId: number, config: AutoModConfig) => put<AutoModConfig>(`guilds/${guildId}/automod`, config);

export async function fetchWarnings(guildId: number, userId: number | "@me"): Promise<Warning[]> {
  const result = await get<{ warnings: Warning[]; users: ChatUser[] }>(`guilds/${guildId}/members/${userId}/warnings`);
  set((s) => ({ ...s, users: withUsers(s.users, result.users) }));
  return result.warnings;
}

export async function warnMember(guildId: number, userId: number, reason: string): Promise<{ count: number; timedOut: boolean }> {
  return post(`guilds/${guildId}/members/${userId}/warnings`, { reason });
}

export const removeWarning = (guildId: number, warningId: number) => del(`guilds/${guildId}/warnings/${warningId}`);

export async function fetchReports(guildId: number, closed = false): Promise<Report[]> {
  const result = await get<{ reports: Report[]; users: ChatUser[] }>(`guilds/${guildId}/reports${closed ? "?status=closed" : ""}`);
  set((s) => ({ ...s, users: withUsers(s.users, result.users) }));
  return result.reports;
}

export async function fetchReportCount(guildId: number): Promise<void> {
  const { open } = await get<{ open: number }>(`guilds/${guildId}/reports/count`);
  set((s) => ({ ...s, openReports: { ...s.openReports, [guildId]: open } }));
}

export const resolveReport = (guildId: number, reportId: number, status: Report["status"], resolution = "") =>
  patch<Report>(`guilds/${guildId}/reports/${reportId}`, { status, resolution });

/** Server messages go to its moderators (and breeze staff with toStaff); DMs always go to breeze staff. */
export const reportMessage = (channelId: number, messageId: number, reason: string, toStaff = false) => post(`channels/${channelId}/messages/${messageId}/report`, { reason, toStaff });

export async function purgeMessages(channelId: number, count: number, userId?: number, reason?: string): Promise<number> {
  const { deleted } = await post<{ deleted: number }>(`channels/${channelId}/messages/bulk-delete`, { count, ...(userId && { userId }) }, reason);
  return deleted;
}

export const createReminder = (channelId: number, text: string, inSeconds: number) => post<{ id: number; dueAt: number }>("reminders", { channelId, text, inSeconds });

export async function fetchBans(guildId: number): Promise<Ban[]> {
  return get<Ban[]>(`guilds/${guildId}/bans`);
}

type RoleChanges = Partial<Pick<Role, "name" | "color" | "hoist" | "mentionable" | "permissions">>;

export async function createRole(guildId: number, changes: RoleChanges = {}): Promise<Role> {
  const role = await post<Role>(`guilds/${guildId}/roles`, changes);
  set((s) => ({ ...s, roles: { ...s.roles, [role.id]: role } }));
  return role;
}

export async function updateRole(guildId: number, roleId: number, changes: RoleChanges): Promise<void> {
  const role = await patch<Role>(`guilds/${guildId}/roles/${roleId}`, changes);
  set((s) => ({ ...s, roles: { ...s.roles, [role.id]: role } }));
}

export async function reorderRoles(guildId: number, order: number[]): Promise<void> {
  const roles = await patch<Role[]>(`guilds/${guildId}/roles`, { order });
  set((s) => {
    const next = { ...s.roles };
    for (const role of roles) next[role.id] = role;
    return { ...s, roles: next };
  });
}

export async function deleteRole(guildId: number, roleId: number): Promise<void> {
  await del(`guilds/${guildId}/roles/${roleId}`);
  set((s) => ({ ...s, roles: omit(s.roles, roleId) }));
}

export async function createChannel(
  guildId: number,
  init: { name: string; type: ChannelType; parentId?: number | null; topic?: string; private?: boolean },
): Promise<Channel> {
  const s = chatStore.get();
  const everyone = Object.values(s.roles).find((r) => r.guildId === guildId && r.everyone);
  const overwrites: Overwrite[] = [];
  if (init.private && everyone && s.me) {
    overwrites.push({ id: everyone.id, type: "role", allow: 0, deny: 1 << 8 });
    overwrites.push({ id: s.me.id, type: "member", allow: 1 << 8, deny: 0 });
  }
  const channel = await post<Channel>(`guilds/${guildId}/channels`, {
    name: init.name,
    type: init.type,
    ...(init.parentId ? { parentId: init.parentId } : {}),
    ...(init.topic ? { topic: init.topic } : {}),
    ...(overwrites.length ? { overwrites } : {}),
  });
  putChannel(channel);
  return channel;
}

export async function updateChannel(channelId: number, changes: Partial<Pick<Channel, "name" | "topic" | "parentId" | "position" | "rateLimit" | "archived">>): Promise<void> {
  putChannel(await patch<Channel>(`channels/${channelId}`, changes));
}

/** Applies the new order right away and puts the old one back if the server refuses it. */
export async function reorderChannels(guildId: number, order: ChannelOrderEntry[]): Promise<void> {
  const before = chatStore.get().channels;
  set((s) => {
    const channels = { ...s.channels };
    for (const { id, position, parentId } of order) if (channels[id]) channels[id] = { ...channels[id], position, parentId };
    return { ...s, channels };
  });
  let list: Channel[];
  try {
    list = await patch<Channel[]>(`guilds/${guildId}/channels`, { order });
  } catch (error) {
    set((s) => {
      const channels = { ...s.channels };
      for (const { id } of order) if (channels[id] && before[id]) channels[id] = { ...channels[id], position: before[id].position, parentId: before[id].parentId };
      return { ...s, channels };
    });
    throw error;
  }
  for (const channel of list) putChannel(channel);
}

/** Deletes a guild channel or thread; closes a DM; leaves a group DM. */
export async function deleteChannel(channelId: number): Promise<void> {
  await del(`channels/${channelId}`);
  set((s) => {
    if (!s.channels[channelId]) return s;
    return { ...s, channels: omit(s.channels, channelId), messages: omit(s.messages, channelId) };
  });
}

export async function setOverwrite(channelId: number, overwrite: Overwrite): Promise<void> {
  putChannel(await put<Channel>(`channels/${channelId}/permissions/${overwrite.id}`, { type: overwrite.type, allow: overwrite.allow, deny: overwrite.deny }));
}

export async function deleteOverwrite(channelId: number, targetId: number, type: "role" | "member"): Promise<void> {
  putChannel(await del<Channel>(`channels/${channelId}/permissions/${targetId}?type=${type}`));
}

export async function createInvite(channelId: number, opts: { maxUses?: number; maxAge?: number } = {}): Promise<Invite> {
  return post<Invite>(`channels/${channelId}/invites`, opts);
}

export async function fetchInvite(code: string): Promise<InvitePreview> {
  return get<InvitePreview>(`invites/${encodeURIComponent(code)}`);
}

export async function acceptInvite(code: string): Promise<number> {
  return takeGuild(await post<GuildPayload>(`invites/${encodeURIComponent(code)}`));
}

export async function fetchGuildInvites(guildId: number): Promise<Invite[]> {
  return get<Invite[]>(`guilds/${guildId}/invites`);
}

export async function deleteInvite(code: string): Promise<void> {
  await del(`invites/${encodeURIComponent(code)}`);
}

export async function createEmoji(guildId: number, name: string, image: Blob): Promise<void> {
  await post(`guilds/${guildId}/emojis?name=${encodeURIComponent(name)}`, image);
}

export async function renameEmoji(guildId: number, emojiId: number, name: string): Promise<void> {
  await patch(`guilds/${guildId}/emojis/${emojiId}`, { name });
}

export async function deleteEmoji(guildId: number, emojiId: number): Promise<void> {
  await del(`guilds/${guildId}/emojis/${emojiId}`);
}

// ---- people ----

export async function openDm(userId: number): Promise<number> {
  const channel = await post<Channel>("dms", { recipients: [userId] });
  putChannel(channel);
  return channel.id;
}

export async function createGroupDm(userIds: number[]): Promise<number> {
  const channel = await post<Channel>("dms", { recipients: userIds });
  putChannel(channel);
  return channel.id;
}

export async function addRecipient(channelId: number, userId: number): Promise<void> {
  await put(`channels/${channelId}/recipients/${userId}`);
}

export async function removeRecipient(channelId: number, userId: number): Promise<void> {
  await del(`channels/${channelId}/recipients/${userId}`);
}

export async function renameGroupDm(channelId: number, name: string): Promise<void> {
  putChannel(await patch<Channel>(`channels/${channelId}`, { name }));
}

export async function setGroupDmIcon(channelId: number, image: Blob | null): Promise<void> {
  putChannel(await (image ? put<Channel>(`channels/${channelId}/icon`, image) : del<Channel>(`channels/${channelId}/icon`)));
}

function putRelationship(relationship: Relationship | null) {
  if (!relationship) return;
  set((s) => ({ ...s, relationships: { ...s.relationships, [relationship.userId]: relationship }, users: withUsers(s.users, [relationship.user]) }));
}

export async function sendFriendRequest(username: string): Promise<void> {
  putRelationship(await post<Relationship>("relationships", { username }));
}

export async function acceptFriend(userId: number): Promise<void> {
  putRelationship(await put<Relationship>(`relationships/${userId}`, { type: 1 }));
}

export async function removeRelationship(userId: number): Promise<void> {
  await del(`relationships/${userId}`);
  set((s) => ({ ...s, relationships: omit(s.relationships, userId) }));
}

export async function blockUser(userId: number): Promise<void> {
  putRelationship(await put<Relationship>(`relationships/${userId}`, { type: 2 }));
}

const userRequests = new Map<number, Promise<ChatUser>>();
export function fetchUser(userId: number): Promise<ChatUser> {
  const known = chatStore.get().users[userId];
  if (known) return Promise.resolve(known);
  let request = userRequests.get(userId);
  if (!request) {
    request = get<ChatUser>(`users/${userId}`).then((user) => {
      set((s) => ({ ...s, users: withUsers(s.users, [user]) }));
      return user;
    });
    request.finally(() => userRequests.delete(userId)).catch(() => {});
    userRequests.set(userId, request);
  }
  return request;
}

export async function fetchProfile(
  userId: number,
  guildId?: number | null,
): Promise<{ user: ChatUser; mutualGuildIds: number[]; mutualFriendIds: number[]; member?: Member }> {
  const profile = await get<{ user: ChatUser; mutualGuildIds: number[]; mutualFriendIds: number[]; member?: Member }>(
    `users/${userId}/profile${guildId ? `?guildId=${guildId}` : ""}`,
  );
  set((s) => ({ ...s, users: withUsers(s.users, [profile.user]) }));
  return profile;
}

export function setStatus(status: StatusChoice, customStatus?: string): void {
  set((s) => ({ ...s, myStatus: status, myCustomStatus: customStatus ?? s.myCustomStatus }));
  const frame = { op: "presence" as const, status, ...(customStatus !== undefined ? { customStatus } : {}) };
  if (!send(frame)) void put("status", { status, customStatus: customStatus ?? chatStore.get().myCustomStatus }).catch(() => {});
}

export async function setMute(kind: "guild" | "channel", id: number, muted: boolean): Promise<void> {
  const mutes = await (muted ? put<Mute[]>(`mutes/${kind}/${id}`) : del<Mute[]>(`mutes/${kind}/${id}`));
  set((s) => ({ ...s, mutes }));
}

/** Marks every channel of a guild read. */
export function markGuildRead(guildId: number): void {
  for (const channel of Object.values(chatStore.get().channels)) if (channel.guildId === guildId) ackChannel(channel.id);
}

// ---- voice transport ----

export function sendVoiceState(state: { channelId: number | null; selfMute: boolean; selfDeaf: boolean; selfVideo: boolean; selfStream: boolean }): void {
  send({ op: "voice_state", ...state });
}

export async function fetchVoiceToken(channelId: number): Promise<VoiceToken> {
  return post<VoiceToken>("voice/token", { channelId });
}
