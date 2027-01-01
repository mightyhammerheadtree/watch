// Calls over LiveKit. One room at a time, owned by this module rather than by
// any component, so a call keeps going while you browse the rest of breeze;
// remote audio plays from detached <audio> elements for the same reason.
// livekit-client is imported on the first join, so it costs nothing until
// someone actually calls.
import type * as LiveKit from "livekit-client";
import type { ConnectionQuality, Participant, RemoteParticipant, RemoteTrack, RemoteTrackPublication, Room, Track } from "livekit-client";
import { createStore } from "../../../stores/createStore";
import { breezeApi } from "../../../lib/globals";
import { appStorage } from "../../../lib/storage";
import { ChannelType, type VoiceState } from "../../../lib/chat-protocol";
import { chatStore, fetchVoiceToken, onDispatch, onGatewayReady, sendVoiceState } from "../state";
import { tone } from "./tones";

export type VoiceUi = {
  /** The call you are in (or joining). */
  channelId: number | null;
  connecting: boolean;
  selfMute: boolean;
  selfDeaf: boolean;
  selfVideo: boolean;
  selfStream: boolean;
  speaking: Record<number, boolean>;
  streams: Record<number, { camera: MediaStream | null; screen: MediaStream | null }>;
  connection: Record<number, "excellent" | "good" | "poor" | "lost">;
  error: string;
  inputDeviceId: string;
  outputDeviceId: string;
  videoDeviceId: string;
  userVolumes: Record<number, number>;
  localMutes: Record<number, boolean>;
  /** DM calls you said no to (channel id → the call's first voice state), so they stop ringing. */
  declined: Record<number, true>;
};

const PREFS_KEY = "breeze_chat_voice";
type Prefs = Pick<VoiceUi, "selfMute" | "selfDeaf" | "inputDeviceId" | "outputDeviceId" | "videoDeviceId" | "userVolumes" | "localMutes">;

function readPrefs(): Partial<Prefs> {
  try {
    const saved: unknown = JSON.parse(appStorage().getItem(PREFS_KEY) || "{}");
    return saved && typeof saved === "object" ? (saved as Partial<Prefs>) : {};
  } catch {
    return {};
  }
}

const prefs = readPrefs();

export const voiceStore = createStore<VoiceUi>({
  channelId: null,
  connecting: false,
  selfMute: prefs.selfMute === true,
  selfDeaf: prefs.selfDeaf === true,
  selfVideo: false,
  selfStream: false,
  speaking: {},
  streams: {},
  connection: {},
  error: "",
  inputDeviceId: typeof prefs.inputDeviceId === "string" ? prefs.inputDeviceId : "",
  outputDeviceId: typeof prefs.outputDeviceId === "string" ? prefs.outputDeviceId : "",
  videoDeviceId: typeof prefs.videoDeviceId === "string" ? prefs.videoDeviceId : "",
  userVolumes: prefs.userVolumes && typeof prefs.userVolumes === "object" ? prefs.userVolumes : {},
  localMutes: prefs.localMutes && typeof prefs.localMutes === "object" ? prefs.localMutes : {},
  declined: {},
});

export const useVoice = <U,>(select: (state: VoiceUi) => U): U => voiceStore.use(select);

const patch = (next: Partial<VoiceUi>) => voiceStore.set((s) => ({ ...s, ...next }));

function savePrefs() {
  const s = voiceStore.get();
  const keep: Prefs = {
    selfMute: s.selfMute,
    selfDeaf: s.selfDeaf,
    inputDeviceId: s.inputDeviceId,
    outputDeviceId: s.outputDeviceId,
    videoDeviceId: s.videoDeviceId,
    userVolumes: s.userVolumes,
    localMutes: s.localMutes,
  };
  appStorage().setItem(PREFS_KEY, JSON.stringify(keep));
}

// ---- the room ----

let lk: typeof LiveKit | null = null;
let room: Room | null = null;
/** The call we mean to be in; a disconnect we didn't ask for reconnects to it. */
let wanted: number | null = null;
let joinSeq = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retries = 0;
let audioHost: HTMLElement | null = null;

