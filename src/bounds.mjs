const defaults = { before: 0.35, after: 2 }
const near = 0.12 // A cut this far inside a passage still belongs to its edge.
const cueGap = 0.03
const beforeCut = 0.06
const afterCut = 0.03
const shortest = 0.05

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

// A browser may display the next shot before the animation callback sees its
// timestamp. Pause just ahead of an internal cut, then seek inside the last frame.
export function reviewEnd(start, end, duration) {
  const stop = Math.min(end, duration)
  if (stop >= duration) return { pauseAt: duration, holdAt: duration }
  const span = Math.max(0, stop - start)
  return {
    pauseAt: stop - Math.min(2 / 30, span / 3),
    holdAt: stop - Math.min(1 / 30, span / 4),
  }
}

function amount(padding, key) {
  const value = padding?.[key] ?? defaults[key]
  return Number.isFinite(value) ? clamp(value, 0, 3) : defaults[key]
}

// Extend a passage so signs are not clipped, without playing into a
// neighboring passage or another shot. Only a cut may trim the passage itself.
export function buffered(draft, ids, rawSpan, padding, cuts) {
  if (!rawSpan) return null
  const duration = Number.isFinite(draft.duration) ? draft.duration : Infinity
  const raw = { start: clamp(rawSpan.start, 0, duration), end: clamp(rawSpan.end, 0, duration) }
  if (!(raw.end > raw.start)) return null

  const first = ids?.[0] ?? 0, last = ids?.at(-1) ?? Infinity
  let floor = 0, ceiling = duration
  draft.segments.forEach((cue, i) => {
    if (i < first) floor = Math.max(floor, cue.end + cueGap)
    if (i > last) ceiling = Math.min(ceiling, cue.start - cueGap)
  })
  const padded = {
    start: Math.min(raw.start, Math.max(floor, raw.start - amount(padding, 'before'))),
    end: Math.max(raw.end, Math.min(ceiling, raw.end + amount(padding, 'after'))),
  }

  let { start, end } = padded
  const middle = (raw.start + raw.end) / 2
  for (const cut of cuts ?? []) {
    if (cut < middle && cut <= raw.start + near + 1e-6) start = Math.max(start, cut + afterCut)
    if (cut > middle && cut >= raw.end - near - 1e-6) end = Math.min(end, cut - beforeCut)
  }
  return end - start >= Math.min(shortest, raw.end - raw.start) ? { start, end } : padded
}
