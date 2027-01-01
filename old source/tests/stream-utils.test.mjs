import test from 'node:test';
import assert from 'node:assert/strict';
import { isHlsTextResponse, streamType, unwrapProxyTarget } from '../assets/app/stream-utils.mjs';

test('classifies a proxy-wrapped HLS URL as HLS', () => {
  const target = 'https://media.example/playlist.m3u8?token=a';
  const proxy = new URL('https://api.animetsu.site/proxy');
  proxy.searchParams.set('url', target);
  assert.equal(unwrapProxyTarget(proxy.href), target);
  assert.equal(streamType(proxy.href), 'hls');
});

test('uses explicit MIME/type metadata and recognizes embed pages', () => {
  assert.equal(streamType('https://cdn.example/file', 'application/x-mpegURL'), 'hls');
  assert.equal(streamType('https://cdn.example/file.mp4', 'video/mp4'), 'mp4');
  assert.equal(streamType('https://embed.example/e/abc'), 'iframe');
});

test('parses playlists as text without converting text/plain media segments', () => {
  assert.equal(isHlsTextResponse({ responseType: 'text', url: 'https://cdn.example/index' }), true);
  assert.equal(isHlsTextResponse({ type: 'level', url: 'https://cdn.example/index' }), true);
  assert.equal(isHlsTextResponse({ responseType: 'arraybuffer', type: 'fragment', url: 'https://cdn.example/seg.ts', contentType: 'text/plain' }), false);
  assert.equal(isHlsTextResponse({ responseType: 'arraybuffer', type: 'manifest', url: 'https://cdn.example/index', contentType: 'text/plain' }), true);
  assert.equal(isHlsTextResponse({ responseType: 'arraybuffer', url: 'https://cdn.example/index.m3u8', contentType: 'application/octet-stream' }), true);
});
