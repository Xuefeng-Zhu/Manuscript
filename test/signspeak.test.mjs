import test from 'node:test';
import assert from 'node:assert/strict';
import { createSignSpeak } from '../server/signspeak.mjs';

const baseUrl = 'https://provider.invalid/v1/';
const clip = new Blob(['mock video'], { type: 'video/webm;codecs=vp8' });
const ready = { id: 'file_mock', status: 'ready' };
const done = { id: 'job_mock', status: 'completed', text: 'Hello' };

function fixture(responses, options = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ ...init, url });
    const item = responses.shift();
    if (typeof item === 'function') return item(init);
    return item instanceof Response ? item : Response.json(item);
  };
  const client = createSignSpeak({ apiKey: 'fixture', baseUrl, fetchImpl, pollMs: 0, ...options });
  const paths = () => calls.map(({ method, url }) => method + ' ' + url.slice(baseUrl.length));
  return { client, calls, paths };
}

test('checks the upload, reads the clip without prompting the answer, then requests deletion', async () => {
  const { client, calls, paths } = fixture([
    Response.json({ ...ready, status: 'processing' }, { status: 201 }),
    ready,
    { id: 't1', status: 'queued' },
    { id: 't1', status: 'completed', text: '  At noon.  ' },
    { deleted: true },
  ]);
  assert.deepEqual(await client.recognize(clip), { text: 'At noon.', segments: [] });
  assert.deepEqual(paths(), ['POST files', 'GET files/file_mock', 'POST sign/translations',
    'GET sign/translations/t1', 'DELETE files/file_mock']);
  const form = calls[0].body;
  assert.deepEqual([...form.keys()], ['purpose', 'file']);
  assert.equal(form.get('purpose'), 'input');
  assert.equal(form.get('file').name, 'recording.webm');
  assert.equal(form.get('file').size, clip.size);
  assert.deepEqual(JSON.parse(calls[2].body), {
    model: 'iris.5.gaze', input: { file_id: 'file_mock' },
  });
});

test('uses only actual segment times in seconds, keeping gaps and full transcript intact', async () => {
  const text = 'She ran. The bus had left. She went home.';
  const first = { start: 0, end: 1.104, text: 'She ran.' };
  const last = { start: 4.723, end: 6, text: 'She went home.' };
  const { client } = fixture([
    ready,
    { id: 't', status: 'completed', text, segments: [
      { id: 'seg_1', ...first }, null, { start: '1', end: 2, text: 'unreliable' },
      { start: 1, text: 'missing end' }, { start: -1, end: 1, text: 'negative' },
      { start: 2, end: 1, text: 'reversed' }, { start: 2, end: 2, text: 'zero' },
      { start: 3, end: 4, text: ' ' }, { id: 'seg_3', ...last },
    ] },
    { deleted: true },
  ]);
  assert.deepEqual(await client.recognize(clip), { text, segments: [first, last] });
});

test('retries the same job idempotently, but a new request gets a new identifier', async () => {
  const { client, calls } = fixture([
    ready, new Response(null, { status: 429, headers: { 'Retry-After': '0' } }),
    done, {deleted:true}, ready, done, {deleted:true},
  ]);
  await client.recognize(clip);
  await client.recognize(clip);
  const [a, retry, b] = calls.filter(c => c.url.endsWith('translations')).map(c => c.headers['Idempotency-Key']);
  assert.ok(a);
  assert.equal(a, retry);
  assert.notEqual(a, b);
  assert.equal(calls[1].body, calls[2].body);
});

test('unsafe uploads are not repeated when the response is lost', async () => {
  const { client, paths } = fixture([() => { throw new TypeError('unreachable'); }]);
  await assert.rejects(client.recognize(clip), { code: 'network' });
  assert.deepEqual(paths(), ['POST files']);
});

test('no upload is left unaddressed after failed, canceled or empty translations', async () => {
  for (const [status, code] of [['failed', 'job_failed'], ['canceled', 'job_canceled'], ['completed', 'no_signing']]) {
    const { client, paths } = fixture([ready, { id: 't', status, text: ' ' }, { deleted: true }]);
    await assert.rejects(client.recognize(clip), { code });
    assert.deepEqual(paths(), ['POST files', 'POST sign/translations', 'DELETE files/file_mock']);
  }
});

test('rejected uploads are deleted, even if the service already removed the file', async () => {
  const { client, paths } = fixture([{ ...ready, status: 'rejected' }, new Response(null, { status: 404 })]);
  await assert.rejects(client.recognize(clip), { code: 'unsupported_video' });
  assert.deepEqual(paths(), ['POST files', 'DELETE files/file_mock']);
});

test('abort cancels the pending translation and cleans up with fresh signals', async () => {
  const controller = new AbortController();
  const { client, calls, paths } = fixture([
    ready,
    { id: 't1', status: 'in_progress' },
    () => { controller.abort(); throw controller.signal.reason; },
    { status: 'canceled' },
    { deleted: true },
  ]);
  await assert.rejects(client.recognize(clip, { signal: controller.signal }), { name: 'AbortError' });
  assert.deepEqual(paths(), ['POST files', 'POST sign/translations', 'GET sign/translations/t1',
    'POST sign/translations/t1/cancel', 'DELETE files/file_mock']);
  assert.ok(calls.slice(-2).every(({ signal }) => !signal.aborted));
});

test('invalid input and pre-aborted requests never leave the server', async () => {
  const { client, calls } = fixture([]);
  assert.throws(() => createSignSpeak(), { code: 'not_configured' });
  await assert.rejects(client.recognize(new Blob([])), { code: 'invalid_video' });
  await assert.rejects(client.recognize(clip, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(calls.length, 0);
});

test('captures the resolved model and actual measurements without exposing job fields', async () => {
  const model = 'iris.5.gaze-2026-12-16';
  const { client } = fixture([ready, {
    id: 'job_1', status: 'completed', text: 'Three books.', model,
    usage: { input_seconds: 4.16 }, confidence: 0, metadata: { private: 'omit' },
  }, { deleted: true }]);
  assert.deepEqual(await client.recognize(clip), {
    text: 'Three books.', segments: [], model, seconds: 4.16, confidence: 0,
  });
});

test('quota and credit failures never trigger another job attempt or leak upstream messages', async () => {
  for (const [status, code] of [[429, 'quota'], [402, 'credits']]) {
    const { client, paths } = fixture([ready, Response.json({
      error: { code: status === 429 ? 'quota_exceeded' : 'insufficient_credits', message: 'private' },
    }, {status}), {deleted:true}]);
    await assert.rejects(client.recognize(clip), e=>e.code===code && !e.message.includes('private'));
    assert.deepEqual(paths(), ['POST files', 'POST sign/translations', 'DELETE files/file_mock']);
  }
});

test('provider duration enforces the limit before starting a paid request', async () => {
  const { client, paths } = fixture([
    { ...ready, status: 'processing' }, { ...ready, duration_sec: 91 }, { deleted: true },
  ]);
  await assert.rejects(client.recognize(clip), { code: 'too_long' });
  assert.deepEqual(paths(), ['POST files', 'GET files/file_mock', 'DELETE files/file_mock']);
});