const userIdOf = (participant: Participant) => Number(participant.identity) || 0;
const meId = () => chatStore.get().me?.id ?? 0;

function host(): HTMLElement {
  if (!audioHost) {
    audioHost = document.createElement("div");
    audioHost.hidden = true;
    audioHost.setAttribute("data-chat-voice-audio", "");
    document.body.append(audioHost);
  }
  return audioHost;
}

function reportState() {
  const s = voiceStore.get();
  if (s.channelId === null || s.connecting) return;
  sendVoiceState({ channelId: s.channelId, selfMute: s.selfMute || s.selfDeaf, selfDeaf: s.selfDeaf, selfVideo: s.selfVideo, selfStream: s.selfStream });
}

/** How loud a remote user plays: 0 when deafened or muted for you, else their volume setting. */
function volumeFor(userId: number): number {
  const s = voiceStore.get();
  if (s.selfDeaf || s.localMutes[userId]) return 0;
  return (s.userVolumes[userId] ?? 100) / 100;
}

function applyVolumes() {
  if (!room) return;
  for (const participant of room.remoteParticipants.values()) {
    const volume = volumeFor(userIdOf(participant));
    participant.setVolume(volume);
    if (lk) participant.setVolume(volume, lk.Track.Source.ScreenShareAudio);
  }
}

function setStream(userId: number, source: "camera" | "screen", track: MediaStreamTrack | null) {
  voiceStore.set((s) => {
    const current = s.streams[userId] ?? { camera: null, screen: null };
    const next = { ...current, [source]: track ? new MediaStream([track]) : null };
    const streams = { ...s.streams };
    if (!next.camera && !next.screen) delete streams[userId];
    else streams[userId] = next;
    return { ...s, streams };
  });
}

function sourceKey(source: Track.Source): "camera" | "screen" | null {
  if (!lk) return null;
  if (source === lk.Track.Source.Camera) return "camera";
  if (source === lk.Track.Source.ScreenShare) return "screen";
  return null;
}

function syncLocalVideo() {
  if (!room || !lk) return;
  const me = meId();
  const camera = room.localParticipant.getTrackPublication(lk.Track.Source.Camera)?.track;
  const screen = room.localParticipant.getTrackPublication(lk.Track.Source.ScreenShare)?.track;
  setStream(me, "camera", camera && !camera.isMuted ? camera.mediaStreamTrack : null);
  setStream(me, "screen", screen ? screen.mediaStreamTrack : null);
  patch({ selfVideo: Boolean(camera && !camera.isMuted), selfStream: Boolean(screen) });
}

