// A channel's history. Only a window of about 120 messages is in the DOM at a
// time: scrolling near either edge slides the window (fetching more history
// when it reaches the end of what's loaded), and the first message on screen
// keeps its place while the window shifts. At the bottom the list sticks to
// the newest message and marks the channel read.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { has, Permission, type Channel, type Message } from "../../../lib/chat-protocol";
import { Icon } from "../../../ui/Icon";
import { Avatar, nameOf } from "../common";
import {
  ackChannel,
  channelLabel,
  chatStore,
  clearJump,
  discardPending,
  EMPTY_BUCKET,
  loadMessages,
  omit,
  retrySend,
  trimChannel,
  trimHistory,
  watchChannel,
  useChat,
  useChatUi,
  attempt,
  type PendingMessage,
} from "../state";
import { mentionsMe, useMarkdownContext } from "./context";
import { Markdown } from "./markdown";
import { MessageItem, shortTime, startsGroup } from "./MessageItem";

export const WINDOW = 120;
const STEP = 50;
const EDGE_PX = 600;

/** The slice of ids to render: the newest WINDOW when stuck, else around `start`. */
export function windowRange(total: number, start: number | null): [number, number] {
  if (start === null) return [Math.max(0, total - WINDOW), total];
  const s = Math.max(0, Math.min(start, Math.max(0, total - WINDOW)));
  return [s, Math.min(total, s + WINDOW)];
}

const dayKey = (ms: number) => new Date(ms).toDateString();
const dayLabel = (ms: number) => new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

