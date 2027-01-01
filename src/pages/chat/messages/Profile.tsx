// The profile card that opens on a name or avatar: banner, picture, names,
// custom status, bio, dates, roles (editable by managers), and the buttons
// your relationship with them allows. "View Full Profile" adds mutual
// servers and friends.
import { useEffect, useState } from "react";
import { navigate } from "../../../app/router";
import { Permission, RelationshipType, has, topRolePosition, type ChatUser, type Member, type Warning } from "../../../lib/chat-protocol";
import { Button } from "../../../ui/Button";
import { Dialog } from "../../../ui/Dialog";
import { Icon } from "../../../ui/Icon";
import { IconButton } from "../../../ui/IconButton";
import { apiUrl, Avatar, nameOf, roleColor, STATUS_LABEL } from "../common";
import {
  acceptFriend,
  attempt,
  chatPath,
  closeProfile,
  fetchProfile,
  fetchMyStaffWarnings,
  fetchWarnings,
  guildPerms,
  memberOf,
  openDm,
  openMenu,
  presenceOf,
  removeRelationship,
  removeWarning,
  rolesOf,
  sendFriendRequest,
  updateMember,
  useChat,
  useChatUi,
  chatStore,
} from "../state";
import { useMarkdownContext } from "./context";
import { Markdown } from "./markdown";
import { Popover } from "./Popover";
import { userMenuEntries } from "./userMenu";

export function ProfilePopoutHost() {
  const profile = useChatUi((s) => s.profile);
  const [full, setFull] = useState<{ userId: number; guildId: number | null } | null>(null);
  return (
    <>
      {profile && (
        <Popover key={`${profile.userId}:${profile.x}:${profile.y}`} anchor={{ x: profile.x, y: profile.y }} placement="right" onClose={closeProfile} className="profile-card surface-dark" label="Profile">
          <ProfileCard
            userId={profile.userId}
            guildId={profile.guildId}
            onFull={() => {
              setFull({ userId: profile.userId, guildId: profile.guildId });
              closeProfile();
            }}
          />
        </Popover>
      )}
      <FullProfile target={full} onClose={() => setFull(null)} />
    </>
  );
}

const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

function useUser(userId: number): ChatUser | undefined {
  const user = useChat((s) => s.users[userId]);
  useEffect(() => {
    // Profiles opened from mentions may be of users we haven't seen; fetch once.
    if (!user) void fetchProfile(userId).catch(() => {});
  }, [user, userId]);
  return user;
}

function ProfileCard({ userId, guildId, onFull }: { userId: number; guildId: number | null; onFull: () => void }) {
  const user = useUser(userId);
  const member = useChat((s) => (guildId === null ? undefined : s.members[guildId]?.[userId]));
  const status = useChat((s) => presenceOf(s, userId));
  const custom = useChat((s) => (s.me?.id === userId ? s.myCustomStatus : (s.presences[userId]?.customStatus ?? "")));
  const ctx = useMarkdownContext(guildId);
  if (!user) return <p className="profile-loading">loading…</p>;
  return (
    <div className="profile">
      <div className="profile-banner" style={user.banner ? { backgroundImage: `url("${apiUrl(user.banner)}")` } : undefined} />
      <div className="profile-head">
        <Avatar user={user} size={84} status={status} className="profile-avatar" />
        <ProfileActions userId={userId} />
      </div>
      <div className="profile-body">
        <h2 className="profile-name">{nameOf(user, member)}</h2>
        <p className="profile-username">
          {user.username}
          {status !== "offline" && <span className="profile-status"> · {STATUS_LABEL[status]}</span>}
        </p>
        {custom && <p className="profile-custom">{custom}</p>}
        {user.bio && (
          <section className="profile-section">
            <h3>About me</h3>
            <div className="profile-bio">
              <Markdown content={user.bio} ctx={ctx} />
            </div>
          </section>
        )}
        <section className="profile-section">
          <h3>Member since</h3>
          <p className="profile-dates">
            <span title="breeze">{date(user.createdAt)}</span>
            {member && <span title="this server"> · joined {date(member.joinedAt)}</span>}
          </p>
        </section>
        {guildId !== null && member && <RoleList guildId={guildId} member={member} />}
        {guildId !== null && member && <WarningsList guildId={guildId} userId={userId} />}
        <WarningsList guildId={null} userId={userId} />
        <button type="button" className="profile-full" onClick={onFull}>
          view full profile
        </button>
      </div>
    </div>
  );
}

