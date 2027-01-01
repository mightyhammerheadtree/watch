// What opens from a channel's header: pinned messages, the thread list, the
// thread side panel, and search results.
import { useEffect, useState } from "react";
import { Permission, has, type Channel, type ChatUser, type Message } from "../../../lib/chat-protocol";
import { Icon } from "../../../ui/Icon";
import { IconButton } from "../../../ui/IconButton";
import { Avatar, nameOf } from "../common";
import {
  attempt,
  chatStore,
  fetchArchivedThreads,
  fetchPins,
  jumpToMessage,
  openSearch,
  openThread,
  searchMessages,
  setPinned,
  updateChannel,
  useChannelPerms,
  useChat,
  useChatUi,
  useThreads,
} from "../state";
import { Composer } from "./Composer";
import { useMarkdownContext } from "./context";
import { Markdown, relativeTime } from "./markdown";
import { MessageItem, headerTime } from "./MessageItem";
import { ChannelStart, MessageList } from "./MessageList";
import { Popover } from "./Popover";

export function PinsPopout({ channel, anchor, onClose }: { channel: Channel; anchor: DOMRect; onClose: () => void }) {
  const [pins, setPins] = useState<(Message & { author: ChatUser })[] | null>(null);
  const perms = useChannelPerms(channel.id);
  const ctx = useMarkdownContext(channel.guildId);
  const canUnpin = channel.guildId === null || has(perms, Permission.MANAGE_MESSAGES);
  const lastPinAt = channel.lastPinAt;
  useEffect(() => {
    void fetchPins(channel.id).then(setPins, () => setPins([]));
  }, [channel.id, lastPinAt]);
  return (
    <Popover anchor={anchor} placement="below" onClose={onClose} className="chat-panel-pop" label="Pinned messages">
      <header className="chat-pop-head">
        <Icon name="pin" size={18} /> Pinned Messages
      </header>
      <div className="chat-pop-list">
        {pins === null ? (
          <p className="chat-pop-empty">loading…</p>
        ) : pins.length === 0 ? (
          <p className="chat-pop-empty">This channel doesn't have any pinned messages… yet.</p>
        ) : (
          pins.map((m) => (
            <div key={m.id} className="pin">
              <div className="pin-head">
                <Avatar user={m.author} size={24} />
                <strong>{nameOf(m.author)}</strong>
                <span className="pin-time">{headerTime(m.createdAt)}</span>
                <span className="pin-actions">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      jumpToMessage(channel.id, m.id, channel.guildId ?? "dm");
                    }}
                  >
                    jump
                  </button>
                  {canUnpin && (
                    <button type="button" aria-label="Unpin" onClick={() => attempt(async () => {
                      await setPinned(channel.id, m.id, false);
                      setPins((list) => list?.filter((p) => p.id !== m.id) ?? null);
                    })}>
                      <Icon name="x" size={14} />
                    </button>
                  )}
                </span>
              </div>
              <div className="pin-content">
                <Markdown content={m.content || (m.attachments.length ? `*${m.attachments.length} attachment${m.attachments.length === 1 ? "" : "s"}*` : "")} ctx={ctx} />
              </div>
            </div>
          ))
        )}
      </div>
    </Popover>
  );
}

export function ThreadsPopout({ channel, anchor, onClose }: { channel: Channel; anchor: DOMRect; onClose: () => void }) {
  const active = useThreads(channel.id);
  const [archived, setArchived] = useState<Channel[] | null>(null);
  const [tab, setTab] = useState<"active" | "archived">("active");
  useEffect(() => {
    if (tab === "archived" && archived === null) void fetchArchivedThreads(channel.id).then(setArchived, () => setArchived([]));
  }, [tab, archived, channel.id]);
  const list = tab === "active" ? active : (archived ?? []);
  return (
    <Popover anchor={anchor} placement="below" onClose={onClose} className="chat-panel-pop" label="Threads">
      <header className="chat-pop-head">
        <Icon name="thread" size={18} /> Threads
        <span className="chat-pop-tabs">
          <button type="button" className={tab === "active" ? "is-active" : undefined} onClick={() => setTab("active")}>
            active
          </button>
          <button type="button" className={tab === "archived" ? "is-active" : undefined} onClick={() => setTab("archived")}>
            archived
          </button>
        </span>
      </header>
      <div className="chat-pop-list">
        {list.length === 0 ? (
          <p className="chat-pop-empty">{tab === "archived" && archived === null ? "loading…" : `no ${tab} threads`}</p>
        ) : (
          list.map((thread) => (
            <button
              key={thread.id}
              type="button"
              className="thread-row"
              onClick={() => {
                onClose();
                if (thread.archived) {
                  // Opening an archived thread brings it back into the store.
                  chatStore.set((s) => ({ ...s, channels: { ...s.channels, [thread.id]: thread } }));
                }
                openThread(thread.id);
              }}
            >
              <Icon name="thread" size={16} />
              <span className="thread-row-name">{thread.name}</span>
              <span className="thread-row-meta">
                {thread.messageCount} messages · {relativeTime(thread.createdAt)}
              </span>
            </button>
          ))
        )}
      </div>
    </Popover>
  );
}