function wire(next: Room, L: typeof LiveKit) {
  const E = L.RoomEvent;
  next.on(E.TrackSubscribed, (track: RemoteTrack, _publication: RemoteTrackPublication, participant: RemoteParticipant) => {
    const userId = userIdOf(participant);
    if (track.kind === L.Track.Kind.Audio) {
      const element = track.attach();
      host().append(element);
      participant.setVolume(volumeFor(userId), track.source === L.Track.Source.ScreenShareAudio ? L.Track.Source.ScreenShareAudio : L.Track.Source.Microphone);
      return;
    }
    const key = sourceKey(track.source);
    if (key) setStream(userId, key, track.mediaStreamTrack);
  });
  next.on(E.TrackUnsubscribed, (track: RemoteTrack, _publication: RemoteTrackPublication, participant: RemoteParticipant) => {
    for (const element of track.detach()) element.remove();
    const key = sourceKey(track.source);
    if (key) setStream(userIdOf(participant), key, null);
  });
  next.on(E.TrackMuted, (publication, participant) => {
    const key = sourceKey(publication.source);
    if (key === "camera") setStream(userIdOf(participant), "camera", null);
  });
  next.on(E.TrackUnmuted, (publication, participant) => {
    const key = sourceKey(publication.source);
    const track = publication.track;
    if (key === "camera" && track) setStream(userIdOf(participant), "camera", track.mediaStreamTrack);
  });
  next.on(E.LocalTrackPublished, syncLocalVideo);
  next.on(E.LocalTrackUnpublished, () => {
    syncLocalVideo();
    reportState();
  });
  next.on(E.ParticipantDisconnected, (participant: RemoteParticipant) => {
    const userId = userIdOf(participant);
    voiceStore.set((s) => {
      const streams = { ...s.streams };
      delete streams[userId];
      const speaking = { ...s.speaking };
      delete speaking[userId];
      return { ...s, streams, speaking };
    });
  });
  next.on(E.ActiveSpeakersChanged, (speakers: Participant[]) => {
    const speaking: Record<number, boolean> = {};
    for (const speaker of speakers) speaking[userIdOf(speaker)] = true;
    patch({ speaking });
  });
  next.on(E.ConnectionQualityChanged, (quality: ConnectionQuality, participant: Participant) => {
    voiceStore.set((s) => ({ ...s, connection: { ...s.connection, [userIdOf(participant)]: quality as VoiceUi["connection"][number] } }));
  });
  next.on(E.ParticipantPermissionsChanged, (_previous, participant: Participant) => {
    if (participant !== next.localParticipant) return;
    // Losing the right to speak or stream unpublishes those tracks; mirror it.
    syncLocalVideo();
    reportState();
  });
  next.on(E.MediaDevicesError, (error: Error) => {
    patch({ error: error.name === "NotAllowedError" ? "the browser blocked the microphone or camera" : "a microphone or camera isn't available" });
  });
  next.on(E.Disconnected, () => {
    if (room !== next) return;
    cleanupRoom();
    const channelId = wanted;
    if (channelId === null) return;
    // Our own record says where we belong: a moderator move or disconnect lands there first.
    const mine = chatStore.get().voiceStates[meId()];
    if (mine && mine.channelId !== channelId) {
      void joinVoice(mine.channelId);
      return;
    }
    patch({ connecting: true });
    retryTimer = setTimeout(() => {
      if (wanted === channelId) void connect(channelId);
    }, Math.min(15_000, 1000 * 2 ** retries++));
  });
}

function cleanupRoom() {
  if (audioHost) audioHost.replaceChildren();
  room = null;
  patch({ speaking: {}, streams: {}, connection: {}, selfVideo: false, selfStream: false });
}