function ProfileActions({ userId }: { userId: number }) {
  const meId = useChat((s) => s.me?.id ?? 0);
  const relationship = useChat((s) => s.relationships[userId]?.type);
  const username = useChat((s) => s.users[userId]?.username ?? "");
  if (userId === meId) return null;
  const message = () =>
    attempt(async () => {
      const channelId = await openDm(userId);
      closeProfile();
      navigate(chatPath("dm", channelId));
    });
  return (
    <div className="profile-actions">
      {relationship !== RelationshipType.BLOCKED && (
        <Button size="sm" variant="primary" icon="message-circle" onClick={message}>
          Message
        </Button>
      )}
      {relationship === undefined && (
        <Button size="sm" icon="user-plus" onClick={() => attempt(() => sendFriendRequest(username), "friend request sent")}>
          Add Friend
        </Button>
      )}
      {relationship === RelationshipType.INCOMING && (
        <Button size="sm" icon="check" onClick={() => attempt(() => acceptFriend(userId))}>
          Accept
        </Button>
      )}
      {relationship === RelationshipType.OUTGOING && (
        <Button size="sm" onClick={() => attempt(() => removeRelationship(userId))}>
          Pending
        </Button>
      )}
      <button type="button" className="profile-more" aria-label="More" onClick={(event) => openMenu(event, userMenuEntries(userId, null))}>
        <Icon name="more" size={18} />
      </button>
    </div>
  );
}

function RoleList({ guildId, member }: { guildId: number; member: Member }) {
  const roles = useChat((s) => rolesOf(s, guildId));
  const canManage = useChat((s) => {
    const guild = s.guilds[guildId];
    const me = s.me ? memberOf(s, guildId, s.me.id) : undefined;
    if (!guild || !me || !has(guildPerms(s, guildId), Permission.MANAGE_ROLES)) return 0;
    return guild.ownerId === me.userId ? Number.MAX_SAFE_INTEGER : topRolePosition(guild, rolesOf(s, guildId), me);
  });
  const mine = roles.filter((r) => member.roles.includes(r.id));
  const addable = canManage ? roles.filter((r) => !r.everyone && !member.roles.includes(r.id) && r.position < canManage) : [];
  const setRoles = (next: number[]) => attempt(() => updateMember(guildId, member.userId, { roles: next }));
  if (!mine.length && !addable.length) return null;
  return (
    <section className="profile-section">
      <h3>Roles</h3>
      <div className="profile-roles">
        {mine.map((role) => (
          <span key={role.id} className="profile-role">
            <span className="profile-role-dot" style={{ background: roleColor(role.color) ?? "var(--text-muted)" }} />
            {role.name}
            {canManage > role.position && (
              <button type="button" aria-label={`Remove ${role.name}`} onClick={() => setRoles(member.roles.filter((r) => r !== role.id))}>
                <Icon name="x" size={12} />
              </button>
            )}
          </span>
        ))}
        {addable.length > 0 && (
          <button
            type="button"
            className="profile-role is-add"
            aria-label="Add role"
            onClick={(event) =>
              openMenu(
                event,
                addable.map((role) => ({ label: role.name, onSelect: () => setRoles([...member.roles, role.id]) })),
              )
            }
          >
            <Icon name="plus" size={12} />
          </button>
        )}
      </div>
    </section>
  );
}

