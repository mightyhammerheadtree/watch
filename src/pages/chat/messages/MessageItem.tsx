// One message: avatar and header (or a compact follow-up), reply preview,
// content or the inline editor, attachments, link previews, reactions, the
// thread chip, and the hover toolbar with its menu. System messages get their
// own one-line layout.
import { memo, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { formatRoute, navigate } from "../../../app/router";
import { MessageType, Permission, has, parseCustomReaction, type Attachment, type Channel, type Message, type Poll } from "../../../lib/chat-protocol";
import { Icon } from "../../../ui/Icon";
import { apiUrl, Avatar, formatDuration, nameOf } from "../common";
import { confirmAction, promptForm, promptText } from "../shell/confirm";
import {
  addReaction,
  attempt,
  chatPath,
  chatStore,
  clearReactions,
  createThread,
  deleteMessage,
  editMessage,
  fetchReactionUsers,
  jumpToMessage,
  markUnread,
  reportMessage,
  openMenu,
  openProfile,
  openThread,
  removeReaction,
  setPinned,
  useChat,
  useMemberColor,
  type MenuEntry,
} from "../state";
import { setEditing, setReply, useComposer } from "./context";
import { decodeMentions, encodeMentions } from "./tokens";
import { EmojiPicker } from "./EmojiPicker";
import { emojiByChar } from "./emoji";
import { isJumbo, Markdown, mediaLinks, type MarkdownContext } from "./markdown";
import { renderTwemojiText } from "./Twemoji";
import { votePoll, endPoll } from "../state";
import { userMenuEntries } from "./userMenu";

export const GROUP_MS = 7 * 60_000;

export const fullDate = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" });
export const shortTime = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export function headerTime(ms: number): string {
  const date = new Date(ms);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (date.toDateString() === today.toDateString()) return `Today at ${shortTime(ms)}`;
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday at ${shortTime(ms)}`;
  return `${date.toLocaleDateString()} ${shortTime(ms)}`;
}

const isUserMessage = (m: Message) => m.type === MessageType.DEFAULT || m.type === MessageType.REPLY || m.type === MessageType.POLL;

/** Starts a new group: different author, a reply, a system message, a new day, or 7 minutes apart. */
export function startsGroup(message: Message, previous: Message | undefined): boolean {
  if (!previous || !isUserMessage(message) || !isUserMessage(previous)) return true;
  if (message.type === MessageType.REPLY) return true;
  if (message.authorId !== previous.authorId) return true;
  if (new Date(message.createdAt).toDateString() !== new Date(previous.createdAt).toDateString()) return true;
  return message.createdAt - previous.createdAt > GROUP_MS;
}

const formatSize = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

type Props = {
  message: Message;
  channel: Channel;
  grouped: boolean;
  perms: number;
  ctx: MarkdownContext;
  highlight: boolean;
  mentioned: boolean;
  /** Within a thread panel or search results: no thread chip, no toolbar. */
  bare?: boolean;
};

export const MessageItem = memo(function MessageItem({ message, channel, grouped, perms, ctx, highlight, mentioned, bare = false }: Props) {
  const guildId = channel.guildId;
  const author = useChat((s) => s.users[message.authorId]);
  const member = useChat((s) => (guildId === null ? undefined : s.members[guildId]?.[message.authorId]));
  const meId = useChat((s) => s.me?.id ?? 0);
  const reactionsEnabled = useChat((s) => s.features.reactions);
  const color = useMemberColor(guildId, message.authorId);
  const editing = useComposer((s) => s.editing?.messageId === message.id);
  const [picker, setPicker] = useState<DOMRect | null>(null);
  const name = nameOf(author, member);

  if (!isUserMessage(message)) return <SystemMessage message={message} channel={channel} ctx={ctx} name={name} />;

  const mine = message.authorId === meId;
  const canManage = channel.guildId !== null && has(perms, Permission.MANAGE_MESSAGES);
  const canReact = reactionsEnabled && has(perms, Permission.ADD_REACTIONS);
  const canThread = !bare && channel.guildId !== null && channel.type !== 11 && has(perms, Permission.CREATE_THREADS) && !message.threadId;
  const canSend = has(perms, Permission.SEND_MESSAGES) || has(perms, Permission.SEND_MESSAGES_IN_THREADS);

  const remove = (skipConfirm: boolean) => {
    if (skipConfirm) return attempt(() => deleteMessage(channel.id, message.id));
    void confirmAction({ title: "Delete Message", body: "Are you sure you want to delete this message?", confirmLabel: "Delete" }).then(
      (ok) => ok && attempt(() => deleteMessage(channel.id, message.id)),
    );
  };

  const startThread = () =>
    void promptText({ title: "Create Thread", label: "Thread name", value: decodeMentions(message.content, channel.id).slice(0, 60).replace(/\s+/g, " ") || "New thread", confirmLabel: "Create", maxLength: 100 }).then(
      (threadName) =>
        threadName &&
        attempt(async () => {
          const thread = await createThread(channel.id, threadName, message.id);
          openThread(thread.id);
        }),
    );

  const menuEntries = (): MenuEntry[] => {
    const entries: MenuEntry[] = [];
    if (canReact) entries.push({ label: "Add Reaction", icon: "smile", onSelect: () => setPicker(new DOMRect(window.innerWidth / 2, window.innerHeight / 2, 0, 0)) });
    if (mine && (message.type === MessageType.DEFAULT || message.type === MessageType.REPLY)) entries.push({ label: "Edit Message", icon: "pencil", onSelect: () => setEditing({ channelId: channel.id, messageId: message.id }) });
    if (canSend) entries.push({ label: "Reply", icon: "reply", onSelect: () => setReply(channel.id, message.id, true) });
    if (canThread) entries.push({ label: "Create Thread", icon: "thread", onSelect: startThread });
    if (canManage || channel.guildId === null) {
      entries.push({ label: message.pinned ? "Unpin Message" : "Pin Message", icon: "pin", onSelect: () => attempt(() => setPinned(channel.id, message.id, !message.pinned)) });
    }
    entries.push({ separator: true });
    if (message.content) entries.push({ label: "Copy Text", icon: "copy", onSelect: () => void navigator.clipboard?.writeText(message.content).catch(() => {}) });
    entries.push({
      label: "Copy Message Link",
      icon: "link",
      onSelect: () =>
        void navigator.clipboard
          ?.writeText(`${location.origin}${location.pathname}${formatRoute({ name: "chat", space: String(channel.guildId ?? "dm"), channel: String(channel.id), message: String(message.id) })}`)
          .catch(() => {}),
    });
    entries.push({ label: "Mark Unread", icon: "bell", onSelect: () => markUnread(channel.id, message.id) });
    if (canManage && message.reactions.length) entries.push({ label: "Remove All Reactions", icon: "x", danger: true, onSelect: () => attempt(() => clearReactions(channel.id, message.id)) });
    if (mine || canManage) entries.push({ label: "Delete Message", icon: "trash", danger: true, onSelect: () => remove(false) });
    if (!mine) {
      const inServer = channel.guildId !== null;
      entries.push({
        label: "Report Message",
        icon: "flag",
        danger: true,
        onSelect: () =>
          void promptForm({
            title: "Report Message",
            body: inServer ? "The server's moderators will see this message and your reason." : "breeze staff will see this message, the conversation around it, and your reason.",
            label: "What's wrong with it?",
            confirmLabel: "Report",
            maxLength: 512,
            checks: inServer ? [{ key: "staff", label: "Also send to breeze staff", hint: "For things beyond this server: threats, illegal content, raids." }] : undefined,
          }).then(
            (answer) =>
              answer?.text &&
              attempt(() => reportMessage(channel.id, message.id, answer.text, answer.checks.staff === true), inServer && !answer.checks.staff ? "reported to the moderators" : "reported to breeze staff"),
          ),
      });
    }
    return entries;
  };

  const onAuthor = (event: MouseEvent<HTMLElement>) => openProfile(message.authorId, guildId, event.currentTarget.getBoundingClientRect());
  const onAuthorMenu = (event: MouseEvent) => {
    event.stopPropagation();
    openMenu(event, userMenuEntries(message.authorId, guildId));
  };

  const cls = [
    "msg",
    grouped ? "is-grouped" : "",
    mentioned ? "is-mention" : "",
    highlight ? "is-highlight" : "",
    editing ? "is-editing" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <article className={cls} data-message-id={message.id} onContextMenu={(event) => openMenu(event, menuEntries())}>
      {message.reply !== undefined && <ReplyPreview message={message} channel={channel} ctx={ctx} />}
      <div className="msg-row">
        <div className="msg-gutter">
          {grouped ? (
            <time className="msg-compact-time" dateTime={new Date(message.createdAt).toISOString()} title={fullDate(message.createdAt)}>
              {shortTime(message.createdAt)}
            </time>
          ) : (
            <button type="button" className="msg-avatar" onClick={onAuthor} onContextMenu={onAuthorMenu} aria-label={`${name}'s profile`}>
              <Avatar user={author} size={40} />
            </button>
          )}
        </div>
        <div className="msg-main">
          {!grouped && (
            <header className="msg-header">
              <button type="button" className="msg-author" style={color ? { color } : undefined} onClick={onAuthor} onContextMenu={onAuthorMenu}>
                {name}
              </button>
              <time className="msg-time" dateTime={new Date(message.createdAt).toISOString()} title={fullDate(message.createdAt)}>
                {headerTime(message.createdAt)}
              </time>
            </header>
          )}
          {editing ? (
            <EditBox message={message} channel={channel} />
          ) : (
            message.content && message.type !== MessageType.POLL && (
              <div className={`msg-content${isJumbo(message.content) ? " is-jumbo" : ""}`}>
                <Markdown content={message.content} ctx={ctx} />
                {message.editedAt > 0 && (
                  <span className="msg-edited" title={fullDate(message.editedAt)}>
                    {" "}
                    (edited)
                  </span>
                )}
              </div>
            )
          )}
          {message.poll && (
            <PollCard
              poll={message.poll}
              channelId={channel.id}
              messageId={message.id}
              canVote={canSend}
              canEnd={mine || canManage}
            />
          )}
          {message.attachments.length > 0 && <Attachments list={message.attachments} />}
          {has(perms, Permission.EMBED_LINKS) && message.content && <LinkPreviews content={message.content} />}
          {message.reactions.length > 0 && (
            <Reactions message={message} channel={channel} canReact={canReact} onAdd={(rect) => setPicker(rect)} />
          )}
          {!bare && message.threadId > 0 && <ThreadChip threadId={message.threadId} />}
        </div>
      </div>
      {!bare && !editing && (
        <div className="msg-toolbar" role="toolbar" aria-label="Message actions">
          {canReact && (
            <button type="button" title="Add Reaction" onClick={(event) => setPicker(event.currentTarget.getBoundingClientRect())}>
              <Icon name="smile" size={18} />
            </button>
          )}
          {canSend && (
            <button type="button" title="Reply" onClick={() => setReply(channel.id, message.id, true)}>
              <Icon name="reply" size={18} />
            </button>
          )}
          {canThread && (
            <button type="button" title="Create Thread" onClick={startThread}>
              <Icon name="thread" size={18} />
            </button>
          )}
          {mine && (message.type === MessageType.DEFAULT || message.type === MessageType.REPLY) && (
            <button type="button" title="Edit" onClick={() => setEditing({ channelId: channel.id, messageId: message.id })}>
              <Icon name="pencil" size={18} />
            </button>
          )}
          {(mine || canManage) && (
            <button type="button" title="Delete (shift-click skips the question)" className="is-danger" onClick={(event) => remove(event.shiftKey)}>
              <Icon name="trash" size={18} />
            </button>
          )}
          <button type="button" title="More" onClick={(event) => openMenu({ clientX: event.clientX, clientY: event.clientY, preventDefault() {} }, menuEntries())}>
            <Icon name="more" size={18} />
          </button>
        </div>
      )}
      {picker && (
        <EmojiPicker
          anchor={picker}
          guildId={guildId}
          perms={perms}
          onClose={() => setPicker(null)}
          onPick={(emoji) => {
            setPicker(null);
            attempt(() => addReaction(channel.id, message.id, emoji.reaction));
          }}
        />
      )}
    </article>
  );
});

