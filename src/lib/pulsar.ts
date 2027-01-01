// Pulsar tunnel client — a raw-TCP transport over one WebRTC peer connection.
//
// Ported from the previous app's Pulsar client (kept in "old source/"), which
// itself ports the official client logic (github.com/abndnce/pulsar). The
// browser creates an offer; the "answer" is a hand-crafted SDP describing the
// Pulsar server with fixed ICE credentials and its fixed certificate
// fingerprint. Every TCP connection is then a DataChannel labelled
// "socket/<hostname>:<port>", and a "keepalive" channel is opened at init.
// The server is the DTLS active party (a=setup:active), so no signalling
// server and no hosted backend of ours is ever involved: the browser talks
// WebRTC/UDP straight to a Pulsar server (default: the public one below, or
// the visitor's own in Settings > Proxy > Pulsar server).

const PULSAR_PORT = 4393; // "There were 4393 known pulsars when Pulsar was made"
const ICE_UFRAG = "pulsar";
const ICE_PWD = "pulsarpulsarpulsarpuls";
const FINGERPRINT =
  "F1:85:10:8F:36:FF:58:D8:D0:4B:52:D7:ED:DC:5C:28:AE:7D:DB:54:0E:2A:DD:C7:C3:94:EA:A1:27:D0:4E:78";

/** The public Pulsar server used when Settings names none. */
export const DEFAULT_PULSAR_SERVER = "216.250.119.217";
export const DEFAULT_PULSAR_PORT = PULSAR_PORT;

const CONNECT_TIMEOUT = 30_000;
const CHANNEL_OPEN_TIMEOUT = 10_000;

/** A Settings > Proxy > Pulsar server value ("host" or "host:port"). */
export function parsePulsarServer(
  value: string,
  fallbackHost: string = DEFAULT_PULSAR_SERVER,
  fallbackPort: number = DEFAULT_PULSAR_PORT,
): { host: string; port: number } {
  const trimmed = value.trim();
  if (!trimmed) return { host: fallbackHost, port: fallbackPort };
  const match = /^([^:]+)(?::(\d+))?$/.exec(trimmed);
  if (!match?.[1]) return { host: fallbackHost, port: fallbackPort };
  const port = match[2] ? Number(match[2]) : fallbackPort;
  return {
    host: match[1],
    port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : fallbackPort,
  };
}

/**
 * The "hostname:port" destination Pulsar should open for a libcurl transport
 * URL. libcurl builds that URL as `<websocket base><host>:<port>`; when a base
 * is given (Wisp-over-Pulsar, where the base is the Wisp relay URL) its path is
 * stripped first, exactly as the previous app's transport did.
 */
export function pulsarDestination(url: string, baseUrl?: string): string {
  let base: URL | null = null;
  if (baseUrl) {
    try {
      base = new URL(baseUrl);
    } catch {
      base = null;
    }
  }
  try {
    const target = new URL(url);
    let path = target.pathname;
    if (base && target.origin === base.origin && path.startsWith(base.pathname)) {
      path = path.slice(base.pathname.length);
    }
    return path.replace(/^\/+/, "").replace(/\/+$/, "");
  } catch {
    const idx = url.indexOf("/", url.indexOf("//") + 2);
    let dest = idx === -1 ? url : url.slice(idx + 1);
    if (base && dest.startsWith(base.pathname)) dest = dest.slice(base.pathname.length);
    return dest.replace(/^\/+/, "").replace(/\/+$/, "");
  }
}

function waitConnected(pc: RTCPeerConnection, timeout = CONNECT_TIMEOUT): Promise<void> {
  if (pc.connectionState === "connected") return Promise.resolve();
  if (pc.connectionState === "failed" || pc.connectionState === "closed") {
    return Promise.reject(new Error("WebRTC connection failed: " + pc.connectionState));
  }
  return new Promise((resolve, reject) => {
    let disconnectTimer: ReturnType<typeof setTimeout> | undefined;
    const done = () => {
      clearTimeout(timer);
      clearTimeout(disconnectTimer);
      pc.removeEventListener("connectionstatechange", onChange);
    };
    const timer = setTimeout(() => {
      done();
      reject(
        new Error(
          `WebRTC connection timed out after ${timeout}ms (${pc.connectionState})`,
        ),
      );
    }, timeout);
    const onChange = () => {
      if (pc.connectionState === "connected") {
        done();
        resolve();
      } else if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        done();
        reject(new Error("WebRTC connection failed: " + pc.connectionState));
      } else if (pc.connectionState === "disconnected" && !disconnectTimer) {
        // ICE can report a short-lived disconnected state during checks.
        disconnectTimer = setTimeout(() => {
          if (pc.connectionState !== "connected") {
            done();
            reject(new Error("WebRTC peer stayed disconnected during ICE checks"));
          }
        }, 5000);
      } else if (pc.connectionState === "connecting" && disconnectTimer) {
        clearTimeout(disconnectTimer);
        disconnectTimer = undefined;
      }
    };
    pc.addEventListener("connectionstatechange", onChange);
    onChange();
  });
}

