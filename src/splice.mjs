import { align } from './align.mjs'
import { part } from './review.mjs'

const exact = 1e-5 // Cut times are sent to the renderer with six decimals.
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const gapTo = (span, seconds) => Math.max(span.start - seconds, seconds - span.end, 0)

const paired = new WeakMap()

// The saved pairing wins, because it includes manual choices.
function rowsFor(book, version) {
  if (version.rows) return version.rows
  const { a } = book, { b } = version
  const known = paired.get(b)
  if (known?.a === a) return known.rows
  const local = a.source === 'local' || b.source === 'local'
  const single = local && a.segments.length === 1 && (b.segments.length === 1 || a.source === b.source)
  const rows = single
    ? [{ a: [0], b: b.segments.map((_, i) => i), kind: 'review' }] : align(a.segments, b.segments)
  paired.set(b, { a, rows })
  return rows
}

function nearest(segments, indices, seconds) {
  let best = -1, distance = Infinity
  for (const i of indices) {
    const next = gapTo(segments[i], seconds)
    // Where passages touch, the later one starts at this frame.
    if (next < distance || (next === distance && segments[i].start <= seconds)) { best = i; distance = next }
  }
  return best
}

export function anchorFor(draft, seconds) {
  return Math.max(0, nearest(draft.segments, draft.segments.keys(), seconds))
}

// Find a note in the current draft. Without a time, it covers its whole passage.
function place(book, version, note) {
  const draft = version.b ?? book.a
  const timed = Number.isFinite(note.at)
  if (note.side === 'b' || !version.b) {
    const span = draft.segments[note.anchor]
    if (!span && !timed) return null
    return { span: span ?? { start: note.at, end: note.at }, anchor: note.anchor, timed,
      at: clamp(timed ? note.at : span.start, 0, draft.duration) }
  }
  const row = rowsFor(book, version).find(r => r.a.includes(note.anchor) && r.b.length)
  // Once a note is unmapped, only an explicit pairing may place it again.
  if (!row || (note.unmapped && !row.manual)) return null
  const project = { a: book.a, b: draft }
  const from = part(project, row, 'a'), span = part(project, row, 'b')
  const fraction = timed ? clamp((note.at - from.start) / (from.end - from.start), 0, 1) : 0
  const at = clamp(span.start + fraction * (span.end - span.start), 0, draft.duration)
  return { span, timed, at, anchor: timed ? nearest(draft.segments, row.b, at) : row.b[0] }
}

const remainder = 'Remaining footage'
const maxSegments = 200

function cutFor(draft, result) {
  const start = clamp(result.start, 0, draft.duration), end = clamp(result.end, 0, draft.duration)
  if (!(end >= start && result.duration > 0)) throw new Error('The edited range is not valid.')
  // Rendering can round the total length, so only the take decides the shift.
  const takeEnd = clamp(start + result.takeDuration, start, result.duration)
  const shift = takeEnd - end
  const keepsEnd = end < draft.duration - exact
  const isAfter = seconds => seconds >= end - exact
  const isInside = seconds => seconds >= start - exact && !isAfter(seconds)
  function move(seconds) {
    if (keepsEnd && seconds >= draft.duration - exact) return result.duration
    if (isAfter(seconds)) return clamp(seconds + shift, takeEnd, result.duration)
    if (!isInside(seconds)) return Math.min(seconds, result.duration)
    return start + clamp((seconds - start) / (end - start), 0, 1) * (takeEnd - start)
  }
  const overlaps = span => span.end > start + exact && span.start < end - exact
  if (!(takeEnd - start > exact)) throw new Error('The new take is missing from the edited video.')
  return { start, end, takeEnd, isInside, move, overlaps }
}

// Join untouched neighbors when a project reaches the limit, so no caption is
// lost and none is applied to the new take.
function limitPieces(pieces) {
  while (pieces.length > maxSegments) {
    let best = 0, lowest = Infinity
    for (let i = 0; i < pieces.length - 1; i++) {
      const pair = [pieces[i], pieces[i + 1]]
      if (pair.some(p => p.fresh)) continue
      const neutral = pair.filter(p => p.cue.text === remainder).length
      const cost = [1, 2, 0][neutral] * 1e6 + pair[1].cue.end - pair[0].cue.start
      if (cost < lowest) { best = i; lowest = cost }
    }
    const [x, y] = pieces.slice(best, best + 2)
    const text = [...new Set([x.cue.text, y.cue.text])].join(' ')
    const cue = { ...x.cue, end: Math.max(x.cue.end, y.cue.end), text }
    pieces.splice(best, 2, { cue, from: [...x.from, ...y.from], whole: false })
  }
  return pieces
}