function ReplyPreview({ message, channel, ctx }: { message: Message; channel: Channel; ctx: MarkdownContext }) {
  const reply = message.reply;
  const author = useChat((s) => (reply ? s.users[reply.authorId] : undefined));
  const member = useChat((s) => (reply && channel.guildId !== null ? s.members[channel.guildId]?.[reply.authorId] : undefined));
  const color = useMemberColor(channel.guildId, reply?.authorId ?? 0);
  if (!reply) {
    return (
      <div className="msg-reply is-missing">
        <span className="msg-reply-spine" />
        <span className="msg-reply-text">Original message was deleted</span>
      </div>
    );
  }
  return (
    <div className="msg-reply">
      <span className="msg-reply-spine" />
      <Avatar user={author} size={16} />
      <span className="msg-reply-name" style={color ? { color } : undefined}>
        {message.mentions.includes(reply.authorId) ? "@" : ""}
        {nameOf(author, member)}
      </span>
      <button type="button" className="msg-reply-text" onClick={() => jumpToMessage(channel.id, reply.id, channel.guildId ?? "dm")}>
        {reply.content ? <Markdown content={reply.content} ctx={ctx} compact /> : <em>{reply.attachments ? "Click to see attachment" : "Click to see message"}</em>}
      </button>
    </div>
  );
}

