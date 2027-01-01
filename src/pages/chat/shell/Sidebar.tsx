// The channel sidebar: a server's channels (or your DMs), and at the bottom
// the voice bar and your own panel (status, mute, deafen, settings).
import { useState, type DragEvent } from "react";
import { navigate, openSettings } from "../../../app/router";
import { ChannelType, Permission, has, type Channel, type StatusChoice } from "../../../lib/chat-protocol";
import { Icon, type IconName } from "../../../ui/Icon";
import { IconButton } from "../../../ui/IconButton";
import { apiUrl, Avatar, nameOf, STATUS_LABEL } from "../common";
import {
  attempt,
  channelLabel,
  type ChannelDrop,
  chatPath,
  channelPerms,
  deleteChannel,
  dmPartner,
  isMuted,
  isUnread,
  mentionCount,
  openDialog,
  openMenu,
  planChannelMove,
  presenceOf,
  reorderChannels,
  setSidebarOpen,
  setStatus,
  useChannelTree,
  useChat,
  useDmList,
  useGuildPerms,
  useThreads,
  chatStore,
} from "../state";
import { joinVoice, toggleDeafen, toggleMute, useVoice, VoiceConnectedPanel, VoiceUserList } from "../voice";
import { toggleCollapsed, useCollapsed } from "./collapsed";
import { promptText } from "./confirm";
import { channelMenuEntries, guildMenuEntries } from "./menus";

export function Sidebar({ space, channelId }: { space: "dm" | number; channelId: number | null }) {
  return (
    <aside className="sidebar" aria-label={space === "dm" ? "Direct messages" : "Channels"}>
      {space === "dm" ? <DmList channelId={channelId} /> : <GuildChannels guildId={space} channelId={channelId} />}
      <VoiceConnectedPanel />
      <UserPanel />
    </aside>
  );
}

// ---- guild ----

/** Drag-to-reorder state for managers; null for everyone else. */
type Dnd = {
  drag: { id: number; category: boolean } | null;
  over: ChannelDrop | null;
  start: (event: DragEvent, channel: Channel) => void;
  hover: (event: DragEvent, drop: ChannelDrop) => void;
};

/** Upper or lower half of the element the pointer is over. */
const half = (event: DragEvent): "before" | "after" => {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
};

function GuildChannels({ guildId, channelId }: { guildId: number; channelId: number | null }) {
  const guild = useChat((s) => s.guilds[guildId]);
  const tree = useChannelTree(guildId);
  const perms = useGuildPerms(guildId);
  const [drag, setDrag] = useState<Dnd["drag"]>(null);
  const [over, setOver] = useState<ChannelDrop | null>(null);
  if (!guild) return <div className="sidebar-scroll" />;
  const canManage = has(perms, Permission.MANAGE_CHANNELS);
  const dnd: Dnd | null = canManage
    ? {
        drag,
        over,
        start: (event, channel) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("application/x-breeze-channel", String(channel.id));
          setDrag({ id: channel.id, category: channel.type === ChannelType.CATEGORY });
        },
        hover: (event, drop) => {
          if (!drag) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          if (JSON.stringify(drop) !== JSON.stringify(over)) setOver(drop);
        },
      }
    : null;
  const end = () => {
    setDrag(null);
    setOver(null);
  };
  return (
    <>
      <button type="button" className="sidebar-head" onClick={(event) => openMenu({ clientX: event.currentTarget.getBoundingClientRect().left + 8, clientY: event.currentTarget.getBoundingClientRect().bottom + 4, preventDefault() {} }, guildMenuEntries(guildId))}>
        <span className="sidebar-head-name">{guild.name}</span>
        <Icon name="chevron-down" size={16} />
      </button>
      <div
        className="sidebar-scroll"
        onDragOver={(event) => {
          // Whatever no row claimed (thread lists, gaps) is not a drop target.
          if (drag && !event.defaultPrevented && over) setOver(null);
        }}
        onDrop={(event) => {
          if (!drag || !over) return;
          event.preventDefault();
          const order = planChannelMove(Object.values(chatStore.get().channels), guildId, drag.id, over);
          if (order) attempt(() => reorderChannels(guildId, order));
          end();
        }}
        onDragEnd={end}
      >
        {dnd?.drag && !dnd.drag.category && tree[0]?.category !== null && (
          <div className="channel-drop-zone" data-drop={over?.kind === "into" && over.parentId === null ? "into" : undefined} onDragOver={(event) => dnd.hover(event, { kind: "into", parentId: null })}>
            No category
          </div>
        )}
        {tree.map(({ category, channels }) => (
          <Category key={category?.id ?? "none"} category={category} channels={channels} activeId={channelId} guildId={guildId} canManage={canManage} dnd={dnd} />
        ))}
      </div>
    </>
  );
}

