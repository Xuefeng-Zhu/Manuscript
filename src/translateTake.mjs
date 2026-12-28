import { recognitionSegments } from './captions.mjs'
import { hosted } from './hosted.mjs'

const types = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }
const maxBytes = 32 * 1024 ** 2
const maxSeconds = 90
// Outlasts the server's 240 second limit, so a paid translation is not lost.
const timeout = 250_000

function videoType(blob) {
  const type = blob.type.split(';')[0].trim().toLowerCase()
  if (Object.values(types).includes(type)) return type
  return types[/\.(mp4|mov|webm)$/i.exec(blob.name ?? '')?.[1].toLowerCase()]
}

export function blockedReason(blob, duration) {
  if (!blob?.size || !Number.isFinite(duration) || duration <= 0) return 'This take is empty or has no length.'
  if (duration > maxSeconds) return 'Sign-Speak translates takes up to 90 seconds long.'
  if (blob.size > maxBytes) return 'Sign-Speak translates takes up to 32 MiB.'
  if (!videoType(blob)) return 'Sign-Speak translates MP4, WebM or MOV takes.'
  return ''
}

export async function translationStatus(signal) {
  const response = await fetch('/api/status', { signal })
  return response.ok && (await response.json()).live === true
}

function normalize(body, duration) {
  const cues = Array.isArray(body.segments) ? body.segments : []
  const extra = {
    ...(body.model && { model: body.model }),
    ...(Number.isFinite(body.confidence) && { confidence: body.confidence }),
  }
  if (cues.length) {
    try {
      // The rendered take can be a few frames shorter than the uploaded clip.
      const segments = cues.map(cue => ({ ...cue, end: cue.end <= duration + 0.5 ? Math.min(cue.end, duration) : cue.end }))
      return { segments: recognitionSegments({ segments }, duration), ...extra }
    } catch { /* Keep the paid translation as one passage when its timing is unusable. */ }
  }
  const text = body.text?.trim() || cues.map(cue => cue.text?.trim()).filter(Boolean).join(' ')
  if (!text) throw new Error('Sign-Speak found no phrases in this take.')
  return { segments: [{ start: 0, end: duration, text }], timed: false, ...extra }
}

export async function translateTake(blob, duration, signal, access = '') {
  const blocked = blockedReason(blob, duration)
  if (blocked) throw new Error(blocked)
  const limit = AbortSignal.timeout(timeout)
  try {
    const response = await fetch('/api/recognize', {
      method: 'POST', body: blob, signal: AbortSignal.any([signal, limit]),
      headers: { 'Content-Type': videoType(blob), 'X-ASL-Consent': 'yes',
        ...(hosted && { 'x-manuscript-access': access.trim() }) },
    })
    const body = await response.json().catch(err => {
      if (signal.aborted || limit.aborted) throw err
      return null
    })
    if (!response.ok || !body || body.error) throw new Error(body?.error || 'Sign-Speak could not translate this take.')
    return normalize(body, duration)
  } catch (err) {
    if (limit.aborted && !signal.aborted) throw new Error('Sign-Speak took too long to respond.')
    if (err instanceof TypeError) throw new Error('Couldn’t reach the translation service.')
    throw err
  }
}
