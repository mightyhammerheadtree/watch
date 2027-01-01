// The friends page (home of Direct Messages): online, all, pending and
// blocked, and adding someone by username.
import { useMemo, useState, type FormEvent } from "react";
import { navigate } from "../../../app/router";
import { RelationshipType, type Relationship } from "../../../lib/chat-protocol";
import { Button } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { IconButton } from "../../../ui/IconButton";
import { TextField } from "../../../ui/TextField";
import { Avatar, nameOf, STATUS_LABEL } from "../common";
import { userMenuEntries } from "../messages";
import { acceptFriend, attempt, chatPath, openDm, openMenu, presenceOf, removeRelationship, sendFriendRequest, useChat } from "../state";
import { startCall } from "../voice";

type Tab = "online" | "all" | "pending" | "blocked" | "add";

export function Friends({ onOpenSidebar }: { onOpenSidebar?: () => void }) {
  const [tab, setTab] = useState<Tab>("online");
  const relationships = useChat((s) => s.relationships);
  const presences = useChat((s) => s.presences);
  const users = useChat((s) => s.users);
  const [filter, setFilter] = useState("");
  const pendingCount = Object.values(relationships).filter((r) => r.type === RelationshipType.INCOMING).length;

  const list = useMemo(() => {
    const all = Object.values(relationships);
    const byTab =
      tab === "online"
        ? all.filter((r) => r.type === RelationshipType.FRIEND && presences[r.userId])
        : tab === "all"
          ? all.filter((r) => r.type === RelationshipType.FRIEND)
          : tab === "pending"
            ? all.filter((r) => r.type === RelationshipType.INCOMING || r.type === RelationshipType.OUTGOING)
            : tab === "blocked"
              ? all.filter((r) => r.type === RelationshipType.BLOCKED)
              : [];
    const q = filter.trim().toLowerCase();
    return byTab
      .filter((r) => !q || (users[r.userId] ?? r.user).username.includes(q) || nameOf(users[r.userId] ?? r.user).toLowerCase().includes(q))
      .sort((a, b) => nameOf(users[a.userId] ?? a.user).localeCompare(nameOf(users[b.userId] ?? b.user)));
  }, [relationships, presences, users, tab, filter]);

  const tabs: [Tab, string][] = [
    ["online", "Online"],
    ["all", "All"],
    ["pending", "Pending"],
    ["blocked", "Blocked"],
  ];

  return (
    <section className="friends" aria-label="Friends">
      <header className="channel-head">
        {onOpenSidebar && <IconButton icon="menu" label="Open conversations" size="sm" iconSize={18} className="channel-head-menu" onClick={onOpenSidebar} />}
        <Icon name="users" size={22} className="channel-head-icon" />
        <h1 className="channel-head-name">Friends</h1>
        <nav className="friends-tabs" aria-label="Friend lists">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" className={tab === id ? "is-active" : undefined} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
              {label}
              {id === "pending" && pendingCount > 0 && <span className="channel-badge">{pendingCount}</span>}
            </button>
          ))}
          <button type="button" className={`friends-add-tab${tab === "add" ? " is-active" : ""}`} onClick={() => setTab("add")}>
            Add Friend
          </button>
        </nav>
      </header>
      {tab === "add" ? (
        <AddFriend />
      ) : (
        <div className="friends-body">
          <TextField icon="search" size="sm" placeholder="search" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Search friends" />
          <h2 className="friends-count">
            {tabs.find(([id]) => id === tab)?.[1]} — {list.length}
          </h2>
          {list.length === 0 ? (
            <p className="friends-empty">
              {tab === "online" ? "No one's around to play with your friends right now." : tab === "pending" ? "There are no pending friend requests." : tab === "blocked" ? "You haven't blocked anyone." : "No friends yet. Add someone by their username."}
            </p>
          ) : (
            <ul className="friends-list">
              {list.map((r) => (
                <FriendRow key={r.userId} relationship={r} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function FriendRow({ relationship }: { relationship: Relationship }) {
  const user = useChat((s) => s.users[relationship.userId]) ?? relationship.user;
  const status = useChat((s) => presenceOf(s, relationship.userId));
  const custom = useChat((s) => s.presences[relationship.userId]?.customStatus ?? "");
  const message = () => attempt(async () => navigate(chatPath("dm", await openDm(user.id))));
  const call = () =>
    attempt(async () => {
      const channelId = await openDm(user.id);
      navigate(chatPath("dm", channelId));
      await startCall(channelId);
    });
  const sub =
    relationship.type === RelationshipType.INCOMING
      ? "Incoming Friend Request"
      : relationship.type === RelationshipType.OUTGOING
        ? "Outgoing Friend Request"
        : relationship.type === RelationshipType.BLOCKED
          ? "Blocked"
          : custom || STATUS_LABEL[status];
  return (
    <li className="friend-row" onContextMenu={(event) => openMenu(event, userMenuEntries(user.id, null))}>
      <Avatar user={user} size={36} status={relationship.type === RelationshipType.FRIEND ? status : undefined} />
      <span className="friend-text">
        <span className="friend-name">
          {nameOf(user)} <span className="friend-username">{user.username}</span>
        </span>
        <span className="friend-sub">{sub}</span>
      </span>
      <span className="friend-actions">
        {relationship.type === RelationshipType.FRIEND && (
          <>
            <IconButton icon="message-circle" label="Message" size="sm" onClick={message} />
            <IconButton icon="volume-high" label="Call" size="sm" onClick={call} />
          </>
        )}
        {relationship.type === RelationshipType.INCOMING && <IconButton icon="check" label="Accept" size="sm" className="is-accept" onClick={() => attempt(() => acceptFriend(user.id))} />}
        {(relationship.type === RelationshipType.INCOMING || relationship.type === RelationshipType.OUTGOING) && (
          <IconButton icon="x" label={relationship.type === RelationshipType.INCOMING ? "Ignore" : "Cancel"} size="sm" onClick={() => attempt(() => removeRelationship(user.id))} />
        )}
        {relationship.type === RelationshipType.BLOCKED && <IconButton icon="shield" label="Unblock" size="sm" onClick={() => attempt(() => removeRelationship(user.id))} />}
        <IconButton icon="more" label="More" size="sm" onClick={(event) => openMenu(event, userMenuEntries(user.id, null))} />
      </span>
    </li>
  );
}

function AddFriend() {
  const [username, setUsername] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = username.trim().replace(/^@/, "");
    if (!name) return;
    setBusy(true);
    try {
      await sendFriendRequest(name);
      setResult({ ok: true, text: `Success! Your friend request to ${name} was sent.` });
      setUsername("");
    } catch (error) {
      setResult({ ok: false, text: error instanceof Error ? error.message : "couldn't send the request" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="friends-body">
      <h2 className="friends-add-title">Add Friend</h2>
      <p className="friends-add-text">You can add friends with their breeze username.</p>
      <form className={`friends-add-form${result ? (result.ok ? " is-ok" : " is-error") : ""}`} onSubmit={submit}>
        <TextField
          value={username}
          placeholder="You can add friends with their username."
          aria-label="Username"
          autoComplete="off"
          spellCheck={false}
          maxLength={21}
          onChange={(event) => {
            setUsername(event.target.value);
            setResult(null);
          }}
        />
        <Button type="submit" variant="primary" disabled={busy || !username.trim()}>
          Send Friend Request
        </Button>
      </form>
      {result && <p className={`friends-add-result${result.ok ? "" : " is-error"}`}>{result.text}</p>}
    </div>
  );
}
