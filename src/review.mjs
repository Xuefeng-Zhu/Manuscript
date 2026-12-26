import { wording } from './align.mjs'

export const names = { a: 'Original', b: 'Revision' }
export const kinds = { same: 'Same', changed: 'Revised', added: 'Added', removed: 'Removed', moved: 'Moved', original: 'Original', review: 'Review' }

// Local videos have no translation, so their wording says nothing about changes.
export function status(project, kind) {
  if (project.b.empty) return 'original'
  return project.a.source === 'local' || project.b.source === 'local' ? 'review' : kind
}

export function time(seconds, full = true) {
  const ticks = Math.round(seconds * 10)
  const pad = value => String(value).padStart(2, '0')
  return pad(Math.floor(ticks / 600)) + ':' + pad(Math.floor(ticks / 10) % 60) + (full ? '.' + ticks % 10 : '')
}

export function range(span) {
  return span ? time(span.start) + ' – ' + time(span.end) : '—'
}

export function part(project, row, side) {
  const spans = row[side].map(i => project[side].segments[i])
  if (!spans.length) return null
  return {
    start: spans[0].start, end: spans.at(-1).end,
    text: spans.map(span => span.text).join(' '), spans,
  }
}

export function includesNote(row, note) {
  return row[note.side].includes(note.anchor)
}

export function carryNotes(notes) {
  return notes.filter(note => note.side === 'a').map(note => ({ ...note, resolved: false }))
}

// Follow one original segment into another edit. An added passage has no
// original, so match its exact translation if that is unique in both edits.
// Otherwise use the nearest earlier original, then the nearest later one.
export function follow(project, rows, index, other, nextRows) {
  if (!rows[index].a.length) {
    const key = wording(part(project, rows[index], 'b').text)
    const matches = (draft, list) => list.filter(r => !r.a.length && wording(part(draft, r, 'b').text) === key)
    const found = matches(other, nextRows)
    if (key && found.length === 1 && matches(project, rows).length === 1) {
      return { from: rows[index], index: nextRows.indexOf(found[0]) }
    }
  }
  const from = rows.slice(0, index + 1).findLast(r => r.a.length) ?? rows.slice(index).find(r => r.a.length)
  const to = nextRows.findIndex(r => r.a.includes(from?.a[0]))
  return { from: from ?? rows[index], index: Math.max(0, to) }
}

// Anchor feedback to the source segment, never to a row number. Reassignment
// must retain both the passage left behind and every displaced segment.
export function relink(project, rows, index, side, chosen) {
  const fixed = side === 'a' ? 'b' : 'a'
  const source = rows[index]
  if (!source[fixed].length || chosen.some((n, i) => !Number.isInteger(n) ||
    !project[side].segments[n] || (i > 0 && n !== chosen[i-1] + 1))) {
    throw new Error('Choose a continuous passage.')
  }

  const target = { ...source, [side]: chosen, manual: true }
  const a = part(project, target, 'a')
  const b = part(project, target, 'b')
  target.kind = status(project, !a ? 'added' : !b ? 'removed' : wording(a.text) === wording(b.text) ? 'same' : 'changed')

  function orphan(n) {
    return { a: [], b: [], [side]: [n], kind: status(project, side === 'a' ? 'removed' : 'added'), manual: true }
  }
  const next = rows.flatMap((row, pos) => {
    const rest = row[side].filter(n => !chosen.includes(n))
    if (pos === index) {
      const before = rest.filter(n => n < (chosen[0] ?? -1))
      const after = rest.slice(before.length)
      return [...before.map(orphan), target, ...after.map(orphan)]
    }
    if (rest.length === row[side].length) return [row]
    if (!row[fixed].length) return rest.map(orphan)
    const detached = { ...row, [side]: [], kind: status(project, fixed === 'a' ? 'removed' : 'added'), manual: true }
    return [detached, ...rest.map(orphan)]
  })
  return { rows: next, index: next.indexOf(target) }
}

// Seek within a matching pair at the same fraction of the two passage lengths.
// In untranslated gaps, keep the real frame under the pointer visible.
export function locate(project, rows, side, seconds) {
  let best = Infinity, index = 0
  rows.forEach((row, i) => {
    const span = part(project, row, side)
    if (!span) return
    const distance = Math.max(span.start - seconds, seconds - span.end, 0)
    if (distance < best) { index = i; best = distance }
  })
  const span = part(project, rows[index], side)
  const fraction = Math.min(1, Math.max(0, (seconds - span.start) / (span.end - span.start)))
  const other = side === 'a' ? 'b' : 'a'
  const peer = part(project, rows[index], other)
  return { index, times: { [side]: seconds, [other]: peer ? peer.start + (peer.end - peer.start) * fraction : 0 } }
}
