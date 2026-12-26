import test from 'node:test'
import assert from 'node:assert/strict'
import { packBook, restoreBook } from '../src/archive.mjs'
import { exportHTML } from '../src/export.mjs'

const prefix = 16

function sample() {
  const film = new File(['original video'], 'café.mp4', { type: 'video/mp4', lastModified: 1234 })
  const edit = new Blob(['revision'], { type: 'video/webm' })
  const sign = new Blob(['signed note'], { type: 'video/webm;codecs=vp9' })
  const signed = { id: 'n1', side: 'a', anchor: 0, resolved: false, blob: sign, url: 'blob:old' }
  const cue = (start, end, text) => ({ start, end, text })
  return {
    id: 'book', title: 'Pizza', createdAt: 1, updatedAt: 2, active: 1,
    a: { src: 'blob:a', blob: film, duration: 5, source: 'captions', segments: [cue(0, 2, 'Hello 🍕'), cue(2, 5, 'Bye')] },
    versions: [
      { id: 'v1', createdAt: 1, b: null, notes: [signed], index: 1,
        rows: [{ a: [0], b: [], kind: 'original' }, { a: [1], b: [], kind: 'original' }] },
      { id: 'v2', createdAt: 2, index: 0,
        b: { src: 'blob:b', blob: edit, duration: 4, source: 'local', segments: [cue(0, 4, 'Hello')] },
        rows: [{ a: [0, 1], b: [0], kind: 'changed', manual: true }],
        notes: [{ ...signed, resolved: true }, { id: 'n2', side: 'b', anchor: 0, resolved: false, text: 'Slower' }],
        timing: { padding: { before: 0.35, after: 2 }, manual: { 'a:0,1': { start: 0, end: 4 }, 'b:0': { start: 1, end: 3 } } } },
    ],
  }
}

async function tamper(change, book = sample()) {
  const bytes = new Uint8Array(await packBook(book).arrayBuffer())
  const end = prefix + new DataView(bytes.buffer).getUint32(12, true)
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(prefix, end)))
  change(header)
  const json = new TextEncoder().encode(JSON.stringify(header))
  const start = bytes.slice(0, prefix)
  new DataView(start.buffer).setUint32(12, json.length, true)
  return new Blob([start, json, bytes.subarray(end)])
}

test('restores every version, note and video as a new project', async () => {
  const book = sample()
  const restored = await restoreBook(packBook(book))
  assert.notEqual(restored.id, book.id)
  assert.equal(restored.title, 'Pizza (restored)')
  assert.match(restored.a.src, /^blob:/)
  assert.notEqual(restored.a.src, 'blob:a')
  assert.equal(restored.a.blob.name, 'café.mp4')
  assert.equal(restored.a.blob.lastModified, 1234)
  const [first, second] = restored.versions
  assert.equal(first.b, null)
  assert.equal(first.notes[0].blob, second.notes[0].blob)
  for (const [blob, type, text] of [
    [restored.a.blob, 'video/mp4', 'original video'],
    [second.b.blob, 'video/webm', 'revision'],
    [first.notes[0].blob, 'video/webm;codecs=vp9', 'signed note'],
  ]) {
    assert.equal(blob.type, type)
    assert.equal(await blob.text(), text)
  }
  const plain = value => JSON.parse(JSON.stringify(value, (key, item) => ['src', 'url', 'blob'].includes(key) ? undefined : item))
  assert.deepEqual(plain({ ...restored, id: book.id, title: book.title }), plain(book))
})

test('rejects other, cut off and extended files', async () => {
  const packed = packBook(sample())
  await assert.rejects(restoreBook(new Blob(['hello'])), /\.manuscript/)
  await assert.rejects(restoreBook(packed.slice(0, 40)), /damaged/)
  await assert.rejects(restoreBook(packed.slice(0, packed.size - 1)), /damaged/)
  await assert.rejects(restoreBook(new Blob([packed, 'x'])), /damaged/)
})

