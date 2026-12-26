function validate(segments, duration) {
  if (!segments.length) throw new Error('No captions found. Choose a WebVTT or SRT file.')
  if (segments.length > 200) throw new Error('Use up to 200 passages per video.')
  return segments.map(({ start, end, text }, i) => {
    // Timestamps can round past the last frame by a few milliseconds.
    if (!(Number.isFinite(start) && Number.isFinite(end) && start >= 0 &&
          start < duration && start < end && end <= duration + 0.05)) {
      throw new Error('Check the timing of passage ' + (i + 1) + ' against this video.')
    }
    if (typeof text !== 'string' || !text.trim()) throw new Error('Passage ' + (i + 1) + ' has no text.')
    return { start, end: Math.min(duration, end), text: text.trim() }
  }).sort((a, b) => a.start - b.start)
}

function seconds(stamp) {
  const match = /^(?:(\d+):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/.exec(stamp)
  if (!match) return NaN
  const [, hours = 0, minutes, secs, ms] = match
  return hours * 3600 + minutes * 60 + Number(secs) + ms / 1000
}

const entities = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', apos: "'", '#39': "'" }

export function parseCaptions(raw, duration) {
  const blocks = raw.replace(/\r\n?/g, '\n').trim().split(/\n[ \t]*\n+/)
  const cues = []
  for (const block of blocks) {
    const lines = block.trim().split('\n')
    if (/^(?:NOTE|STYLE|REGION|WEBVTT)(?:\s|$)/.test(lines[0]) && !block.includes('-->')) continue
    if (!lines[0].includes('-->')) lines.shift() // Optional identifier or SRT sequence number.
    const timing = /^(\S+)\s*-->\s*(\S+)(?:\s+.*)?$/.exec(lines.shift()?.trim())
    if (!timing || lines.some(line => line.includes('-->'))) {
      throw new Error('Check the WebVTT or SRT format near passage ' + (cues.length + 1) + '.')
    }
    const text = lines.join(' ').replace(/<\/?(?:[a-z]|\d)[^>]*>/gi, '')
      .replace(/&(amp|lt|gt|nbsp|quot|apos|#39);/g, (_, key) => entities[key])
      .replace(/\s+/g, ' ')
    cues.push({ start: seconds(timing[1]), end: seconds(timing[2]), text })
  }
  return validate(cues, duration)
}

export function recognitionSegments(result, duration) {
  if (result.segments?.length) return validate(result.segments, duration)
  if (!result.text?.trim()) throw new Error('Sign-Speak returned no translation. Try adding captions.')
  // Keep an untimed translation intact instead of guessing sentence boundaries.
  return [{ start: 0, end: duration, text: result.text.trim() }]
}
