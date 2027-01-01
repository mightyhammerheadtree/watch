// Context menus for servers and channels (the user menu lives with messages).
import { navigate, formatRoute } from "../../../app/router";
import { ChannelType, Permission, has, isTextBased, type Channel } from "../../../lib/chat-protocol";
import {
  ackChannel,
  attempt,
  chatPath,
  chatStore,
  channelPerms,
  deleteChannel,
  guildPerms,
  isMuted,
  leaveGuild,
  markGuildRead,
  openDialog,
  setMute,
  type MenuEntry,
} from "../state";
import { confirmAction } from "./confirm";

export function guildMenuEntries(guildId: number): MenuEntry[] {
  const s = chatStore.get();
  const guild = s.guilds[guildId];
  if (!guild) return [];
  const perms = guildPerms(s, guildId);
  const muted = isMuted(s, "guild", guildId);
  const owner = guild.ownerId === s.me?.id;
  const firstInviteChannel = Object.values(s.channels).find(
    (c) => c.guildId === guildId && (c.type === ChannelType.TEXT || c.type === ChannelType.ANNOUNCEMENT) && has(channelPerms(s, c.id), Permission.CREATE_INVITE),
  );
  const entries: MenuEntry[] = [{ label: "Mark As Read", icon: "check", onSelect: () => markGuildRead(guildId) }, { separator: true }];
  if (firstInviteChannel) entries.push({ label: "Invite People", icon: "user-plus", onSelect: () => openDialog({ kind: "invite", channelId: firstInviteChannel.id }) });
  entries.push({ label: muted ? "Unmute Server" : "Mute Server", icon: muted ? "bell" : "bell-off", onSelect: () => attempt(() => setMute("guild", guildId, !muted)) });
  const manage =
    has(perms, Permission.MANAGE_GUILD) ||
    has(perms, Permission.MANAGE_ROLES) ||
    has(perms, Permission.MANAGE_EMOJIS) ||
    has(perms, Permission.BAN_MEMBERS) ||
    has(perms, Permission.KICK_MEMBERS);
  if (manage) entries.push({ label: "Server Settings", icon: "settings", onSelect: () => openDialog({ kind: "guildSettings", guildId }) });
  if (has(perms, Permission.MANAGE_CHANNELS)) {
    entries.push({ label: "Create Channel", icon: "plus", onSelect: () => openDialog({ kind: "createChannel", guildId, parentId: null, type: ChannelType.TEXT }) });
    entries.push({ label: "Create Category", icon: "plus", onSelect: () => openDialog({ kind: "createChannel", guildId, parentId: null, type: ChannelType.CATEGORY }) });
  }
  if (!owner) {
    entries.push({ separator: true });
    entries.push({
      label: "Leave Server",
      icon: "log-out",
      danger: true,
      onSelect: () =>
        void confirmAction({ title: `Leave '${guild.name}'`, body: `Are you sure you want to leave ${guild.name}? You won't be able to rejoin unless you are re-invited.`, confirmLabel: "Leave Server" }).then(
          (ok) =>
            ok &&
            attempt(async () => {
              await leaveGuild(guildId);
              navigate({ name: "chat" });
            }),
        ),
    });
  }
  return entries;
}

export function channelMenuEntries(channel: Channel): MenuEntry[] {
  const s = chatStore.get();
  const perms = channelPerms(s, channel.id);
  const muted = isMuted(s, "channel", channel.id);
  const entries: MenuEntry[] = [];
  if (isTextBased(channel)) {
    entries.push({ label: "Mark As Read", icon: "check", onSelect: () => ackChannel(channel.id) });
    entries.push({ label: muted ? "Unmute Channel" : "Mute Channel", icon: muted ? "bell" : "bell-off", onSelect: () => attempt(() => setMute("channel", channel.id, !muted)) });
  }
  if (channel.guildId !== null && channel.type !== ChannelType.CATEGORY && channel.type !== ChannelType.THREAD && has(perms, Permission.CREATE_INVITE)) {
    entries.push({ label: "Invite People", icon: "user-plus", onSelect: () => openDialog({ kind: "invite", channelId: channel.id }) });
  }
  entries.push({
    label: "Copy Link",
    icon: "link",
    onSelect: () => void navigator.clipboard?.writeText(`${location.origin}${location.pathname}${formatRoute(chatPath(channel.guildId ?? "dm", channel.id))}`).catch(() => {}),
  });
  if (channel.guildId !== null && channel.type !== ChannelType.THREAD && has(perms, Permission.MANAGE_CHANNELS)) {
    entries.push({ separator: true });
    if (channel.type === ChannelType.CATEGORY) {
      entries.push({ label: "Create Channel", icon: "plus", onSelect: () => openDialog({ kind: "createChannel", guildId: channel.guildId!, parentId: channel.id, type: ChannelType.TEXT }) });
    }
    entries.push({ label: channel.type === ChannelType.CATEGORY ? "Edit Category" : "Edit Channel", icon: "settings", onSelect: () => openDialog({ kind: "channelSettings", channelId: channel.id }) });
    entries.push({
      label: channel.type === ChannelType.CATEGORY ? "Delete Category" : "Delete Channel",
      icon: "trash",
      danger: true,
      onSelect: () =>
        void confirmAction({
          title: channel.type === ChannelType.CATEGORY ? "Delete Category" : "Delete Channel",
          body: `Are you sure you want to delete ${channel.type === ChannelType.CATEGORY ? "" : "#"}${channel.name}? This cannot be undone.`,
          confirmLabel: "Delete",
        }).then((ok) => ok && attempt(() => deleteChannel(channel.id))),
    });
  }
  return entries;
}