function Category({
  category,
  channels,
  activeId,
  guildId,
  canManage,
  dnd,
}: {
  category: Channel | null;
  channels: Channel[];
  activeId: number | null;
  guildId: number;
  canManage: boolean;
  dnd: Dnd | null;
}) {
  const collapsed = useCollapsed(category?.id ?? 0);
  // A folded category still shows the channel you're in and unread ones, as in Discord.
  const unreadKey = useChat((s) => (collapsed ? channels.filter((c) => isUnread(s, c.id)).map((c) => c.id).join(",") : ""));
  const unreadIds = new Set(unreadKey.split(",").filter(Boolean).map(Number));
  const shown = collapsed ? channels.filter((c) => c.id === activeId || unreadIds.has(c.id) || c.type === ChannelType.VOICE) : channels;
  const rows = shown.map((channel) => <ChannelRow key={channel.id} channel={channel} activeId={activeId} dnd={dnd} />);
  if (!category) return <div className="channel-group">{rows}</div>;
  const draggingCategory = dnd?.drag?.category === true;
  const over = dnd?.over;
  return (
    <div
      className="channel-group"
      data-drop={draggingCategory && over?.kind !== "into" && over?.targetId === category.id ? over.kind : undefined}
      data-dragging={dnd?.drag?.id === category.id ? "" : undefined}
      onDragOver={draggingCategory ? (event) => dnd.hover(event, { kind: half(event), targetId: category.id }) : undefined}
    >
      <div
        className="category"
        data-drop={!draggingCategory && over?.kind === "into" && over.parentId === category.id ? "into" : undefined}
        onDragOver={dnd?.drag && !draggingCategory ? (event) => dnd.hover(event, { kind: "into", parentId: category.id }) : undefined}
        onContextMenu={(event) => openMenu(event, channelMenuEntries(category))}
      >
        <button type="button" className="category-toggle" aria-expanded={!collapsed} draggable={Boolean(dnd)} onDragStart={dnd ? (event) => dnd.start(event, category) : undefined} onClick={() => toggleCollapsed(category.id)}>
          <Icon name="chevron-down" size={12} className={collapsed ? "is-folded" : undefined} />
          <span>{category.name}</span>
        </button>
        {canManage && (
          <button type="button" className="category-add" aria-label={`Create channel in ${category.name}`} title="Create Channel" onClick={() => openDialog({ kind: "createChannel", guildId, parentId: category.id, type: ChannelType.TEXT })}>
            <Icon name="plus" size={14} />
          </button>
        )}
      </div>
      {rows}
    </div>
  );
}

const ICONS: Partial<Record<number, IconName>> = {
  [ChannelType.TEXT]: "hash",
  [ChannelType.ANNOUNCEMENT]: "megaphone",
  [ChannelType.VOICE]: "volume-high",
  [ChannelType.THREAD]: "thread",
};

