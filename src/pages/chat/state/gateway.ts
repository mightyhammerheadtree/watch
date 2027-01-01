// The gateway socket on the client: connect while signed in, identify, feed
// every dispatch through the reducer, reconnect with backoff, and report
// "afk" after ten quiet minutes so friends see you idle.
import { accountStore } from "../../../lib/account";
import { breezeApi } from "../../../lib/globals";
import { CloseCode, type ClientFrame, type Dispatch } from "../../../lib/chat-protocol";
import { chatStore, EMPTY_STATE, reduce } from "./store";
import { deviceId } from "./device";

const AFK_MS = 10 * 60_000;
const MAX_BACKOFF = 30_000;

let socket: WebSocket | null = null;
let wanted = false;
let attempt = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
let currentToken: string | null = null;
let unsubscribeAccount: (() => void) | null = null;
const readyListeners = new Set<() => void>();
const dispatchListeners = new Set<(dispatch: Dispatch) => void>();

export function gatewayUrl(): string {
  const url = new URL(breezeApi("/api/chat/gateway"), location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

/** Backoff for the nth reconnect: 1s, 2s, 4s … 30s, with ±20% jitter so a restart doesn't get every client at once. */
export function backoff(attemptNumber: number, random = Math.random): number {
  const base = Math.min(MAX_BACKOFF, 1000 * 2 ** attemptNumber);
  return Math.round(base * (0.8 + random() * 0.4));
}

function setStatus(status: (typeof EMPTY_STATE)["status"]) {
  chatStore.set((s) => (s.status === status ? s : { ...s, status }));
}

function open() {
  // A pending retry is spent (or superseded) once a socket opens, so connectChat
  // doesn't mistake its stale id for one still waiting.
  clearTimeout(retry);
  retry = undefined;
  const token = accountStore.get()?.token ?? null;
  currentToken = token;
  if (!token) {
    chatStore.set({ ...EMPTY_STATE, status: "signed-out" });
    return;
  }
  setStatus(chatStore.get().me ? "reconnecting" : "connecting");
  const ws = new WebSocket(gatewayUrl());
  socket = ws;
  ws.onopen = () => {
    ws.send(JSON.stringify({ op: "identify", token, device: deviceId() } satisfies ClientFrame));
    if (afk) send({ op: "presence", afk: true });
  };
  ws.onmessage = (event) => {
    if (socket !== ws || typeof event.data !== "string") return;
    let dispatch: Dispatch;
    try {
      dispatch = JSON.parse(event.data) as Dispatch;
    } catch {
      return;
    }
    chatStore.set((s) => reduce(s, dispatch));
    for (const listener of dispatchListeners) listener(dispatch);
    if (dispatch.t === "READY") {
      attempt = 0;
      for (const listener of readyListeners) listener();
    }
  };
  ws.onclose = (event) => {
    if (socket !== ws) return;
    socket = null;
    if (event.code === CloseCode.BAD_TOKEN) {
      // The session is gone (signed out elsewhere, expired): stop until the account changes.
      chatStore.set({ ...EMPTY_STATE, status: "signed-out" });
      return;
    }
    if (event.code === CloseCode.SUSPENDED) {
      // Barred from chat: stop reconnecting; the page asks the server why. Reloading tries again.
      chatStore.set({ ...EMPTY_STATE, status: "suspended" });
      return;
    }
    if (!wanted) return;
    setStatus(chatStore.get().me ? "reconnecting" : "connecting");
    retry = setTimeout(open, backoff(attempt++));
  };
}

/** Starts (or keeps) the gateway connection; follows sign in and sign out. */
export function connectChat(): void {
  if (!unsubscribeAccount) {
    unsubscribeAccount = accountStore.subscribe(() => {
      const token = accountStore.get()?.token ?? null;
      if (!wanted || token === currentToken) return;
      socket?.close(1000);
      socket = null;
      chatStore.set({ ...EMPTY_STATE, status: token ? "connecting" : "signed-out" });
      attempt = 0;
      open();
    });
    watchActivity();
  }
  if (wanted && (socket || retry)) return;
  wanted = true;
  if (!socket) open();
}

export function disconnectChat(): void {
  wanted = false;
  clearTimeout(retry);
  retry = undefined;
  socket?.close(1000);
  socket = null;
}

export function send(frame: ClientFrame): boolean {
  if (socket?.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(frame));
  return true;
}

export function onGatewayReady(listener: () => void): () => void {
  readyListeners.add(listener);
  return () => readyListeners.delete(listener);
}

/** Every dispatch after it is applied (the voice slice follows its own state with this). */
export function onDispatch(listener: (dispatch: Dispatch) => void): () => void {
  dispatchListeners.add(listener);
  return () => dispatchListeners.delete(listener);
}

// ---- auto idle ----

let afk = false;
let afkTimer: ReturnType<typeof setTimeout> | undefined;

function markActive() {
  clearTimeout(afkTimer);
  afkTimer = setTimeout(() => {
    afk = true;
    send({ op: "presence", afk: true });
  }, AFK_MS);
  if (afk) {
    afk = false;
    send({ op: "presence", afk: false });
  }
}

let lastActivity = 0;
function watchActivity() {
  if (typeof window === "undefined") return;
  // Pointer moves fire constantly; re-arming the timer once a few seconds is plenty.
  const onInput = () => {
    const time = Date.now();
    if (time - lastActivity < 5000 && !afk) return;
    lastActivity = time;
    markActive();
  };
  for (const type of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"]) window.addEventListener(type, onInput, { passive: true, capture: true });
  markActive();
}

export function resetGatewayForTests(): void {
  disconnectChat();
  unsubscribeAccount?.();
  unsubscribeAccount = null;
  attempt = 0;
  readyListeners.clear();
  dispatchListeners.clear();
}
