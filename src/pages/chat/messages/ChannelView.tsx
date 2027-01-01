// A text channel, thread, DM or group DM: the header with its tools, the call
// strip for private calls, the history and the composer, and on the right the
// member list, a thread or search results.
import { useEffect, useState } from "react";
import { navigate } from "../../../app/router";
import { ChannelType, Permission, has, isPrivate } from "../../../lib/chat-protocol";
import { Icon } from "../../../ui/Icon";
import { IconButton } from "../../../ui/IconButton";
import { Avatar, STATUS_LABEL } from "../common";
import {
  attempt,
  channelLabel,
  chatPath,
  dmPartner,
  fetchReportCount,
  isMuted,
  openDialog,
  openSearch,
  openThread,
  presenceOf,
  setMute,
  toggleMemberList,
  useChannelPerms,
  useChat,
  useGuildPerms,
  useChatUi,
} from "../state";
import { CallHeaderButtons, CallPanel } from "../voice";
import { Composer } from "./Composer";
import { useMarkdownContext } from "./context";
import { Markdown } from "./markdown";
import { MemberList } from "./MemberList";
import { ChannelStart, MessageList } from "./MessageList";
import { PinsPopout, SearchPanel, ThreadPanel, ThreadsPopout } from "./Panels";
import { Dialog } from "../../../ui/Dialog";
import "./messages.css";

export function ChannelView({ channelId, onOpenSidebar }: { channelId: number; onOpenSidebar?: () => void }) {
  const channel = useChat((s) => s.channels[channelId]);
  const perms = useChannelPerms(channelId);
  const memberListOpen = useChatUi((s) => s.memberListOpen);
  const threadId = useChatUi((s) => s.threadId);
  const search = useChatUi((s) => s.search);
  const thread = useChat((s) => (threadId ? s.channels[threadId] : undefined));

  // A thread panel belongs to its channel; switching channels closes it.
  useEffect(() => {
    if (thread && thread.parentId !== channelId) openThread(null);
  }, [channelId, thread]);

  if (!channel) return null;
  const guild = channel.guildId !== null;
  const side = search ? "search" : thread && thread.parentId === channelId ? "thread" : guild && memberListOpen ? "members" : null;

  return (
    <section className="channel-view" aria-label="Channel">
      <ChannelHeader channelId={channelId} onOpenSidebar={onOpenSidebar} />
      <div className="channel-body">
        <div className="channel-main">
          {isPrivate(channel) && <CallPanel channelId={channelId} />}
          {/* ChatPage keys the whole view by channel, so these remount with it. */}
          <MessageList channel={channel} perms={perms} header={<ChannelStart channel={channel} />} />
          <Composer channel={channel} perms={perms} />
        </div>
        {side === "search" && <SearchPanel channel={channel} />}
        {side === "thread" && thread && <ThreadPanel threadId={thread.id} />}
        {side === "members" && <MemberList channel={channel} />}
      </div>
    </section>
  );
}