test('rejects unsafe project details', async () => {
  await restoreBook(await tamper(() => {}))
  const changes = {
    'external video': h => { h.book.a.src = 'https://example.com/a.mp4' },
    'external note': h => { h.book.versions[0].notes[0].url = 'https://example.com/a.mp4' },
    'script type': h => { h.media[0].type = 'text/html' },
    'video size': h => { h.media[0].size = -1 },
    'missing video': h => { h.book.a.media = 9 },
    'passage timing': h => { h.book.a.segments[1].end = 50 },
    'row kind': h => { h.book.versions[1].rows[0].kind = 'other' },
    'row index': h => { h.book.versions[1].rows[0].b = [4] },
    'position': h => { h.book.versions[1].index = 3 },
    'active version': h => { h.book.active = 2 },
    'note anchor': h => { h.book.versions[1].notes[1].anchor = 7 },
    'manual key': h => { h.book.versions[1].timing.manual = { 'c:0': { start: 0, end: 1 } } },
    'manual timing': h => { h.book.versions[1].timing.manual['b:0'].end = 9 },
    'padding': h => { h.book.versions[1].timing.padding.after = 100 },
    'unknown unpaired kind': h => { h.book.versions[1].rows[0].kind = 'unpaired' },
    'no passages': h => { h.book.a.segments = [] },
    'too many passages': h => { h.book.versions[1].b.segments = Array(201).fill({ start: 0, end: 1, text: '' }); delete h.book.versions[1].rows },
    'no rows': h => { h.book.versions[1].rows = [] },
    'empty row': h => { h.book.versions[1].rows.push({ a: [], b: [], kind: 'same' }) },
    'uncovered passage': h => { h.book.versions[1].rows[0].a = [0] },
    'repeated passage': h => { h.book.versions[1].rows.push({ a: [1], b: [], kind: 'removed' }) },
    'position without rows': h => { delete h.book.versions[1].rows; h.book.versions[1].index = 1 },
    'empty original': h => { h.book.a.empty = true },
    'empty revision': h => { h.book.versions[1].b.empty = 'yes' },
    'huge video': h => { h.media[0].size = 2 ** 40 },
    'negative note time': h => { h.book.versions[1].notes[1].at = -1 },
    'text note time': h => { h.book.versions[1].notes[1].at = '1' },
    'empty note time': h => { h.book.versions[1].notes[1].at = null },
    'note time past its own video': h => { h.book.versions[1].notes[1].at = 4.5 },
    'original poster': h => { h.book.a.poster = 'https://example.com/a.jpg' },
    'revision poster': h => { h.book.versions[1].b.poster = '/a.jpg' },
    'thumbnail': h => { h.book.a.thumbnail = 'https://example.com/a.jpg' },
    'sprite': h => { h.book.a.sprite = { href: 'https://example.com/a.jpg' } },
    'other address': h => { h.book.a.preview = '//example.com/a.jpg' },
  }
  for (const [name, change] of Object.entries(changes)) {
    await assert.rejects(restoreBook(await tamper(change)), /damaged/, name)
  }
})

test('restores local reviews and versions without saved rows', async () => {
  const book = sample()
  book.a.source = 'local'
  book.a.segments = [{ start: 0, end: 5, text: '' }]
  const [first, second] = book.versions
  delete first.rows
  first.index = 0
  second.b.source = 'local'
  second.b.segments = [{ start: 0, end: 4, text: '' }]
  second.rows = [{ a: [0], b: [0], kind: 'review' }]
  second.timing.manual = { 'a:0': { start: 1, end: 4 } }
  const restored = await restoreBook(packBook(book))
  assert.equal(restored.versions[0].rows, undefined)
  assert.equal(restored.versions[0].index, 0)
  assert.deepEqual(restored.versions[1].rows, second.rows)
  assert.deepEqual(restored.versions[1].timing, second.timing)

  delete first.index
  book.versions = [first]
  book.active = 0
  assert.equal((await restoreBook(packBook(book))).versions[0].b, null)
})