function EditBox({ message, channel }: { message: Message; channel: Channel }) {
  const [text, setText] = useState(() => decodeMentions(message.content, channel.id));
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 400)}px`;
  }, [text]);
  const save = () => {
    const content = encodeMentions(text.trim(), channel.id);
    setEditing(null);
    if (content === message.content) return;
    if (!content && !message.attachments.length) {
      void confirmAction({ title: "Delete Message", body: "An empty message is deleted. Delete it?", confirmLabel: "Delete" }).then(
        (ok) => ok && attempt(() => deleteMessage(channel.id, message.id)),
      );
      return;
    }
    attempt(() => editMessage(channel.id, message.id, content));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setEditing(null);
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      save();
    }
  };
  return (
    <div className="msg-edit">
      <textarea ref={ref} className="msg-edit-field" value={text} rows={1} maxLength={2000} onChange={(event) => setText(event.target.value)} onKeyDown={onKeyDown} />
      <p className="msg-edit-hint">
        escape to <button type="button" onClick={() => setEditing(null)}>cancel</button> · enter to <button type="button" onClick={save}>save</button>
      </p>
    </div>
  );
}

function Attachments({ list }: { list: Attachment[] }) {
  const [lightbox, setLightbox] = useState<Attachment | null>(null);
  const media = list.filter((a) => a.contentType.startsWith("image/") || a.contentType.startsWith("video/"));
  const others = list.filter((a) => !media.includes(a));
  return (
    <div className="msg-attachments">
      {media.length > 0 && (
        <div className={`msg-media count-${Math.min(media.length, 4)}`}>
          {media.map((a) => (
            <Spoilered key={a.id} spoiler={a.spoiler}>
              {a.contentType.startsWith("image/") ? (
                <button type="button" className="msg-image" onClick={() => setLightbox(a)} aria-label={`Open ${a.filename}`}>
                  <img
                    src={apiUrl(a.url)}
                    alt={a.filename}
                    loading="lazy"
                    width={a.width || undefined}
                    height={a.height || undefined}
                    style={a.width && a.height ? { aspectRatio: `${a.width} / ${a.height}` } : undefined}
                  />
                </button>
              ) : (
                <video className="msg-video" src={apiUrl(a.url)} controls preload="metadata" style={a.width && a.height ? { aspectRatio: `${a.width} / ${a.height}` } : undefined} />
              )}
            </Spoilered>
          ))}
        </div>
      )}
      {others.map((a) => (
        <Spoilered key={a.id} spoiler={a.spoiler}>
          {a.contentType.startsWith("audio/") ? (
            <div className="msg-file is-audio">
              <Icon name="music" size={22} />
              <div className="msg-file-text">
                <a href={apiUrl(a.url)} target="_blank" rel="noopener noreferrer" className="msg-file-name">{a.filename}</a>
                <span className="msg-file-size">{formatSize(a.size)}</span>
                <audio src={apiUrl(a.url)} controls preload="none" />
              </div>
            </div>
          ) : (
            <div className="msg-file">
              <Icon name="file" size={28} />
              <div className="msg-file-text">
                <a href={apiUrl(a.url)} target="_blank" rel="noopener noreferrer" className="msg-file-name">{a.filename}</a>
                <span className="msg-file-size">{formatSize(a.size)}</span>
              </div>
              <a className="msg-file-download" href={apiUrl(a.url)} download={a.filename} aria-label={`Download ${a.filename}`}>
                <Icon name="download" size={18} />
              </a>
            </div>
          )}
        </Spoilered>
      ))}
      {lightbox && <Lightbox attachment={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}

function Spoilered({ spoiler, children }: { spoiler: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(!spoiler);
  if (shown) return <>{children}</>;
  return (
    <button type="button" className="msg-spoiler-cover" onClick={() => setShown(true)}>
      <span className="msg-spoiler-blur" aria-hidden="true">{children}</span>
      <span className="msg-spoiler-label">SPOILER</span>
    </button>
  );
}

function Lightbox({ attachment, onClose }: { attachment: Attachment; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className="chat-lightbox" role="dialog" aria-label={attachment.filename} onClick={onClose}>
      <img src={apiUrl(attachment.url)} alt={attachment.filename} onClick={(event) => event.stopPropagation()} />
      <a className="chat-lightbox-open" href={apiUrl(attachment.url)} target="_blank" rel="noopener noreferrer" onClick={(event) => event.stopPropagation()}>
        Open original
      </a>
    </div>
  );
}

function LinkPreviews({ content }: { content: string }) {
  const links = mediaLinks(content);
  if (!links.length) return null;
  return (
    <div className="msg-media count-1">
      {links.map((link) =>
        link.kind === "image" ? (
          <PreviewImage key={link.url} url={link.url} />
        ) : (
          <video key={link.url} className="msg-video" src={link.url} controls preload="metadata" />
        ),
      )}
    </div>
  );
}

/** A linked image; a link that isn't one after all shows nothing rather than a broken frame. */
function PreviewImage({ url }: { url: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <a className="msg-image" href={url} target="_blank" rel="noopener noreferrer">
      <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
    </a>
  );
}

function ReactionEmoji({ emoji }: { emoji: string }) {
  const custom = parseCustomReaction(emoji);
  if (custom) return <img className="reaction-emoji" src={apiUrl(`/api/chat/emojis/${custom.id}`)} alt={`:${custom.name}:`} draggable={false} />;
  return <span className="reaction-emoji">{emoji}</span>;
}

function Reactions({ message, channel, canReact, onAdd }: { message: Message; channel: Channel; canReact: boolean; onAdd: (rect: DOMRect) => void }) {
  const [who, setWho] = useState<Record<string, string>>({});
  const loadWho = (emoji: string) => {
    if (who[emoji]) return;
    void fetchReactionUsers(channel.id, message.id, emoji)
      .then((users) => {
        const names = users.slice(0, 6).map((u) => nameOf(u));
        const more = users.length > 6 ? ` and ${users.length - 6} others` : "";
        const custom = parseCustomReaction(emoji);
        const label = custom ? `:${custom.name}:` : `:${emojiByChar(emoji)?.name ?? "emoji"}:`;
        setWho((map) => ({ ...map, [emoji]: `${names.join(", ")}${more} reacted with ${label}` }));
      })
      .catch(() => {});
  };
  return (
    <div className="msg-reactions">
      {message.reactions.map((r) => (
        <button
          key={r.emoji}
          type="button"
          className={`reaction${r.me ? " is-mine" : ""}`}
          title={who[r.emoji] ?? ""}
          onPointerEnter={() => loadWho(r.emoji)}
          onFocus={() => loadWho(r.emoji)}
          aria-pressed={r.me}
          onClick={() => attempt(() => (r.me ? removeReaction(channel.id, message.id, r.emoji) : addReaction(channel.id, message.id, r.emoji)))}
        >
          <ReactionEmoji emoji={r.emoji} />
          <span className="reaction-count">{r.count}</span>
        </button>
      ))}
      {canReact && (
        <button type="button" className="reaction is-add" aria-label="Add reaction" onClick={(event) => onAdd(event.currentTarget.getBoundingClientRect())}>
          <Icon name="smile" size={16} />
        </button>
      )}
    </div>
  );
}

function ThreadChip({ threadId }: { threadId: number }) {
  const thread = useChat((s) => s.channels[threadId]);
  if (!thread) return null;
  return (
    <button type="button" className="msg-thread" onClick={() => openThread(thread.id)}>
      <Icon name="thread" size={16} />
      <span className="msg-thread-name">{thread.name}</span>
      <span className="msg-thread-count">
        {thread.messageCount} {thread.messageCount === 1 ? "message" : "messages"}
      </span>
    </button>
  );
}

function SystemMessage({ message, channel, ctx, name }: { message: Message; channel: Channel; ctx: MarkdownContext; name: string }) {
  const target = useChat((s) => s.users[message.mentions[0] ?? 0]);
  const author = <strong className="msg-system-name">{name}</strong>;
  let icon: "user-plus" | "x" | "pencil" | "pin" | "thread" | "volume-high" | "arrow-right" | "shield" | "bell" = "arrow-right";
  let body: ReactNode = null;
  switch (message.type) {
    case MessageType.MEMBER_JOIN:
      icon = "arrow-right";
      body = <>{author} joined the server.</>;
      break;
    case MessageType.RECIPIENT_ADD:
      icon = "user-plus";
      body = <>{author} added <strong className="msg-system-name">{nameOf(target)}</strong> to the group.</>;
      break;
    case MessageType.RECIPIENT_REMOVE:
      icon = "x";
      body = target && target.id !== message.authorId ? <>{author} removed <strong className="msg-system-name">{nameOf(target)}</strong> from the group.</> : <>{author} left the group.</>;
      break;
    case MessageType.CHANNEL_NAME_CHANGE:
      icon = "pencil";
      body = <>{author} changed the group name: <strong>{message.content || "(none)"}</strong></>;
      break;
    case MessageType.PIN:
      icon = "pin";
      body = (
        <>
          {author} pinned{" "}
          <button type="button" className="msg-system-link" onClick={() => jumpToMessage(channel.id, Number(message.content), channel.guildId ?? "dm")}>
            a message
          </button>{" "}
          to this channel.
        </>
      );
      break;
    case MessageType.THREAD_CREATED:
      icon = "thread";
      body = <>{author} started a thread: <strong>{message.content}</strong></>;
      break;
    case MessageType.CALL:
      icon = "volume-high";
      body = <>{author} started a call.</>;
      break;
    case MessageType.AUTOMOD_ACTION: {
      icon = "shield";
      let alert: { reason?: string; channelId?: number; content?: string; timeoutSeconds?: number } = {};
      try {
        alert = JSON.parse(message.content) as typeof alert;
      } catch {
        // an older or hand-made alert: show nothing extra
      }
      const where = alert.channelId ? chatStore.get().channels[alert.channelId] : undefined;
      body = (
        <>
          AutoMod blocked a message from {author}
          {where && <> in #{where.name}</>}: it had {alert.reason ?? "something not allowed"}
          {alert.timeoutSeconds ? `, so they're timed out for ${formatDuration(alert.timeoutSeconds)}` : ""}.
          {alert.content && <blockquote className="msg-automod-quote">{alert.content}</blockquote>}
        </>
      );
      break;
    }
    case MessageType.REMINDER:
      icon = "bell";
      body = (
        <>
          Reminder for {author}: <Markdown content={message.content} ctx={ctx} compact />
        </>
      );
      break;
    default:
      body = <Markdown content={message.content} ctx={ctx} />;
  }
  return (
    <article className={`msg is-system${message.type === MessageType.REMINDER && message.mentions.includes(chatStore.get().me?.id ?? -1) ? " is-mentioned" : ""}`} data-message-id={message.id}>
      <div className="msg-row">
        <div className="msg-gutter">
          <Icon name={icon} size={16} className="msg-system-icon" />
        </div>
        <div className="msg-main msg-system-text">
          {body}{" "}
          <time className="msg-time" title={fullDate(message.createdAt)}>
            {headerTime(message.createdAt)}
          </time>
        </div>
      </div>
    </article>
  );
}
function PollCard({
  poll,
  channelId,
  messageId,
  canVote,
  canEnd,
}: {
  poll: Poll;
  channelId: number;
  messageId: number;
  canVote: boolean;
  canEnd: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!poll.expiresAt || poll.endedAt || poll.expiresAt <= now) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [poll.endedAt, poll.expiresAt, now]);
  const ended = poll.endedAt > 0 || (poll.expiresAt > 0 && poll.expiresAt <= now);
  const multiple = poll.allowMulti;
  const deadline = poll.expiresAt ? ` · ${ended ? "ended" : `ends ${new Date(poll.expiresAt).toLocaleString()}`}` : "";
  return (
    <section className={`poll-card${ended ? " is-ended" : ""}`} aria-label={`Poll: ${poll.question}`}>
      <h3 className="poll-question">{renderTwemojiText(poll.question)}</h3>
      <p className="poll-meta">{multiple ? "Select all that apply" : "Choose one"} · {poll.totalVotes} {poll.totalVotes === 1 ? "vote" : "votes"}{deadline}</p>
      <div className="poll-answers">
        {poll.answers.map((answer) => {
          const percent = poll.totalVotes ? Math.round((answer.votes / poll.totalVotes) * 100) : 0;
          return (
            <button
              type="button"
              key={answer.id}
              className={`poll-answer${answer.me ? " is-selected" : ""}`}
              disabled={ended || !canVote}
              aria-pressed={answer.me}
              onClick={() => attempt(() => votePoll(channelId, messageId, answer.id))}
            >
              <span className="poll-answer-label">{renderTwemojiText(answer.text)}</span>
              <span className="poll-answer-meter" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
              <span className="poll-answer-count">{percent}% · {answer.votes}</span>
            </button>
          );
        })}
      </div>
      {canEnd && !ended && <button className="poll-end" type="button" onClick={() => attempt(() => endPoll(channelId, messageId))}>End poll</button>}
      {ended && <p className="poll-closed">Poll closed</p>}
    </section>
  );
}