function ChannelRow({ channel, activeId, dnd }: { channel: Channel; activeId: number | null; dnd: Dnd | null }) {
  const active = channel.id === activeId;
  const unread = useChat((s) => isUnread(s, channel.id));
  const mentions = useChat((s) => mentionCount(s, channel.id));
  const muted = useChat((s) => isMuted(s, "channel", channel.id));
  const perms = useChat((s) => channelPerms(s, channel.id));
  const locked = useChat((s) => {
    const everyone = Object.values(s.roles).find((r) => r.guildId === channel.guildId && r.everyone);
    return Boolean(everyone && channel.overwrites.some((o) => o.type === "role" && o.id === everyone.id && o.deny & Permission.VIEW_CHANNEL));
  });
  const threads = useThreads(channel.id);
  const voice = channel.type === ChannelType.VOICE;
  const open = () => {
    setSidebarOpen(false);
    navigate(chatPath(channel.guildId!, channel.id));
    if (voice) void joinVoice(channel.id);
  };
  const cls = ["channel-row", active ? "is-active" : "", unread && !muted ? "is-unread" : "", muted ? "is-muted" : ""].filter(Boolean).join(" ");
  const over = dnd?.drag && !dnd.drag.category ? dnd.over : null;
  return (
    <>
      <div
        className={cls}
        data-drop={over && over.kind !== "into" && over.targetId === channel.id ? over.kind : undefined}
        data-dragging={dnd?.drag?.id === channel.id ? "" : undefined}
        onDragOver={dnd?.drag && !dnd.drag.category ? (event) => dnd.hover(event, { kind: half(event), targetId: channel.id }) : undefined}
        onContextMenu={(event) => openMenu(event, channelMenuEntries(channel))}
      >
        {unread && !muted && <span className="channel-unread-dot" aria-hidden="true" />}
        <button type="button" className="channel-link" draggable={Boolean(dnd)} onDragStart={dnd ? (event) => dnd.start(event, channel) : undefined} onClick={open} aria-current={active ? "page" : undefined}>
          <span className="channel-icon">
            <Icon name={ICONS[channel.type] ?? "hash"} size={18} />
            {locked && <Icon name="lock" size={10} className="channel-lock" />}
          </span>
          <span className="channel-name">{channel.name}</span>
        </button>
        {mentions > 0 && <span className="channel-badge">{mentions}</span>}
        <span className="channel-tools">
          {has(perms, Permission.CREATE_INVITE) && (
            <button type="button" title="Create Invite" aria-label="Create Invite" onClick={() => openDialog({ kind: "invite", channelId: channel.id })}>
              <Icon name="user-plus" size={14} />
            </button>
          )}
          {has(perms, Permission.MANAGE_CHANNELS) && (
            <button type="button" title="Edit Channel" aria-label="Edit Channel" onClick={() => openDialog({ kind: "channelSettings", channelId: channel.id })}>
              <Icon name="settings" size={14} />
            </button>
          )}
        </span>
      </div>
      {voice && <VoiceUserList channelId={channel.id} />}
      {threads.length > 0 && (
        <ul className="thread-list">
          {threads.map((thread) => (
            <ThreadRow key={thread.id} thread={thread} active={thread.id === activeId} />
          ))}
        </ul>
      )}
    </>
  );
}

function ThreadRow({ thread, active }: { thread: Channel; active: boolean }) {
  const unread = useChat((s) => isUnread(s, thread.id));
  return (
    <li>
      <button
        type="button"
        className={`thread-link${unread ? " is-unread" : ""}${active ? " is-active" : ""}`}
        onClick={() => {
          setSidebarOpen(false);
          navigate(chatPath(thread.guildId!, thread.id));
        }}
        onContextMenu={(event) => openMenu(event, channelMenuEntries(thread))}
      >
        <span className="thread-branch" aria-hidden="true" />
        {thread.name}
      </button>
    </li>
  );
}

// ---- DMs ----

function DmList({ channelId }: { channelId: number | null }) {
  const dms = useDmList();
  const incoming = useChat((s) => Object.values(s.relationships).filter((r) => r.type === 3).length);
  const canCreateDm = useChat((s) => s.features.dms);
  return (
    <>
      <div className="sidebar-head is-static">
        <span className="sidebar-head-name">Direct Messages</span>
      </div>
      <div className="sidebar-scroll">
        <button
          type="button"
          className={`channel-row dm-friends${channelId === null ? " is-active" : ""}`}
          onClick={() => {
            setSidebarOpen(false);
            navigate({ name: "chat" });
          }}
        >
          <Icon name="users" size={20} />
          <span className="channel-name">Friends</span>
          {incoming > 0 && <span className="channel-badge">{incoming}</span>}
        </button>
        <div className="category is-dm">
          <span className="category-label">Direct Messages</span>
          <button
            type="button"
            className="category-add"
            aria-label="Create DM"
            title={canCreateDm ? "Create DM" : "Direct messages are turned off right now"}
            disabled={!canCreateDm}
            onClick={() => openDialog({ kind: "createGroupDm" })}
          >
            <Icon name="plus" size={14} />
          </button>
        </div>
        {dms.map((dm) => (
          <DmRow key={dm.id} channel={dm} active={dm.id === channelId} />
        ))}
        {dms.length === 0 && <p className="sidebar-note">your conversations show up here</p>}
      </div>
    </>
  );
}

