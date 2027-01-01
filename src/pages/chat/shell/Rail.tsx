// The server rail: breeze home, Direct Messages (with unread DMs under it),
// your servers (unread pill, mention badge, drag to reorder) and "add".
import { useState, type DragEvent } from "react";
import { navigate } from "../../../app/router";
import { asset } from "../../../lib/asset";
import { StaffPermission } from "../../../lib/chat-protocol";
import { useSettings } from "../../../stores/settings";
import { Icon } from "../../../ui/Icon";
import { SantaHat } from "../../../ui/SantaHat";
import { apiUrl, Avatar } from "../common";
import { channelLabel, chatPath, dmPartner, dmUnread, guildUnread, lastChannel, moveGuild, openDialog, openMenu, setSidebarOpen, useChat } from "../state";
import { guildMenuEntries } from "./menus";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((w) => [...w][0])
    .join("");

function Badge({ count }: { count: number }) {
  if (!count) return null;
  return <span className="rail-badge">{count > 99 ? "99+" : count}</span>;
}

function RailItem({
  label,
  active,
  unread,
  mentions,
  onClick,
  onContextMenu,
  children,
  draggable,
  dragProps,
  disabled = false,
  disabledReason,
}: {
  label: string;
  active: boolean;
  unread: boolean;
  mentions: number;
  onClick: () => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  children: React.ReactNode;
  draggable?: boolean;
  dragProps?: Record<string, unknown>;
  disabled?: boolean;
  disabledReason?: string;
}) {
  return (
    <div className={`rail-item${active ? " is-active" : ""}${unread ? " is-unread" : ""}`} {...dragProps}>
      <span className="rail-pill" aria-hidden="true" />
      <button
        type="button"
        className="rail-button"
        aria-label={label}
        title={disabled ? disabledReason ?? label : label}
        draggable={draggable}
        disabled={disabled}
        onClick={onClick}
        onContextMenu={onContextMenu}
      >
        {children}
      </button>
      <Badge count={mentions} />
    </div>
  );
}

export function Rail({ space }: { space: "dm" | number }) {
  const order = useChat((s) => s.guildOrder);
  const { christmasMode } = useSettings();
  const dms = useChat(dmUnread);
  const canCreateGuild = useChat((s) => s.features.servers);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const go = (target: "dm" | number) => {
    setSidebarOpen(true);
    if (target === "dm") navigate({ name: "chat" });
    else {
      const remembered = lastChannel(target);
      navigate(chatPath(target, remembered ?? undefined));
    }
  };

  const dragProps = (guildId: number, index: number) => ({
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.effectAllowed = "move";
      setDragging(guildId);
    },
    onDragOver: (event: DragEvent) => {
      if (dragging === null) return;
      event.preventDefault();
      setOver(index);
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      if (dragging !== null) moveGuild(dragging, index);
      setDragging(null);
      setOver(null);
    },
    onDragEnd: () => {
      setDragging(null);
      setOver(null);
    },
    "data-drop": over === index && dragging !== null ? "" : undefined,
  });

  return (
    <nav className="rail" aria-label="Servers">
      <div className="rail-item">
        <button type="button" className="rail-button rail-home" aria-label="Back to breeze" title="Back to breeze" onClick={() => navigate({ name: "home" })}>
          <span className="rail-logo">
            <img src={asset("assets/img/fav.webp")} alt="" width={28} height={28} draggable={false} />
            {christmasMode && <SantaHat className="rail-logo-hat" />}
          </span>
        </button>
      </div>
      <RailItem label="Direct Messages" active={space === "dm"} unread={false} mentions={0} onClick={() => go("dm")}>
        <Icon name="message-circle" size={24} />
      </RailItem>
      {dms.slice(0, 5).map((dm) => (
        <UnreadDm key={dm.channelId} channelId={dm.channelId} mentions={dm.mentions} />
      ))}
      <span className="rail-sep" aria-hidden="true" />
      <div className="rail-guilds">
        {order.map((guildId, index) => (
          <GuildIcon key={guildId} guildId={guildId} active={space === guildId} onClick={() => go(guildId)} dragProps={dragProps(guildId, index)} />
        ))}
      </div>
      <RailItem
        label="Add a Server"
        active={false}
        unread={false}
        mentions={0}
        disabled={!canCreateGuild}
        disabledReason="Creating servers is turned off right now"
        onClick={() => openDialog({ kind: "createGuild" })}
      >
        <Icon name="plus" size={24} />
      </RailItem>
      <StaffButton />
    </nav>
  );
}

/** breeze staff only: the site-wide moderation panel, badged with open staff reports. */
function StaffButton() {
  const permissions = useChat((s) => s.staffPermissions);
  const open = useChat((s) => (s.staffPermissions & StaffPermission.REPORTS ? s.staffOpenReports : 0));
  if (!permissions) return null;
  return (
    <RailItem label="breeze staff" active={false} unread={false} mentions={open} onClick={() => openDialog({ kind: "staff" })}>
      <Icon name="shield" size={22} />
    </RailItem>
  );
}

function UnreadDm({ channelId, mentions }: { channelId: number; mentions: number }) {
  const channel = useChat((s) => s.channels[channelId]);
  const partner = useChat((s) => (channel ? s.users[dmPartner(s, channel) ?? 0] : undefined));
  const label = useChat((s) => (channel ? channelLabel(s, channel) : ""));
  if (!channel) return null;
  return (
    <RailItem label={label} active={false} unread mentions={mentions} onClick={() => navigate(chatPath("dm", channelId))}>
      {channel.icon ? <img src={apiUrl(channel.icon)} alt="" /> : partner ? <Avatar user={partner} size={48} /> : <Icon name="users" size={22} />}
    </RailItem>
  );
}

function GuildIcon({ guildId, active, onClick, dragProps }: { guildId: number; active: boolean; onClick: () => void; dragProps: Record<string, unknown> }) {
  const guild = useChat((s) => s.guilds[guildId]);
  const unread = useChat((s) => guildUnread(s, guildId));
  if (!guild) return null;
  return (
    <RailItem
      label={guild.name}
      active={active}
      unread={unread.unread}
      mentions={unread.mentions}
      onClick={onClick}
      onContextMenu={(event) => openMenu(event, guildMenuEntries(guildId))}
      draggable
      dragProps={dragProps}
    >
      {guild.icon ? <img src={apiUrl(guild.icon)} alt="" draggable={false} /> : <span className="rail-initials">{initials(guild.name)}</span>}
    </RailItem>
  );
}
