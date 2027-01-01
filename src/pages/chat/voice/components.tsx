// Voice and video UI: the voice channel stage, the bar in the sidebar while
// you're connected, who's in each voice channel, DM call buttons and strip,
// and the incoming-call card.
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { navigate } from "../../../app/router";
import { ChannelType, Permission, has, type VoiceState } from "../../../lib/chat-protocol";
import { Button } from "../../../ui/Button";
import { Icon, type IconName } from "../../../ui/Icon";
import { IconButton } from "../../../ui/IconButton";
import { Select } from "../../../ui/Select";
import { appStorage } from "../../../lib/storage";
import { Avatar, nameOf } from "../common";
import { userMenuEntries } from "../messages/userMenu";
import { Popover } from "../messages/Popover";
import { channelLabel, chatPath, chatStore, openMenu, useChannelPerms, useChat, voiceUsers, type MenuEntry } from "../state";
import {
  clearVoiceError,
  declineCall,
  joinVoice,
  leaveVoice,
  listDevices,
  setDevice,
  setLocalMute,
  setUserVolume,
  startCall,
  toggleDeafen,
  toggleMute,
  toggleScreenShare,
  toggleVideo,
  useVoice,
  voiceStore,
} from "./controller";
import { tone } from "./tones";
import "./voice.css";

const useCallUsers = (channelId: number): VoiceState[] => useChat((s) => voiceUsers(s, channelId));

/** Per-user volume and "mute for me", for people in your call. */
export function voiceMenuEntries(userId: number): MenuEntry[] {
  const v = voiceStore.get();
  const s = chatStore.get();
  if (userId === s.me?.id || v.channelId === null || s.voiceStates[userId]?.channelId !== v.channelId) return [];
  const current = v.userVolumes[userId] ?? 100;
  return [
    { separator: true },
    {
      label: `User Volume (${current}%)`,
      submenu: [25, 50, 75, 100, 125, 150, 200].map((percent) => ({ label: `${percent}%`, checked: percent === current, onSelect: () => setUserVolume(userId, percent) })),
    },
    { label: "Mute for me", checked: Boolean(v.localMutes[userId]), onSelect: () => setLocalMute(userId, !voiceStore.get().localMutes[userId]) },
  ];
}

const openUserMenu = (event: React.MouseEvent, userId: number, guildId: number | null) => openMenu(event, [...userMenuEntries(userId, guildId), ...voiceMenuEntries(userId)]);

// ---- video ----

function Video({ stream, mirrored = false, contain = false }: { stream: MediaStream; mirrored?: boolean; contain?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    return () => {
      el.srcObject = null;
    };
  }, [stream]);
  return <video ref={ref} className={`voice-video${mirrored ? " is-mirrored" : ""}${contain ? " is-contain" : ""}`} autoPlay playsInline muted />;
}

type Tile = { key: string; userId: number; kind: "user" | "screen"; stream: MediaStream | null; state: VoiceState };

function useTiles(channelId: number): Tile[] {
  const users = useCallUsers(channelId);
  const streams = useVoice((s) => s.streams);
  return useMemo(() => {
    const tiles: Tile[] = [];
    for (const state of users) {
      const media = streams[state.userId];
      if (media?.screen) tiles.push({ key: `s${state.userId}`, userId: state.userId, kind: "screen", stream: media.screen, state });
      tiles.push({ key: `u${state.userId}`, userId: state.userId, kind: "user", stream: media?.camera ?? null, state });
    }
    return tiles;
  }, [users, streams]);
}

