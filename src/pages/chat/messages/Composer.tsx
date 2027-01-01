// The message box: auto-growing text, Enter to send, attachments (button,
// paste, drop), the reply bar, autocomplete for @people, #channels and
// :emoji:, slash commands with option hints (commands.ts), the emoji picker,
// typing indicator, slowmode and the reasons you can't send.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { ChannelType, LIMITS, Permission, has, type Channel, type Emoji } from "../../../lib/chat-protocol";
import { Icon } from "../../../ui/Icon";
import { apiUrl, Avatar, nameOf } from "../common";
import {
  addReaction,
  ChatApiError,
  channelLabel,
  chatStore,
  clearTyping,
  createPoll,
  isBlocked,
  loadMembers,
  notify,
  rolesOf,
  sendMessage,
  sendTyping,
  useChat,
  useTypingUsers,
} from "../state";
import { PollDialog } from "./PollDialog";
import { activeOption, availableCommands, findCommand, parseOptions, peopleHere, splitCommand, type Command } from "./commands";
import { composerStore, currentChannel, setEditing, setReply, useComposer } from "./context";
import { searchEmoji } from "./emoji";
import { EmojiPicker } from "./EmojiPicker";
import { encodeMentions } from "./tokens";

type Draft = { file: File; spoiler: boolean; width: number; height: number; preview: string };

/** `from`: where in the text the accepted suggestion starts replacing (default: the @/#/: trigger). */
type Suggestion = { key: string; label: string; detail?: string; insert: string; icon?: React.ReactNode; from?: number };

/** Measures an image or video so the message reserves its space before it loads. */
async function measure(file: File): Promise<{ width: number; height: number }> {
  if (file.type.startsWith("image/")) {
    try {
      const bitmap = await createImageBitmap(file);
      const size = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return size;
    } catch {
      return { width: 0, height: 0 };
    }
  }
  if (file.type.startsWith("video/")) {
    return new Promise((resolve) => {
      const video = document.createElement("video");
      const url = URL.createObjectURL(file);
      const done = (size: { width: number; height: number }) => {
        URL.revokeObjectURL(url);
        resolve(size);
      };
      video.preload = "metadata";
      video.onloadedmetadata = () => done({ width: video.videoWidth, height: video.videoHeight });
      video.onerror = () => done({ width: 0, height: 0 });
      video.src = url;
    });
  }
  return { width: 0, height: 0 };
}

// Drafts survive switching channels (not reloads), like Discord.
const drafts = new Map<number, string>();

