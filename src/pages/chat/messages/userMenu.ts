// The user context menu every part of the chat opens on a person: profile,
// DM, call, friendship and blocking, in a server the moderation a member
// may do to this one (nickname, roles, timeout, kick, ban, voice), and for
// breeze staff their chat-wide actions.
import { navigate } from "../../../app/router";
import { ChannelType, Permission, RelationshipType, StaffPermission, has, topRolePosition } from "../../../lib/chat-protocol";
import { nameOf } from "../common";
import { confirmAction, promptForm, promptText } from "../shell/confirm";
import {
  acceptFriend,
  attempt,
  banMember,
  blockUser,
  chatPath,
  chatStore,
  guildPerms,
  kickMember,
  lastPointer,
  memberOf,
  openDialog,
  openDm,
  openProfile,
  removeRelationship,
  rolesOf,
  sendFriendRequest,
  setMyNick,
  staffMuteUser,
  staffUnmuteUser,
  staffWarnUser,
  updateMember,
  warnMember,
  notify,
  type MenuEntry,
} from "../state";
import { startCall } from "../voice";
import { currentChannel, insertIntoComposer } from "./context";

const TIMEOUTS: [string, number][] = [
  ["60 seconds", 60_000],
  ["5 minutes", 5 * 60_000],
  ["10 minutes", 10 * 60_000],
  ["1 hour", 60 * 60_000],
  ["1 day", 24 * 60 * 60_000],
  ["1 week", 7 * 24 * 60 * 60_000],
];

export function userMenuEntries(userId: number, guildId: number | null): MenuEntry[] {
  const s = chatStore.get();
  const meId = s.me?.id ?? 0;
  const user = s.users[userId];
  const self = userId === meId;
  const entries: MenuEntry[] = [
    { label: "Profile", icon: "user", onSelect: () => openProfile(userId, guildId, { clientX: lastPointer.x, clientY: lastPointer.y }) },
  ];
  if (currentChannel.id) entries.push({ label: "Mention", icon: "at-sign", onSelect: () => insertIntoComposer(currentChannel.id, `<@${userId}> `) });
  const relationship = s.relationships[userId]?.type;
  if (!self) {
    entries.push({
      label: "Message",
      icon: "message-circle",
      disabled: relationship === RelationshipType.BLOCKED,
      onSelect: () => attempt(async () => navigate(chatPath("dm", await openDm(userId)))),
    });
    entries.push({
      label: "Call",
      icon: "volume-high",
      disabled: relationship === RelationshipType.BLOCKED,
      onSelect: () =>
        attempt(async () => {
          const channelId = await openDm(userId);
          navigate(chatPath("dm", channelId));
          await startCall(channelId);
        }),
    });
    entries.push({ separator: true });
    if (relationship === RelationshipType.FRIEND) {
      entries.push({
        label: "Remove Friend",
        icon: "x",
        danger: true,
        onSelect: () =>
          void confirmAction({ title: `Remove ${nameOf(user)}`, body: `Remove ${nameOf(user)} from your friends?`, confirmLabel: "Remove Friend" }).then(
            (ok) => ok && attempt(() => removeRelationship(userId)),
          ),
      });
    } else if (relationship === RelationshipType.INCOMING) {
      entries.push({ label: "Accept Friend Request", icon: "check", onSelect: () => attempt(() => acceptFriend(userId)) });
    } else if (relationship === RelationshipType.OUTGOING) {
      entries.push({ label: "Cancel Friend Request", icon: "x", onSelect: () => attempt(() => removeRelationship(userId)) });
    } else if (relationship !== RelationshipType.BLOCKED && user) {
      entries.push({ label: "Add Friend", icon: "user-plus", onSelect: () => attempt(() => sendFriendRequest(user.username), "friend request sent") });
    }
    entries.push(
      relationship === RelationshipType.BLOCKED
        ? { label: "Unblock", icon: "shield", onSelect: () => attempt(() => removeRelationship(userId)) }
        : {
            label: "Block",
            icon: "shield",
            danger: true,
            onSelect: () =>
              void confirmAction({
                title: `Block ${nameOf(user)}`,
                body: "They won't be able to message you or send you friend requests, and their messages will be hidden.",
                confirmLabel: "Block",
              }).then((ok) => ok && attempt(() => blockUser(userId))),
          },
    );
  }

  if (guildId !== null && s.guilds[guildId] && memberOf(s, guildId, userId)) {
    entries.push(...guildEntries(userId, guildId));
  }
  if (!self && s.staffPermissions) entries.push({ separator: true }, staffEntry(userId));
  if (user) {
    entries.push({ separator: true });
    entries.push({ label: "Copy Username", icon: "copy", onSelect: () => void navigator.clipboard?.writeText(user.username).catch(() => {}) });
  }
  return entries;
}

