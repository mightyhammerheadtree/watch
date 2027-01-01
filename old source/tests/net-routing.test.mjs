import test from 'node:test';
import assert from 'node:assert/strict';
import { backendChain, hostOf } from '../assets/app/net-routing.mjs';

const animetsu = 'https://api.animetsu.site/watch/reanime/123/sub/reanime-1';

test('automatic routing consistently tries direct, WISP, WISP over Pulsar, then Pulsar', () => {
  const expected = ['direct', 'wisp', 'wisp-pulsar', 'pulsar'];
  assert.deepEqual(backendChain(animetsu, 'auto'), expected);
  assert.deepEqual(backendChain(animetsu, 'auto', 'pulsar'), expected);
  assert.deepEqual(backendChain('https://mangatown.com/manga/1'), expected);
  assert.deepEqual(backendChain('https://kitsu.io/api/edge/anime'), expected);
});

test('explicit transport selection remains a single-backend route', () => {
  assert.deepEqual(backendChain(animetsu, 'direct'), ['direct']);
  assert.deepEqual(backendChain(animetsu, 'wisp'), ['wisp']);
  assert.deepEqual(backendChain(animetsu, 'pulsar'), ['pulsar']);
});

test('URL hosts normalize correctly', () => {
  assert.equal(hostOf(animetsu), 'api.animetsu.site');
});