// Each piece remembers the passages it came from.
function splitPassages(draft, cut, label) {
  const pieces = [{ cue: { start: cut.start, end: cut.takeEnd, text: label || 'New take' }, from: [], fresh: true }]
  draft.segments.forEach((cue, i) => {
    const add = (start, end, whole) => {
      const text = whole ? cue.text : remainder
      if (end - start > exact) pieces.push({ cue: { ...cue, start, end, text }, from: [i], whole })
    }
    if (!cut.overlaps(cue)) return add(cut.move(cue.start), cue.end <= cut.start + exact ? cue.end : cut.move(cue.end), true)
    add(cue.start, cut.start, false)
    add(cut.takeEnd, cut.move(Math.max(cue.end, cut.end)), false)
  })
  return limitPieces(pieces.sort((x, y) => x.cue.start - y.cue.start))
}

function moveNote(book, version, note, cut, pieces) {
  const found = place(book, version, note)
  // Keep it on the original rather than guess where it belongs.
  if (!found) return { ...note, needsReview: true, unmapped: true }
  const { unmapped, ...rest } = note
  const { span, anchor, timed } = found
  const affected = timed ? cut.isInside(found.at) : cut.overlaps(span)
  const at = cut.move(found.at)
  const cues = pieces.map(p => p.cue)
  const take = pieces.findIndex(p => p.fresh)
  const own = [...pieces.keys()].filter(i => pieces[i].from.includes(anchor))
  const inTake = cut.isInside(found.at) || !own.length
  return {
    ...rest, side: 'b', anchor: inTake ? take : nearest(cues, own, at),
    ...((timed || affected) && { at }),
    ...(affected && { resolved: false, needsReview: true }),
  }
}

// Passage numbers change after an edit, so renumber manual timing for the
// revision. Timing that touches the new take no longer applies.
function moveTiming(timing, cut, pieces) {
  if (!timing) return undefined
  const manual = {}
  for (const [key, span] of Object.entries(timing.manual ?? {})) {
    if (key.startsWith('a:')) { manual[key] = { ...span }; continue }
    const next = key.slice(2).split(',').map(i => pieces.findIndex(p => p.whole && p.from.includes(Number(i))))
    if (next.includes(-1) || next.some((n, i) => i && n !== next[i - 1] + 1) || cut.overlaps(span)) continue
    const moved = { start: cut.move(span.start), end: span.end <= cut.start + exact ? span.end : cut.move(span.end) }
    if (moved.end > moved.start) manual['b:' + next.join(',')] = moved
  }
  return { ...(timing.padding && { padding: { ...timing.padding } }), manual }
}

export function editedVersion(book, result) {
  const version = book.versions[book.active]
  const draft = version.b ?? book.a
  const label = result.label?.trim() ?? ''
  const cut = cutFor(draft, result)
  const pieces = splitPassages(draft, cut, label)
  return {
    id: crypto.randomUUID(), createdAt: Date.now(),
    b: { src: result.src, blob: result.blob, duration: result.duration, source: draft.source, segments: pieces.map(p => p.cue) },
    notes: version.notes.map(note => moveNote(book, version, note, cut, pieces)),
    timing: moveTiming(version.timing, cut, pieces),
    edit: { parentId: version.id, start: cut.start, end: cut.end, takeDuration: result.takeDuration, label },
  }
}

export function pointFor(book, note) {
  return place(book, book.versions[book.active], note)?.at ?? null
}

// Where a note was before the edit. A note still waiting for review goes back
// to its last confirmed position, so estimates are never compared to estimates.
export function originFor(book, note) {
  let version = book.versions[book.active], found = null
  // The limit stops damaged projects whose versions point at each other.
  for (let i = 0; i < book.versions.length; i++) {
    const active = book.versions.findIndex(v => v.id === version.edit?.parentId)
    const old = book.versions[active]?.notes.find(n => n.id === note.id)
    if (!old) break
    version = book.versions[active]
    found = { active, note: old }
    if (!note.needsReview || !old.needsReview) break
  }
  const at = found && pointFor({ ...book, active: found.active }, found.note)
  return at == null ? null : { draft: version.b ?? book.a, at }
}
