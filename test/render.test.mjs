import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSplice } from '../server/splice.mjs'

const env = { ...process.env, PATH: [process.env.PATH, '/opt/homebrew/bin'].filter(Boolean).join(':') }
const installed = ['ffmpeg', 'ffprobe'].every(name => spawnSync(name, ['-version'], { env }).status === 0)

function run(name, ...args) {
  const { status, stdout, stderr, error } = spawnSync(name, args, { env, timeout: 60_000, maxBuffer: 2 ** 26 })
  assert.equal(status, 0, `${name}: ${error ?? stderr}`)
  return stdout
}

async function serve(t) {
  const splice = createSplice()
  const server = createServer((req, res) => splice(req, res, () => { res.statusCode = 404; res.end() }))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  const origin = `http://127.0.0.1:${server.address().port}`
  return (base, take, headers = {}) => {
    const all = {
      origin, 'content-type': 'application/octet-stream', 'x-manuscript-edit': '1',
      'x-source-bytes': String(base.length), 'x-cut-start': '0.5', 'x-cut-end': '1.75', ...headers,
    }
    return fetch(`${origin}/api/splice`, {
      method: 'POST', body: new Blob([base, take]), signal: AbortSignal.timeout(120_000),
      headers: Object.fromEntries(Object.entries(all).filter(([, value]) => value !== null)),
    })
  }
}

async function assertError(response, status, name) {
  assert.equal(response.status, status, name)
  const { error } = await response.json()
  assert.ok(typeof error === 'string' && error, name)
}

test('only accepts same-origin edits', async t => {
  const send = await serve(t)
  const [base, take] = [Buffer.from('base'), Buffer.from('take')]
  for (const [name, headers] of Object.entries({
    'other origin': { origin: 'https://example.com' },
    'no origin': { origin: null },
    'no edit header': { 'x-manuscript-edit': null },
  })) await assertError(await send(base, take, headers), 403, name)
})

test('rejects invalid payloads', async t => {
  const send = await serve(t)
  const [base, take] = [Buffer.from('base'), Buffer.from('take')]
  await assertError(await send(base, take, { 'content-type': 'video/mp4' }), 415, 'type')
  await assertError(await send(base, take, { 'x-source-bytes': '0' }), 400, 'source size')
  await assertError(await send(base, take, { 'x-source-bytes': String(2 ** 27 + 1) }), 413, 'too large')
  await assertError(await send(base, Buffer.alloc(0)), 400, 'no take')
  await assertError(await send(base, take, { 'x-cut-start': '-1' }), 400, 'cut time')
  await assertError(await send(base, take, { 'x-cut-start': '1.8' }), 400, 'reversed cut')
})

test('renders edits with FFmpeg', { skip: !installed && 'FFmpeg is not installed' }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'manuscript-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const secret = 'provider-secret-for-test'
  const previous = process.env.SIGN_SPEAK_API_KEY
  process.env.SIGN_SPEAK_API_KEY = secret
  t.after(() => {
    if (previous === undefined) delete process.env.SIGN_SPEAK_API_KEY
    else process.env.SIGN_SPEAK_API_KEY = previous
  })
  const [basePath, takePath, output] = ['base.mp4', 'take.mp4', 'edited.mp4'].map(name => join(dir, name))
  const encode = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p']
  run('ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=blue:s=320x180:r=30:d=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2', ...encode, '-c:a', 'aac', basePath)
  run('ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=160x240:r=30:d=1', ...encode, takePath)
  const [base, take] = await Promise.all([readFile(basePath), readFile(takePath)])
  const send = await serve(t)

  async function edit(start, end, expected) {
    const response = await send(base, take, { 'x-cut-start': String(start), 'x-cut-end': String(end) })
    assert.equal(response.status, 200, response.ok ? '' : await response.text())
    assert.match(response.headers.get('content-type'), /^video\/mp4\b/)
    const bytes = Buffer.from(await response.arrayBuffer())
    for (const text of [JSON.stringify([...response.headers]), bytes.toString('latin1')]) {
      assert.ok(!text.includes(secret) && !/sign-?speak/i.test(text), 'Provider details leaked.')
    }
    await writeFile(output, bytes)
    const { streams, format } = JSON.parse(run('ffprobe', '-v', 'error', '-of', 'json', '-show_streams', '-show_format', output))
    const video = streams.find(stream => stream.codec_type === 'video')
    assert.equal(video.codec_name, 'h264')
    assert.match(format.format_name, /mp4/)
    const near = (value, target) => assert.ok(Math.abs(Number(value) - target) < 0.08, `${value} is not near ${target}`)
    near(video.duration, expected)
    near(format.duration, expected)
    near(response.headers.get('x-video-duration'), expected)
    near(response.headers.get('x-take-duration'), 1)
    return { video, audio: streams.find(stream => stream.codec_type === 'audio') }
  }
  const decode = (at, ...args) => run('ffmpeg', '-v', 'error', '-ss', String(at), '-i', output, ...args, 'pipe:1')
  const isRed = at => { const [r, , b] = decode(at, '-frames:v', '1', '-vf', 'crop=2:2,format=rgb24', '-f', 'rawvideo'); return r > b }
  const isLoud = at => new Int16Array(new Uint8Array(decode(at, '-t', '0.1', '-vn', '-ac', '1', '-f', 's16le')).buffer).some(v => Math.abs(v) > 500)

  const { video, audio } = await edit(0.5, 1.75, 1.75)
  assert.deepEqual([video.width, video.height], [320, 180])
  assert.ok(audio, 'The original audio is missing.')
  assert.deepEqual([0.2, 1, 1.6].map(isRed), [false, true, false])
  assert.deepEqual([0.2, 1, 1.6].map(isLoud), [true, false, true])
  await edit(0, 2, 1)
  assert.deepEqual([0.1, 0.5, 0.9].map(isRed), [true, true, true])

  const snapped = await send(base, take, { 'x-cut-start': '0.51', 'x-cut-end': '1.49' })
  assert.equal(snapped.status, 200)
  assert.deepEqual(['x-cut-start', 'x-cut-end', 'x-video-duration'].map(name => Number(snapped.headers.get(name))), [0.5, 1.5, 2])
  await snapped.arrayBuffer()
  await assertError(await send(base, take, { 'x-cut-start': '0.5', 'x-cut-end': '0.51' }), 400, 'empty cut')
})