function TileView({ tile, guildId, focused, onFocus }: { tile: Tile; guildId: number | null; focused: boolean; onFocus: () => void }) {
  const user = useChat((s) => s.users[tile.userId]);
  const member = useChat((s) => (guildId === null ? undefined : s.members[guildId]?.[tile.userId]));
  const meId = useChat((s) => s.me?.id);
  const speaking = useVoice((s) => Boolean(s.speaking[tile.userId]));
  const quality = useVoice((s) => s.connection[tile.userId]);
  const box = useRef<HTMLDivElement>(null);
  const muted = tile.state.selfMute || tile.state.mute;
  const deaf = tile.state.selfDeaf || tile.state.deaf;
  return (
    <div
      ref={box}
      className={`voice-tile${speaking && tile.kind === "user" ? " is-speaking" : ""}${focused ? " is-focused" : ""}${tile.kind === "screen" ? " is-screen" : ""}`}
      onClick={onFocus}
      onDoubleClick={() => void box.current?.requestFullscreen?.().catch(() => {})}
      onContextMenu={(event) => openUserMenu(event, tile.userId, guildId)}
    >
      {tile.stream ? (
        <Video stream={tile.stream} mirrored={tile.kind === "user" && tile.userId === meId} contain={tile.kind === "screen"} />
      ) : (
        <div className="voice-tile-avatar">
          <Avatar user={user} size={80} speaking={speaking} />
        </div>
      )}
      <div className="voice-tile-label">
        {tile.kind === "screen" && <span className="voice-live">LIVE</span>}
        {nameOf(user, member)}
        {tile.kind === "user" && muted && <Icon name="mic-off" size={14} />}
        {tile.kind === "user" && deaf && <Icon name="headphones-off" size={14} />}
        {quality === "poor" || quality === "lost" ? <Icon name="connection-bad" size={14} className="voice-poor" /> : null}
      </div>
    </div>
  );
}

// ---- controls ----

function Controls({ channelId, compact = false }: { channelId: number; compact?: boolean }) {
  const perms = useChannelPerms(channelId);
  const mute = useVoice((s) => s.selfMute || s.selfDeaf);
  const deaf = useVoice((s) => s.selfDeaf);
  const video = useVoice((s) => s.selfVideo);
  const stream = useVoice((s) => s.selfStream);
  const serverMuted = useChat((s) => Boolean(s.me && s.voiceStates[s.me.id]?.mute));
  const [settings, setSettings] = useState<DOMRect | null>(null);
  const videoEnabled = useChat((s) => s.features.video);
  const canStream = videoEnabled && has(perms, Permission.STREAM);
  const size = compact ? "sm" : "md";
  return (
    <div className={`voice-controls${compact ? " is-compact" : ""}`}>
      <IconButton
        icon={mute || serverMuted ? "mic-off" : "mic"}
        label={serverMuted ? "Muted by a moderator" : mute ? "Unmute" : "Mute"}
        size={size}
        className={mute || serverMuted ? "is-off" : undefined}
        disabled={serverMuted}
        onClick={toggleMute}
      />
      <IconButton icon={deaf ? "headphones-off" : "headphones"} label={deaf ? "Undeafen" : "Deafen"} size={size} className={deaf ? "is-off" : undefined} onClick={toggleDeafen} />
      <IconButton
        icon={video ? "video" : "video-off"}
        label={canStream ? (video ? "Turn off camera" : "Turn on camera") : "You can't use video here"}
        size={size}
        className={video ? "is-on" : undefined}
        disabled={!canStream}
        onClick={() => void toggleVideo()}
      />
      <IconButton
        icon="monitor"
        label={canStream ? (stream ? "Stop sharing" : "Share your screen") : "You can't share your screen here"}
        size={size}
        className={stream ? "is-on" : undefined}
        disabled={!canStream}
        onClick={() => void toggleScreenShare()}
      />
      <IconButton icon="settings" label="Voice settings" size={size} onClick={(event) => setSettings(event.currentTarget.getBoundingClientRect())} />
      <IconButton icon="phone-off" label="Disconnect" size={size} className="is-danger" onClick={leaveVoice} />
      {settings && <DeviceSettings anchor={settings} onClose={() => setSettings(null)} />}
    </div>
  );
}

