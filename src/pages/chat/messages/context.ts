// Shared bits of the message area: what markdown needs to resolve tokens,
// and the composer's small cross-component state (reply target, editing,
// text inserted from elsewhere such as "Mention" in a user menu).
import { useMemo } from "react";
import { navigate } from "../../../app/router";
import { createStore } from "../../../stores/createStore";
import { apiUrl, nameOf, roleColor } from "../common";
import { chatPath, chatStore, memberOf, openProfile, useChat } from "../state";
import type { MarkdownContext } from "./markdown";

export function useMarkdownContext(guildId: number | null): MarkdownContext {
  const users = useChat((s) => s.users);
  const roles = useChat((s) => s.roles);
  const channels = useChat((s) => s.channels);
  const members = useChat((s) => (guildId === null ? undefined : s.members[guildId]));
  const meId = useChat((s) => s.me?.id);
  return useMemo<MarkdownContext>(
    () => ({
      userName: (id) => nameOf(users[id], members?.[id]),
      roleName: (id) => {
        const role = roles[id];
        return role ? { name: role.name, color: roleColor(role.color) } : null;
      },
      channelName: (id) => channels[id]?.name || null,
      emojiUrl: (id) => apiUrl(`/api/chat/emojis/${id}`),
      onUser: (id, event) => openProfile(id, guildId, event.currentTarget.getBoundingClientRect()),
      onChannel: (id) => {
        const channel = chatStore.get().channels[id];
        if (channel) navigate(chatPath(channel.guildId ?? "dm", id));
      },
      meId,
      myRoles: guildId !== null && meId ? (members?.[meId]?.roles ?? []) : [],
    }),
    [users, roles, channels, members, meId, guildId],
  );
}

/** Whether a message pings you: direct, a role you have, @everyone/@here, or a reply to you. */
export function mentionsMe(message: { mentions: number[]; mentionRoles: number[]; mentionEveryone: boolean }, guildId: number | null): boolean {
  const s = chatStore.get();
  const meId = s.me?.id;
  if (!meId) return false;
  if (message.mentionEveryone || message.mentions.includes(meId)) return true;
  const mine = guildId !== null ? (memberOf(s, guildId, meId)?.roles ?? []) : [];
  return message.mentionRoles.some((id) => mine.includes(id));
}

export type ComposerState = {
  reply: Record<number, { messageId: number; mention: boolean }>;
  editing: { channelId: number; messageId: number } | null;
  /** Text to splice into a channel's composer (consumed by it). */
  insert: { channelId: number; text: string; seq: number } | null;
};

export const composerStore = createStore<ComposerState>({ reply: {}, editing: null, insert: null });
export const useComposer = <U,>(select: (s: ComposerState) => U): U => composerStore.use(select);

export function setReply(channelId: number, messageId: number | null, mention = true): void {
  composerStore.set((s) => {
    const reply = { ...s.reply };
    if (messageId === null) delete reply[channelId];
    else reply[channelId] = { messageId, mention };
    return { ...s, reply };
  });
}

export const setEditing = (editing: ComposerState["editing"]) => composerStore.set((s) => ({ ...s, editing }));

let insertSeq = 0;
/** Puts text into a channel's composer at the caret (Mention, emoji from elsewhere). */
export function insertIntoComposer(channelId: number, text: string): void {
  composerStore.set((s) => ({ ...s, insert: { channelId, text, seq: ++insertSeq } }));
}

/** The channel being looked at, for "Mention" from menus outside the composer. */
export const currentChannel = { id: 0 };
