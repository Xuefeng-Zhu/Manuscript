import test from 'node:test'
import assert from 'node:assert/strict'
import { editedVersion } from '../src/splice.mjs'

const hours = 'The library opens Tuesday morning', camera = 'Please bring your camera'
const draft = (duration, cues) => ({
  duration, source: 'captions', src: 'blob:x', blob: {}, segments: cues.map(([start, end, text]) => ({ start, end, text })),
})
const pin = (details = {}) => ({ id: 'n', side: 'a', anchor: 1, at: 5, text: 'Slower', resolved: true, ...details })
const project = (a, notes) => ({ id: 'p', a, active: 0, versions: [{ id: 'v1', createdAt: 1, b: null, notes }] })
const result = (start, end, takeDuration, duration, recognition) =>
  ({ blob: {}, src: 'blob:y', start, end, takeDuration, duration, recognition })
const add = (book, version) => ({ ...book, versions: [...book.versions, version], active: book.versions.length })
const lines = [[0, 4, 'Good evening everyone'], [4, 8, hours], [8, 12, 'Thank you for watching']]

test('keeps pins in the gaps around a replaced caption', () => {
  const a = draft(12, [[0, 3.5, lines[0][2]], [4, 7, hours], [8, 12, lines[2][2]]])
  const pins = [3.8, 7, 7.3].map(at => pin({ id: 'n' + at, at, follow: 'confirmed', needsReview: false }))
  const recognition = { segments: [{ start: 0.5, end: 1.5, text: hours }] }
  for (const edit of [recognition, null]) {
    const { notes, b } = editedVersion(project(a, pins), result(4, 7, 2, 11, edit))
    notes.forEach((note, i) => {
      assert.ok(Math.abs(note.at - [3.8, 6, 6.3][i]) < 1e-6, String(note.at))
      assert.deepEqual([note.follow, note.needsReview, note.resolved], ['confirmed', false, true])
      assert.ok(b.segments[note.anchor])
    })
  }
})

test('asks for confirmation into and out of a take without timing', () => {
  const book = project(draft(12, lines), [pin()])
  const once = editedVersion(book, result(4, 8, 6, 14, { timed: false, segments: [{ start: 0, end: 6, text: hours }] }))
  const [note] = once.notes
  assert.deepEqual([note.at, note.follow, note.needsReview], [4, 'suggested', true])
  assert.equal(once.b.segments[note.anchor].takeId, once.id)

  const confirmed = { ...once, notes: [{ ...note, follow: 'confirmed', needsReview: false }] }
  const twice = editedVersion(add(book, confirmed), result(4, 10, 6, 14, { segments: [{ start: 1, end: 3, text: hours }] }))
  assert.deepEqual([twice.notes[0].at, twice.notes[0].follow, twice.notes[0].needsReview], [5, 'suggested', true])
  assert.ok(twice.b.segments.every(s => !s.untimed))
})

test('keeps a matched pin on its take when passages are merged', () => {
  const tail = Array.from({ length: 20 }, (_, i) => [8 + i * 10, 18 + i * 10, 'Line ' + i])
  const book = project(draft(208, [...lines.slice(0, 2), ...tail]), [pin()])
  const once = editedVersion(book, result(4, 8, 6, 210,
    { segments: [{ start: 0.5, end: 2, text: camera }, { start: 3, end: 5, text: hours }] }))
  assert.equal(once.notes[0].follow, 'matched')
  const segments = Array.from({ length: 196 }, (_, i) => ({ start: i * 0.02, end: (i + 1) * 0.02, text: 'word' + i }))
  const { b, notes: [note] } = editedVersion(add(book, once), result(0, 4, 4, 210, { segments }))
  assert.equal(b.segments.length, 200)
  assert.deepEqual([note.at, note.follow, note.needsReview], [7, 'matched', false])
  assert.equal(b.segments[note.anchor].takeId, once.id)
  assert.ok(b.segments[note.anchor].text.includes(hours))
})