function DeviceSettings({ anchor, onClose }: { anchor: DOMRect; onClose: () => void }) {
  const [devices, setDevices] = useState<Record<MediaDeviceKind, MediaDeviceInfo[]>>({ audioinput: [], audiooutput: [], videoinput: [] });
  const input = useVoice((s) => s.inputDeviceId);
  const output = useVoice((s) => s.outputDeviceId);
  const camera = useVoice((s) => s.videoDeviceId);
  useEffect(() => {
    void Promise.all([listDevices("audioinput"), listDevices("audiooutput"), listDevices("videoinput")]).then(([audioinput, audiooutput, videoinput]) =>
      setDevices({ audioinput, audiooutput, videoinput }),
    );
  }, []);
  const options = (list: MediaDeviceInfo[], fallback: string) => [
    { value: "", label: "Default" },
    ...list.filter((d) => d.deviceId && d.deviceId !== "default").map((d, i) => ({ value: d.deviceId, label: d.label || `${fallback} ${i + 1}` })),
  ];
  return (
    <Popover anchor={anchor} onClose={onClose} className="voice-settings surface-dark" label="Voice settings">
      <label className="voice-settings-row">
        <span>Microphone</span>
        <Select label="Microphone" value={input} options={options(devices.audioinput, "Microphone")} onChange={(id) => void setDevice("audioinput", id)} />
      </label>
      {devices.audiooutput.length > 0 && (
        <label className="voice-settings-row">
          <span>Speaker</span>
          <Select label="Speaker" value={output} options={options(devices.audiooutput, "Speaker")} onChange={(id) => void setDevice("audiooutput", id)} />
        </label>
      )}
      <label className="voice-settings-row">
        <span>Camera</span>
        <Select label="Camera" value={camera} options={options(devices.videoinput, "Camera")} onChange={(id) => void setDevice("videoinput", id)} />
      </label>
      <p className="voice-settings-note">Device names show once the browser has given breeze access to them.</p>
    </Popover>
  );
}

// ---- the stage ----

function Stage({ channelId, guildId, compact = false }: { channelId: number; guildId: number | null; compact?: boolean }) {
  const tiles = useTiles(channelId);
  const [focus, setFocus] = useState<string | null>(null);
  const focused = tiles.find((t) => t.key === focus) ?? tiles.find((t) => t.kind === "screen") ?? null;
  const rest = focused ? tiles.filter((t) => t !== focused) : tiles;
  return (
    <div className={`voice-stage${focused ? " has-focus" : ""}${compact ? " is-compact" : ""}`}>
      {focused && (
        <div className="voice-focus">
          <TileView tile={focused} guildId={guildId} focused onFocus={() => setFocus(null)} />
        </div>
      )}
      <div className={`voice-grid count-${Math.min(rest.length, 9)}`}>
        {rest.map((tile) => (
          <TileView key={tile.key} tile={tile} guildId={guildId} focused={false} onFocus={() => setFocus(tile.key)} />
        ))}
      </div>
    </div>
  );
}

function VoiceError() {
  const error = useVoice((s) => s.error);
  if (!error) return null;
  return (
    <p className="voice-error" role="alert">
      {error}
      <button type="button" aria-label="Dismiss" onClick={clearVoiceError}>
        <Icon name="x" size={12} />
      </button>
    </p>
  );
}

export function VoiceChannelView({ channelId, onOpenSidebar }: { channelId: number; onOpenSidebar?: () => void }) {
  const channel = useChat((s) => s.channels[channelId]);
  const users = useCallUsers(channelId);
  const mine = useVoice((s) => s.channelId === channelId);
  const connecting = useVoice((s) => s.connecting && s.channelId === channelId);
  const perms = useChannelPerms(channelId);
  const userRecord = useChat((s) => s.users);
  const voiceEnabled = useChat((s) => s.features.voice);
  if (!channel) return null;
  const canConnect = voiceEnabled && has(perms, Permission.CONNECT);
  return (
    <section className="voice-view" aria-label={`Voice channel ${channel.name}`}>
      <header className="channel-head">
        {onOpenSidebar && <IconButton icon="menu" label="Open channels" size="sm" iconSize={18} className="channel-head-menu" onClick={onOpenSidebar} />}
        <Icon name="volume-high" size={22} className="channel-head-icon" />
        <h1 className="channel-head-name">{channel.name}</h1>
      </header>
      {mine ? (
        <>
          <Stage channelId={channelId} guildId={channel.guildId} />
          <VoiceError />
          <Controls channelId={channelId} />
        </>
      ) : (
        <div className="voice-join">
          <h2 className="voice-join-title">{channel.name}</h2>
          <p className="voice-join-text">
            {users.length ? `${users.map((u) => nameOf(userRecord[u.userId])).join(", ")} ${users.length === 1 ? "is" : "are"} in voice` : "No one is currently in voice"}
          </p>
          <div className="voice-join-avatars">
            {users.slice(0, 8).map((u) => (
              <Avatar key={u.userId} user={userRecord[u.userId]} size={40} />
            ))}
          </div>
          <VoiceError />
          <Button variant="primary" disabled={!canConnect || connecting} onClick={() => void joinVoice(channelId)}>
            {connecting ? "Connecting…" : canConnect ? "Join Voice" : voiceEnabled ? "You can't connect here" : "Voice is turned off right now"}
          </Button>
        </div>
      )}
    </section>
  );
}

