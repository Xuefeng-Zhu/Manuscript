import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { createAPI } from '../server/api.mjs';

// Exercise the middleware without opening sockets or contacting any external service.
function fixture(provider) {
  const dispatch = createAPI({ provider });
  return async (url, { method = 'POST', headers, chunks = [], peer = '127.0.0.1', res = new EventEmitter() } = {}) => {
    const req = Object.assign(Readable.from(chunks.map(c => typeof c === 'string' ? Buffer.from(c) : c)), {
      method, url, socket: { remoteAddress: peer },
      headers: {
        host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173', 'x-asl-consent': 'yes',
        'content-type': 'video/webm; codecs=vp8',
        ...headers,
      },
    });
    const out = { headers: new Map([['Access-Control-Allow-Origin', '*']]) };
    res.removeHeader = key => out.headers.delete(key);
    res.setHeader = (key, value) => out.headers.set(key, value);
    res.writeHead = status => { out.status = status; };
    res.end = data => { out.body = JSON.parse(data); };
    await dispatch(req, res, () => { out.next = true; });
    return out;
  };
}

test('exposes status only, passes non-API traffic through and handles offline mode', async () => {
  const request = fixture(null);
  assert.equal((await request('/api-guide')).next, true);
  const status = await request('/api/status', { method: 'GET' });
  assert.equal(status.status, 200);
  assert.deepEqual(status.body, { live: false });
  assert.equal(status.headers.get('Cache-Control'), 'no-store');
  assert.equal(status.headers.has('Access-Control-Allow-Origin'), false);
  assert.equal((await request('/api/question')).status, 404);
  assert.equal((await request('/api/recognize')).status, 503);
  assert.equal((await request('/api/other')).status, 404);
  assert.equal((await request('/api/recognize', { method: 'GET' })).status, 405);
});

test('requires loopback, a matching origin and explicit consent on the recognition route', async () => {
  let calls = 0;
  const request = fixture({ recognize: () => calls++ });
  for (const url of ['/api/recognize']) {
    for (const headers of [
      { 'x-asl-consent': undefined }, { 'x-asl-consent': 'no' }, { origin: undefined },
      { origin: 'http://localhost:5173' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' },
      { host: 'remote.example', origin: 'http://remote.example' },
    ]) assert.equal((await request(url, { headers })).status, 403);
    assert.equal((await request(url, { peer: '192.0.2.1' })).status, 403);
  }
  assert.equal(calls, 0);
});

test('forwards raw video and exposes only real timed segments, with no invented fallback', async () => {
  const segment = { start: 0.003, end: 2.034, text: 'Once upon a time.' };
  const videos = [];
  const request = fixture({
    async recognize(blob, { signal }) {
      videos.push([blob.type, await blob.text(), signal.aborted]);
      return { text: segment.text, segments: videos.length === 1 ? [{ ...segment, id: 'internal' }] : undefined, secret: true };
    },
  });
  assert.deepEqual((await request('/api/status', { method: 'GET' })).body, { live: true });
  const result = await request('/api/recognize', { chunks: ['video', ' bytes'] });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { text: segment.text, segments: [segment] });
  const second = await request('/api/recognize', { headers: { 'content-type': 'video/quicktime' }, chunks: ['mov'] });
  assert.deepEqual(second.body, { text: segment.text, segments: [] });
  assert.deepEqual(videos, [['video/webm', 'video bytes', false], ['video/quicktime', 'mov', false]]);
});

test('checks raw video type, nonempty content and the 32 MiB limit even on streamed uploads', async () => {
  const sizes = [];
  const request = fixture({ recognize: async blob => { sizes.push(blob.size); return { text: 'Story' }; } });
  const recognize = opts => request('/api/recognize', opts);
  const max = 32 * 1024 * 1024;
  const chunks = Array(32).fill(Buffer.alloc(1024 * 1024));
  assert.equal((await recognize({})).status, 400);
  assert.equal((await recognize({ headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await recognize({ headers: { 'content-length': String(max + 1) } })).status, 413);
  assert.equal((await recognize({ chunks: [...chunks, 'x'] })).status, 413);
  assert.equal((await recognize({ chunks, headers: { 'content-type': 'video/mp4' } })).status, 200);
  assert.deepEqual(sizes, [max]);
});

test('redacts unexpected errors and bounds attempts', async () => {
  let calls = 0;
  const request = fixture({
    recognize: () => { calls++; throw Object.assign(new Error('sensitive'), { name: 'SignSpeakError' }); },
  });
  for (let i = 0; i < 13; i++) {
    const result = await request('/api/recognize', { chunks: ['video'] });
    assert.equal(result.status, i < 12 ? 502 : 429);
    assert.doesNotMatch(result.body.error, /sensitive/);
  }
  assert.equal(calls, 12);
});

test('cancels provider work when a client disconnects', async () => {
  const res = new EventEmitter();
  let canceled = false;
  const request = fixture({
    recognize: async (_, { signal }) => {
      res.destroyed = true;
      res.emit('close');
      canceled = signal.aborted;
      signal.throwIfAborted();
    },
  });
  const result = await request('/api/recognize', { chunks: ['video'], res });
  assert.equal(canceled, true);
  assert.equal(result.body, undefined);
});
