import { useEffect, useState } from 'react'

const width = 32, height = 18
const reach = 3 // Longest adjustable padding.
const margin = 0.15 // Slightly more than the edge tolerance in bounds.mjs.
const precision = 0.02
const maxSamples = 300
const budget = 20000
const none = []

// Only look where padding could play: around cue edges and in nearby gaps.
function windows({ segments, duration }) {
  const cues = [...segments].sort((a, b) => a.start - b.start)
  const limit = Math.max(0, duration - 0.01)
  const list = []
  let previousEnd = 0
  cues.forEach(({ start, end }, i) => {
    const next = cues[i + 1]?.start ?? duration
    list.push([Math.min(start, Math.max(previousEnd, start - reach)) - margin, start + margin])
    list.push([end - margin, Math.max(end, Math.min(next, end + reach)) + margin])
    previousEnd = Math.max(previousEnd, end)
  })
  const merged = []
  for (const [from, to] of list.sort((a, b) => a[0] - b[0])) {
    const span = [Math.max(0, from), Math.min(limit, to)]
    const last = merged.at(-1)
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1])
    else if (span[1] > span[0]) merged.push(span)
  }
  return merged
}

function difference(a, b) {
  let total = 0, changed = 0
  for (let i = 0; i < a.length; i += 4) {
    const delta = (Math.abs(a[i] - b[i]) + Math.abs(a[i+1] - b[i+1]) + Math.abs(a[i+2] - b[i+2])) / 3
    total += delta
    if (delta > 24) changed++
  }
  return { mean: total / (width * height), area: changed / (width * height) }
}

// Signing moves a small part of the frame. A new shot changes much of it.
const strong = d => d.mean >= 16 && d.area >= 0.3

function when(video, event, signal, action) {
  return new Promise((resolve, reject) => {
    const finish = (settle, value) => {
      clearTimeout(timer)
      video.removeEventListener(event, done)
      video.removeEventListener('error', failed)
      signal.removeEventListener('abort', failed)
      settle(value)
    }
    const done = () => finish(resolve)
    const failed = () => finish(reject, new Error('Unable to sample video.'))
    const timer = setTimeout(failed, 5000)
    video.addEventListener(event, done)
    video.addEventListener('error', failed)
    signal.addEventListener('abort', failed)
    if (signal.aborted) failed()
    else action()
  })
}

async function detect(video, draft, signal) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  await when(video, 'loadeddata', signal, () => { video.src = draft.src })

  const deadline = performance.now() + budget
  let samples = 0
  const spent = () => samples >= maxSamples || performance.now() > deadline
  async function sample(time) {
    samples++
    await when(video, 'seeked', signal, () => { video.currentTime = time })
    context.drawImage(video, 0, 0, width, height)
    return { time, data: context.getImageData(0, 0, width, height).data }
  }

  // Halve the interval around a change. A fade or gradual movement is no
  // longer strong between the final two frames, so it is not reported.
  async function refine(low, high) {
    while (high.time - low.time > precision) {
      if (spent()) return null
      const middle = await sample((low.time + high.time) / 2)
      if (difference(low.data, middle.data).mean >= difference(middle.data, high.data).mean) high = middle
      else low = middle
    }
    return strong(difference(low.data, high.data)) ? (low.time + high.time) / 2 : null
  }

  const spans = windows(draft)
  const total = spans.reduce((sum, [from, to]) => sum + to - from, 0)
  const step = Math.max(0.25, total / (maxSamples / 2))
  const cuts = []
  for (const [from, to] of spans) {
    if (spent()) break
    const count = Math.max(1, Math.ceil((to - from) / step))
    let last = await sample(from)
    for (let i = 1; i <= count && !spent(); i++) {
      const next = await sample(from + (to - from) * i / count)
      if (strong(difference(last.data, next.data))) {
        const cut = await refine(last, next)
        if (cut !== null) cuts.push(cut)
      }
      last = next
    }
  }
  return cuts.sort((a, b) => a - b)
}

// Frames are sampled locally from a detached video, never from the players.
export function useCuts(draft) {
  const [found, setFound] = useState({ draft: null, cuts: none })
  useEffect(() => {
    if (!draft?.src || !draft.segments?.length || !(draft.duration > 0)) return
    const controller = new AbortController()
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    const release = () => {
      video.removeAttribute('src')
      video.load()
    }
    detect(video, draft, controller.signal).catch(() => none).then(cuts => {
      if (controller.signal.aborted) return
      setFound({ draft, cuts })
      release()
    })
    return () => {
      controller.abort()
      release()
    }
  }, [draft])
  return found.draft === draft ? found.cuts : none
}