function DmRow({ channel, active }: { channel: Channel; active: boolean }) {
  const label = useChat((s) => channelLabel(s, channel));
  const partnerId = useChat((s) => dmPartner(s, channel));
  const partner = useChat((s) => (partnerId ? s.users[partnerId] : undefined));
  const status = useChat((s) => (partnerId ? presenceOf(s, partnerId) : "offline"));
  const custom = useChat((s) => (partnerId ? (s.presences[partnerId]?.customStatus ?? "") : ""));
  const unread = useChat((s) => isUnread(s, channel.id));
  const inCall = useChat((s) => Object.values(s.voiceStates).some((v) => v.channelId === channel.id));
  const count = channel.recipientIds.length;
  return (
    <div className={`channel-row dm-row${active ? " is-active" : ""}${unread ? " is-unread" : ""}`} onContextMenu={(event) => openMenu(event, channelMenuEntries(channel))}>
      <button
        type="button"
        className="channel-link"
        onClick={() => {
          setSidebarOpen(false);
          navigate(chatPath("dm", channel.id));
        }}
      >
        {partner ? (
          <Avatar user={partner} size={32} status={status} />
        ) : channel.icon ? (
          <img className="dm-group-icon" src={apiUrl(channel.icon)} alt="" />
        ) : (
          <span className="dm-group-icon">
            <Icon name="users" size={18} />
          </span>
        )}
        <span className="dm-text">
          <span className="channel-name">{label}</span>
          {partner ? custom && <span className="dm-sub">{custom}</span> : <span className="dm-sub">{count} members</span>}
        </span>
        {inCall && <Icon name="volume-high" size={14} className="dm-call" />}
      </button>
      <button
        type="button"
        className="dm-close"
        aria-label={channel.type === ChannelType.DM ? "Close DM" : "Leave group"}
        onClick={() =>
          attempt(async () => {
            await deleteChannel(channel.id);
            if (active) navigate({ name: "chat" });
          })
        }
      >
        <Icon name="x" size={14} />
      </button>
    </div>
  );
}

// ---- you ----

const STATUSES: { id: StatusChoice; label: string; hint?: string }[] = [
  { id: "online", label: "Online" },
  { id: "idle", label: "Idle" },
  { id: "dnd", label: "Do Not Disturb", hint: "You won't hear call rings." },
  { id: "invisible", label: "Invisible", hint: "You'll show as offline, but still have full access." },
];

function UserPanel() {
  const me = useChat((s) => s.me);
  const status = useChat((s) => s.myStatus);
  const custom = useChat((s) => s.myCustomStatus);
  const mute = useVoice((s) => s.selfMute || s.selfDeaf);
  const deaf = useVoice((s) => s.selfDeaf);
  if (!me) return null;
  const shown = status === "invisible" ? "offline" : status;
  const statusMenu = (event: React.MouseEvent) => {
    const rect = event.currentTarget.getBoundingClientRect();
    openMenu({ clientX: rect.left, clientY: rect.top - 8, preventDefault() {} }, [
      ...STATUSES.map((s) => ({ label: `${s.label}${s.hint ? ` — ${s.hint}` : ""}`, checked: status === s.id, onSelect: () => setStatus(s.id) })),
      { separator: true },
      {
        label: custom ? "Edit Custom Status" : "Set Custom Status",
        icon: "smile",
        onSelect: () =>
          void promptText({ title: "Set a custom status", label: "What's happening?", value: custom, maxLength: 128, confirmLabel: "Save" }).then(
            (text) => text !== null && setStatus(status, text),
          ),
      },
      ...(custom ? [{ label: "Clear Custom Status", icon: "x" as const, onSelect: () => setStatus(status, "") }] : []),
    ]);
  };
  return (
    <div className="user-panel">
      <button type="button" className="user-panel-me" onClick={statusMenu} aria-label={`Set status (now ${STATUS_LABEL[shown]})`}>
        <Avatar user={me} size={32} status={shown} />
        <span className="user-panel-text">
          <span className="user-panel-name">{nameOf(me)}</span>
          <span className="user-panel-sub">{custom || STATUS_LABEL[shown]}</span>
        </span>
      </button>
      <IconButton icon={mute ? "mic-off" : "mic"} label={mute ? "Unmute" : "Mute"} size="sm" iconSize={18} className={mute ? "is-off" : undefined} onClick={toggleMute} />
      <IconButton icon={deaf ? "headphones-off" : "headphones"} label={deaf ? "Undeafen" : "Deafen"} size="sm" iconSize={18} className={deaf ? "is-off" : undefined} onClick={toggleDeafen} />
      <IconButton icon="settings" label="Account settings" size="sm" iconSize={18} onClick={() => openSettings("account")} />
    </div>
  );
}