function edited() {
  const book = sample()
  const [, second] = book.versions
  const pin = { id: 'n2', side: 'b', anchor: 0, at: 1.5, resolved: false, needsReview: true, text: 'Slower' }
  const signed = { ...second.notes[0], at: 4, unmapped: true }
  const draft = (text, duration) => ({ src: 'blob:' + text, blob: new Blob([text], { type: 'video/mp4' }), duration,
    source: 'local', segments: [{ start: 0, end: 2, text }, { start: 2, end: duration, text: '' }] })
  book.versions.push(
    { id: 'v3', createdAt: 3, b: draft('first edit', 6), notes: [signed, pin],
      edit: { parentId: 'v2', start: 1, end: 2, takeDuration: 3, label: 'New greeting' } },
    // The range fits its parent, but not the original.
    { id: 'v4', createdAt: 4, b: draft('second edit', 7), notes: [signed, { ...pin, needsReview: false }],
      edit: { parentId: 'v3', start: 5, end: 6.04, takeDuration: 2 } },
    // Continues from the original, as the first version has no revision.
    { id: 'v5', createdAt: 5, b: draft('third edit', 4), notes: [],
      edit: { parentId: 'v1', start: 0, end: 2, takeDuration: 1, label: '' } })
  book.active = 3
  return book
}

test('restores a history of edits with their notes and videos', async () => {
  const book = edited()
  const restored = await restoreBook(await packBook(book))
  assert.equal(restored.active, 3)
  assert.deepEqual(restored.versions.map(v => v.id), ['v1', 'v2', 'v3', 'v4', 'v5'])
  assert.deepEqual(restored.versions.map(v => v.edit), book.versions.map(v => v.edit))
  assert.deepEqual(restored.versions.map(v => v.rows), book.versions.map(v => v.rows))
  const plain = v => v.notes.map(({ blob, url, ...note }) => note)
  assert.deepEqual(restored.versions.map(plain), book.versions.map(plain))
  assert.deepEqual(restored.versions.map(v => v.b?.segments), book.versions.map(v => v.b?.segments))
  assert.equal(await restored.versions[2].b.blob.text(), 'first edit')
  assert.equal(await restored.versions[3].b.blob.text(), 'second edit')
  assert.equal(await restored.versions[3].notes[0].blob.text(), 'signed note')

  const again = await restoreBook(packBook(restored))
  assert.deepEqual(again.versions.map(v => v.edit), book.versions.map(v => v.edit))
})

test('rejects invalid edit details', async () => {
  await restoreBook(await tamper(() => {}, edited()))
  const edit = change => h => Object.assign(h.book.versions[3].edit, change)
  const note = change => h => Object.assign(h.book.versions[3].notes[1], change)
  const changes = {
    'empty edit': h => { h.book.versions[3].edit = null },
    'list edit': h => { h.book.versions[3].edit = [] },
    'edit without a revision': h => { h.book.versions[1].b = null; h.book.versions[1].edit = { parentId: 'v1', start: 0, end: 1, takeDuration: 1 } },
    'missing parent': edit({ parentId: undefined }),
    'unknown parent': edit({ parentId: 'other' }),
    'own parent': edit({ parentId: 'v4' }),
    'later parent': edit({ parentId: 'v5' }),
    'repeated parent': h => { h.book.versions[1].id = 'v3' },
    'negative start': edit({ start: -1 }),
    'text start': edit({ start: '5' }),
    'empty end': edit({ end: null }),
    'reversed range': edit({ start: 5, end: 4 }),
    'empty range': edit({ end: 5 }),
    'range past the parent': edit({ end: 6.1 }),
    'no take': edit({ takeDuration: 0 }),
    'missing take': edit({ takeDuration: undefined }),
    'text take': edit({ takeDuration: '2' }),
    'take longer than the video': edit({ takeDuration: 7.1 }),
    'number label': edit({ label: 3 }),
    'empty label': edit({ label: null }),
    'review flag': note({ needsReview: 'yes' }),
    'unmapped flag': note({ unmapped: 1 }),
    'note time': note({ at: 7.1 }),
  }
  for (const [name, change] of Object.entries(changes)) {
    await assert.rejects(restoreBook(await tamper(change, edited())), /damaged/, name)
  }
})