export function VoiceConnectedPanel() {
  const channelId = useVoice((s) => s.channelId);
  const connecting = useVoice((s) => s.connecting);
  const meId = useChat((s) => s.me?.id ?? 0);
  const quality = useVoice((s) => s.connection[meId]);
  const channel = useChat((s) => (channelId ? s.channels[channelId] : undefined));
  const label = useChat((s) => (channel ? channelLabel(s, channel) : ""));
  const guildName = useChat((s) => (channel?.guildId ? s.guilds[channel.guildId]?.name : "Direct Messages"));
  const video = useVoice((s) => s.selfVideo);
  const stream = useVoice((s) => s.selfStream);
  if (channelId === null || !channel) return null;
  const qualityText = connecting ? "connecting…" : quality === "poor" ? "poor connection" : quality === "lost" ? "connection lost" : "voice connected";
  return (
    <div className="voice-panel">
      <div className="voice-panel-row">
        <span className={`voice-panel-state${connecting ? " is-connecting" : quality === "poor" || quality === "lost" ? " is-poor" : ""}`}>
          <Icon name="wifi" size={14} /> {qualityText}
        </span>
        <IconButton icon="phone-off" label="Disconnect" size="sm" iconSize={16} className="is-danger" onClick={leaveVoice} />
      </div>
      <button type="button" className="voice-panel-where" onClick={() => navigate(chatPath(channel.guildId ?? "dm", channel.id))}>
        {label} / {guildName}
      </button>
      <VoiceError />
      <div className="voice-panel-row">
        <IconButton icon="video" label="Camera" size="sm" iconSize={16} className={video ? "is-on" : undefined} onClick={() => void toggleVideo()} />
        <IconButton icon="monitor" label="Share screen" size="sm" iconSize={16} className={stream ? "is-on" : undefined} onClick={() => void toggleScreenShare()} />
      </div>
    </div>
  );
}

export function VoiceUserList({ channelId }: { channelId: number }) {
  const users = useCallUsers(channelId);
  const guildId = useChat((s) => s.channels[channelId]?.guildId ?? null);
  if (!users.length) return null;
  return (
    <ul className="voice-users">
      {users.map((state) => (
        <VoiceUserRow key={state.userId} state={state} guildId={guildId} />
      ))}
    </ul>
  );
}

function VoiceUserRow({ state, guildId }: { state: VoiceState; guildId: number | null }) {
  const user = useChat((s) => s.users[state.userId]);
  const member = useChat((s) => (guildId === null ? undefined : s.members[guildId]?.[state.userId]));
  const speaking = useVoice((s) => Boolean(s.speaking[state.userId]));
  const icons: IconName[] = [];
  if (state.selfVideo) icons.push("video");
  if (state.mute || state.selfMute) icons.push("mic-off");
  if (state.deaf || state.selfDeaf) icons.push("headphones-off");
  return (
    <li>
      <button type="button" className="voice-user" onContextMenu={(event) => openUserMenu(event, state.userId, guildId)} onClick={(event) => openUserMenu(event, state.userId, guildId)}>
        <Avatar user={user} size={24} speaking={speaking} />
        <span className="voice-user-name">{nameOf(user, member)}</span>
        {state.selfStream && <span className="voice-live">LIVE</span>}
        {icons.map((icon) => (
          <Icon key={icon} name={icon} size={14} className={state.mute || state.deaf ? "is-server" : undefined} />
        ))}
      </button>
    </li>
  );
}

export function CallHeaderButtons({ channelId }: { channelId: number }) {
  const inCall = useVoice((s) => s.channelId === channelId);
  const callActive = useCallUsers(channelId).length > 0;
  if (inCall) return null;
  return (
    <>
      <IconButton icon="phone" label={callActive ? "Join call" : "Start voice call"} size="sm" iconSize={18} onClick={() => void startCall(channelId)} />
      <IconButton icon="video" label={callActive ? "Join with video" : "Start video call"} size="sm" iconSize={18} onClick={() => void startCall(channelId, { video: true })} />
    </>
  );
}

const CALL_HEIGHT_KEY = "breeze_chat_call_height";
const CALL_MIN_HEIGHT = 180;
/** Room the strip always leaves below it in the channel: the composer and a few messages (also in voice.css). */
const CALL_ROOM_BELOW = 240;

