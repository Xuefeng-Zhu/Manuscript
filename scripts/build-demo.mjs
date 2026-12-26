// Private test fixture. Do not redistribute the rendered media.
// Two edits of official Sign-Speak developer samples, not two natural monologues.
// https://app.theneo.io/sign-speak/sign-speak-api/sample-sentences
// Each IRIS 5 Gaze translation came from the individual muted source clip.
// The output only shifts those original times by the preceding clips' lengths.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const work = resolve(process.argv[2] || join(root, '../work'))
const output = join(root, 'public/demo')
const fps = 30
mkdirSync(output, { recursive: true })

function probe(file) {
  return JSON.parse(execFileSync('ffprobe', [
    '-v', 'error', '-show_streams', '-of', 'json', file
  ])).streams
}
function render(...args) {
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args])
}
function source(id) {
  const file = join(work, 'samples', 'clip-' + id + '.mp4')
  const result = JSON.parse(readFileSync(join(work, 'gaze', 'clip-' + id + '.json')))
  assert.equal(result.inputDigest, createHash('sha256').update(readFileSync(file)).digest('hex'))
  assert.equal(result.model, 'iris.5.gaze')
  const [video] = probe(file)
  const frames = Number(video.nb_frames)
  assert.equal(frames, Math.round(Number(video.duration) * fps))
  assert.ok(Math.abs(Number(video.duration) - result.seconds) < 0.01)
  return { file, frames, segments: result.segments }
}

function draft(name, ids, phoneFrame) {
  const clips = ids.map(source)
  const video = join(output, name + '.mp4')
  const filters = clips.map((_, i) =>
    '[' + i + ':v]fps=30,scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2,' +
    'pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0x101016,setsar=1,format=yuv420p[v' + i + ']')
  filters.push(clips.map((_, i) => '[v' + i + ']').join('') + 'concat=n=' + clips.length + ':v=1:a=0[out]')
  render(...clips.flatMap(c => ['-i', c.file]), '-filter_complex', filters.join(';'), '-map', '[out]',
    '-an', '-map_metadata', '-1', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18',
    '-g', '30', '-movflags', '+faststart', video)

  const streams = probe(video)
  const [track] = streams
  assert.equal(streams.length, 1)
  assert.equal(track.codec_type, 'video')
  assert.equal(track.avg_frame_rate, '30/1')
  assert.equal(track.width, 1280)
  assert.equal(track.height, 720)
  assert.equal(Number(track.nb_frames), clips.reduce((sum, c) => sum + c.frames, 0))
  const duration = Number(track.duration)

  render('-i', video, '-vf', 'fps=' + (12 / duration) + ',scale=192:108,tile=12x1',
    '-frames:v', '1', '-q:v', '3', join(output, name + '-strip.jpg'))

  function still(frame, suffix, width) {
    const file = name + suffix + '.jpg'
    render('-i', video, '-vf', 'select=eq(n\\,' + frame + '),scale=' + width + ':-2',
      '-frames:v', '1', '-q:v', '2', join(output, file))
    return '/demo/' + file
  }

  const segments = []
  let offset = 0
  for (const clip of clips) {
    const shift = time => Number((time + offset / fps).toFixed(3))
    for (const segment of clip.segments) {
      const start = shift(segment.start)
      const end = shift(segment.end)
      assert.ok(start >= (segments.at(-1)?.end ?? 0) && end > start && end <= duration)
      const thumb = still(Math.round((start + end) * fps / 2), '-' + segments.length, 320)
      segments.push({ start, end, text: segment.text, thumb })
    }
    offset += clip.frames
  }
  const frame = clips[0].frames + phoneFrame
  const poster = still(frame, '', 1280)
  return { src: '/demo/' + name + '.mp4', poster, posterAt: frame / fps, duration, segments }
}

const demo = {
  title: 'Dinner plans',
  a: draft('before', [13, 4, 8, 6], 75),
  b: draft('after', [13, 15, 9, 14], 45),
}
writeFileSync(join(root, 'src/demo.json'), JSON.stringify(demo, null, 2) + '\n')

const { poster, posterAt, ...later } = draft('later', [13, 9, 15, 14], 45)
writeFileSync(join(root, 'src/later.json'), JSON.stringify(later, null, 2) + '\n')
