// The small dialogs: create or join a server, invite people, create a
// channel, start a group DM. Server and channel settings have their own files.
import { useEffect, useMemo, useRef, useState, type SubmitEvent } from "react";
import { navigate } from "../../../app/router";
import { prepareImage } from "../../../lib/account";
import { ChannelType, LIMITS, RelationshipType, type Invite } from "../../../lib/chat-protocol";
import { Button } from "../../../ui/Button";
import { Dialog } from "../../../ui/Dialog";
import { Icon } from "../../../ui/Icon";
import { Select } from "../../../ui/Select";
import { Switch } from "../../../ui/Switch";
import { TextField } from "../../../ui/TextField";
import { Avatar, nameOf } from "../common";
import {
  acceptInvite,
  attempt,
  chatPath,
  closeDialog,
  createChannel,
  createGroupDm,
  createGuild,
  createInvite,
  notify,
  useChat,
  useChatUi,
} from "../state";
import { ChannelSettings } from "./ChannelSettings";
import { ServerSettings } from "./ServerSettings";
import { StaffPanel } from "./StaffPanel";

export function DialogHost() {
  const dialog = useChatUi((s) => s.dialog);
  return (
    <>
      <CreateGuildDialog open={dialog?.kind === "createGuild"} />
      <InviteDialog channelId={dialog?.kind === "invite" ? dialog.channelId : null} />
      <CreateChannelDialog request={dialog?.kind === "createChannel" ? dialog : null} />
      <CreateGroupDmDialog open={dialog?.kind === "createGroupDm"} />
      {dialog?.kind === "guildSettings" && <ServerSettings guildId={dialog.guildId} tab={dialog.tab} />}
      {dialog?.kind === "channelSettings" && <ChannelSettings channelId={dialog.channelId} tab={dialog.tab} />}
      {dialog?.kind === "staff" && <StaffPanel tab={dialog.tab} userId={dialog.userId} />}
    </>
  );
}

/** The invite code from a pasted link (…#/chat/invite/CODE), or the text itself. */
export function inviteCode(text: string): string {
  const trimmed = text.trim();
  const match = /invite\/([A-Za-z0-9]+)/.exec(trimmed);
  return match ? match[1]! : trimmed.replace(/[^A-Za-z0-9]/g, "");
}

export const inviteLink = (code: string) => `${location.origin}${location.pathname}#/chat/invite/${code}`;

