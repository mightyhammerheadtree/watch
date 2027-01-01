import test from 'node:test';
import assert from 'node:assert/strict';
import { CarrierWebSocket } from '../assets/app/wisp-carrier.mjs';

class FakeCurlWebSocket {
  constructor(url) { this.url = url; this.sent = []; FakeCurlWebSocket.latest = this; }
  send(data) { this.sent.push(data); }
  close() { this.closed = true; this.onclose?.(); }
}
const fakeLib = { CurlWebSocket: FakeCurlWebSocket };

test('adapts CurlWebSocket callbacks and binary frames to WebSocket events', () => {
  const socket = new CarrierWebSocket(fakeLib, 'wss://relay.example/wisp/', { timeoutMs: 1000 });
  const events = [];
  socket.addEventListener('open', () => events.push('open'));
  socket.addEventListener('message', event => events.push(event.data));
  socket.addEventListener('close', () => events.push('close'));
  const curlSocket = FakeCurlWebSocket.latest;

  curlSocket.onopen();
  const frame = new Uint8Array([1, 2, 3]);
  curlSocket.onmessage(frame);
  assert.equal(socket.readyState, socket.OPEN);
  assert.deepEqual(events, ['open', frame]);

  socket.send(frame);
  assert.equal(curlSocket.sent[0], frame);
  socket.close();
  assert.equal(socket.readyState, socket.CLOSED);
  assert.deepEqual(events, ['open', frame, 'close']);
  clearTimeout(socket._watchdog);
});

test('pre-open carrier failure emits error and close exactly once', () => {
  const socket = new CarrierWebSocket(fakeLib, 'wss://relay.example/wisp/', { timeoutMs: 1000 });
  let errors = 0;
  let closes = 0;
  socket.addEventListener('error', () => errors++);
  socket.addEventListener('close', () => closes++);
  FakeCurlWebSocket.latest.onerror(new Error('connection failed'));
  assert.equal(socket.readyState, socket.CLOSED);
  assert.equal(errors, 1);
  assert.equal(closes, 1);
  clearTimeout(socket._watchdog);
});