async function connect(channelId: number): Promise<void> {
  const seq = ++joinSeq;
  clearTimeout(retryTimer);
  patch({ channelId, connecting: true, error: "" });
  try {
    const [token, L] = await Promise.all([fetchVoiceToken(channelId), lk ? Promise.resolve(lk) : import("livekit-client")]);
    lk = L;
    if (seq !== joinSeq) return;
    const s = voiceStore.get();
    const next = new L.Room({
      adaptiveStream: true,
      dynacast: true,
      webAudioMix: true,
      audioCaptureDefaults: { deviceId: s.inputDeviceId || undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      videoCaptureDefaults: { deviceId: s.videoDeviceId || undefined, resolution: L.VideoPresets.h720.resolution },
      audioOutput: s.outputDeviceId ? { deviceId: s.outputDeviceId } : undefined,
      publishDefaults: {
        dtx: true,
        red: true,
        simulcast: true,
        videoSimulcastLayers: [L.VideoPresets.h180, L.VideoPresets.h360],
        screenShareEncoding: L.ScreenSharePresets.h1080fps15.encoding,
      },
    });
    wire(next, L);
    // An empty url: LiveKit is proxied on the chat API's origin, which is this page's unless the API lives elsewhere.
    const api = new URL(breezeApi("/"), location.href);
    const url = token.url || `${api.protocol === "https:" ? "wss:" : "ws:"}//${api.host}`;
    await next.connect(url, token.token);
    if (seq !== joinSeq) {
      void next.disconnect();
      return;
    }
    room = next;
    retries = 0;
    patch({ connecting: false });
    // Tell the server right away: it removes anyone in a LiveKit room who hasn't reported the call
    // within a grace period, and the microphone prompt below can take longer than that.
    reportState();
    const mine = chatStore.get().voiceStates[meId()];
    const forcedMute = Boolean(mine?.mute && mine.channelId === channelId);
    if (!s.selfMute && !s.selfDeaf && !forcedMute) {
      await next.localParticipant.setMicrophoneEnabled(true).catch(() => patch({ error: "the browser blocked the microphone" }));
    }
    applyVolumes();
    tone("join");
  } catch (error) {
    if (seq !== joinSeq) return;
    const message = error instanceof Error ? error.message : "couldn't connect to voice";
    wanted = null;
    patch({ channelId: null, connecting: false, error: message });
    sendVoiceState({ channelId: null, selfMute: false, selfDeaf: false, selfVideo: false, selfStream: false });
  }
}

/** Joins a call (leaving the one you're in). */
export async function joinVoice(channelId: number, opts: { video?: boolean } = {}): Promise<void> {
  if (wanted === channelId && (room || voiceStore.get().connecting)) {
    if (opts.video && !voiceStore.get().selfVideo) await toggleVideo();
    return;
  }
  if (room) {
    const previous = room;
    room = null;
    wanted = null;
    void previous.disconnect();
    cleanupRoom();
  }
  wanted = channelId;
  retries = 0;
  await connect(channelId);
  if (opts.video && room) await toggleVideo();
}

export function leaveVoice(): void {
  const wasIn = wanted !== null;
  const left = voiceStore.get().channelId;
  wanted = null;
  joinSeq++;
  clearTimeout(retryTimer);
  const previous = room;
  room = null;
  if (previous) void previous.disconnect();
  cleanupRoom();
  // Hanging up a DM call counts as declining it: it doesn't ring you while it goes on (the end clears this).
  voiceStore.set((s) => ({ ...s, channelId: null, connecting: false, declined: left === null ? s.declined : { ...s.declined, [left]: true } }));
  sendVoiceState({ channelId: null, selfMute: false, selfDeaf: false, selfVideo: false, selfStream: false });
  if (wasIn) tone("leave");
}

/** A DM or group DM call: join it; the server posts the call message and the others ring. */
export async function startCall(channelId: number, opts: { video?: boolean } = {}): Promise<void> {
  await joinVoice(channelId, opts);
}

export function toggleMute(): void {
  const s = voiceStore.get();
  const selfMute = !(s.selfMute || s.selfDeaf);
  // Unmuting while deafened undeafens too, as in Discord.
  const selfDeaf = selfMute ? s.selfDeaf : false;
  patch({ selfMute, selfDeaf });
  savePrefs();
  applyVolumes();
  if (room) void room.localParticipant.setMicrophoneEnabled(!selfMute && !selfDeaf).catch(() => patch({ error: "the browser blocked the microphone" }));
  reportState();
  tone(selfMute ? "mute" : "unmute");
}

export function toggleDeafen(): void {
  const s = voiceStore.get();
  const selfDeaf = !s.selfDeaf;
  patch({ selfDeaf });
  savePrefs();
  applyVolumes();
  if (room) void room.localParticipant.setMicrophoneEnabled(!selfDeaf && !s.selfMute).catch(() => {});
  reportState();
  tone(selfDeaf ? "mute" : "unmute");
}

export async function toggleVideo(): Promise<void> {
  if (!room) return;
  const on = !voiceStore.get().selfVideo;
  try {
    await room.localParticipant.setCameraEnabled(on, { deviceId: voiceStore.get().videoDeviceId || undefined });
  } catch {
    patch({ error: "the camera isn't available" });
  }
  syncLocalVideo();
  reportState();
}

export async function toggleScreenShare(): Promise<void> {
  if (!room) return;
  const on = !voiceStore.get().selfStream;
  try {
    await room.localParticipant.setScreenShareEnabled(on, { audio: true, systemAudio: "include", selfBrowserSurface: "exclude" });
  } catch (error) {
    // Cancelling the picker is not an error worth showing.
    if (!(error instanceof Error && error.name === "NotAllowedError")) patch({ error: "screen sharing isn't available" });
  }
  syncLocalVideo();
  reportState();
}

export function setUserVolume(userId: number, percent: number): void {
  voiceStore.set((s) => ({ ...s, userVolumes: { ...s.userVolumes, [userId]: Math.max(0, Math.min(200, Math.round(percent))) } }));
  savePrefs();
  applyVolumes();
}

export function setLocalMute(userId: number, muted: boolean): void {
  voiceStore.set((s) => {
    const localMutes = { ...s.localMutes };
    if (muted) localMutes[userId] = true;
    else delete localMutes[userId];
    return { ...s, localMutes };
  });
  savePrefs();
  applyVolumes();
}

export async function setDevice(kind: "audioinput" | "audiooutput" | "videoinput", deviceId: string): Promise<void> {
  patch(kind === "audioinput" ? { inputDeviceId: deviceId } : kind === "audiooutput" ? { outputDeviceId: deviceId } : { videoDeviceId: deviceId });
  savePrefs();
  if (room) await room.switchActiveDevice(kind, deviceId).catch(() => patch({ error: "couldn't switch device" }));
}

export async function listDevices(kind: MediaDeviceKind): Promise<MediaDeviceInfo[]> {
  const L = lk ?? (lk = await import("livekit-client"));
  return L.Room.getLocalDevices(kind, false).catch(() => []);
}

export const declineCall = (channelId: number) => voiceStore.set((s) => ({ ...s, declined: { ...s.declined, [channelId]: true } }));

export const clearVoiceError = () => patch({ error: "" });

// ---- following the server ----

let started = false;
/**
 * Everyone's voice states as of the previous dispatch: the reducer has already
 * dropped a user who left by the time the dispatch reaches us, and this says
 * which call they left.
 */
let voiceStatesBefore: Record<number, VoiceState> = {};
/** Hooks the controller to the gateway (idempotent; ChatPage calls it). */
export function startVoice(): void {
  if (started) return;
  started = true;
  voiceStatesBefore = chatStore.get().voiceStates;
  onGatewayReady(() => {
    // The server forgets voice states when every socket closes; tell it again.
    if (wanted !== null && room) reportState();
  });
  onDispatch((dispatch) => {
    if (dispatch.t === "VOICE_STATE_UPDATE") {
      const state: VoiceState = dispatch.d;
      if (state.userId === meId()) {
        if (state.channelId === 0 && wanted !== null && !voiceStore.get().connecting) {
          // Disconnected by a moderator (or from another tab).
          leaveVoice();
        } else if (state.channelId !== 0 && wanted !== null && state.channelId !== wanted) {
          void joinVoice(state.channelId);
        }
        if (state.channelId !== 0 && state.mute && room) void room.localParticipant.setMicrophoneEnabled(false).catch(() => {});
      } else {
        // Someone left your call: hung up, or moved to another channel.
        const call = voiceStore.get().channelId;
        if (wanted !== null && call !== null && voiceStatesBefore[state.userId]?.channelId === call && state.channelId !== call) tone("leave");
      }
      // A DM call that ended stops ringing; a new one may ring again.
      const s = chatStore.get();
      voiceStore.set((v) => {
        const declined = { ...v.declined };
        let changed = false;
        for (const id of Object.keys(declined).map(Number)) {
          if (!Object.values(s.voiceStates).some((vs) => vs.channelId === id)) {
            delete declined[id];
            changed = true;
          }
        }
        return changed ? { ...v, declined } : v;
      });
    }
    if (dispatch.t === "GUILD_DELETE" || dispatch.t === "CHANNEL_DELETE") {
      const channelId = voiceStore.get().channelId;
      if (channelId !== null && !chatStore.get().channels[channelId]) leaveVoice();
    }
    voiceStatesBefore = chatStore.get().voiceStates;
  });
  window.addEventListener("pagehide", () => {
    if (room) void room.disconnect();
  });
}

/** True for DM and group DM calls, which ring. */
export function isPrivateCall(channelId: number): boolean {
  const channel = chatStore.get().channels[channelId];
  return channel?.type === ChannelType.DM || channel?.type === ChannelType.GROUP_DM;
}

export function resetVoiceForTests(): void {
  leaveVoice();
  started = false;
  lk = null;
}
