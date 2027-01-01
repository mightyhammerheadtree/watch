import test from 'node:test';
import assert from 'node:assert/strict';
import { PulsarTunnel } from '../assets/app/pulsar.js';

test('Pulsar libcurl transport strips the configured WISP base path', () => {
  const tunnel = new PulsarTunnel('127.0.0.1', 4393);
  tunnel.openSocket = destination => ({ destination });
  const overWispPath = tunnel.makeLibcurlTransport('wss://relay.example/wisp/');
  assert.deepEqual(overWispPath('wss://relay.example/wisp/example.com:443'), {
    destination: 'example.com:443'
  });
});

test('Pulsar libcurl transport keeps its root-path behavior for regular Pulsar requests', () => {
  const tunnel = new PulsarTunnel('127.0.0.1', 4393);
  tunnel.openSocket = destination => ({ destination });
  const directPulsar = tunnel.makeLibcurlTransport();
  assert.deepEqual(directPulsar('wss://pulsar-tunnel.local/example.com:443'), {
    destination: 'example.com:443'
  });
});
