// What you type and what is sent: the composer shows "@name", "#channel" and
// ":emoji:", and sending turns them into the tokens messages carry (<@id>,
// <#id>, <@&id>, <:name:id> or the unicode emoji). Editing goes the other way.
// Code spans and blocks are left exactly as typed.
import { ChannelType, Permission, has } from "../../../lib/chat-protocol";
import { channelPerms, chatStore, rolesOf, type ChatState } from "../state";
import { emojiByName } from "./emoji";
import { customText } from "./EmojiPicker";

const CODE = /(```[\s\S]*?```|`[^`\n]*`)/;

function outsideCode(text: string, transform: (part: string) => string): string {
  return text
    .split(CODE)
    .map((part, i) => (i % 2 === 1 ? part : transform(part)))
    .join("");
}

/** People you can mention here: guild members, or a private channel's recipients and your friends. */
function mentionable(s: ChatState, channelId: number): Map<string, number> {
  const channel = s.channels[channelId];
  const byName = new Map<string, number>();
  const add = (id: number) => {
    const user = s.users[id];
    if (user) byName.set(user.username.toLowerCase(), id);
  };
  if (channel?.guildId != null) for (const id of Object.keys(s.members[channel.guildId] ?? {})) add(Number(id));
  else if (channel) for (const id of channel.recipientIds) add(id);
  for (const r of Object.values(s.relationships)) if (r.type === 1) add(r.userId);
  return byName;
}

export function encodeMentions(text: string, channelId: number, s: ChatState = chatStore.get()): string {
  const channel = s.channels[channelId];
  const guildId = channel?.guildId ?? null;
  const people = mentionable(s, channelId);
  const perms = channelPerms(s, channelId);
  const roles = guildId !== null ? rolesOf(s, guildId).filter((r) => !r.everyone && (r.mentionable || has(perms, Permission.MENTION_EVERYONE))) : [];
  const channels = guildId !== null ? Object.values(s.channels).filter((c) => c.guildId === guildId && c.type !== ChannelType.CATEGORY && c.type !== ChannelType.VOICE) : [];
  const emojis = Object.values(s.emojis);
  const external = has(perms, Permission.USE_EXTERNAL_EMOJIS);
  return outsideCode(text, (part) => {
    let out = part;
    // Roles first and longest first: their names may contain spaces and other names.
    for (const role of [...roles].sort((a, b) => b.name.length - a.name.length)) {
      const escaped = role.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out.replace(new RegExp(`(^|[^\\w<])@${escaped}(?![\\w])`, "gi"), `$1<@&${role.id}>`);
    }
    out = out.replace(/(^|[^\w<&])@([a-zA-Z0-9_]{3,20})\b/g, (match, lead: string, name: string) => {
      if (name === "everyone" || name === "here") return match;
      const id = people.get(name.toLowerCase());
      return id ? `${lead}<@${id}>` : match;
    });
    for (const c of [...channels].sort((a, b) => b.name.length - a.name.length)) {
      const escaped = c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out.replace(new RegExp(`(^|[^\\w<])#${escaped}(?![\\w-])`, "g"), `$1<#${c.id}>`);
    }
    out = out.replace(/(^|[^<a\w]):([a-zA-Z0-9_+-]{2,40}):/g, (match, lead: string, name: string) => {
      const custom = emojis.find((e) => e.name === name && (e.guildId === guildId || external));
      if (custom) return `${lead}${customText(custom)}`;
      const unicode = emojiByName(name.toLowerCase());
      return unicode ? `${lead}${unicode.char}` : match;
    });
    return out;
  });
}

export function decodeMentions(text: string, channelId: number, s: ChatState = chatStore.get()): string {
  const guildId = s.channels[channelId]?.guildId ?? null;
  return outsideCode(text, (part) =>
    part
      .replace(/<@!?(\d+)>/g, (match, id: string) => {
        const user = s.users[Number(id)];
        return user ? `@${user.username}` : match;
      })
      .replace(/<@&(\d+)>/g, (match, id: string) => {
        const role = s.roles[Number(id)];
        return role ? `@${role.name}` : match;
      })
      .replace(/<#(\d+)>/g, (match, id: string) => {
        const channel = s.channels[Number(id)];
        return channel && channel.guildId === guildId ? `#${channel.name}` : match;
      })
      .replace(/<a?:(\w{2,32}):(\d+)>/g, (match, name: string, id: string) => (s.emojis[Number(id)] ? `:${name}:` : match)),
  );
}