export function Composer({ channel, perms }: { channel: Channel; perms: number }) {
  const channelId = channel.id;
  const [text, setText] = useState(() => drafts.get(channelId) ?? "");
  const [files, setFiles] = useState<Draft[]>([]);
  const [picker, setPicker] = useState<DOMRect | null>(null);
  const [caret, setCaret] = useState(0);
  const [selected, setSelected] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [slowUntil, setSlowUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const field = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const reply = useComposer((s) => s.reply[channelId]);
  const insert = useComposer((s) => (s.insert?.channelId === channelId ? s.insert : null));
  const replyMessage = useChat((s) => (reply ? s.messages[channelId]?.byId[reply.messageId] : undefined));
  const replyAuthor = useChat((s) => (replyMessage ? s.users[replyMessage.authorId] : undefined));
  const meId = useChat((s) => s.me?.id ?? 0);
  const label = useChat((s) => channelLabel(s, channel));
  const timeoutUntil = useChat((s) => (channel.guildId !== null && s.me ? (s.members[channel.guildId]?.[s.me.id]?.timeoutUntil ?? 0) : 0));
  const chatMute = useChat((s) => s.chatMute);
  const features = useChat((s) => s.features);
  const dmBlocked = useChat((s) => {
    if (channel.type !== ChannelType.DM) return false;
    const other = channel.recipientIds.find((id) => id !== s.me?.id);
    return other !== undefined && isBlocked(s, other);
  });
  const typing = useTypingUsers(channelId);
  const users = useChat((s) => s.users);
  const guildMembers = useChat((s) => (channel.guildId === null ? undefined : s.members[channel.guildId]));
  const typingNames = useMemo(() => typing.map((id) => nameOf(users[id], guildMembers?.[id])), [typing, users, guildMembers]);

  useEffect(() => {
    currentChannel.id = channelId;
    return () => {
      if (currentChannel.id === channelId) currentChannel.id = 0;
    };
  }, [channelId]);

  useEffect(() => {
    if (channel.guildId !== null) void loadMembers(channel.guildId).catch(() => {});
  }, [channel.guildId]);

  useEffect(() => {
    drafts.set(channelId, text);
  }, [channelId, text]);

  useEffect(() => () => files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview)), []);

  // Text inserted from elsewhere (Mention in a user menu) goes in at the caret.
  useEffect(() => {
    if (!insert) return;
    const el = field.current;
    const at = el?.selectionStart ?? text.length;
    const next = text.slice(0, at) + insert.text + text.slice(at);
    setText(next);
    composerStore.set((s) => ({ ...s, insert: null }));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + insert.text.length, at + insert.text.length);
    });
  }, [insert]);

  // Where the caret goes after a programmatic change; applied before paint so typing right after lands there.
  const pendingCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 50 * 16)}px`;
    if (pendingCaret.current !== null) {
      el.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }
  }, [text]);

  // Focus follows the channel and a new reply.
  useEffect(() => field.current?.focus({ preventScroll: true }), [channelId, reply?.messageId]);

  // Slowmode and timeout countdowns tick once a second only while running.
  useEffect(() => {
    const until = Math.max(slowUntil, timeoutUntil);
    if (until <= Date.now()) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [slowUntil, timeoutUntil]);

  // A chat-wide mute shows its end time, so one wake-up when it runs out is enough.
  useEffect(() => {
    const left = (chatMute?.until ?? 0) - Date.now();
    if (left <= 0 || left > 2 ** 31 - 1) return;
    const timer = setTimeout(() => setNow(Date.now()), left);
    return () => clearTimeout(timer);
  }, [chatMute?.until]);

  const isThread = channel.type === ChannelType.THREAD;
  const canSend = has(perms, isThread ? Permission.SEND_MESSAGES_IN_THREADS : Permission.SEND_MESSAGES);
  const canAttach = has(perms, Permission.ATTACH_FILES);
  const uploadOff = !features.images && !features.files ? "image and file uploads are turned off right now" : !features.images ? "image uploads are turned off right now" : !features.files ? "file uploads are turned off right now" : "";
  const hasBlockedAttachment = files.some(({ file }) => file.type.startsWith("image/") ? !features.images : !features.files);
  const timedOut = timeoutUntil > now;
  const muted = chatMute && (!chatMute.until || chatMute.until > now) ? chatMute : null;
  const blocker = muted
    ? `breeze staff muted you ${muted.until ? `until ${new Date(muted.until).toLocaleString()}` : "until they lift it"}${muted.reason ? ` — ${muted.reason}` : ""}`
    : dmBlocked
      ? "you can't message someone you blocked, or who blocked you"
      : timedOut
        ? `you're timed out for ${Math.ceil((timeoutUntil - now) / 60_000)} more minute(s)`
        : !canSend
          ? "you don't have permission to send messages in this channel"
          : null;
  const slowLeft = Math.max(0, Math.ceil((slowUntil - now) / 1000));

  // ---- autocomplete ----
  const before = text.slice(0, caret);
  const trigger = /(^|\s)([@#:])([^\s@#:]{0,32})$/.exec(before);
  const slash = useSlash(before, channel);
  const mentionSuggestions = useSuggestions(trigger?.[2] ?? null, trigger?.[3] ?? "", channel, perms);
  const suggestions = slash.suggestions.length || slash.ownsOption ? slash.suggestions : mentionSuggestions;
  useEffect(() => setSelected(0), [trigger?.[2], trigger?.[3], slash.key]);

  const accept = (suggestion: Suggestion) => {
    const startAt = suggestion.from ?? (trigger ? caret - trigger[2]!.length - trigger[3]!.length : caret);
    const next = text.slice(0, startAt) + suggestion.insert + text.slice(caret);
    const position = startAt + suggestion.insert.length;
    pendingCaret.current = position;
    setText(next);
    setCaret(position);
  };

  // ---- files ----
  const addFiles = async (list: FileList | File[]) => {
    if (!canAttach) {
      notify(new Error("you can't attach files here"));
      return;
    }
    const incoming = [...list];
    const room = LIMITS.attachments - files.length;
    if (incoming.length > room) notify(new Error(`up to ${LIMITS.attachments} files per message`));
    const accepted: Draft[] = [];
    for (const file of incoming.slice(0, room)) {
      if (file.size > LIMITS.attachmentBytes) {
        notify(new Error(`"${file.name}" is over ${LIMITS.attachmentBytes / 1024 / 1024} MB`));
        continue;
      }
      if (file.type.startsWith("image/") ? !features.images : !features.files) {
        notify(new Error(file.type.startsWith("image/") ? "image uploads are turned off right now" : "file uploads are turned off right now"));
        continue;
      }
      const size = await measure(file);
      accepted.push({ file, spoiler: false, ...size, preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : "" });
    }
    setFiles((current) => [...current, ...accepted]);
  };

  const removeFile = (index: number) =>
    setFiles((current) => {
      const draft = current[index];
      if (draft?.preview) URL.revokeObjectURL(draft.preview);
      return current.filter((_, i) => i !== index);
    });

  // ---- sending ----
  const send = () => {
    if (blocker || slowLeft) return;
    if (hasBlockedAttachment) {
      notify(new Error(uploadOff || "one of these uploads is turned off right now"));
      return;
    }
    const typed = text.trim();
    const typedCommand = splitCommand(typed);
    const command = typedCommand ? findCommand(typedCommand.name, channel) : undefined;
    if (command && typedCommand) return void runCommand(command, typedCommand.rest);
    const content = encodeMentions(typed, channelId);
    if (!content && !files.length) return;
    if ([...content].length > LIMITS.messageLength) {
      notify(new Error(`messages are up to ${LIMITS.messageLength} characters`));
      return;
    }
    deliver(content, typed);
  };

  /** Sends `content` with the attached files and the reply; puts `draft` back if the server refuses it. */
  const deliver = (content: string, draft: string): Promise<number | undefined> => {
    const outgoing = files.map(({ file, spoiler, width, height }) => ({ file, spoiler, width, height }));
    files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
    setText("");
    setFiles([]);
    setReply(channelId, null);
    clearTyping(channelId);
    const rateLimit = channel.rateLimit;
    if (rateLimit && !has(perms, Permission.MANAGE_MESSAGES) && !has(perms, Permission.MANAGE_CHANNELS)) setSlowUntil(Date.now() + rateLimit * 1000);
    return sendMessage(channelId, content, { replyTo: reply?.messageId, mentionReply: reply?.mention, files: outgoing }).then(
      (message) => message?.id,
      (error: unknown) => {
        notify(error instanceof Error ? error : new Error("couldn't send"));
        // AutoMod or a permission refused it: the text comes back to fix (attachments are gone, they'd need re-picking).
        if (error instanceof ChatApiError && error.status === 403) setText((current) => current || draft);
        return undefined;
      },
    );
  };

  const runCommand = async (command: Command, rest: string) => {
    const parsed = parseOptions(command, rest, channel);
    if ("error" in parsed) {
      notify(new Error(parsed.error));
      return;
    }
    const typed = text;
    setText("");
    try {
      const result = await command.run({ channel, state: chatStore.get() }, parsed.values);
      if (result?.send) {
        const id = await deliver(encodeMentions(result.send, channelId), typed);
        if (id) for (const emoji of result.reactions ?? []) await addReaction(channelId, id, emoji).catch(() => {});
      }
      if (result?.poll) {
        if (!features.polls) throw new Error("polls are turned off right now");
        await createPoll(channelId, result.poll);
      }
      if (result?.notice) notify(result.notice);
      if (result?.navigate) location.hash = result.navigate;
    } catch (error) {
      notify(error instanceof Error ? error : new Error("that command failed"));
      setText((current) => current || typed);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggestions.length) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setSelected((i) => (i + (event.key === "ArrowDown" ? 1 : -1) + suggestions.length) % suggestions.length);
        return;
      }
      if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) {
        event.preventDefault();
        accept(suggestions[selected]!);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
      return;
    }
    if (event.key === "Escape" && reply) {
      event.preventDefault();
      event.stopPropagation();
      setReply(channelId, null);
      return;
    }
    if (event.key === "ArrowUp" && !text) {
      // Edit your last message, as in Discord.
      const bucket = chatStore.get().messages[channelId];
      const last = bucket?.ids
        .slice()
        .reverse()
        .map((id) => bucket.byId[id]!)
        .find((m) => m.authorId === meId && (m.type === 0 || m.type === 19));
      if (last) {
        event.preventDefault();
        setEditing({ channelId, messageId: last.id });
      }
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = [...event.clipboardData.files];
    if (pasted.length) {
      event.preventDefault();
      void addFiles(pasted);
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files.length) void addFiles(event.dataTransfer.files);
  };

  const length = [...text].length;
  const placeholder = blocker ?? (slowLeft ? `slowmode is on — wait ${slowLeft}s` : `Message ${channel.guildId === null ? "@" : channel.type === ChannelType.THREAD ? "" : "#"}${label}`);

  return (
    <div
      className={`composer${dragging ? " is-dragging" : ""}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      {slash.hint}
      {suggestions.length > 0 && (
        <ul className="composer-suggest" role="listbox" aria-label="Suggestions">
          {suggestions.map((s, i) => (
            <li key={s.key} role="option" aria-selected={i === selected}>
              <button
                type="button"
                className={i === selected ? "is-active" : undefined}
                onPointerEnter={() => setSelected(i)}
                onPointerDown={(event) => {
                  event.preventDefault();
                  accept(s);
                }}
              >
                {s.icon}
                <span className="composer-suggest-label">{s.label}</span>
                {s.detail && <span className="composer-suggest-detail">{s.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {reply && (
        <div className="composer-reply">
          <span>
            Replying to <strong>{nameOf(replyAuthor)}</strong>
          </span>
          {replyMessage && replyMessage.authorId !== meId && (
            <button type="button" className={`composer-mention${reply.mention ? " is-on" : ""}`} onClick={() => setReply(channelId, reply.messageId, !reply.mention)} aria-pressed={reply.mention}>
              <Icon name="at-sign" size={14} /> {reply.mention ? "on" : "off"}
            </button>
          )}
          <button type="button" className="composer-reply-close" aria-label="Cancel reply" onClick={() => setReply(channelId, null)}>
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
      {files.length > 0 && (
        <div className="composer-files">
          {files.map((draft, i) => (
            <div key={i} className={`composer-file${draft.spoiler ? " is-spoiler" : ""}`}>
              {draft.preview ? <img src={draft.preview} alt="" /> : <Icon name="file" size={36} />}
              <span className="composer-file-name">{draft.file.name}</span>
              <div className="composer-file-actions">
                <button
                  type="button"
                  title={draft.spoiler ? "Unmark spoiler" : "Mark as spoiler"}
                  aria-pressed={draft.spoiler}
                  onClick={() => setFiles((list) => list.map((f, j) => (j === i ? { ...f, spoiler: !f.spoiler } : f)))}
                >
                  <Icon name="spoiler" size={16} />
                </button>
                <button type="button" title="Remove" className="is-danger" onClick={() => removeFile(i)}>
                  <Icon name="trash" size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className={`composer-box${blocker ? " is-disabled" : ""}`}>
        <button type="button" className="composer-icon" aria-label="Upload a file" title={uploadOff || (canAttach ? "Upload a file" : "you can't attach files here")} disabled={!canAttach || Boolean(uploadOff) || Boolean(blocker)} onClick={() => fileInput.current?.click()}>
          <Icon name="plus" size={20} />
        </button>
        <button type="button" className="composer-icon" aria-label="Create a poll" title={features.polls ? "Create a poll" : "polls are turned off right now"} disabled={!features.polls || Boolean(blocker) || slowLeft > 0} onClick={() => setPollOpen(true)}>
          <Icon name="poll" size={20} />
        </button>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files) void addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <textarea
          ref={field}
          className="composer-field"
          rows={1}
          value={text}
          placeholder={placeholder}
          aria-label={placeholder}
          disabled={Boolean(blocker)}
          onChange={(event) => {
            setText(event.target.value);
            setCaret(event.target.selectionStart);
            if (event.target.value.trim()) sendTyping(channelId);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />
        {length > LIMITS.messageLength - 200 && (
          <span className={`composer-count${length > LIMITS.messageLength ? " is-over" : ""}`}>{LIMITS.messageLength - length}</span>
        )}
        <button type="button" className="composer-icon" aria-label="Choose an emoji" disabled={Boolean(blocker)} onClick={(event) => setPicker(event.currentTarget.getBoundingClientRect())}>
          <Icon name="smile" size={20} />
        </button>
        <button type="button" className="composer-icon composer-send" aria-label="Send" disabled={Boolean(blocker) || slowLeft > 0 || (!text.trim() && !files.length)} onClick={send}>
          <Icon name="send" size={18} />
        </button>
      </div>
      <div className="composer-under" aria-live="polite">
        {typingNames.length > 0 && (
          <span className="composer-typing">
            <span className="typing-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            {typingNames.length === 1 ? (
              <><strong>{typingNames[0]}</strong> is typing…</>
            ) : typingNames.length === 2 ? (
              <><strong>{typingNames[0]}</strong> and <strong>{typingNames[1]}</strong> are typing…</>
            ) : typingNames.length === 3 ? (
              <><strong>{typingNames[0]}</strong>, <strong>{typingNames[1]}</strong> and <strong>{typingNames[2]}</strong> are typing…</>
            ) : (
              <>Several people are typing…</>
            )}
          </span>
        )}
        {channel.rateLimit > 0 && <span className="composer-slow">slowmode {slowLeft ? `· ${slowLeft}s` : "is on"}</span>}
      </div>
      <PollDialog
        open={pollOpen}
        onClose={() => setPollOpen(false)}
        onCreate={(poll) => createPoll(channelId, poll)}
      />
      {picker && (
        <EmojiPicker
          anchor={picker}
          guildId={channel.guildId}
          perms={perms}
          onClose={() => setPicker(null)}
          onPick={(emoji) => {
            const el = field.current;
            const at = el?.selectionStart ?? text.length;
            const piece = emoji.text.startsWith("<") ? `:${emoji.text.split(":")[1]}:` : emoji.text;
            setText(text.slice(0, at) + piece + text.slice(at));
            setPicker(null);
            requestAnimationFrame(() => {
              el?.focus();
              el?.setSelectionRange(at + piece.length, at + piece.length);
            });
          }}
        />
      )}
    </div>
  );
}

/**
 * Slash command state for the text before the caret: the command list while
 * the name is being typed, then the option hint, and suggestions for the
 * option the caret is on (people, roles, channels, choices, durations).
 */
function useSlash(before: string, channel: Channel): { suggestions: Suggestion[]; hint: React.ReactNode; ownsOption: boolean; key: string } {
  const members = useChat((s) => (channel.guildId === null ? undefined : s.members[channel.guildId]));
  const users = useChat((s) => s.users);
  const roles = useChat((s) => (channel.guildId === null ? undefined : s.roles));
  const channels = useChat((s) => s.channels);
  const relationships = useChat((s) => s.relationships);
  const guild = useChat((s) => (channel.guildId === null ? undefined : s.guilds[channel.guildId]));
  return useMemo(() => {
    const none = { suggestions: [], hint: null, ownsOption: false, key: "" };
    const typed = splitCommand(before);
    if (!typed) return none;
    const s = chatStore.get();
    // Still typing the name: the commands that start with it.
    if (!/\s/.test(before)) {
      // A complete option-less name (/flip) leaves the list, so Enter runs it.
      const list = availableCommands(channel, s).filter((c) => c.name.startsWith(typed.name) && !(c.name === typed.name && !c.options.length));
      return {
        suggestions: list.slice(0, 25).map((c) => ({
          key: `/${c.name}`,
          label: `/${c.name}`,
          detail: c.description,
          insert: `/${c.name}${c.options.length ? " " : ""}`,
          from: 0,
          icon: <span className="composer-suggest-slash">/</span>,
        })),
        hint: null,
        ownsOption: false,
        key: `name:${typed.name}`,
      };
    }
    const command = findCommand(typed.name, channel, s);
    if (!command) return none;
    const index = activeOption(command, typed.rest);
    const option = command.options[index];
    const hint = (
      <div className="composer-command" aria-live="polite">
        <strong>/{command.name}</strong>
        {command.options.map((o, i) => (
          <span key={o.name} className={`composer-command-option${i === index ? " is-active" : ""}`}>
            {o.required ? o.name : `[${o.name}]`}
          </span>
        ))}
        <span className="composer-command-help">{option ? option.description : command.description}</span>
      </div>
    );
    const word = /(\S*)$/.exec(typed.rest)![1]!;
    const from = before.length - word.length;
    const q = word.replace(/^[@#]/, "").toLowerCase();
    let suggestions: Suggestion[] = [];
    if (option?.type === "user") {
      suggestions = peopleHere(channel, s)
        .filter((u) => !q || u.username.includes(q) || u.displayName.toLowerCase().includes(q) || (members?.[u.id]?.nick ?? "").toLowerCase().includes(q))
        .slice(0, 8)
        .map((u) => ({ key: `u${u.id}`, label: nameOf(u, members?.[u.id]), detail: u.username, insert: `${u.username} `, from, icon: <Avatar user={u} size={24} /> }));
    } else if (option?.type === "role" && channel.guildId !== null) {
      suggestions = rolesOf(s, channel.guildId)
        .filter((r) => !r.everyone && r.name.toLowerCase().includes(q))
        .slice(0, 8)
        .map((r) => ({ key: `r${r.id}`, label: r.name, detail: "role", insert: `${r.name} `, from, icon: <Icon name="at-sign" size={18} /> }));
    } else if (option?.type === "channel") {
      suggestions = Object.values(channels)
        .filter((c) => c.guildId === channel.guildId && c.guildId !== null && (c.type === ChannelType.TEXT || c.type === ChannelType.ANNOUNCEMENT) && c.name.includes(q))
        .slice(0, 8)
        .map((c) => ({ key: `c${c.id}`, label: c.name, insert: `#${c.name} `, from, icon: <Icon name="hash" size={18} /> }));
    } else if (option?.type === "choice") {
      suggestions = (option.choices ?? []).filter((c) => c.startsWith(q)).map((c) => ({ key: c, label: c, insert: `${c} `, from }));
    } else if (option?.type === "duration") {
      const presets = command.name === "slowmode" ? ["off", "5s", "30s", "1m", "10m", "1h"] : ["10m", "1h", "1d", "1w"];
      suggestions = presets.filter((p) => p.startsWith(q)).map((p) => ({ key: p, label: p, insert: `${p} `, from }));
    }
    // Before anything is typed for an optional option, Enter should run the command, not pick a suggestion.
    if (!word && !option?.required) suggestions = [];
    // The last option already holds a value (typed out in full, or picked): Enter runs the command
    // instead of picking the same thing again.
    if (option && index === command.options.length - 1 && suggestions.length) {
      const parsed = parseOptions(command, typed.rest, channel, s);
      const complete = !("error" in parsed) && parsed.values[option.name] !== undefined;
      if (complete && (!word || suggestions.some((sg) => sg.insert.trim().toLowerCase() === word.toLowerCase()))) suggestions = [];
    }
    return { suggestions, hint, ownsOption: Boolean(option && option.type !== "text"), key: `${command.name}:${index}:${word}` };
    // The selected slices make the list follow the store; the values themselves are read through chatStore.get().
  }, [before, channel, members, users, roles, channels, relationships, guild]);
}