function waitChannelOpen(
  channel: RTCDataChannel,
  pc: RTCPeerConnection,
  timeout = CHANNEL_OPEN_TIMEOUT,
): Promise<void> {
  if (channel.readyState === "open") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      channel.removeEventListener("open", onOpen);
      channel.removeEventListener("close", onClose);
      channel.removeEventListener("error", onError);
      pc.removeEventListener("connectionstatechange", onState);
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error("DataChannel open timed out after " + timeout + "ms"));
    }, timeout);
    const onOpen = () => {
      done();
      resolve();
    };
    const onClose = () => {
      done();
      reject(new Error("DataChannel closed before opening"));
    };
    const onError = () => {
      done();
      reject(new Error("DataChannel error before opening"));
    };
    const onState = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        done();
        reject(new Error("Peer connection " + pc.connectionState));
      }
    };
    channel.addEventListener("open", onOpen, { once: true });
    channel.addEventListener("close", onClose, { once: true });
    channel.addEventListener("error", onError, { once: true });
    pc.addEventListener("connectionstatechange", onState);
  });
}

/**
 * A WebSocket-shaped adapter over one DataChannel. libcurl.js and its SOCKFS
 * socket layer both accept "roughly WebSocket conformant" objects as their
 * raw-TCP carrier: each instance owns one DataChannel ("socket/host:port") on
 * the shared RTCPeerConnection, i.e. one raw TCP connection through Pulsar.
 */
export class DataChannelSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  CONNECTING = 0;
  OPEN = 1;
  CLOSING = 2;
  CLOSED = 3;
  url = "";
  protocol = "";
  extensions = "";
  binaryType = "arraybuffer";
  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  private _channel: RTCDataChannel | null = null;
  private _closed = false;
  private _closeDispatched = false;
  private _readyState = DataChannelSocket.CONNECTING;

  constructor(pc: RTCPeerConnection, dest: string) {
    super();
    this.url = "wss://pulsar-tunnel.local/" + dest;
    const channel = pc.createDataChannel("socket/" + dest, { ordered: true });
    channel.binaryType = "arraybuffer";
    this._channel = channel;
    void this._open(channel, pc);
  }

  private async _open(channel: RTCDataChannel, pc: RTCPeerConnection): Promise<void> {
    try {
      await waitChannelOpen(channel, pc);
    } catch (e) {
      if (!this._closed) {
        console.error(
          "[pulsar] failed to open channel: " + ((e as Error)?.message || e),
        );
      }
      this._dispatchError();
      this._dispatchClose();
      return;
    }
    if (this._closed) {
      channel.close();
      this._dispatchClose();
      return;
    }
    this._readyState = DataChannelSocket.OPEN;
    channel.onmessage = (ev) => this._dispatch(new MessageEvent("message", { data: ev.data }));
    channel.onclose = () => {
      this._readyState = DataChannelSocket.CLOSED;
      this._dispatchClose();
    };
    channel.onerror = () => this._dispatchError();
    this._dispatch(new Event("open"));
  }

  get readyState(): number {
    return this._readyState;
  }
  get bufferedAmount(): number {
    return this._channel ? this._channel.bufferedAmount : 0;
  }

  send(data: ArrayBuffer | ArrayBufferView | Blob | string): void {
    if (this._readyState !== DataChannelSocket.OPEN || !this._channel) {
      throw new Error("DataChannelSocket is not open");
    }
    this._channel.send(data as ArrayBuffer);
  }

  close(): void {
    if (this._closed) return;
    this._closed = true;
    if (this._channel && this._channel.readyState !== "closed") this._channel.close();
    else this._dispatchClose();
  }

  private _dispatch(ev: Event): void {
    const handler = this["on" + ev.type as "onopen" | "onclose" | "onerror" | "onmessage"] as
      | ((event: Event) => void)
      | null;
    if (handler) handler(ev);
    this.dispatchEvent(ev);
  }
  private _dispatchError(): void {
    this._dispatch(new Event("error"));
  }
  private _dispatchClose(): void {
    if (this._closeDispatched) return;
    this._closeDispatched = true;
    this._readyState = DataChannelSocket.CLOSED;
    this._dispatch(new CloseEvent("close"));
  }
}

