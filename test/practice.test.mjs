import test from 'node:test'
import assert from 'node:assert/strict'
import { packBook, restoreBook } from '../src/archive.mjs'
import { isPractice, loadPractice, practiceBook, practiceRange, practiceTake } from '../src/practice.mjs'
import { editedVersion, originFor, pointFor } from '../src/splice.mjs'

const film = text => new Blob([text], { type: 'video/mp4' })

function swap(book) {
  const next = editedVersion(book, {
    ...practiceRange, src: 'blob:edit', blob: film('edited'), takeDuration: 34, duration: 42, label: '', recognition: practiceTake(),
  })
  return { ...book, active: book.versions.length, versions: [...book.versions, next] }
}

function checkSwap(book) {
  const { b, notes } = book.versions[book.active]
  assert.deepEqual(b.segments.map(s => [s.start, s.end, s.text]), [
    [0, 3, 'A walk through Haldarsvík'], [3, 15, 'Take half an hour to explore the village on foot.'],
    [15, 37, 'Marble doves sit on some tombs in the churchyard.'], [37, 42, 'ASL footage and credits'],
  ])
  const [detail, question, closing] = notes
  assert.deepEqual([detail.at, detail.follow, detail.needsReview], [15, 'matched', false])
  assert.equal(b.segments[detail.anchor].text, 'Marble doves sit on some tombs in the churchyard.')
  assert.deepEqual([question.at, question.follow, question.needsReview], [3, 'uncertain', true])
  assert.deepEqual([closing.at, closing.follow, !!closing.needsReview], [38, undefined, false])
  assert.deepEqual(notes.map(n => originFor(book, n).at), [6, 25, 45])
}

test('starts as a fresh practice project each time', () => {
  const book = practiceBook(film('original')), other = practiceBook(film('original'))
  assert.ok(isPractice(book))
  assert.ok(!isPractice({ ...book, practice: undefined }))
  assert.ok(!isPractice(null))
  assert.notEqual(book.id, other.id)
  assert.equal(book.versions[0].b, null)
  assert.deepEqual(book.versions[0].notes.map(n => pointFor(book, n)), [6, 25, 45])
})

test('the sample swap moves each note through the real matching', () => {
  checkSwap(swap(practiceBook(film('original'))))
})

test('a backup keeps the practice project and its edit', async () => {
  const restored = await restoreBook(packBook(swap(practiceBook(film('original')))))
  assert.ok(isPractice(restored))
  assert.equal(await restored.a.blob.text(), 'original')
  assert.equal(await restored.versions[1].b.blob.text(), 'edited')
  checkSwap(restored)
  checkSwap(swap({ ...restored, active: 0 }))
})

test('loads the sample video and rejects a page in its place', async t => {
  let type = 'video/mp4'
  t.mock.method(globalThis, 'fetch', async () => new Response('original', { headers: { 'content-type': type } }))
  const book = await loadPractice()
  assert.equal(await book.a.blob.text(), 'original')
  assert.equal(book.a.blob.type, 'video/mp4')
  type = 'text/html'
  await assert.rejects(loadPractice(), /missing/)
})