test('restores how notes follow the phrases of a take', async () => {
  for (const follow of ['matched', 'confirmed', 'suggested', 'uncertain']) {
    const book = edited()
    const { b, notes } = book.versions[3]
    b.segments[0].takeId = 'v4'
    notes[1].follow = follow
    const version = (await restoreBook(packBook(book))).versions[3]
    assert.deepEqual(version.b.segments, b.segments)
    assert.deepEqual(version.notes[1], notes[1])
  }
})

test('rejects invalid note matches and take ids', async () => {
  for (const follow of ['other', '', null, true, ['matched']]) {
    const file = await tamper(h => { h.book.versions[3].notes[1].follow = follow }, edited())
    await assert.rejects(restoreBook(file), /note match/, String(follow))
  }
  for (const takeId of ['', null, 4, {}, 'x'.repeat(201)]) {
    const file = await tamper(h => { h.book.versions[3].b.segments[0].takeId = takeId }, edited())
    await assert.rejects(restoreBook(file), /passage take/, String(takeId))
  }
})

test('allows videos up to 128 MiB', async () => {
  const limit = 128 * 1024 ** 2
  // A size within the limit gets as far as the comparison with the file itself.
  await assert.rejects(restoreBook(await tamper(h => { h.media[0].size = limit })), /file size/)
  await assert.rejects(restoreBook(await tamper(h => { h.media[0].size = limit + 1 })), /video size/)
})

test('keeps note times and caption text that mentions an address', async () => {
  const book = sample()
  book.a.segments[0].text = 'https://example.com'
  book.versions[1].notes[0].at = 5 // Within the original, past the end of the revision.
  book.versions[1].notes[1].at = 0
  const restored = await restoreBook(packBook(book))
  assert.deepEqual(restored.a.segments, book.a.segments)
  assert.deepEqual(restored.versions[1].notes.map(n => n.at), [5, 0])
})

test('shows the side and time of a note in the HTML report', async () => {
  const { a, versions: [, { b, rows }] } = sample()
  const note = { id: 'n', side: 'b', anchor: 0, resolved: false, text: 'Slower' }
  const report = notes => exportHTML({ title: 'Pizza', a, b }, rows, notes)
  assert.match(await report([{ ...note, at: 2.5 }]), /Open · B · 00:02\.5<\/b>/)
  assert.match(await report([{ ...note, at: 0 }]), /Open · B · 00:00\.0<\/b>/)
  assert.match(await report([note]), /Open · B<\/b>/)
})

// Stands in for a file on disk, recording reads and failing once it has moved.
function diskFile(blob) {
  const disk = { size: blob.size, moved: false, reads: [] }
  disk.slice = (start, end) => ({
    async arrayBuffer() {
      if (disk.moved) throw new Error('The file has moved.')
      disk.reads.push([start, end])
      return blob.slice(start, end).arrayBuffer()
    },
  })
  return disk
}

test('keeps its own copy of each video', async () => {
  const disk = diskFile(packBook(sample()))
  const restored = await restoreBook(disk)
  disk.moved = true
  assert.equal(await restored.a.blob.text(), 'original video')
  assert.equal(await restored.versions[1].b.blob.text(), 'revision')
  assert.equal(await restored.versions[0].notes[0].blob.text(), 'signed note')
})

test('checks project details before reading any video', async () => {
  const disk = diskFile(await tamper(h => { h.book.versions[1].notes[1].anchor = 7 }))
  await assert.rejects(restoreBook(disk), /damaged/)
  assert.equal(disk.reads.length, 2) // The prefix and the header.
})

test('will not back up a project whose video is missing', () => {
  const book = sample()
  delete book.versions[1].b.blob
  assert.throws(() => packBook(book), /missing/)
})
