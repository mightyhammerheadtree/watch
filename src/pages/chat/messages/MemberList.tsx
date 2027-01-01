// The member list beside a guild channel: hoisted roles as their own groups,
// then everyone else online, then offline. Only members who can see the
// channel are listed, as in Discord.
import { memo, useEffect, useMemo } from "react";
import { channelPermissions, has, memberColor, Permission, type Channel, type Member } from "../../../lib/chat-protocol";
import { Icon } from "../../../ui/Icon";
import { Avatar, nameOf, roleColor } from "../common";
import { chatStore, loadMembers, openMenu, openProfile, presenceOf, rolesOf, useChat } from "../state";
import { userMenuEntries } from "./userMenu";

type Group = { key: string; label: string; members: Member[] };

export function MemberList({ channel }: { channel: Channel }) {
  const guildId = channel.guildId!;
  const members = useChat((s) => s.members[guildId]);
  const loaded = useChat((s) => s.membersLoaded[guildId]);
  const guild = useChat((s) => s.guilds[guildId]);
  const roleRecord = useChat((s) => s.roles);
  const presences = useChat((s) => s.presences);
  const users = useChat((s) => s.users);
  const parent = useChat((s) => (channel.type === 11 && channel.parentId ? s.channels[channel.parentId] : null));
  const myStatus = useChat((s) => s.myStatus);

  // Again after a reconnect, which forgets that the list was loaded.
  useEffect(() => {
    if (!loaded) void loadMembers(guildId).catch(() => {});
  }, [guildId, loaded]);

  const groups = useMemo((): Group[] => {
    if (!guild || !members) return [];
    const state = chatStore.get();
    const roles = rolesOf(state, guildId);
    const hoisted = roles.filter((r) => r.hoist && !r.everyone);
    const byGroup = new Map<string, Member[]>();
    const offline: Member[] = [];
    for (const member of Object.values(members)) {
      if (!has(channelPermissions(guild, roles, member, channel, parent), Permission.VIEW_CHANNEL)) continue;
      if (presenceOf(state, member.userId) === "offline") {
        offline.push(member);
        continue;
      }
      const top = hoisted.find((r) => member.roles.includes(r.id));
      const key = top ? `r${top.id}` : "online";
      const list = byGroup.get(key) ?? [];
      list.push(member);
      byGroup.set(key, list);
    }
    const byName = (a: Member, b: Member) => nameOf(users[a.userId], a).localeCompare(nameOf(users[b.userId], b));
    const out: Group[] = [];
    for (const role of hoisted) {
      const list = byGroup.get(`r${role.id}`);
      if (list?.length) out.push({ key: `r${role.id}`, label: role.name, members: list.sort(byName) });
    }
    const online = byGroup.get("online");
    if (online?.length) out.push({ key: "online", label: "Online", members: online.sort(byName) });
    if (offline.length) out.push({ key: "offline", label: "Offline", members: offline.sort(byName).slice(0, 500) });
    return out;
    // Roles, presence and your own status are read from the store; these deps change with them.
  }, [guild, members, roleRecord, presences, myStatus, users, channel, parent, guildId]);

  return (
    <aside className="member-list" aria-label="Members">
      {!loaded && !groups.length && <p className="member-list-note">loading members…</p>}
      {groups.map((group) => (
        <section key={group.key} className="member-group">
          <h3 className="member-group-label">
            {group.label} — {group.members.length}
          </h3>
          {group.members.map((member) => (
            <MemberRow key={member.userId} member={member} guildId={guildId} offline={group.key === "offline"} />
          ))}
        </section>
      ))}
    </aside>
  );
}

const MemberRow = memo(function MemberRow({ member, guildId, offline }: { member: Member; guildId: number; offline: boolean }) {
  const user = useChat((s) => s.users[member.userId]);
  const status = useChat((s) => presenceOf(s, member.userId));
  const custom = useChat((s) => s.presences[member.userId]?.customStatus ?? (s.me?.id === member.userId ? s.myCustomStatus : ""));
  const owner = useChat((s) => s.guilds[guildId]?.ownerId === member.userId);
  const color = useChat((s) => roleColor(memberColor(rolesOf(s, guildId), member)));
  const inVoice = useChat((s) => s.voiceStates[member.userId]?.guildId === guildId);
  return (
    <button
      type="button"
      className={`member-row${offline ? " is-offline" : ""}`}
      onClick={(event) => openProfile(member.userId, guildId, event.currentTarget.getBoundingClientRect())}
      onContextMenu={(event) => openMenu(event, userMenuEntries(member.userId, guildId))}
    >
      <Avatar user={user} size={32} status={status} />
      <span className="member-text">
        <span className="member-name" style={color ? { color } : undefined}>
          {nameOf(user, member)}
          {owner && <Icon name="crown" size={14} className="member-crown" />}
        </span>
        {custom && !offline && <span className="member-custom">{custom}</span>}
      </span>
      {inVoice && <Icon name="volume-high" size={14} className="member-voice" />}
    </button>
  );
});