export function ThreadPanel({ threadId }: { threadId: number }) {
  const thread = useChat((s) => s.channels[threadId]);
  const perms = useChannelPerms(threadId);
  const meId = useChat((s) => s.me?.id ?? 0);
  if (!thread) return null;
  const canManage = has(perms, Permission.MANAGE_THREADS) || thread.ownerId === meId;
  return (
    <aside className="side-panel thread-panel" aria-label={`Thread ${thread.name}`}>
      <header className="side-panel-head">
        <Icon name="thread" size={18} />
        <span className="side-panel-title">{thread.name}</span>
        {thread.archived && <span className="side-panel-badge">archived</span>}
        {canManage && (
          <IconButton
            icon={thread.archived ? "rotate-cw" : "inbox"}
            label={thread.archived ? "Unarchive" : "Archive"}
            size="sm"
            iconSize={16}
            onClick={() => attempt(() => updateChannel(thread.id, { archived: !thread.archived }))}
          />
        )}
        <IconButton icon="x" label="Close thread" size="sm" iconSize={16} onClick={() => openThread(null)} />
      </header>
      <MessageList key={thread.id} channel={thread} perms={perms} header={<ChannelStart channel={thread} />} />
      <Composer key={`c${thread.id}`} channel={thread} perms={perms} />
    </aside>
  );
}

export function SearchPanel({ channel }: { channel: Channel }) {
  const search = useChatUi((s) => s.search);
  const [result, setResult] = useState<{ total: number; messages: (Message & { author: ChatUser })[] } | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const ctx = useMarkdownContext(channel.guildId);
  useEffect(() => setOffset(0), [search?.query]);
  useEffect(() => {
    if (!search) return;
    let live = true;
    setError("");
    setResult(null);
    const parsed = parseQuery(search.query);
    searchMessages({ ...parsed, guildId: search.guildId ?? undefined, channelId: search.channelId ?? undefined, offset })
      .then((r) => live && setResult(r))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "search failed"));
    return () => {
      live = false;
    };
  }, [search, offset]);
  if (!search) return null;
  return (
    <aside className="side-panel search-panel" aria-label="Search results">
      <header className="side-panel-head">
        <Icon name="search" size={18} />
        <span className="side-panel-title">{result ? `${result.total} ${result.total === 1 ? "result" : "results"}` : "searching…"}</span>
        <IconButton icon="x" label="Close search" size="sm" iconSize={16} onClick={() => openSearch(null)} />
      </header>
      <div className="search-results">
        {error && <p className="chat-pop-empty">{error}</p>}
        {result?.messages.map((m) => {
          const where = chatStore.get().channels[m.channelId] ?? channel;
          return (
            <div key={m.id} className="search-hit">
              <div className="search-hit-channel">#{where.name || "conversation"}</div>
              <MessageItem message={m} channel={where} grouped={false} perms={0} ctx={ctx} highlight={false} mentioned={false} bare />
              <button type="button" className="search-hit-jump" onClick={() => jumpToMessage(m.channelId, m.id, where.guildId ?? "dm")}>
                jump
              </button>
            </div>
          );
        })}
        {result && result.total > offset + result.messages.length && (
          <button type="button" className="search-more" onClick={() => setOffset((o) => o + 25)}>
            next page
          </button>
        )}
        {offset > 0 && (
          <button type="button" className="search-more" onClick={() => setOffset((o) => Math.max(0, o - 25))}>
            previous page
          </button>
        )}
      </div>
    </aside>
  );
}

/** Discord-style filters typed into the search box: from:username has:image|file|link. */
export function parseQuery(raw: string): { query: string; authorId?: number; has?: "file" | "image" | "link" } {
  let query = raw;
  let authorId: number | undefined;
  let hasFilter: "file" | "image" | "link" | undefined;
  query = query.replace(/\bfrom:@?([a-zA-Z0-9_]{3,20})\b/, (_m, name: string) => {
    const user = Object.values(chatStore.get().users).find((u) => u.username === name.toLowerCase());
    if (user) authorId = user.id;
    return "";
  });
  query = query.replace(/\bhas:(file|image|link)\b/, (_m, kind: "file" | "image" | "link") => {
    hasFilter = kind;
    return "";
  });
  return { query: query.trim(), ...(authorId ? { authorId } : {}), ...(hasFilter ? { has: hasFilter } : {}) };
}
