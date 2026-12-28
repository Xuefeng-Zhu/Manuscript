import test from 'node:test'
import assert from 'node:assert/strict'
import { buffered, reviewEnd } from '../src/bounds.mjs'

test('pauses before a review cut and holds the last frame inside the signed phrase', () => {
  for (const [start, end, duration] of [[25, 44, 49], [3, 15, 42]]) {
    const { pauseAt, holdAt } = reviewEnd(start, end, duration)
    assert.ok(pauseAt + 1 / 30 < end)
    assert.equal(holdAt, end - 1 / 30)
    assert.ok(pauseAt < holdAt)
  }
})

test('review holds stay inside very short phrases and respect the end of the file', () => {
  const { pauseAt, holdAt } = reviewEnd(2, 2.02, 4)
  assert.ok(2 < pauseAt && pauseAt < holdAt && holdAt < 2.02)
  assert.deepEqual(reviewEnd(3, 4.5, 4), { pauseAt: 4, holdAt: 4 })
})

const padding = { before: 0.35, after: 2 }
const draft = (duration, ...times) => ({ duration, src: '', segments: times.map(([start, end]) => ({ start, end, text: 'Hi' })) })

function check(source, ids, expected, cuts = [], pad = padding) {
  const raw = { start: source.segments[ids[0]].start, end: source.segments[ids.at(-1)].end, text: 'Hi' }
  const result = buffered(source, ids, raw, pad, cuts)
  assert.deepEqual(Object.keys(result), ['start', 'end'])
  assert.ok(Math.abs(result.start - expected[0]) < 0.001, 'start ' + result.start)
  assert.ok(Math.abs(result.end - expected[1]) < 0.001, 'end ' + result.end)
}

test('pads up to the next cue when there is no cut', () => {
  check(draft(18, [0.3, 1.6], [3.633, 5.067], [6.933, 9]), [1], [3.283, 6.903])
})

test('stops before a hard cut just inside the end of a cue', () => {
  check(draft(17, [0.3, 1.6], [3.367, 6.933], [7.233, 10]), [1], [3.017, 6.84], [6.9])
})

test('avoids other shots in the padding and starts after a cut near the start', () => {
  const source = draft(20, [5, 8])
  check(source, [0], [4.83, 8.94], [4.8, 9])
  check(source, [0], [5.13, 10], [5.1])
})

test('ignores cuts inside a passage and outside its padding', () => {
  check(draft(20, [5, 8]), [0], [4.65, 10], [2, 5.5, 6.5, 7.5, 12])
})

test('stays within the file and limits padding to 0–3 seconds', () => {
  check(draft(5, [0.2, 4]), [0], [0, 5])
  check(draft(20, [5, 8]), [0], [2, 11], [], { before: 9, after: 9 })
  check(draft(20, [5, 8]), [0], [5, 8], [], { before: 0, after: -1 })
})

test('does not trim overlapping or touching captions', () => {
  check(draft(20, [1, 4], [3, 6], [5, 8]), [1], [3, 6])
  check(draft(20, [1, 3], [3, 6], [6, 8]), [1], [3, 6])
})

test('pads only the outside of a passage split across cues', () => {
  check(draft(20, [1, 2], [4, 5], [5.5, 7], [8, 9]), [1, 2], [3.65, 7.97], [5.2])
})

test('returns null for a missing passage', () => {
  assert.equal(buffered(draft(20, [1, 2]), [], null, padding, []), null)
})

test('keeps bounds valid for a very short cue between cuts', () => {
  const source = draft(20, [5, 5.1])
  const { start, end } = buffered(source, [0], { start: 5, end: 5.1 }, padding, [5.04, 5.06])
  assert.ok(start >= 0 && end > start && end <= 20)
})