function CreateGuildDialog({ open }: { open: boolean }) {
  const me = useChat((s) => s.me);
  const [mode, setMode] = useState<"create" | "join">("create");
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const [icon, setIcon] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setMode("create");
    setName(me ? `${nameOf(me)}'s server` : "");
    setLink("");
    setError("");
    setIcon(null);
  }, [open]);
  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const guildId = mode === "create" ? await createGuild(name.trim(), icon?.blob) : await acceptInvite(inviteCode(link));
      closeDialog();
      navigate(chatPath(guildId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "something went wrong");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={closeDialog} title={mode === "create" ? "Create Your Server" : "Join a Server"} width={460}>
      <form className="chat-form" onSubmit={submit}>
        {mode === "create" ? (
          <>
            <p className="chat-form-text">Your server is where you and your friends hang out. Make yours and start talking.</p>
            <button type="button" className="chat-icon-upload" onClick={() => file.current?.click()} aria-label="Upload server icon">
              {icon ? <img src={icon.url} alt="" /> : <><Icon name="image" size={24} /><span>upload</span></>}
            </button>
            <input
              ref={file}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const picked = event.target.files?.[0];
                event.target.value = "";
                if (picked) void prepareImage(picked, 256, 256).then((blob) => setIcon({ blob, url: URL.createObjectURL(blob) }), (e: unknown) => setError(String(e)));
              }}
            />
            <label className="chat-field">
              <span className="chat-field-label">Server name</span>
              <TextField value={name} maxLength={LIMITS.guildName} onChange={(event) => setName(event.target.value)} autoFocus />
            </label>
          </>
        ) : (
          <>
            <p className="chat-form-text">Enter an invite below to join an existing server.</p>
            <label className="chat-field">
              <span className="chat-field-label">Invite link</span>
              <TextField value={link} placeholder="…#/chat/invite/hTKzmak or hTKzmak" onChange={(event) => setLink(event.target.value)} autoFocus />
            </label>
          </>
        )}
        {error && <p className="chat-form-error">{error}</p>}
        <div className="chat-dialog-actions">
          <Button variant="plain" onClick={() => setMode(mode === "create" ? "join" : "create")}>
            {mode === "create" ? "Have an invite? Join a server" : "Create a server instead"}
          </Button>
          <Button type="submit" variant="primary" disabled={busy || (mode === "create" ? !name.trim() : !inviteCode(link))}>
            {mode === "create" ? "Create" : "Join Server"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

const EXPIRY = [
  { value: "1800", label: "30 minutes" },
  { value: "3600", label: "1 hour" },
  { value: "21600", label: "6 hours" },
  { value: "43200", label: "12 hours" },
  { value: "86400", label: "1 day" },
  { value: "604800", label: "7 days" },
  { value: "0", label: "Never" },
];
const USES = [
  { value: "0", label: "No limit" },
  { value: "1", label: "1 use" },
  { value: "5", label: "5 uses" },
  { value: "10", label: "10 uses" },
  { value: "25", label: "25 uses" },
  { value: "50", label: "50 uses" },
  { value: "100", label: "100 uses" },
];

function InviteDialog({ channelId }: { channelId: number | null }) {
  const channel = useChat((s) => (channelId ? s.channels[channelId] : undefined));
  const guild = useChat((s) => (channel?.guildId ? s.guilds[channel.guildId] : undefined));
  const [invite, setInvite] = useState<Invite | null>(null);
  const [maxAge, setMaxAge] = useState("604800");
  const [maxUses, setMaxUses] = useState("0");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const make = (age: string, uses: string) => {
    if (!channelId) return;
    setError("");
    createInvite(channelId, { maxAge: Number(age), maxUses: Number(uses) }).then(setInvite, (e: unknown) => setError(e instanceof Error ? e.message : "couldn't create an invite"));
  };
  useEffect(() => {
    setInvite(null);
    setCopied(false);
    if (channelId) make(maxAge, maxUses);
  }, [channelId]);
  const link = invite ? inviteLink(invite.code) : "";
  const copy = () => {
    if (!link) return;
    void navigator.clipboard?.writeText(link).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => notify(new Error("couldn't copy; select the link and copy it")),
    );
  };
  return (
    <Dialog open={channelId !== null} onClose={closeDialog} title={`Invite friends to ${guild?.name ?? "the server"}`} width={460}>
      <div className="chat-form">
        <p className="chat-form-text">Send a server invite link to a friend. It opens #{channel?.name ?? ""}.</p>
        <div className="invite-link">
          <TextField value={link} readOnly aria-label="Invite link" onFocus={(event) => event.currentTarget.select()} />
          <Button variant="primary" onClick={copy} disabled={!link}>
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        {error && <p className="chat-form-error">{error}</p>}
        <div className="invite-options">
          <label className="chat-field">
            <span className="chat-field-label">Expire after</span>
            <Select label="Expire after" value={maxAge} options={EXPIRY} onChange={(v) => { setMaxAge(v); make(v, maxUses); }} />
          </label>
          <label className="chat-field">
            <span className="chat-field-label">Max number of uses</span>
            <Select label="Max number of uses" value={maxUses} options={USES} onChange={(v) => { setMaxUses(v); make(maxAge, v); }} />
          </label>
        </div>
        <p className="chat-form-note">
          {invite?.expiresAt ? `This link expires ${new Date(invite.expiresAt).toLocaleString()}.` : "This link never expires."}
        </p>
      </div>
    </Dialog>
  );
}

