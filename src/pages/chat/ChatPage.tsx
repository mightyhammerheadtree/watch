// The chat: Discord's layout (server rail, channel sidebar, the channel, the
// member list) inside breeze. It needs an account; the gateway connects on
// first open and stays up while you browse the rest of breeze, so unread
// badges and calls keep working.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { navigate, openSettings, type Route } from "../../app/router";
import { useAccount } from "../../lib/account";
import { config } from "../../lib/globals";
import { ChannelType, isTextBased, type InvitePreview } from "../../lib/chat-protocol";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { apiUrl } from "./common";
import { ChannelView, ProfilePopoutHost } from "./messages";
import {
  acceptInvite,
  chatPath,
  chatStore,
  connectChat,
  fetchInvite,
  firstTextChannel,
  onDispatch,
  onGatewayReady,
  loadStaff,
  fetchSuspension,
  lastChannel,
  jumpToMessage,
  rememberChannel,
  setSidebarOpen,
  useChat,
  useChatUi,
} from "./state";
import { IncomingCallHost, startVoice, VoiceChannelView } from "./voice";
import { ConfirmHost, confirmAction } from "./shell/confirm";
import { ContextMenuHost } from "./shell/ContextMenuHost";
import { DialogHost } from "./shell/Dialogs";
import { Friends } from "./shell/Friends";
import { QuickSwitcher, useQuickSwitcherKeys } from "./shell/QuickSwitcher";
import { Rail } from "./shell/Rail";
import { Sidebar } from "./shell/Sidebar";
import "./chat.css";

type ChatRoute = Extract<Route, { name: "chat" }>;

export function ChatPage({ route }: { route: ChatRoute }) {
  const account = useAccount();
  const isStatic = config().static;
  useEffect(() => {
    // The static build has no chat gateway (or voice server) to connect to:
    // accounts are device-local there, so there is nobody to talk to.
    if (!account || isStatic) return;
    connectChat();
    startVoice();
  }, [Boolean(account), isStatic]);

  if (isStatic) {
    return (
      <Shell>
        <div className="chat-card">
          <Icon name="message-circle" size={40} />
          <h1>chat isn't in the static build</h1>
          <p>
            Chat needs a hosted breeze server for its gateway and voice. This build runs entirely in your browser —
            accounts, saves, movies, manga and music all work locally, but there is no server to relay messages
            through.
          </p>
          <Button variant="primary" onClick={() => navigate({ name: "home" })}>
            Back home
          </Button>
        </div>
      </Shell>
    );
  }

  if (!account) {
    return (
      <Shell>
        <div className="chat-card">
          <Icon name="message-circle" size={40} />
          <h1>sign in to chat</h1>
          <p>Chat uses your breeze account. Sign in or make one in Settings → Account; it takes a username and a password.</p>
          <Button variant="primary" onClick={() => openSettings("account")}>
            Open account settings
          </Button>
        </div>
      </Shell>
    );
  }
  return <Chat route={route} />;
}

function Shell({ children }: { children: ReactNode }) {
  return <div className="chat chat-empty-page">{children}</div>;
}