function ChannelHeader({ channelId, onOpenSidebar }: { channelId: number; onOpenSidebar?: () => void }) {
  const channel = useChat((s) => s.channels[channelId])!;
  const label = useChat((s) => channelLabel(s, channel));
  const partnerId = useChat((s) => dmPartner(s, channel));
  const partner = useChat((s) => (partnerId ? s.users[partnerId] : undefined));
  const partnerStatus = useChat((s) => (partnerId ? presenceOf(s, partnerId) : "offline"));
  const parent = useChat((s) => (channel.parentId && channel.type === ChannelType.THREAD ? s.channels[channel.parentId] : undefined));
  const muted = useChat((s) => isMuted(s, "channel", channelId));
  const memberListOpen = useChatUi((s) => s.memberListOpen);
  const search = useChatUi((s) => s.search);
  const ctx = useMarkdownContext(channel.guildId);
  const [pop, setPop] = useState<{ kind: "pins" | "threads"; rect: DOMRect } | null>(null);
  const [topicOpen, setTopicOpen] = useState(false);
  const [query, setQuery] = useState(search?.query ?? "");
  const guild = channel.guildId !== null;
  const icon = channel.type === ChannelType.THREAD ? "thread" : channel.type === ChannelType.ANNOUNCEMENT ? "megaphone" : channel.type === ChannelType.GROUP_DM ? "users" : "hash";

  return (
    <header className="channel-head">
      {onOpenSidebar && <IconButton icon="menu" label="Open channels" size="sm" iconSize={18} className="channel-head-menu" onClick={onOpenSidebar} />}
      {parent && (
        <>
          <button type="button" className="channel-head-parent" onClick={() => navigate(chatPath(parent.guildId ?? "dm", parent.id))}>
            <Icon name="hash" size={18} /> {parent.name}
          </button>
          <Icon name="chevron-right" size={14} className="channel-head-sep" />
        </>
      )}
      {partner ? <Avatar user={partner} size={24} status={partnerStatus} /> : <Icon name={icon} size={22} className="channel-head-icon" />}
      <h1 className="channel-head-name">{label}</h1>
      {partner && <span className="channel-head-status">{STATUS_LABEL[partnerStatus]}</span>}
      {channel.topic && (
        <button type="button" className="channel-head-topic" onClick={() => setTopicOpen(true)} title="Show the full topic">
          <Markdown content={channel.topic} ctx={ctx} compact />
        </button>
      )}
      <div className="channel-head-tools">
        {isPrivate(channel) && <CallHeaderButtons channelId={channelId} />}
        {guild && channel.type !== ChannelType.THREAD && (
          <IconButton icon="thread" label="Threads" size="sm" iconSize={18} onClick={(event) => setPop({ kind: "threads", rect: event.currentTarget.getBoundingClientRect() })} />
        )}
        <IconButton
          icon={muted ? "bell-off" : "bell"}
          label={muted ? "Unmute channel" : "Mute channel"}
          size="sm"
          iconSize={18}
          onClick={() => attempt(() => setMute("channel", channelId, !muted), muted ? "unmuted" : "muted")}
        />
        <IconButton icon="pin" label="Pinned messages" size="sm" iconSize={18} onClick={(event) => setPop({ kind: "pins", rect: event.currentTarget.getBoundingClientRect() })} />
        {channel.guildId !== null && <ModerationButton guildId={channel.guildId} />}
        {guild && (
          <IconButton icon="users" label={memberListOpen ? "Hide member list" : "Show member list"} size="sm" iconSize={18} aria-pressed={memberListOpen} onClick={toggleMemberList} />
        )}
        <form
          className="channel-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (!query.trim()) return openSearch(null);
            openSearch({ guildId: channel.guildId, channelId: guild ? null : channelId, query: query.trim() });
          }}
        >
          <input value={query} placeholder="search" aria-label="Search messages (from:username has:image|file|link)" onChange={(event) => setQuery(event.target.value)} />
          <Icon name="search" size={14} />
        </form>
      </div>
      {pop?.kind === "pins" && <PinsPopout channel={channel} anchor={pop.rect} onClose={() => setPop(null)} />}
      {pop?.kind === "threads" && <ThreadsPopout channel={channel} anchor={pop.rect} onClose={() => setPop(null)} />}
      <Dialog open={topicOpen} onClose={() => setTopicOpen(false)} title={`#${label}`}>
        <div className="channel-topic-full">
          <Markdown content={channel.topic} ctx={ctx} />
        </div>
      </Dialog>
    </header>
  );
}

const MOD_PERMISSIONS =
  Permission.MANAGE_MESSAGES | Permission.MODERATE_MEMBERS | Permission.KICK_MEMBERS | Permission.BAN_MEMBERS | Permission.VIEW_AUDIT_LOG | Permission.MANAGE_GUILD;

/** The shield: opens moderation (reports first, if you handle them), with the open report count. */
function ModerationButton({ guildId }: { guildId: number }) {
  const perms = useGuildPerms(guildId);
  const handlesReports = has(perms, Permission.MANAGE_MESSAGES);
  const open = useChat((s) => s.openReports[guildId] ?? 0);
  useEffect(() => {
    if (handlesReports) void fetchReportCount(guildId).catch(() => {});
  }, [guildId, handlesReports]);
  if (!(perms & MOD_PERMISSIONS)) return null;
  return (
    <span className="channel-head-badged">
      <IconButton
        icon="shield"
        label={open ? `Moderation (${open} open report${open === 1 ? "" : "s"})` : "Moderation"}
        size="sm"
        iconSize={18}
        onClick={() => openDialog({ kind: "guildSettings", guildId, tab: handlesReports ? "reports" : "members" })}
      />
      {handlesReports && open > 0 && <span className="channel-badge channel-head-badge">{open > 99 ? "99+" : open}</span>}
    </span>
  );
}