function CreateChannelDialog({ request }: { request: { guildId: number; parentId: number | null; type: number } | null }) {
  const [type, setType] = useState<number>(ChannelType.TEXT);
  const [name, setName] = useState("");
  const [priv, setPriv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const category = useChat((s) => (request?.parentId ? s.channels[request.parentId] : undefined));
  useEffect(() => {
    if (!request) return;
    setType(request.type);
    setName("");
    setPriv(false);
    setError("");
  }, [request]);
  if (!request) return <Dialog open={false} onClose={closeDialog} title="Create Channel">{null}</Dialog>;
  const isCategory = type === ChannelType.CATEGORY;
  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      const channel = await createChannel(request.guildId, { name: name.trim(), type: type as ChannelType, parentId: isCategory ? null : request.parentId, private: priv });
      closeDialog();
      if (!isCategory && channel.type !== ChannelType.VOICE) navigate(chatPath(request.guildId, channel.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "couldn't create the channel");
    } finally {
      setBusy(false);
    }
  };
  const kinds: { type: number; label: string; text: string; icon: "hash" | "volume-high" | "megaphone" }[] = [
    { type: ChannelType.TEXT, label: "Text", text: "Send messages, images, GIFs, emoji, opinions and puns", icon: "hash" },
    { type: ChannelType.VOICE, label: "Voice", text: "Hang out together with voice, video and screen share", icon: "volume-high" },
    { type: ChannelType.ANNOUNCEMENT, label: "Announcement", text: "Important updates for people in and out of the server", icon: "megaphone" },
  ];
  return (
    <Dialog open onClose={closeDialog} title={isCategory ? "Create Category" : "Create Channel"} width={460}>
      <form className="chat-form" onSubmit={submit}>
        {category && <p className="chat-form-text">in {category.name}</p>}
        {!isCategory && (
          <fieldset className="channel-kinds">
            <legend className="chat-field-label">Channel type</legend>
            {kinds.map((kind) => (
              <label key={kind.type} className={`channel-kind${type === kind.type ? " is-active" : ""}`}>
                <input type="radio" name="channel-type" checked={type === kind.type} onChange={() => setType(kind.type)} />
                <Icon name={kind.icon} size={22} />
                <span>
                  <strong>{kind.label}</strong>
                  <small>{kind.text}</small>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <label className="chat-field">
          <span className="chat-field-label">{isCategory ? "Category name" : "Channel name"}</span>
          <TextField value={name} maxLength={LIMITS.channelName} placeholder={isCategory ? "New Category" : type === ChannelType.VOICE ? "General" : "new-channel"} onChange={(event) => setName(event.target.value)} autoFocus />
        </label>
        <div className="chat-switch-row">
          <span>
            <strong><Icon name="lock" size={14} /> Private {isCategory ? "Category" : "Channel"}</strong>
            <small>Only you (and people you add in its permissions) can see it.</small>
          </span>
          <Switch label="Private" checked={priv} onChange={setPriv} />
        </div>
        {error && <p className="chat-form-error">{error}</p>}
        <div className="chat-dialog-actions">
          <Button variant="plain" onClick={closeDialog}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
            Create {isCategory ? "Category" : "Channel"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function CreateGroupDmDialog({ open }: { open: boolean }) {
  const relationships = useChat((s) => s.relationships);
  const users = useChat((s) => s.users);
  const [picked, setPicked] = useState<number[]>([]);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (open) {
      setPicked([]);
      setQuery("");
    }
  }, [open]);
  const friends = useMemo(
    () =>
      Object.values(relationships)
        .filter((r) => r.type === RelationshipType.FRIEND)
        .map((r) => users[r.userId] ?? r.user)
        .filter((u) => !query || u.username.includes(query.toLowerCase()) || nameOf(u).toLowerCase().includes(query.toLowerCase()))
        .sort((a, b) => nameOf(a).localeCompare(nameOf(b))),
    [relationships, users, query],
  );
  const toggle = (id: number) => setPicked((list) => (list.includes(id) ? list.filter((p) => p !== id) : list.length >= LIMITS.groupDmRecipients ? list : [...list, id]));
  const create = () =>
    attempt(async () => {
      const channelId = await createGroupDm(picked);
      closeDialog();
      navigate(chatPath("dm", channelId));
    });
  return (
    <Dialog open={open} onClose={closeDialog} title="Select Friends" width={440}>
      <div className="chat-form">
        <p className="chat-form-text">You can add {LIMITS.groupDmRecipients - picked.length} more friends.</p>
        <TextField icon="search" value={query} placeholder="type the username of a friend" onChange={(event) => setQuery(event.target.value)} autoFocus />
        <ul className="pick-list">
          {friends.map((u) => (
            <li key={u.id}>
              <label className="pick-row">
                <Avatar user={u} size={32} />
                <span className="pick-name">
                  {nameOf(u)} <small>{u.username}</small>
                </span>
                <input type="checkbox" checked={picked.includes(u.id)} onChange={() => toggle(u.id)} />
              </label>
            </li>
          ))}
          {friends.length === 0 && <p className="chat-form-note">Add friends first; group DMs are for friends.</p>}
        </ul>
        <div className="chat-dialog-actions">
          <Button variant="plain" onClick={closeDialog}>Cancel</Button>
          <Button variant="primary" disabled={!picked.length} onClick={create}>
            {picked.length > 1 ? "Create Group DM" : "Create DM"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
