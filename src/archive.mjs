import { hydrateBook, stripURLs } from './library.mjs'

// File layout: magic, uint16 version, uint32 header length (little endian),
// JSON header { book, media: [{ size, type, name?, modified? }] }, then raw videos.
const magic = 'MANUSCRIPT'
const version = 1
const prefix = magic.length + 6
const maxHeader = 32 * 1024 ** 2
const maxVideo = 128 * 1024 ** 2 // The local import limit. Signed notes are smaller.
const maxTotal = 2 * 1024 ** 3
const maxSegments = 200
const slack = 0.05 // Timestamps can round slightly past the last frame.
const kinds = ['original', 'review', 'same', 'added', 'removed', 'moved', 'changed']
const sources = ['captions', 'sign-speak', 'local']
const follows = ['matched', 'confirmed', 'suggested', 'uncertain']
const videoType = /^video\/[a-z0-9.+-]+(?:; ?[a-z0-9-]+=(?:"[a-z0-9., +_-]*"|[a-z0-9.,+_-]+))*$/i
const imageKey = /poster|thumb|sprite|strip|image/i
const address = /^\s*(?:[a-z][a-z0-9+.-]*:\/\/|[\\/]{2}|data:|blob:)/i
const safeType = type => type.length <= 200 && videoType.test(type)

const drafts = book => [book.a, ...book.versions.map(v => v.b)].filter(Boolean)
const items = book => [...drafts(book), ...book.versions.flatMap(v => v.notes)]

function check(valid, what) {
  if (!valid) throw new Error('This backup is damaged or not supported (' + what + ').')
}
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
const isText = value => typeof value === 'string'
const isId = value => isText(value) && value.length > 0 && value.length <= 200
const isIndex = (value, length) => Number.isInteger(value) && value >= 0 && value < length
const isTime = value => Number.isFinite(value) && value >= 0
const unique = list => new Set(list).size === list.length

function checkSpan(span, duration, what) {
  check(isObject(span) && isTime(span.start) && isTime(span.end) && span.start < span.end &&
    span.start < duration && span.end <= duration + slack, what)
}

function checkDraft(draft, count) {
  check(isObject(draft) && isIndex(draft.media, count), 'video')
  check(isTime(draft.duration) && draft.duration > 0, 'video duration')
  check(sources.includes(draft.source), 'video source')
  // The review reads this flag as "no revision", which a saved draft never is.
  check(!draft.empty, 'video')
  check(Array.isArray(draft.segments) && draft.segments.length > 0 && draft.segments.length <= maxSegments, 'passages')
  for (const segment of draft.segments) {
    checkSpan(segment, draft.duration, 'passage timing')
    check(isText(segment.text), 'passage text')
    check(segment.takeId === undefined || isId(segment.takeId), 'passage take')
  }
  // The player loads images named by a draft, so a backup may not name any.
  for (const [key, value] of Object.entries(draft)) {
    check(value === null || typeof value === 'number' || !imageKey.test(key), 'image address')
    check(!isText(value) || !address.test(value), 'image address')
  }
}

function checkRows(rows, lengths) {
  check(Array.isArray(rows), 'pairing')
  for (const row of rows) {
    check(isObject(row) && kinds.includes(row.kind) && Array.isArray(row.a) && Array.isArray(row.b) &&
      row.a.length + row.b.length > 0, 'pairing')
    check(row.manual === undefined || typeof row.manual === 'boolean', 'pairing')
  }
  for (const side of ['a', 'b']) {
    const used = rows.flatMap(row => row[side])
    // Every passage appears exactly once, so none is hidden from the review.
    check(used.length === lengths[side] && used.every(i => isIndex(i, lengths[side])) && unique(used), 'pairing')
    check(rows.every(row => row[side].every((n, i) => !i || n > row[side][i - 1])), 'pairing')
  }
}

function checkTiming(timing, sides, lengths) {
  check(isObject(timing), 'playback timing')
  if (timing.padding != null) {
    check(isObject(timing.padding), 'playback padding')
    for (const key of ['before', 'after']) {
      const value = timing.padding[key]
      check(value === undefined || (isTime(value) && value <= 3), 'playback padding')
    }
  }
  if (timing.manual == null) return
  check(isObject(timing.manual), 'playback timing')
  for (const [key, span] of Object.entries(timing.manual)) {
    check(/^[ab]:\d+(?:,\d+)*$/.test(key), 'playback timing')
    const side = key[0]
    check(key.slice(2).split(',').every(i => isIndex(Number(i), lengths[side])), 'playback timing')
    checkSpan(span, sides[side].duration, 'playback timing')
  }
}

function checkNotes(notes, sides, lengths, count) {
  check(Array.isArray(notes), 'notes')
  for (const note of notes) {
    check(isObject(note) && isId(note.id) && ['a', 'b'].includes(note.side) &&
      isIndex(note.anchor, lengths[note.side]) && typeof note.resolved === 'boolean', 'note')
    check(note.at === undefined || (isTime(note.at) && note.at <= sides[note.side].duration + slack), 'note time')
    check([note.needsReview, note.unmapped].every(flag => flag === undefined || typeof flag === 'boolean'), 'note status')
    check(note.follow === undefined || follows.includes(note.follow), 'note match')
    check(note.text === undefined || isText(note.text), 'note text')
    check(note.media === undefined ? isText(note.text) : isIndex(note.media, count), 'signed note')
  }
  check(unique(notes.map(n => n.id)), 'note')
}

