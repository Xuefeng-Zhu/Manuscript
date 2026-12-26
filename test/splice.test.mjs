import test from 'node:test'
import assert from 'node:assert/strict'
import { anchorFor, editedVersion, originFor, pointFor } from '../src/splice.mjs'

const draft = (duration, cues, source = 'captions') => ({
  duration, source, src: 'blob:x', blob: {}, segments: cues.map(([start, end, text]) => ({ start, end, text })),
})
const lines = [[0, 4, 'Good morning everyone'], [4, 8, 'The library opens Tuesday'], [8, 12, 'Bring your camera']]
const note = (id, details) => ({ id, side: 'a', anchor: 0, text: 'Note ' + id, resolved: true, ...details })
const project = (a, b, notes = [], extra = {}) => ({
  id: 'p', title: 'P', a, active: 0, versions: [{ id: 'v1', createdAt: 1, b, notes, ...extra }],
})
const take = (duration, start, end, takeDuration, label) =>
  ({ blob: {}, src: 'blob:y', duration, start, end, takeDuration, ...(label && { label }) })
function apply(book, result) {
  const versions = [...book.versions, editedVersion(book, result)]
  return { ...book, versions, active: versions.length - 1 }
}
const current = book => book.versions[book.active]
const find = (book, id) => current(book).notes.find(n => n.id === id)
const spans = version => version.b.segments.map(s => [s.start, s.end, s.text])
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, actual + ' is not ' + expected)

test('keeps earlier pins, scales pins in the take and shifts later pins', () => {
  const pins = [2, 4, 6, 8, 12].map(at => note('n' + at, { anchor: Math.min(2, Math.floor(at / 4)), at }))
  const book = apply(project(draft(12, lines), null, pins), take(14, 4, 8, 6, 'Hours'))
  const expected = { n2: 2, n4: 4, n6: 7, n8: 10, n12: 14 }
  for (const [id, at] of Object.entries(expected)) near(pointFor(book, find(book, id)), at)
  const opened = current(book).notes.filter(n => !n.resolved)
  assert.deepEqual(opened.map(n => n.id), ['n4', 'n6'])
  assert.ok(opened.every(n => n.needsReview))
  assert.deepEqual(current(book).notes.map(n => n.anchor), [0, 1, 1, 2, 2])
  assert.deepEqual(spans(current(book)), [[0, 4, lines[0][2]], [4, 10, 'Hours'], [10, 14, lines[2][2]]])
})

test('clips a split passage and follows untimed notes through repeated edits', () => {
  const start = project(draft(12, lines), null, [note('split', { anchor: 1 }), note('after', { anchor: 2 })])
  const once = apply(start, take(13, 5, 6, 2, 'First'))
  assert.deepEqual(spans(current(once)), [[0, 4, lines[0][2]], [4, 5, 'Remaining footage'], [5, 7, 'First'],
    [7, 9, 'Remaining footage'], [9, 13, lines[2][2]]])
  const { side, anchor, resolved, needsReview } = find(once, 'split')
  assert.deepEqual({ side, anchor, resolved, needsReview }, { side: 'b', anchor: 1, resolved: false, needsReview: true })
  assert.equal(find(once, 'after').resolved, true)
  near(pointFor(once, find(once, 'after')), 9)
  const twice = apply(once, take(12, 0, 4, 3, 'Second'))
  assert.equal(current(twice).edit.parentId, current(once).id)
  near(pointFor(twice, find(twice, 'split')), 3)
  near(pointFor(twice, find(twice, 'after')), 8)
  assert.equal(find(twice, 'after').text, 'Note after')
})

test('ends the take at its own length when rendering rounds the total', () => {
  const cues = [[0, 0.5, 'A'], [0.5, 1.5, 'B'], [1.5, 3.092, 'C']]
  const pins = [note('in', { anchor: 1, at: 1 }), note('after', { anchor: 2, at: 2 })]
  const timing = { manual: { 'b:2': { start: 2, end: 3.092 } } }
  const book = apply(project(draft(3.092, cues), null, pins, { timing }), take(6.733333, 0.5, 1.5, 4.6))
  const { segments } = current(book).b
  assert.equal(segments.length, 3)
  near(segments[1].end, 5.1)
  near(segments[2].start, 5.1)
  assert.equal(segments[2].end, 6.733333)
  near(pointFor(book, find(book, 'in')), 2.8)
  near(pointFor(book, find(book, 'after')), 5.6)
  const moved = current(book).timing.manual['b:2']
  near(moved.start, 5.6)
  assert.equal(moved.end, 6.733333)
  const whole = editedVersion(project(draft(3.092, [[0, 3.092, 'A']]), null), take(4.633333, 0, 3.092, 4.6))
  assert.deepEqual(whole.b.segments.map(s => s.text), ['New take'])
})