export function CallPanel({ channelId }: { channelId: number }) {
  const users = useCallUsers(channelId);
  const inCall = useVoice((s) => s.channelId === channelId);
  const panel = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(() => Number(appStorage().getItem(CALL_HEIGHT_KEY)) || 320);
  const resize = (next: number) => {
    // The channel view's height bounds the drag; CSS max-height keeps it bounded when the window shrinks later.
    const room = panel.current?.parentElement?.clientHeight ?? window.innerHeight;
    const clamped = Math.round(Math.min(Math.max(next, CALL_MIN_HEIGHT), Math.max(CALL_MIN_HEIGHT, room - CALL_ROOM_BELOW)));
    setHeight(clamped);
    appStorage().setItem(CALL_HEIGHT_KEY, String(clamped));
  };
  // Dragging the bar under the strip sets its height, as in Discord's DM calls.
  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const from = event.clientY;
    const start = panel.current?.getBoundingClientRect().height ?? height;
    const move = (e: PointerEvent) => resize(start + e.clientY - from);
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };
  if (!users.length && !inCall) return null;
  const shown = Math.max(height, CALL_MIN_HEIGHT);
  return (
    <div ref={panel} className="call-panel" style={{ height: shown }}>
      <Stage channelId={channelId} guildId={null} compact />
      <VoiceError />
      {inCall ? (
        <Controls channelId={channelId} compact />
      ) : (
        <div className="call-panel-join">
          <Button variant="primary" size="sm" icon="phone" onClick={() => void joinVoice(channelId)}>
            Join Call
          </Button>
        </div>
      )}
      <div
        className="call-panel-resize"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize call"
        aria-valuemin={CALL_MIN_HEIGHT}
        aria-valuenow={shown}
        tabIndex={0}
        onPointerDown={startDrag}
        onDoubleClick={() => resize(320)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          resize((panel.current?.getBoundingClientRect().height ?? shown) + (event.key === "ArrowDown" ? 24 : -24));
        }}
      />
    </div>
  );
}

/** Rings for a DM or group DM call you're not in, until you join, decline or it ends. */
export function IncomingCallHost() {
  const voiceStates = useChat((s) => s.voiceStates);
  const channels = useChat((s) => s.channels);
  const meId = useChat((s) => s.me?.id ?? 0);
  const myStatus = useChat((s) => s.myStatus);
  const current = useVoice((s) => s.channelId);
  const declined = useVoice((s) => s.declined);
  const ringing = useMemo(() => {
    for (const state of Object.values(voiceStates)) {
      const channel = channels[state.channelId];
      if (!channel || (channel.type !== ChannelType.DM && channel.type !== ChannelType.GROUP_DM)) continue;
      if (state.userId === meId || current === channel.id || declined[channel.id]) continue;
      return { channel, callerId: state.userId };
    }
    return null;
  }, [voiceStates, channels, meId, current, declined]);
  const caller = useChat((s) => (ringing ? s.users[ringing.callerId] : undefined));
  const label = useChat((s) => (ringing ? channelLabel(s, ringing.channel) : ""));

  // Rings every few seconds for up to 30s; Do Not Disturb stays silent.
  useEffect(() => {
    if (!ringing || myStatus === "dnd") return;
    tone("ring");
    let count = 0;
    const timer = setInterval(() => {
      if (++count >= 10) clearInterval(timer);
      else tone("ring");
    }, 3000);
    return () => clearInterval(timer);
  }, [ringing?.channel.id, myStatus]);

  if (!ringing) return null;
  return (
    <div className="incoming-call surface-dark" role="alertdialog" aria-label={`Incoming call from ${label}`}>
      <Avatar user={caller} size={64} speaking />
      <p className="incoming-call-name">{label}</p>
      <p className="incoming-call-text">incoming call…</p>
      <div className="incoming-call-actions">
        <IconButton icon="phone-off" label="Decline" className="is-danger" onClick={() => declineCall(ringing.channel.id)} />
        <IconButton
          icon="phone"
          label="Accept"
          className="is-accept"
          onClick={() => {
            navigate(chatPath("dm", ringing.channel.id));
            void joinVoice(ringing.channel.id);
          }}
        />
      </div>
    </div>
  );
}