function useSuggestions(kind: string | null, query: string, channel: Channel, perms: number): Suggestion[] {
  const users = useChat((s) => s.users);
  const members = useChat((s) => (channel.guildId === null ? undefined : s.members[channel.guildId]));
  const relationships = useChat((s) => s.relationships);
  const allRoles = useChat((s) => s.roles);
  const roles = useMemo(() => (channel.guildId === null ? [] : Object.values(allRoles).filter((r) => r.guildId === channel.guildId)), [allRoles, channel.guildId]);
  const channels = useChat((s) => s.channels);
  const emojis = useChat((s) => s.emojis);
  return useMemo(() => {
    if (!kind) return [];
    const q = query.toLowerCase();
    if (kind === "@") {
      const ids =
        channel.guildId !== null
          ? Object.keys(members ?? {}).map(Number)
          : [...new Set([...channel.recipientIds, ...Object.values(relationships).filter((r) => r.type === 1).map((r) => r.userId)])];
      const people: Suggestion[] = ids
        .map((id) => users[id])
        .filter((u): u is NonNullable<typeof u> => Boolean(u))
        .filter((u) => !q || u.username.includes(q) || u.displayName.toLowerCase().includes(q) || (members?.[u.id]?.nick ?? "").toLowerCase().includes(q))
        .slice(0, 8)
        .map((u) => ({ key: `u${u.id}`, label: nameOf(u, members?.[u.id]), detail: u.username, insert: `@${u.username} `, icon: <Avatar user={u} size={24} /> }));
      const everyone = has(perms, Permission.MENTION_EVERYONE) && channel.guildId !== null;
      const roleList: Suggestion[] = roles
        .filter((r) => !r.everyone && (r.mentionable || everyone) && r.name.toLowerCase().includes(q))
        .slice(0, 5)
        .map((r) => ({ key: `r${r.id}`, label: `@${r.name}`, detail: "role", insert: `@${r.name} `, icon: <Icon name="at-sign" size={18} /> }));
      const special: Suggestion[] = everyone
        ? (["everyone", "here"] as const)
            .filter((w) => w.startsWith(q))
            .map((w) => ({ key: w, label: `@${w}`, detail: w === "everyone" ? "notify everyone who can see this channel" : "notify everyone online", insert: `@${w} ` }))
        : [];
      return [...people, ...roleList, ...special].slice(0, 10);
    }
    if (kind === "#") {
      if (channel.guildId === null) return [];
      return Object.values(channels)
        .filter((c) => c.guildId === channel.guildId && (c.type === ChannelType.TEXT || c.type === ChannelType.ANNOUNCEMENT) && c.name.includes(q))
        .slice(0, 10)
        .map((c) => ({ key: `c${c.id}`, label: c.name, insert: `#${c.name} `, icon: <Icon name="hash" size={18} /> }));
    }
    if (kind === ":" && q.length >= 2) {
      const external = has(perms, Permission.USE_EXTERNAL_EMOJIS);
      const custom: Suggestion[] = Object.values(emojis)
        .filter((e: Emoji) => (e.guildId === channel.guildId || external) && e.name.toLowerCase().includes(q))
        .slice(0, 5)
        .map((e) => ({ key: `e${e.id}`, label: `:${e.name}:`, insert: `:${e.name}: `, icon: <img className="composer-suggest-emoji" src={apiUrl(e.url)} alt="" /> }));
      const unicode: Suggestion[] = searchEmoji(q, 10).map((e) => ({ key: e.char, label: `:${e.name}:`, insert: `${e.char} `, icon: <span className="composer-suggest-char">{e.char}</span> }));
      return [...custom, ...unicode].slice(0, 10);
    }
    return [];
  }, [kind, query, channel, perms, users, members, relationships, roles, channels, emojis]);
}