function Chat({ route }: { route: ChatRoute }) {
  const status = useChat((s) => s.status);
  const me = useChat((s) => s.me);
  const sidebarOpen = useChatUi((s) => s.sidebarOpen);
  const toast = useChatUi((s) => s.toast);
  const [switcher, setSwitcher] = useState(false);
  const openSwitcher = useCallback(() => setSwitcher(true), []);
  useQuickSwitcherKeys(openSwitcher);

  const space: "dm" | number = route.space && route.space !== "dm" ? Number(route.space) : "dm";
  const channelId = route.channel ? Number(route.channel) : null;
  const guild = useChat((s) => (typeof space === "number" ? s.guilds[space] : undefined));
  const channel = useChat((s) => (channelId ? s.channels[channelId] : undefined));
  const ready = status === "ready" || (status === "reconnecting" && me !== null);
  const messageId = route.message ? Number(route.message) : null;

  // A message link (#/chat/<space>/<channel>/<message>) opens the channel at the
  // message; the link's history entry becomes the channel's.
  useEffect(() => {
    if (channelId !== null && messageId !== null) jumpToMessage(channelId, messageId, space, true);
  }, [space, channelId, messageId]);

  // #/chat/<guild> without a channel opens the last one you read there, or the first.
  useEffect(() => {
    if (!ready || typeof space !== "number" || channelId || !guild) return;
    const s = chatStore.get();
    const remembered = lastChannel(space);
    const target = remembered && s.channels[remembered]?.guildId === space ? remembered : firstTextChannel(s, space);
    if (target) location.replace(`#/chat/${space}/${target}`);
  }, [ready, space, channelId, guild]);

  useEffect(() => {
    if (typeof space === "number" && channel && channel.guildId === space && channel.type !== ChannelType.VOICE) rememberChannel(space, channel.id);
  }, [space, channel]);

  // Alt+Up/Down walks the channels of the sidebar, as in Discord.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      const links = [...document.querySelectorAll<HTMLButtonElement>(".sidebar .channel-link, .sidebar .thread-link")];
      if (!links.length) return;
      event.preventDefault();
      const current = links.findIndex((el) => el.getAttribute("aria-current") === "page" || el.classList.contains("is-active"));
      const next = links[(current + (event.key === "ArrowDown" ? 1 : -1) + links.length) % links.length];
      next?.click();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // A moderator or breeze staff warned you, or staff muted you: say so plainly, with their reason.
  useEffect(
    () =>
      onDispatch((dispatch) => {
        if (dispatch.t === "WARNING_ADD") {
          const { guildId, reason } = dispatch.d;
          const from = guildId === null ? "breeze staff" : (chatStore.get().guilds[guildId]?.name ?? "a server");
          void confirmAction({ title: `A warning from ${from}`, body: reason, confirmLabel: "Got it", danger: false, notice: true });
        } else if (dispatch.t === "CHAT_MUTE_UPDATE" && dispatch.d.mute) {
          const { until, reason } = dispatch.d.mute;
          const body = `You can read, but not post, react, talk in calls or start conversations ${until ? `until ${new Date(until).toLocaleString()}` : "until staff lift it"}.${reason ? ` Reason: ${reason}` : ""}`;
          void confirmAction({ title: "breeze staff muted you", body, confirmLabel: "Got it", danger: false, notice: true });
        }
      }),
    [],
  );

  // Staff permissions load now if already connected, then with each (re)connect, so grants show up.
  useEffect(() => {
    if (chatStore.get().status === "ready") void loadStaff();
    return onGatewayReady(() => void loadStaff());
  }, []);

  if (status === "suspended") return <Suspended />;
  if (!ready) {
    return (
      <div className="chat chat-empty-page">
        <div className="chat-card">
          <span className="chat-spinner" aria-hidden="true" />
          <p>{status === "signed-out" ? "your session ended — sign in again in Settings → Account" : "connecting…"}</p>
          {status === "signed-out" && (
            <Button variant="primary" onClick={() => openSettings("account")}>
              Open account settings
            </Button>
          )}
        </div>
      </div>
    );
  }

  const openSidebar = () => setSidebarOpen(true);
  let main: ReactNode;
  if (route.invite) main = <InviteJoin code={route.invite} />;
  else if (typeof space === "number" && !guild) main = <Empty title="That server isn't available" text="You may have left it, been removed, or it was deleted." />;
  else if (channelId === null) main = space === "dm" ? <Friends onOpenSidebar={openSidebar} /> : <Empty title="No text channels" text="This server has no channels you can see yet." />;
  else if (!channel || (space === "dm" ? channel.guildId !== null : channel.guildId !== space)) main = <Empty title="That channel isn't available" text="It may have been deleted, or you can't see it." />;
  else if (channel.type === ChannelType.VOICE) main = <VoiceChannelView key={channel.id} channelId={channel.id} onOpenSidebar={openSidebar} />;
  else if (isTextBased(channel)) main = <ChannelView key={channel.id} channelId={channel.id} onOpenSidebar={openSidebar} />;
  else main = <Empty title="Pick a channel" text="" />;

  return (
    <div className={`chat${sidebarOpen ? " is-drawer-open" : ""}${status === "reconnecting" ? " is-reconnecting" : ""}`}>
      <div className="chat-nav">
        <Rail space={space} />
        <Sidebar space={route.invite ? "dm" : space} channelId={channelId} />
      </div>
      <button type="button" className="chat-drawer-scrim" aria-label="Close channels" tabIndex={-1} onClick={() => setSidebarOpen(false)} />
      <main className="chat-main">{main}</main>
      {status === "reconnecting" && <div className="chat-reconnecting">reconnecting…</div>}
      {toast && (
        <div className={`chat-toast${toast.error ? " is-error" : ""}`} role="status">
          {toast.message}
        </div>
      )}
      <ContextMenuHost />
      <ProfilePopoutHost />
      <IncomingCallHost />
      <DialogHost />
      <ConfirmHost />
      <QuickSwitcher open={switcher} onClose={() => setSwitcher(false)} />
    </div>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="chat-card">
      <Icon name="message-circle" size={36} />
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      <Button onClick={() => navigate({ name: "chat" })}>Go to Friends</Button>
    </div>
  );
}

