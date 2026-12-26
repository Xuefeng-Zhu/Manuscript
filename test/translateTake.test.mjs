import test from 'node:test'
import assert from 'node:assert/strict'
import { blockedReason, translateTake } from '../src/translateTake.mjs'

const clip = new Blob(['new take'], { type: 'video/webm' })
const live = () => new AbortController().signal
const reply = (t, body, status) => t.mock.method(globalThis, 'fetch', async () => Response.json(body, { status }))
const hang = t => t.mock.method(globalThis, 'fetch', (_, { signal }) => new Promise((_, reject) => {
  if (signal.aborted) reject(signal.reason)
  signal.addEventListener('abort', () => reject(signal.reason))
}))

test('sends only the supplied blob with consent and a normalized type', async t => {
  const fetch = reply(t, { text: 'Hello' })
  const named = new File(['new take'], 'Private title.MOV')
  for (const [blob, type] of [
    [new Blob(['new take'], { type: 'Video/WebM; codecs=vp9' }), 'video/webm'],
    [named, 'video/quicktime'],
  ]) {
    await translateTake(blob, 2, live())
    const [url, { signal, ...init }] = fetch.mock.calls.at(-1).arguments
    assert.equal(url, '/api/recognize')
    assert.ok(signal instanceof AbortSignal)
    assert.equal(init.body, blob)
    assert.deepEqual({ ...init, body: null }, {
      method: 'POST', body: null, headers: { 'Content-Type': type, 'X-ASL-Consent': 'yes' },
    })
  }
  assert.equal(fetch.mock.callCount(), 2)
})

test('blocks takes over 90 seconds, over 32 MiB, or of another type', () => {
  const sized = size => ({ size, type: 'video/mp4' })
  const max = 32 * 1024 ** 2
  assert.equal(blockedReason(sized(max), 90), '')
  assert.match(blockedReason(sized(max), 90.01), /90 seconds/)
  assert.match(blockedReason(sized(max + 1), 90), /32 MiB/)
  assert.match(blockedReason(new Blob(['x'], { type: 'text/plain' }), 1), /MP4, WebM or MOV/)
})

test('never uploads an ineligible take', async t => {
  const fetch = reply(t, { text: 'Hello' })
  for (const [blob, duration, message] of [
    [new Blob([], { type: 'video/webm' }), 2, /empty/],
    [clip, 0, /no length/],
    [clip, -1, /no length/],
    [clip, NaN, /no length/],
    [clip, 90.01, /90 seconds/],
    [{ size: 32 * 1024 ** 2 + 1, type: 'video/mp4' }, 2, /32 MiB/],
    [new Blob(['x'], { type: 'text/plain' }), 2, /MP4, WebM or MOV/],
  ]) {
    assert.match(blockedReason(blob, duration), message)
    await assert.rejects(translateTake(blob, duration, live()), message)
  }
  assert.equal(fetch.mock.callCount(), 0)
})

test('keeps usable timing and clamps a slight overrun', async t => {
  reply(t, { segments: [{ start: 1, end: 2.4, text: ' Two ' }, { start: 0, end: 1, text: 'One' }], model: 'm', confidence: 0 })
  assert.deepEqual(await translateTake(clip, 2, live()), {
    segments: [{ start: 0, end: 1, text: 'One' }, { start: 1, end: 2, text: 'Two' }], model: 'm', confidence: 0,
  })
})

test('keeps the text as one untimed passage when timing is missing or unusable', async t => {
  const segments = [{ start: 0, end: 1, text: 'One' }, { start: 1, end: 9, text: 'Two' }]
  for (const [body, text] of [[{ text: ' Hello ' }, 'Hello'], [{ segments }, 'One Two'], [{ segments, text: 'Full' }, 'Full']]) {
    reply(t, body)
    assert.deepEqual(await translateTake(clip, 2, live()), { segments: [{ start: 0, end: 2, text }], timed: false })
    t.mock.restoreAll()
  }
  reply(t, { segments: [] })
  await assert.rejects(translateTake(clip, 2, live()), /no phrases/)
})

test('reports network, service and malformed-response failures', async t => {
  for (const [respond, message] of [
    [async () => { throw new TypeError('fetch failed') }, /Couldn’t reach/],
    [async () => Response.json({ error: 'Out of credits' }, { status: 402 }), /Out of credits/],
    [async () => Response.json({ text: 'Hello' }, { status: 500 }), /could not translate/],
    [async () => new Response('<html>'), /could not translate/],
  ]) {
    t.mock.method(globalThis, 'fetch', respond)
    await assert.rejects(translateTake(clip, 2, live()), message)
    t.mock.restoreAll()
  }
})

test('passes cancellation through while sending and while reading the reply', async t => {
  const sending = new AbortController()
  hang(t)
  const pending = translateTake(clip, 2, sending.signal)
  sending.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  t.mock.restoreAll()

  const reading = new AbortController()
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true, json: async () => { reading.abort(); throw reading.signal.reason },
  }))
  await assert.rejects(translateTake(clip, 2, reading.signal), { name: 'AbortError' })
})

test('reports a timeout separately from cancellation', async t => {
  const limit = new AbortController()
  const timeout = t.mock.method(AbortSignal, 'timeout', () => limit.signal)
  hang(t)
  const pending = translateTake(clip, 2, live())
  limit.abort(new DOMException('Timed out', 'TimeoutError'))
  await assert.rejects(pending, /too long to respond/)
  assert.deepEqual(timeout.mock.calls[0].arguments, [250_000])
})