function checkEdit(v, earlier, original) {
  const { edit } = v
  check(isObject(edit) && isId(edit.parentId) && v.b, 'edit')
  const parents = earlier.filter(p => p.id === edit.parentId)
  check(parents.length === 1, 'edited version')
  checkSpan(edit, (parents[0].b ?? original).duration, 'edit timing')
  check(isTime(edit.takeDuration) && edit.takeDuration > 0 && edit.takeDuration <= v.b.duration + slack, 'edit duration')
  check(edit.label === undefined || isText(edit.label), 'edit label')
}

function checkBook(book, count) {
  check(isObject(book) && isText(book.title) && isTime(book.createdAt) && isTime(book.updatedAt), 'project')
  checkDraft(book.a, count)
  check(Array.isArray(book.versions) && isIndex(book.active, book.versions.length), 'versions')
  for (const [i, v] of book.versions.entries()) {
    check(isObject(v) && isId(v.id) && isTime(v.createdAt) && v.b !== undefined, 'version')
    if (v.b !== null) checkDraft(v.b, count)
    if (v.edit !== undefined) checkEdit(v, book.versions.slice(0, i), book.a)
    const lengths = { a: book.a.segments.length, b: v.b?.segments.length ?? 0 }
    if (v.rows != null) checkRows(v.rows, lengths)
    if (v.index != null) check(isIndex(v.index, v.rows?.length ?? 1), 'position')
    if (v.timing != null) checkTiming(v.timing, { a: book.a, b: v.b }, lengths)
    checkNotes(v.notes, { a: book.a, b: v.b }, lengths, count)
  }
  check(unique(book.versions.map(v => v.id)), 'version')
  // Videos may only come from the file itself, never from an address.
  check(items(book).every(item => !['src', 'url', 'blob'].some(key => Object.hasOwn(item, key))), 'video address')
  check(new Set(items(book).map(item => item.media).filter(i => i !== undefined)).size === count, 'videos')
}

function checkSizes(media) {
  check(media.every(m => isObject(m) && Number.isSafeInteger(m.size) && m.size > 0 && m.size <= maxVideo), 'video size')
  const total = media.reduce((sum, m) => sum + m.size, 0)
  check(total <= maxTotal, 'videos are too large')
  return total
}

export function packBook(book) {
  const copy = stripURLs(book)
  const blobs = []
  if (drafts(copy).some(d => !(d.blob instanceof Blob))) throw new Error('A video in this project is missing.')
  for (const item of items(copy)) {
    if (item.blob) {
      if (!blobs.includes(item.blob)) blobs.push(item.blob)
      item.media = blobs.indexOf(item.blob)
    }
    delete item.blob
  }
  const media = blobs.map(blob => ({
    size: blob.size, type: safeType(blob.type) ? blob.type : '',
    ...(isText(blob.name) && { name: blob.name, modified: blob.lastModified }),
  }))
  const json = JSON.stringify({ book: copy, media })
  // Check what restore will read, so an unusable backup is never downloaded.
  checkBook(JSON.parse(json).book, media.length)
  checkSizes(media)
  const header = new TextEncoder().encode(json)
  check(header.length <= maxHeader, 'project details are too large')
  const start = new Uint8Array(prefix)
  start.set(new TextEncoder().encode(magic))
  const view = new DataView(start.buffer)
  view.setUint16(magic.length, version, true)
  view.setUint32(magic.length + 2, header.length, true)
  return new Blob([start, header, ...blobs], { type: 'application/octet-stream' })
}

export async function backupBook(book) {
  const url = URL.createObjectURL(packBook(book))
  const link = document.createElement('a')
  link.href = url
  link.download = (book.title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').trim().slice(0, 80) || 'Project') + '.manuscript'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function restoreBook(file) {
  const start = new Uint8Array(await file.slice(0, prefix).arrayBuffer())
  if (start.length < prefix || new TextDecoder().decode(start.subarray(0, magic.length)) !== magic) {
    throw new Error('Choose a .manuscript backup file.')
  }
  const view = new DataView(start.buffer)
  if (view.getUint16(magic.length, true) !== version) {
    throw new Error('This backup was made by a different version of Manuscript.')
  }
  const length = view.getUint32(magic.length + 2, true)
  check(length > 0 && length <= maxHeader && prefix + length <= file.size, 'header')
  let header
  try {
    const bytes = await file.slice(prefix, prefix + length).arrayBuffer()
    header = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch { check(false, 'header') }
  check(isObject(header) && Array.isArray(header.media), 'header')

  // Check everything before reading any video into memory.
  const { book, media } = header
  let offset = prefix + length
  check(offset + checkSizes(media) === file.size, 'file size')
  for (const item of media) {
    check(item.type === '' || (isText(item.type) && safeType(item.type)), 'video type')
    check(item.name === undefined || (isText(item.name) && Number.isSafeInteger(item.modified)), 'video name')
  }
  checkBook(book, media.length)

  // Copy the bytes, because a slice stops working if the backup file moves.
  const blobs = []
  for (const { size, type, name, modified } of media) {
    const bytes = await file.slice(offset, offset += size).arrayBuffer()
    check(bytes.byteLength === size, 'video size')
    blobs.push(name === undefined ? new Blob([bytes], { type }) : new File([bytes], name, { type, lastModified: modified }))
  }
  for (const item of items(book)) {
    if (item.media !== undefined) item.blob = blobs[item.media]
    delete item.media
  }
  return hydrateBook({ ...book, id: crypto.randomUUID(), title: book.title + ' (restored)' })
}