function InviteJoin({ code }: { code: string }) {
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const member = useChat((s) => (preview ? Boolean(s.guilds[preview.guild.id]) : false));
  useEffect(() => {
    setPreview(null);
    setError("");
    fetchInvite(code).then(setPreview, (e: unknown) => setError(e instanceof Error ? e.message : "that invite doesn't work"));
  }, [code]);
  const join = async () => {
    setBusy(true);
    try {
      navigate(chatPath(await acceptInvite(code)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "couldn't join");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="chat-card invite-card">
      {error ? (
        <>
          <h2>Invite invalid</h2>
          <p>{error}</p>
          <Button onClick={() => navigate({ name: "chat" })}>Continue to breeze chat</Button>
        </>
      ) : !preview ? (
        <span className="chat-spinner" aria-hidden="true" />
      ) : (
        <>
          <span className="invite-icon">
            {preview.guild.icon ? <img src={apiUrl(preview.guild.icon)} alt="" /> : preview.guild.name.slice(0, 2)}
          </span>
          <p className="invite-by">{preview.inviter ? `${preview.inviter.displayName || preview.inviter.username} invited you to join` : "You've been invited to join"}</p>
          <h2>{preview.guild.name}</h2>
          {preview.guild.description && <p>{preview.guild.description}</p>}
          <p className="invite-counts">
            <span className="invite-dot is-online" /> {preview.onlineCount} Online <span className="invite-dot" /> {preview.memberCount} Members
          </p>
          <Button variant="primary" disabled={busy} onClick={() => (member ? navigate(chatPath(preview.guild.id)) : void join())}>
            {member ? "Go to server" : busy ? "Joining…" : "Accept Invite"}
          </Button>
        </>
      )}
    </div>
  );
}

/**
 * Barred from chat: the account is suspended, or this device or network is banned.
 * The gateway is closed, so nothing announces the end: it asks again every minute
 * (or right after a timed suspension runs out) and reconnects once it's lifted.
 */
function Suspended() {
  const [reason, setReason] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = true;
    const check = async () => {
      let wait = 60_000;
      try {
        const result = await fetchSuspension();
        if (!live) return;
        if (!result.barred) {
          chatStore.set((s) => ({ ...s, status: "connecting" }));
          connectChat();
          return;
        }
        setReason(result.barred);
        const until = result.suspension?.until ?? 0;
        if (until) wait = Math.min(wait, Math.max(until - Date.now() + 1000, 5000));
      } catch {
        if (live) setReason("you can't use chat right now");
      }
      if (live) timer = setTimeout(() => void check(), wait);
    };
    void check();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);
  return (
    <div className="chat chat-empty-page">
      <div className="chat-card">
        <Icon name="shield" size={40} />
        <h1>chat is off for you</h1>
        <p>{reason ?? "checking…"}</p>
        <p>The rest of breeze still works. If you think this is a mistake, ask whoever runs this breeze.</p>
      </div>
    </div>
  );
}