/** One RTCPeerConnection multiplexing every Pulsar TCP connection. */
export class PulsarTunnel {
  readonly ip: string;
  readonly port: number;
  private pc: RTCPeerConnection | null = null;
  private keepalive: RTCDataChannel | null = null;
  private _connecting: Promise<void> | null = null;
  private _dead = false;
  /** Called when an established tunnel drops. */
  onDown: (() => void) | null = null;

  constructor(ip?: string, port: number = PULSAR_PORT) {
    this.ip = ip || DEFAULT_PULSAR_SERVER;
    this.port = port || PULSAR_PORT;
  }

  get alive(): boolean {
    return (
      !!this.pc &&
      this.pc.connectionState === "connected" &&
      !!this.keepalive &&
      this.keepalive.readyState === "open"
    );
  }

  /** Establish (or reuse) the WebRTC connection to the Pulsar server. */
  ensure(): Promise<this> {
    if (this.alive) return Promise.resolve(this);
    if (this._connecting) return this._connecting.then(() => this);
    this._connecting = this._connect().finally(() => {
      this._connecting = null;
    });
    return this._connecting.then(() => this);
  }

  private async _connect(): Promise<void> {
    if (typeof RTCPeerConnection === "undefined") {
      throw new Error("WebRTC is unavailable in this browser context");
    }
    this._teardown();
    this._dead = false;
    const pc = new RTCPeerConnection();
    const keepalive = pc.createDataChannel("keepalive", { ordered: true });
    keepalive.binaryType = "arraybuffer";
    // Publish the in-progress peer immediately so close()/reconfigure can
    // cancel the handshake instead of leaving a detached 30s connection.
    this.pc = pc;
    this.keepalive = keepalive;

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      // Hand-crafted remote description describing the Pulsar server. The
      // trailing empty line is required by Chrome's SDP parser.
      const sdp = [
        "v=0",
        "o=- 111 222 IN IP4 0.0.0.0",
        "s=-",
        "t=0 0",
        `m=application ${this.port} UDP/DTLS/SCTP webrtc-datachannel`,
        `c=IN IP4 ${this.ip}`,
        `a=ice-ufrag:${ICE_UFRAG}`,
        `a=ice-pwd:${ICE_PWD}`,
        `a=fingerprint:sha-256 ${FINGERPRINT}`,
        "a=setup:active",
        "a=mid:0",
        "a=sctp-port:5000",
        "",
      ].join("\r\n");

      await pc.setRemoteDescription({ type: "answer", sdp });
      await pc.addIceCandidate({
        candidate: `candidate:1 1 UDP 2130706431 ${this.ip} ${this.port} typ host`,
        sdpMid: "0",
        sdpMLineIndex: 0,
      });
      await waitConnected(pc);
      await waitChannelOpen(keepalive, pc);
      if (this.pc !== pc || this._dead) {
        throw new Error("Pulsar connection was closed during setup");
      }

      pc.addEventListener("connectionstatechange", () => {
        if (
          (pc.connectionState === "failed" ||
            pc.connectionState === "disconnected" ||
            pc.connectionState === "closed") &&
          !this._dead
        ) {
          this._dead = true;
          if (this.onDown) this.onDown();
        }
      });
    } catch (error) {
      try {
        pc.close();
      } catch {
        // already closed
      }
      if (this.pc === pc) {
        this.pc = null;
        this.keepalive = null;
      }
      throw error;
    }
  }

  private _teardown(): void {
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // already closed
      }
    }
    this.pc = null;
    this.keepalive = null;
  }

  /** Open one raw TCP connection (one DataChannel labelled socket/host:port). */
  openSocket(dest: string): DataChannelSocket {
    if (!this.pc) throw new Error("pulsar tunnel is not connected");
    return new DataChannelSocket(this.pc, dest);
  }

  /**
   * The libcurl custom transport for this tunnel: a *constructable* function
   * (libcurl's socket layer calls `new transport(url)`) turning a transport
   * URL into a Pulsar socket to the destination it carries. `baseUrl` is the
   * Wisp-over-Pulsar base whose path must be stripped to reach the
   * destination; omit it for direct Pulsar (`wss://pulsar-tunnel.local/`).
   */
  makeLibcurlTransport(baseUrl?: string): (new (url: string) => DataChannelSocket) {
    const tunnel = this;
    return function PulsarTransport(url: string): DataChannelSocket {
      const dest = pulsarDestination(url, baseUrl);
      if (!dest) {
        throw new Error('libcurl transport: no destination in URL "' + url + '"');
      }
      if (dest.lastIndexOf(":") === -1) {
        throw new Error('libcurl transport: invalid destination "' + dest + '"');
      }
      return tunnel.openSocket(dest);
    } as unknown as new (url: string) => DataChannelSocket;
  }

  close(): void {
    this._dead = true;
    this._teardown();
  }
}