/** breeze staff's chat-wide actions on someone; the Staff Panel has the rest. */
function staffEntry(userId: number): MenuEntry {
  const s = chatStore.get();
  const user = s.users[userId];
  const submenu: MenuEntry[] = [{ label: "Open in Staff Panel", icon: "shield", onSelect: () => openDialog({ kind: "staff", userId }) }];
  if (s.staffPermissions & StaffPermission.WARN) {
    submenu.push({
      label: "Warn",
      icon: "triangle-alert",
      onSelect: () =>
        void promptText({ title: `Warn ${nameOf(user)} from breeze staff`, body: "They see this reason right away, and on their profile after.", label: "Reason", confirmLabel: "Warn", maxLength: 512 }).then(
          (reason) => reason && attempt(() => staffWarnUser(userId, reason), `${nameOf(user)} warned`),
        ),
    });
  }
  if (s.staffPermissions & StaffPermission.MUTE) {
    submenu.push(
      {
        label: "Mute in Chat",
        submenu: [...TIMEOUTS, ["Until lifted", 0] as [string, number]].map(([label, ms]) => ({
          label,
          onSelect: () =>
            void promptText({
              title: `Mute ${nameOf(user)} ${ms ? `for ${label}` : "until lifted"}`,
              body: "Anywhere in chat they can read, but not post, react, talk in calls or start conversations.",
              label: "Reason (they see it)",
              confirmLabel: "Mute",
              maxLength: 512,
            }).then((reason) => reason !== null && attempt(() => staffMuteUser(userId, { reason, seconds: ms / 1000 }), `${nameOf(user)} is muted`)),
        })),
      },
      { label: "Lift Mute", icon: "check", onSelect: () => attempt(() => staffUnmuteUser(userId), "mute lifted") },
    );
  }
  return { label: "breeze staff", submenu };
}