export function MessageList({ channel, perms, header }: { channel: Channel; perms: number; header?: React.ReactNode }) {
  const channelId = channel.id;
  const bucket = useChat((s) => s.messages[channelId]) ?? EMPTY_BUCKET;
  const pending = useChat((s) => s.pending[channelId]);
  const relationships = useChat((s) => s.relationships);
  const meId = useChat((s) => s.me?.id ?? 0);
  const jumpTo = useChatUi((s) => (s.jumpTo?.channelId === channelId ? s.jumpTo.messageId : null));
  const ctx = useMarkdownContext(channel.guildId);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // null = stuck to the bottom; else the index the window starts at.
  const [start, setStart] = useState<number | null>(null);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [revealed, setRevealed] = useState<Set<number>>(() => new Set());
  const anchor = useRef<{ id: number; top: number } | null>(null);
  // Where "new" starts, fixed when the channel opens (it would otherwise move as you read).
  const [unreadFrom] = useState(() => chatStore.get().readStates[channelId]?.lastReadId ?? 0);
  const canRead = has(perms, Permission.READ_MESSAGE_HISTORY);

  useEffect(() => {
    const unwatch = watchChannel(channelId);
    return () => {
      unwatch();
      trimChannel(channelId);
    };
  }, [channelId]);

  // A stale bucket (loaded before a reconnect) loads again, replacing what it held.
  const stale = bucket.stale;
  useEffect(() => {
    if (canRead) void loadMessages(channelId);
  }, [channelId, canRead, stale]);

  const ids = bucket.ids;
  const [from, to] = windowRange(ids.length, start);
  const stuck = start === null && !bucket.hasNewer;

  // Left open on a busy channel, history would grow without end: at the bottom only the newest
  // WINDOW are on screen, so everything older than that goes once there's a window's worth extra.
  useEffect(() => {
    if (stuck && ids.length > 2 * WINDOW) trimHistory(channelId, WINDOW);
  }, [stuck, ids.length, channelId]);

  // Keep the first visible message in place when the window or the data above it changes.
  const remember = () => {
    const box = scroller.current;
    if (!box) return;
    const top = box.getBoundingClientRect().top;
    for (const el of box.querySelectorAll<HTMLElement>("[data-message-id]")) {
      const rect = el.getBoundingClientRect();
      if (rect.bottom > top) {
        anchor.current = { id: Number(el.dataset.messageId), top: rect.top - top };
        return;
      }
    }
  };

  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    if (stuck && jumpTo === null) {
      box.scrollTop = box.scrollHeight;
      anchor.current = null;
      return;
    }
    const saved = anchor.current;
    if (!saved) return;
    anchor.current = null;
    const el = box.querySelector<HTMLElement>(`[data-message-id="${saved.id}"]`);
    if (el) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - saved.top;
  }, [from, to, ids, pending, stuck, jumpTo]);

  // Images and embeds grow after layout; stay at the bottom while stuck.
  useEffect(() => {
    const box = scroller.current;
    const inner = content.current;
    if (!box || !inner || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (start === null && !chatStore.get().messages[channelId]?.hasNewer) box.scrollTop = box.scrollHeight;
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, [start, channelId]);

  // Read while you're looking at the newest message.
  const lastId = channel.lastMessageId;
  useEffect(() => {
    if (!stuck) return;
    const ack = () => {
      if (document.visibilityState === "visible" && document.hasFocus()) ackChannel(channelId);
    };
    ack();
    window.addEventListener("focus", ack);
    document.addEventListener("visibilitychange", ack);
    return () => {
      window.removeEventListener("focus", ack);
      document.removeEventListener("visibilitychange", ack);
    };
  }, [stuck, channelId, lastId]);

  // Jumping to a message: load around it if needed, centre it, flash it.
  useEffect(() => {
    if (jumpTo === null) return;
    const index = chatStore.get().messages[channelId]?.ids.indexOf(jumpTo) ?? -1;
    if (index < 0) {
      void loadMessages(channelId, { around: jumpTo });
      return;
    }
    setStart(Math.max(0, index - Math.floor(WINDOW / 2)));
    requestAnimationFrame(() => {
      const el = scroller.current?.querySelector<HTMLElement>(`[data-message-id="${jumpTo}"]`);
      el?.scrollIntoView({ block: "center" });
      setHighlight(jumpTo);
      clearJump();
      setTimeout(() => setHighlight((h) => (h === jumpTo ? null : h)), 2000);
    });
  }, [jumpTo, channelId, ids]);

  const onScroll = () => {
    const box = scroller.current;
    if (!box || bucket.loading) return;
    const nearTop = box.scrollTop < EDGE_PX;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < EDGE_PX;
    if (nearTop) {
      if (from > 0) {
        remember();
        setStart(Math.max(0, from - STEP));
      } else if (bucket.hasMore && ids.length) {
        remember();
        // Older messages prepend: the window keeps showing what it showed.
        void loadMessages(channelId, { before: ids[0] }).then(() => {
          const added = (chatStore.get().messages[channelId]?.ids.length ?? 0) - ids.length;
          if (added > 0) setStart((s) => (s ?? Math.max(0, ids.length - WINDOW)) + added - Math.min(added, STEP));
        });
      }
    } else if (nearBottom && start !== null) {
      if (to < ids.length) {
        remember();
        const next = from + STEP;
        setStart(next + WINDOW >= ids.length && !bucket.hasNewer ? null : next);
      } else if (bucket.hasNewer) {
        remember();
        void loadMessages(channelId, { after: ids.at(-1) });
      } else setStart(null);
    }
  };

  const jumpToPresent = () => {
    if (bucket.hasNewer) {
      chatStore.set((s) => ({ ...s, messages: omit(s.messages, channelId) }));
      void loadMessages(channelId);
    }
    setStart(null);
  };

  const shown = useMemo(() => ids.slice(from, to).map((id) => bucket.byId[id]!).filter(Boolean), [ids, from, to, bucket.byId]);
  const blockedIds = useMemo(() => new Set(Object.values(relationships).filter((r) => r.type === 2).map((r) => r.userId)), [relationships]);

  const rows: React.ReactNode[] = [];
  let previous: Message | undefined = from > 0 ? bucket.byId[ids[from - 1]!] : undefined;
  let newShown = false;
  for (let i = 0; i < shown.length; i++) {
    const message = shown[i]!;
    if (!previous || dayKey(previous.createdAt) !== dayKey(message.createdAt)) {
      rows.push(
        <div key={`day-${message.id}`} className="msg-divider" role="separator">
          <span>{dayLabel(message.createdAt)}</span>
        </div>,
      );
    }
    if (!newShown && unreadFrom && message.id > unreadFrom && message.authorId !== meId && (!previous || previous.id <= unreadFrom)) {
      newShown = true;
      rows.push(
        <div key={`new-${message.id}`} className="msg-divider is-new" role="separator">
          <span>new</span>
        </div>,
      );
    }
    if (blockedIds.has(message.authorId) && !revealed.has(message.id)) {
      // A run of blocked messages folds into one line.
      const run = [message];
      while (i + 1 < shown.length && blockedIds.has(shown[i + 1]!.authorId) && !revealed.has(shown[i + 1]!.id)) run.push(shown[++i]!);
      rows.push(
        <div key={`blocked-${message.id}`} className="msg-blocked" data-message-id={message.id}>
          <Icon name="shield" size={14} />
          {run.length} blocked {run.length === 1 ? "message" : "messages"} —{" "}
          <button type="button" onClick={() => setRevealed((set) => new Set([...set, ...run.map((m) => m.id)]))}>
            show
          </button>
        </div>,
      );
      previous = run.at(-1);
      continue;
    }
    rows.push(
      <MessageItem
        key={message.id}
        message={message}
        channel={channel}
        grouped={!startsGroup(message, previous)}
        perms={perms}
        ctx={ctx}
        highlight={highlight === message.id}
        mentioned={message.authorId !== meId && mentionsMe(message, channel.guildId)}
      />,
    );
    previous = message;
  }

  const atStart = !bucket.hasMore && from === 0;

  return (
    <div className="msg-list-wrap">
      <div ref={scroller} className="msg-list" onScroll={onScroll} role="log" aria-label={`Messages in ${channel.name || "this conversation"}`} aria-live="polite">
        <div ref={content} className="msg-list-content">
          {!canRead ? (
            <p className="msg-list-note">You don't have permission to read the history of this channel.</p>
          ) : atStart ? (
            header
          ) : (
            <div className="msg-list-loading" aria-hidden="true">
              {bucket.error ? (
                <button type="button" onClick={() => void loadMessages(channelId, ids.length ? { before: ids[0] } : undefined)}>
                  {bucket.error} — retry
                </button>
              ) : (
                <SkeletonMessages />
              )}
            </div>
          )}
          {rows}
          {to >= ids.length && !bucket.hasNewer && pending?.map((p) => <PendingItem key={p.nonce} pending={p} ctx={ctx} />)}
        </div>
      </div>
      {!stuck && (
        <button type="button" className="msg-present" onClick={jumpToPresent}>
          you're viewing older messages <span>jump to present</span>
        </button>
      )}
    </div>
  );
}

function SkeletonMessages() {
  return (
    <>
      {[0, 1, 2].map((i) => (
        <div key={i} className="msg-skeleton">
          <span className="msg-skeleton-avatar" />
          <span className="msg-skeleton-lines">
            <span style={{ width: `${30 + i * 15}%` }} />
            <span style={{ width: `${60 - i * 10}%` }} />
          </span>
        </div>
      ))}
    </>
  );
}

function PendingItem({ pending, ctx }: { pending: PendingMessage; ctx: ReturnType<typeof useMarkdownContext> }) {
  const me = useChat((s) => s.me);
  return (
    <article className={`msg is-pending${pending.failed ? " is-failed" : ""}`}>
      <div className="msg-row">
        <div className="msg-gutter">
          <Avatar user={me ?? undefined} size={40} />
        </div>
        <div className="msg-main">
          <header className="msg-header">
            <span className="msg-author">{nameOf(me ?? undefined)}</span>
            <span className="msg-time">{shortTime(pending.createdAt)}</span>
          </header>
          {pending.content && (
            <div className="msg-content">
              <Markdown content={pending.content} ctx={ctx} />
            </div>
          )}
          {pending.files.length > 0 && <p className="msg-pending-files">uploading {pending.files.map((f) => f.file.name).join(", ")}…</p>}
          {pending.failed && (
            <p className="msg-failed">
              couldn't send.{" "}
              <button type="button" onClick={() => attempt(() => retrySend(pending.channelId, pending.nonce))}>
                retry
              </button>{" "}
              ·{" "}
              <button type="button" onClick={() => discardPending(pending.channelId, pending.nonce)}>
                delete
              </button>
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

/** The welcome at the top of a channel's history. */
export function ChannelStart({ channel }: { channel: Channel }) {
  const label = useChat((s) => channelLabel(s, channel));
  const partner = useChat((s) => (channel.type === 1 ? s.users[channel.recipientIds.find((id) => id !== s.me?.id) ?? 0] : undefined));
  return (
    <div className="msg-start">
      {partner ? <Avatar user={partner} size={80} /> : <span className="msg-start-icon"><Icon name={channel.type === 11 ? "thread" : channel.guildId === null ? "users" : "hash"} size={36} /></span>}
      <h2 className="msg-start-title">{channel.guildId === null ? label : channel.type === 11 ? label : `Welcome to #${label}!`}</h2>
      <p className="msg-start-text">
        {partner
          ? <>This is the beginning of your direct message history with <strong>{label}</strong>.</>
          : channel.guildId === null
            ? <>Welcome to the beginning of the <strong>{label}</strong> group.</>
            : channel.type === 11
              ? <>This is the start of the thread.</>
              : <>This is the start of the #{label} channel.</>}
      </p>
    </div>
  );
}