test('compares a pending note with its last confirmed position', () => {
  const pins = [note('pending', { anchor: 1, at: 5.5 }), note('plain', { anchor: 2, at: 11 })]
  const start = project(draft(12, lines), null, pins)
  assert.equal(originFor(start, pins[0]), null)
  const once = apply(start, take(10.4, 4, 8, 2.4))
  const twice = apply(once, take(11.4, 0, 0.5, 1.5))
  const later = apply(once, take(10.4, 7, 8, 1))
  near(pointFor(later, find(later, 'pending')), 4.9)
  for (const book of [once, twice, later]) {
    const origin = originFor(book, find(book, 'pending'))
    near(origin.at, 5.5)
    assert.equal(origin.draft, start.a)
  }
  const plain = originFor(later, find(later, 'plain'))
  near(plain.at, 9.4)
  assert.equal(plain.draft, once.versions[1].b)

  // Once confirmed in the second version, that position is the reference.
  const confirmed = { ...later, versions: later.versions.map((v, i) => i !== 1 ? v
    : { ...v, notes: v.notes.map(n => ({ ...n, needsReview: false })) }) }
  near(originFor(confirmed, find(confirmed, 'pending')).at, 4.9)

  const looped = { ...later, versions: later.versions.map((v, i) => i !== 1 ? v
    : { ...v, edit: { ...v.edit, parentId: later.versions[2].id } }) }
  assert.ok(originFor(looped, find(looped, 'pending')))
})

test('maps original notes in an old comparison through matching passages', () => {
  const b = draft(10, [[0, 2, lines[0][2]], [2, 10, lines[1][2]]])
  const old = project(draft(12, lines), b, [note('match', { anchor: 1, at: 6 }), note('lost', { anchor: 2, at: 9 })])
  near(pointFor(old, find(old, 'match')), 6)
  assert.equal(pointFor(old, find(old, 'lost')), null)
  const next = apply(old, take(11, 0, 2, 3))
  near(pointFor(next, find(next, 'match')), 7)
  assert.equal(find(next, 'match').resolved, true)
  assert.deepEqual(find(next, 'lost'), { ...find(old, 'lost'), needsReview: true, unmapped: true })
  assert.equal(pointFor(next, find(next, 'lost')), null)
})

test('honors manual pairing over matching words', () => {
  const b = draft(10, [[0, 2, lines[0][2]], [2, 10, lines[1][2]]])
  const rows = [{ a: [0], b: [0], kind: 'same' }, { a: [1], b: [], kind: 'removed' },
    { a: [2], b: [1], kind: 'changed', manual: true }]
  const book = project(draft(12, lines), b, [note('m', { anchor: 2, at: 10 }), note('x', { anchor: 1 })], { rows })
  near(pointFor(book, find(book, 'm')), 6)
  assert.equal(pointFor(book, find(book, 'x')), null)
})

test('keeps valid manual timing and drops timing for the replaced passage', () => {
  const span = (start, end) => ({ start, end })
  const manual = { 'a:1': span(4, 7), 'b:0': span(0, 3), 'b:1': span(4, 8), 'b:2': span(8, 12) }
  const book = project(draft(12, lines), draft(12, lines), [], { timing: { padding: { before: 1, after: 1 }, manual } })
  const { timing } = editedVersion(book, take(14, 4, 8, 6))
  assert.deepEqual(timing, { padding: { before: 1, after: 1 }, manual: { 'a:1': span(4, 7), 'b:0': span(0, 3), 'b:2': span(10, 14) } })
})

test('allows repeated takes in one local passage and stays within 200 passages', () => {
  let book = project(draft(20, [[0, 20, 'Full video']], 'local'), null)
  book = apply(book, take(20, 4, 6, 2, 'One'))
  book = apply(book, take(20, 10, 12, 2, 'Two'))
  assert.deepEqual(current(book).b.segments.map(s => s.text),
    ['Remaining footage', 'One', 'Remaining footage', 'Two', 'Remaining footage'])
  const full = project(draft(200, Array.from({ length: 200 }, (_, i) => [i, i + 1, 'Line ' + i])), null)
  const { segments } = editedVersion(full, take(200, 50.2, 50.8, 0.6, 'Take')).b
  assert.equal(segments.length, 200)
  assert.deepEqual(segments.filter(s => s.text === 'Take').length, 1)
  assert.ok(segments.every((s, i) => s.end > s.start && s.end <= 200 && (!i || s.start >= segments[i - 1].start)))
})

test('finds the passage at a time, including edges and gaps', () => {
  const source = draft(12, [[0, 4, 'A'], [4, 6, 'B'], [9, 12, 'C']])
  assert.deepEqual([0, 4, 6.5, 8.5, 12, 99].map(s => anchorFor(source, s)), [0, 1, 1, 2, 2, 2])
})

test('creates a complete version without changing the previous one', () => {
  const blob = {}
  const book = project(draft(12, lines), null, [note('s', { text: undefined, blob, url: 'blob:n', at: 5, anchor: 1 })])
  const before = JSON.stringify(book)
  const next = editedVersion(book, take(12, 4, 8, 4))
  assert.equal(JSON.stringify(book), before)
  assert.deepEqual(next.edit, { parentId: 'v1', start: 4, end: 8, takeDuration: 4, label: '' })
  assert.equal(next.rows, undefined)
  assert.equal(next.index, undefined)
  assert.equal(next.b.source, 'captions')
  assert.equal(next.b.segments[1].text, 'New take')
  assert.equal(next.notes[0].blob, blob)
  assert.equal(next.notes[0].url, 'blob:n')
})
