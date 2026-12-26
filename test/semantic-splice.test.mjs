import test from 'node:test'
import assert from 'node:assert/strict'
import { editedVersion } from '../src/splice.mjs'

const hours = 'The library opens Tuesday morning', camera = 'Please bring your camera'
const lines = [[0, 4, 'Good evening everyone'], [4, 8, hours], [8, 12, 'Thank you for watching']]
const draft = (cues = lines, source = 'captions') => ({
  duration: 12, source, src: 'blob:x', blob: {}, segments: cues.map(([start, end, text]) => ({ start, end, text })),
})
const pin = (details = {}) => ({ id: 'n', side: 'a', anchor: 1, at: 5, text: 'Slower', resolved: true, ...details })
const project = (notes, a = draft()) => ({ id: 'p', a, active: 0, versions: [{ id: 'v1', createdAt: 1, b: null, notes }] })
const phrases = [{ start: 0.5, end: 2, text: camera }, { start: 3, end: 5, text: hours }]
const result = (recognition = { segments: phrases }, details = {}) =>
  ({ blob: {}, src: 'blob:y', start: 4, end: 8, takeDuration: 6, duration: 14, label: 'My title', recognition, ...details })
const apply = (book, edit) => {
  const versions = [...book.versions, editedVersion(book, edit)]
  return { ...book, versions, active: versions.length - 1 }
}
const last = book => book.versions[book.active]

test('moves a note to its phrase in the new take', () => {
  const next = editedVersion(project([pin()]), result())
  const fresh = next.b.segments.filter(s => s.takeId === next.id)
  assert.deepEqual(fresh.map(s => [s.start, s.end, s.text]), [[4.5, 6, camera], [7, 9, hours]])
  assert.equal(next.edit.label, 'My title')
  const [note] = next.notes
  assert.equal(next.b.segments[note.anchor].text, hours)
  assert.deepEqual([note.side, note.at, note.follow, note.needsReview, note.resolved], ['b', 7, 'matched', false, false])
})

test('leaves notes before and after the take alone', () => {
  const notes = [pin({ id: 'pre', anchor: 0, at: 2 }), pin({ id: 'post', anchor: 2, at: 9 })]
  const next = editedVersion(project(notes), result())
  assert.deepEqual(next.notes.map(n => [n.at, n.follow, n.needsReview, n.resolved]),
    [[2, undefined, undefined, true], [11, undefined, undefined, true]])
  assert.deepEqual(next.notes.map(n => next.b.segments[n.anchor].text), [lines[0][2], lines[2][2]])
})

test('clips phrase times to the take and skips unusable ones', () => {
  const segments = [{ text: hours }, { start: 2, end: 1, text: 'Reversed' }, { start: 7, end: 8, text: 'Outside' },
    { start: NaN, end: 2, text: 'Broken' }, { start: 1, end: 2, text: ' ' }, null, { start: -1, end: 9, text: camera }]
  const next = editedVersion(project([pin()]), result({ segments }))
  assert.deepEqual(next.b.segments.filter(s => s.takeId).map(s => [s.start, s.end, s.text]), [[4, 10, camera]])
  const untimed = editedVersion(project([pin({ follow: 'matched' })]), result({ segments: [{ text: hours }] }))
  assert.equal(untimed.b.segments[1].text, 'My title')
  assert.ok(untimed.b.segments.every(s => !s.takeId))
  assert.equal('follow' in untimed.notes[0], false)
  assert.equal(untimed.notes[0].needsReview, true)
})

test('asks for confirmation when the evidence is weak', () => {
  const cases = [
    [project([pin()]), result({ segments: phrases, confidence: 0.79 }), 'uncertain'],
    [project([pin({ needsReview: true })]), result()],
    [project([pin()]), result(undefined, { start: 5, end: 7, takeDuration: 6, duration: 16 })],
    [project([pin({ anchor: 0 })], draft([[0, 12, hours]], 'sign-speak')), result()],
    [project([pin({ anchor: 0 })], draft([[0, 12, 'Full video']], 'local')), result()],
  ]
  for (const [book, edit, status] of cases) {
    const { b, id, notes: [note] } = editedVersion(book, edit)
    assert.equal(note.needsReview, true)
    assert.ok(status ? note.follow === status : ['suggested', 'uncertain'].includes(note.follow))
    assert.equal(b.segments[note.anchor].takeId, id)
    assert.equal(note.at, b.segments[note.anchor].start)
  }
  const confident = editedVersion(project([pin()]), result({ segments: phrases, confidence: 0.8 }))
  assert.equal(confident.notes[0].follow, 'matched')
})

test('follows a translated take again and clears the match without translation', () => {
  const once = apply(project([pin()]), result())
  const saved = JSON.stringify(once)
  const edit = { start: 4, end: 10, takeDuration: 6, duration: 14 }
  const twice = apply(once, result({ segments: [{ start: 1, end: 3, text: hours }] }, edit))
  assert.deepEqual([last(twice).notes[0].at, last(twice).notes[0].follow], [5, 'matched'])
  assert.equal(last(twice).b.segments.filter(s => s.takeId === last(once).id).length, 0)
  const [offline] = last(apply(once, result(null, edit))).notes
  assert.equal('follow' in offline, false)
  assert.equal(offline.needsReview, true)
  const [kept] = last(apply(once, result(null, { start: 0, end: 4, takeDuration: 5, duration: 15 }))).notes
  assert.deepEqual([kept.at, kept.follow, kept.needsReview], [8, 'matched', false])
  assert.equal(JSON.stringify(once), saved)
})

test('follows signed notes by the caption they were on', () => {
  const blob = {}
  const [note] = editedVersion(project([pin({ text: undefined, blob, url: 'blob:n' })]), result()).notes
  assert.deepEqual([note.follow, note.at, note.url], ['matched', 7, 'blob:n'])
  assert.equal(note.blob, blob)
})

test('keeps every new phrase within the passage limit', () => {
  const cues = Array.from({ length: 200 }, (_, i) => [i * 0.06, (i + 1) * 0.06, 'Line ' + i])
  const segments = Array.from({ length: 250 }, (_, i) => ({ start: i * 0.02, end: (i + 1) * 0.02, text: 'word' + i }))
  const { b, id } = editedVersion(project([], draft(cues)), result({ segments }))
  const fresh = b.segments.filter(s => s.takeId === id)
  assert.ok(b.segments.length <= 200)
  assert.equal(fresh.length, 196)
  assert.deepEqual(fresh.flatMap(s => s.text.split(' ')), segments.map(s => s.text))
})
