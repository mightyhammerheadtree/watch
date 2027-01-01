// EventTarget adapter for libcurl's callback-style websocket over Pulsar.
// WispConnection speaks the browser WebSocket event API; CurlWebSocket speaks
// callbacks and uses libcurl's configured transport (the Pulsar DataChannel).
function closeEvent() {
  return typeof CloseEvent === 'function' ? new CloseEvent('close') : new Event('close');
}

export class CarrierWebSocket extends EventTarget {
  constructor(lib, url, { timeoutMs = 35000 } = {}) {
    super();
    this.url = url;
    this.binaryType = 'arraybuffer';
    this.CONNECTING = 0; this.OPEN = 1; this.CLOSING = 2; this.CLOSED = 3;
    this.readyState = this.CONNECTING;
    this.bufferedAmount = 0;
    this._settled = false;
    this._socket = new lib.CurlWebSocket(url);
    this._watchdog = setTimeout(() => this._fail(), timeoutMs);
    this._socket.onopen = () => {
      if (this._settled) return;
      this._settled = true;
      clearTimeout(this._watchdog);
      this.readyState = this.OPEN;
      this.dispatchEvent(new Event('open'));
    };
    this._socket.onmessage = data => {
      if (this.readyState !== this.OPEN) return;
      const payload = data instanceof ArrayBuffer || ArrayBuffer.isView(data)
        ? data : new TextEncoder().encode(String(data));
      this.dispatchEvent(new MessageEvent('message', { data: payload }));
    };
    this._socket.onerror = () => this._fail();
    this._socket.onclose = () => this._finishClose();
  }

  send(data) {
    if (this.readyState !== this.OPEN) throw new Error('WISP carrier websocket is not open');
    this._socket.send(data);
  }

  close() {
    if (this.readyState === this.CLOSED || this.readyState === this.CLOSING) return;
    this.readyState = this.CLOSING;
    clearTimeout(this._watchdog);
    try { this._socket.close(); } catch {}
    this._finishClose();
  }

  _fail() {
    if (this.readyState === this.CLOSED) return;
    clearTimeout(this._watchdog);
    this.readyState = this.CLOSED;
    this.dispatchEvent(new Event('error'));
    this.dispatchEvent(closeEvent());
    try { this._socket.close(); } catch {}
  }

  _finishClose() {
    if (this.readyState === this.CLOSED) return;
    clearTimeout(this._watchdog);
    this.readyState = this.CLOSED;
    this.dispatchEvent(closeEvent());
  }
}
