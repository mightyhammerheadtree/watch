// EventTarget adapter for libcurl's callback-style websocket over Pulsar.
//
// Ported from the previous app ("old source/assets/app/wisp-carrier.mjs").
// When Wisp itself rides over Pulsar, libcurl's WispConnection must open its
// websocket to the Wisp relay through Pulsar instead of a browser WebSocket.
// The relay websocket is then a libcurl CurlWebSocket: libcurl performs the
// TLS + WebSocket upgrade over the raw Pulsar TCP socket (the custom libcurl
// transport), and this adapter presents CurlWebSocket's callbacks as the
// EventTarget/WebSocket-shaped interface WispConnection expects — the same
// shape the factory hook patched into assets/vendor/libcurl-transport.mjs
// hands it. See src/pages/browser/static-transport.ts for who wires it up.

type LibcurlLike = {
  CurlWebSocket: new (url: string) => {
    onopen: (() => void) | null;
    onmessage: ((data: ArrayBuffer | ArrayBufferView) => void) | null;
    onerror: (() => void) | null;
    onclose: (() => void) | null;
    send(data: unknown): void;
    close(): void;
  };
};

function closeEvent(): Event {
  return typeof CloseEvent === "function" ? new CloseEvent("close") : new Event("close");
}

export class CarrierWebSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readonly url: string;
  binaryType = "arraybuffer";
  CONNECTING = 0;
  OPEN = 1;
  CLOSING = 2;
  CLOSED = 3;
  readyState = CarrierWebSocket.CONNECTING;
  bufferedAmount = 0;
  private _settled = false;
  private _socket: InstanceType<LibcurlLike["CurlWebSocket"]>;
  private _watchdog: ReturnType<typeof setTimeout>;

  constructor(lib: LibcurlLike, url: string, { timeoutMs = 35_000 }: { timeoutMs?: number } = {}) {
    super();
    this.url = url;
    this._socket = new lib.CurlWebSocket(url);
    this._watchdog = setTimeout(() => this._fail(), timeoutMs);
    this._socket.onopen = () => {
      if (this._settled) return;
      this._settled = true;
      clearTimeout(this._watchdog);
      this.readyState = CarrierWebSocket.OPEN;
      this.dispatchEvent(new Event("open"));
    };
    this._socket.onmessage = (data) => {
      if (this.readyState !== CarrierWebSocket.OPEN) return;
      const payload =
        data instanceof ArrayBuffer || ArrayBuffer.isView(data)
          ? data
          : new TextEncoder().encode(String(data));
      this.dispatchEvent(new MessageEvent("message", { data: payload }));
    };
    this._socket.onerror = () => this._fail();
    this._socket.onclose = () => this._finishClose();
  }

  send(data: ArrayBuffer | ArrayBufferView | string): void {
    if (this.readyState !== CarrierWebSocket.OPEN) {
      throw new Error("WISP carrier websocket is not open");
    }
    this._socket.send(data);
  }

  close(): void {
    if (this.readyState === CarrierWebSocket.CLOSED || this.readyState === CarrierWebSocket.CLOSING) {
      return;
    }
    this.readyState = CarrierWebSocket.CLOSING;
    clearTimeout(this._watchdog);
    try {
      this._socket.close();
    } catch {
      // already gone
    }
    this._finishClose();
  }

  private _fail(): void {
    if (this.readyState === CarrierWebSocket.CLOSED) return;
    clearTimeout(this._watchdog);
    this.readyState = CarrierWebSocket.CLOSED;
    this.dispatchEvent(new Event("error"));
    this.dispatchEvent(closeEvent());
    try {
      this._socket.close();
    } catch {
      // already gone
    }
  }

  private _finishClose(): void {
    if (this.readyState === CarrierWebSocket.CLOSED) return;
    clearTimeout(this._watchdog);
    this.readyState = CarrierWebSocket.CLOSED;
    this.dispatchEvent(closeEvent());
  }
}
