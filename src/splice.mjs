import { align } from './align.mjs'
import { part } from './review.mjs'
import { matchPhrase } from './meaning.mjs'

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
  return { span, timed, at, anchor: timed ? nearest(draft.segments, row.b, at) : row.b[0], row: row.b }
}

const remainder = 'Remaining footage'
const newTake = 'New take'
const maxSegments = 200
const maxPhrases = 196 // Leaves room for the footage around the take.
const minConfidence = 0.8
const nearCue = 0.5 // Seconds a pin may sit outside its caption and still belong to it.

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
      // Mixing takes is the last resort, because pins find their choices by take.
      const mixed = pair[0].cue.takeId !== pair[1].cue.takeId
      const cost = ([1, 2, 0][neutral] + (mixed ? 3 : 0)) * 1e6 + pair[1].cue.end - pair[0].cue.start
      if (cost < lowest) { best = i; lowest = cost }
    }
    if (lowest === Infinity) throw new Error('This video has too many passages.')
    const [x, y] = pieces.slice(best, best + 2)
    const text = [...new Set([x.cue.text, y.cue.text])].join(' ')
    const cue = { ...x.cue, end: Math.max(x.cue.end, y.cue.end), text }
    const takeId = x.cue.takeId ?? y.cue.takeId
    if (takeId) cue.takeId = takeId
    if (x.cue.untimed || y.cue.untimed) cue.untimed = true
    pieces.splice(best, 2, { cue, from: [...x.from, ...y.from], whole: false })
  }
  return pieces
}

// Recognition times are relative to the take. Phrases without usable times are
// skipped, and the closest neighbors join when there are too many.
function takeCues(recognition, cut, takeId) {
  const list = Array.isArray(recognition?.segments) ? recognition.segments : []
  const length = cut.takeEnd - cut.start
  const cues = list.filter(s => Number.isFinite(s?.start) && Number.isFinite(s.end) && typeof s.text === 'string' && s.text.trim())
    .map(s => ({ start: clamp(s.start, 0, length), end: clamp(s.end, 0, length), text: s.text.trim() }))
    .filter(s => s.end - s.start > exact)
    .sort((x, y) => x.start - y.start)
    .map(s => ({ start: cut.start + s.start, end: Math.min(cut.start + s.end, cut.takeEnd), text: s.text, takeId,
      ...(recognition.timed === false && { untimed: true }) }))
  while (cues.length > maxPhrases) {
    let best = 0
    for (let i = 1; i < cues.length - 1; i++) {
      if (cues[i + 1].end - cues[i].start < cues[best + 1].end - cues[best].start) best = i
    }
    const [x, y] = cues.slice(best, best + 2)
    cues.splice(best, 2, { ...x, end: Math.max(x.end, y.end), text: x.text + ' ' + y.text })
  }
  return cues
}

// Each piece remembers the passages it came from.
function splitPassages(draft, cut, label, phrases) {
  const fresh = phrases.length ? phrases : [{ start: cut.start, end: cut.takeEnd, text: label || newTake }]
  const pieces = fresh.map(cue => ({ cue, from: [], fresh: true }))
  draft.segments.forEach((cue, i) => {
    const { takeId, untimed, ...rest } = cue
    const add = (start, end, whole) => {
      const next = whole ? { ...cue, start, end } : { ...rest, start, end, text: remainder }
      if (end - start > exact) pieces.push({ cue: next, from: [i], whole })
    }
    if (!cut.overlaps(cue)) return add(cut.move(cue.start), cue.end <= cut.start + exact ? cue.end : cut.move(cue.end), true)
    add(cue.start, cut.start, false)
    add(cut.takeEnd, cut.move(Math.max(cue.end, cut.end)), false)
  })
  return limitPieces(pieces.sort((x, y) => x.cue.start - y.cue.start))
}