function FullProfile({ target, onClose }: { target: { userId: number; guildId: number | null } | null; onClose: () => void }) {
  const [tab, setTab] = useState<"about" | "servers" | "friends">("about");
  const [mutual, setMutual] = useState<{ guilds: number[]; friends: number[] }>({ guilds: [], friends: [] });
  const user = useChat((s) => (target ? s.users[target.userId] : undefined));
  const guilds = useChat((s) => s.guilds);
  const users = useChat((s) => s.users);
  const ctx = useMarkdownContext(target?.guildId ?? null);
  useEffect(() => {
    if (!target) return;
    setTab("about");
    void fetchProfile(target.userId, target.guildId)
      .then((p) => setMutual({ guilds: p.mutualGuildIds, friends: p.mutualFriendIds }))
      .catch(() => setMutual({ guilds: [], friends: [] }));
  }, [target]);
  return (
    <Dialog open={target !== null} onClose={onClose} title={user ? nameOf(user) : "Profile"} width={600}>
      {user && target && (
        <div className="full-profile">
          <div className="profile-banner is-large" style={user.banner ? { backgroundImage: `url("${apiUrl(user.banner)}")` } : undefined} />
          <div className="profile-head">
            <Avatar user={user} size={96} status={presenceOf(chatStore.get(), user.id)} className="profile-avatar" />
            <ProfileActions userId={user.id} />
          </div>
          <h2 className="profile-name">{nameOf(user)}</h2>
          <p className="profile-username">{user.username}</p>
          <div className="full-profile-tabs" role="tablist">
            {(["about", "servers", "friends"] as const).map((id) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "is-active" : undefined} onClick={() => setTab(id)}>
                {id === "about" ? "About Me" : id === "servers" ? `Mutual Servers (${mutual.guilds.length})` : `Mutual Friends (${mutual.friends.length})`}
              </button>
            ))}
          </div>
          <div className="full-profile-panel">
            {tab === "about" &&
              (user.bio ? (
                <div className="profile-bio">
                  <Markdown content={user.bio} ctx={ctx} />
                </div>
              ) : (
                <p className="profile-empty">no bio yet</p>
              ))}
            {tab === "servers" &&
              (mutual.guilds.length ? (
                mutual.guilds.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="full-profile-row"
                    onClick={() => {
                      onClose();
                      navigate(chatPath(id));
                    }}
                  >
                    {guilds[id]?.name ?? "a server"}
                  </button>
                ))
              ) : (
                <p className="profile-empty">no servers in common</p>
              ))}
            {tab === "friends" &&
              (mutual.friends.length ? (
                mutual.friends.map((id) => (
                  <div key={id} className="full-profile-row">
                    <Avatar user={users[id]} size={24} /> {nameOf(users[id])}
                  </div>
                ))
              ) : (
                <p className="profile-empty">no friends in common</p>
              ))}
          </div>
        </div>
      )}
    </Dialog>
  );
}

// ---- warnings (in profiles) ----

/** A member's warnings in a server, for moderators (and for the member themself); guildId null: your own from breeze staff. */
function WarningsList({ guildId, userId }: { guildId: number | null; userId: number }) {
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const users = useChat((s) => s.users);
  const canManage = useChat((s) => guildId !== null && has(guildPerms(s, guildId), Permission.MODERATE_MEMBERS));
  const self = useChat((s) => s.me?.id === userId);
  useEffect(() => {
    if (!canManage && !self) return;
    void (guildId === null ? fetchMyStaffWarnings() : fetchWarnings(guildId, self ? "@me" : userId)).then(setWarnings, () => setWarnings([]));
  }, [guildId, userId, canManage, self]);
  if ((!canManage && !self) || !warnings?.length) return null;
  return (
    <div className="profile-warnings">
      <h3>
        {warnings.length} warning{warnings.length === 1 ? "" : "s"}
        {guildId === null && " from breeze staff"}
      </h3>
      <ul>
        {warnings.map((w) => (
          <li key={w.id}>
            <span>
              {w.reason}
              <small>
                {" "}
                · {w.moderatorId ? nameOf(users[w.moderatorId]) : "breeze staff"}, {new Date(w.createdAt).toLocaleDateString()}
              </small>
            </span>
            {canManage && guildId !== null && (
              <IconButton
                icon="x"
                label="Remove warning"
                size="sm"
                iconSize={14}
                onClick={() =>
                  attempt(async () => {
                    await removeWarning(guildId, w.id);
                    setWarnings((list) => list?.filter((x) => x.id !== w.id) ?? null);
                  })
                }
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