function guildEntries(userId: number, guildId: number): MenuEntry[] {
  const s = chatStore.get();
  const meId = s.me?.id ?? 0;
  const guild = s.guilds[guildId]!;
  const target = memberOf(s, guildId, userId)!;
  const me = memberOf(s, guildId, meId);
  const perms = guildPerms(s, guildId);
  const roles = rolesOf(s, guildId);
  const self = userId === meId;
  const myTop = me ? topRolePosition(guild, roles, me) : 0;
  const outranks = self || (guild.ownerId !== userId && (guild.ownerId === meId || myTop > topRolePosition(guild, roles, target)));
  const user = s.users[userId];
  const out: MenuEntry[] = [{ separator: true }];

  if ((self && (has(perms, Permission.CHANGE_NICKNAME) || has(perms, Permission.MANAGE_NICKNAMES))) || (!self && has(perms, Permission.MANAGE_NICKNAMES) && outranks)) {
    out.push({
      label: self ? "Change Nickname" : "Change Nickname",
      icon: "pencil",
      onSelect: () =>
        void promptText({ title: "Change Nickname", label: "Nickname", value: target.nick, maxLength: 32, body: `Shown instead of ${nameOf(user)} in this server.` }).then(
          (nick) => nick !== null && attempt(() => (self ? setMyNick(guildId, nick) : updateMember(guildId, userId, { nick }))),
        ),
    });
  }

  if (has(perms, Permission.MANAGE_ROLES) && outranks) {
    const assignable = roles.filter((r) => !r.everyone && (guild.ownerId === meId || r.position < myTop));
    if (assignable.length) {
      out.push({
        label: "Roles",
        submenu: assignable.map((role) => ({
          label: role.name,
          checked: target.roles.includes(role.id),
          onSelect: () => {
            const current = memberOf(chatStore.get(), guildId, userId)?.roles ?? [];
            const next = current.includes(role.id) ? current.filter((r) => r !== role.id) : [...current, role.id];
            attempt(() => updateMember(guildId, userId, { roles: next }));
          },
        })),
      });
    }
  }

  const voice = s.voiceStates[userId];
  if (voice && voice.guildId === guildId) {
    const voiceEntries: MenuEntry[] = [];
    if (has(perms, Permission.MUTE_MEMBERS) && outranks) {
      voiceEntries.push({ label: "Server Mute", checked: target.mute, onSelect: () => attempt(() => updateMember(guildId, userId, { mute: !target.mute })) });
    }
    if (has(perms, Permission.DEAFEN_MEMBERS) && outranks) {
      voiceEntries.push({ label: "Server Deafen", checked: target.deaf, onSelect: () => attempt(() => updateMember(guildId, userId, { deaf: !target.deaf })) });
    }
    if (has(perms, Permission.MOVE_MEMBERS) && outranks) {
      const voiceChannels = Object.values(s.channels).filter((c) => c.guildId === guildId && c.type === ChannelType.VOICE && c.id !== voice.channelId);
      if (voiceChannels.length) {
        voiceEntries.push({
          label: "Move To",
          submenu: voiceChannels.map((c) => ({ label: c.name, icon: "volume-high" as const, onSelect: () => attempt(() => updateMember(guildId, userId, { channelId: c.id })) })),
        });
      }
      voiceEntries.push({ label: "Disconnect", icon: "phone-off", danger: true, onSelect: () => attempt(() => updateMember(guildId, userId, { channelId: null })) });
    }
    if (voiceEntries.length) out.push({ separator: true }, ...voiceEntries);
  }

  if (!self && outranks) {
    const mod: MenuEntry[] = [];
    if (has(perms, Permission.MODERATE_MEMBERS)) {
      mod.push({
        label: "Warn",
        icon: "shield",
        onSelect: () =>
          void promptText({ title: `Warn ${nameOf(user)}`, body: "They'll see this reason. Warnings are kept on their profile.", label: "Reason", confirmLabel: "Warn", maxLength: 512 }).then(
            (reason) =>
              reason &&
              attempt(async () => {
                const { count, timedOut } = await warnMember(guildId, userId, reason);
                notify(`${nameOf(user)} warned (${count} warning${count === 1 ? "" : "s"})${timedOut ? " and timed out" : ""}`);
              }),
          ),
      });
      mod.push(
        target.timeoutUntil > Date.now()
          ? { label: "Remove Timeout", icon: "check", onSelect: () => attempt(() => updateMember(guildId, userId, { timeoutUntil: 0 }), "timeout removed") }
          : {
              label: "Timeout",
              submenu: TIMEOUTS.map(([label, ms]) => ({
                label,
                onSelect: () =>
                  void promptText({ title: `Time out ${nameOf(user)} for ${label}`, body: "They can read but not send, react, or join calls.", label: "Reason (optional)", confirmLabel: "Timeout", maxLength: 512 }).then(
                    (reason) => reason !== null && attempt(() => updateMember(guildId, userId, { timeoutUntil: Date.now() + ms }, reason), `${nameOf(user)} is timed out`),
                  ),
              })),
            },
      );
    }
    if (has(perms, Permission.KICK_MEMBERS)) {
      mod.push({
        label: `Kick ${nameOf(user)}`,
        danger: true,
        onSelect: () =>
          void promptText({ title: `Kick ${nameOf(user)}`, body: "They can rejoin with a new invite.", label: "Reason (optional)", confirmLabel: "Kick", maxLength: 512 }).then(
            (reason) => reason !== null && attempt(() => kickMember(guildId, userId, reason), "kicked"),
          ),
      });
    }
    if (has(perms, Permission.BAN_MEMBERS)) {
      mod.push({
        label: `Ban ${nameOf(user)}`,
        danger: true,
        onSelect: () =>
          void promptForm({
            title: `Ban ${nameOf(user)}`,
            body: "They won't be able to rejoin. Their messages from the last day are deleted too.",
            label: "Reason (optional)",
            confirmLabel: "Ban",
            maxLength: 512,
            danger: true,
            checks: [
              { key: "devices", label: "Also ban their devices", hint: "New accounts on the browsers they used can't join either. Clearing site data gets around it." },
              { key: "ips", label: "Also ban their networks for a week", hint: "Shuts out everyone on the same IP from this server — a whole school or household." },
            ],
          }).then(
            (answer) =>
              answer && attempt(() => banMember(guildId, userId, answer.text, 24 * 60 * 60, { devices: answer.checks.devices, ips: answer.checks.ips }), "banned"),
          ),
      });
    }
    if (mod.length) out.push({ separator: true }, ...mod);
  }
  return out.length > 1 ? out : [];
}