// The captions a note was about. Placeholders and take titles are not captions.
function sourceFor(book, draft, found) {
  const { anchor, timed, at, row = [anchor] } = found
  const holds = s => at >= s.start && at < s.end
  let cues = (timed ? [anchor] : row).map(i => draft.segments[i]).filter(Boolean)
  if (timed && !cues.some(holds)) {
    const holding = draft.segments.filter(holds)
    if (holding.length) cues = holding
  }
  const titles = new Set([newTake, 'Full video', ...book.versions.map(v => v.edit?.label).filter(Boolean)])
  const real = cues.filter(s => s.text?.trim() && !s.text.includes(remainder) && (s.takeId || !titles.has(s.text)))
  return { cues: real, complete: real.length > 0 && real.length === cues.length }
}

// Find the phrase in the new take that a note belongs to. Anything less than a
// clear match waits for confirmation.
function followNote(book, draft, note, found, cut, phrases, confidence) {
  const { cues, complete } = sourceFor(book, draft, found)
  const match = matchPhrase(cues.map(s => s.text).join(' '), note.text ?? '', phrases)
  const known = !!phrases[match?.index]
  // One caption across the whole take or video has no timing of its own.
  const untimed = [...cues, ...phrases].some(s => s.untimed) || (draft.segments.length === 1 && !draft.segments[0].takeId &&
    draft.segments[0].end - draft.segments[0].start >= draft.duration - nearCue)
  const covered = cues.every(s => s.start >= cut.start - exact && s.end <= cut.end + exact)
  const close = !found.timed || cues.some(s => gapTo(s, found.at) <= nearCue)
  const waiting = note.needsReview || note.unmapped || ['suggested', 'uncertain'].includes(note.follow)
  const sure = confidence == null || confidence >= minConfidence
  let status = known && ['matched', 'suggested'].includes(match.status) ? match.status : 'uncertain'
  if (!sure) status = 'uncertain'
  else if (status === 'matched' && !(complete && !untimed && covered && close && !waiting)) status = 'suggested'
  return { phrase: phrases[known ? match.index : 0], status }
}

function moveNote(book, version, note, cut, pieces, phrases, confidence) {
  const found = place(book, version, note)
  const { unmapped, follow, ...rest } = note
  // Keep it on the original rather than guess where it belongs.
  if (!found) return { ...rest, needsReview: true, unmapped: true }
  const { span, anchor, timed } = found
  const cues = pieces.map(p => p.cue)
  const own = [...pieces.keys()].filter(i => pieces[i].from.includes(anchor))
  const affected = timed ? cut.isInside(found.at) : cut.overlaps(span)
  if (phrases.length && affected) {
    const { phrase, status } = followNote(book, version.b ?? book.a, note, found, cut, phrases, confidence)
    return { ...rest, side: 'b', anchor: cues.indexOf(phrase), at: phrase.start,
      follow: status, resolved: false, needsReview: status !== 'matched' }
  }
  const at = cut.move(found.at)
  const take = [...pieces.keys()].filter(i => pieces[i].fresh)
  // A pin in the gap beside a replaced caption keeps its frame and its status.
  const next = nearest(cues, cut.isInside(found.at) ? take : own.length ? own : cues.keys(), at)
  return {
    ...rest, side: 'b', anchor: next,
    ...((timed || affected) && { at }),
    // Without its translated phrase, an earlier match no longer means anything.
    ...(follow && !affected && (!own.length || cues[next].takeId) && { follow }),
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
  const id = crypto.randomUUID()
  const phrases = takeCues(result.recognition, cut, id)
  const pieces = splitPassages(draft, cut, label, phrases)
  const confidence = result.recognition?.confidence
  return {
    id, createdAt: Date.now(),
    b: { src: result.src, blob: result.blob, duration: result.duration, source: draft.source, segments: pieces.map(p => p.cue) },
    notes: version.notes.map(note => moveNote(book, version, note, cut, pieces, phrases, confidence)),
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
