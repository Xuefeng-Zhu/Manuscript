const practice = 'day-trip-v1'
const cue = (start, end, text) => ({ start, end, text })

export const practiceRange = { start: 2, end: 10 }
export const isPractice = book => book?.practice === practice

// Simulated captions for /practice/retake.mp4, relative to the take.
export function practiceTake() {
  return { segments: [cue(0, 3, 'Meet me by the clock.'), cue(3, 6, 'Our train leaves at noon.')] }
}

export function practiceBook(blob) {
  const now = Date.now()
  const note = (anchor, at, text) => ({ id: crypto.randomUUID(), side: 'a', anchor, at, text, resolved: false })
  return {
    id: crypto.randomUUID(), title: 'Practice · A day trip', practice, createdAt: now, updatedAt: now, active: 0,
    a: {
      src: URL.createObjectURL(blob), blob, duration: 12, source: 'captions',
      segments: [
        cue(0, 2, 'A day trip.'), cue(2, 6, 'Our train leaves at noon.'),
        cue(6, 10, 'Meet me by the clock.'), cue(10, 12, 'See you soon.'),
      ],
    },
    versions: [{
      id: crypto.randomUUID(), createdAt: now, b: null,
      notes: [
        note(1, 3.1, 'Keep the departure time clear.'),
        note(2, 7.1, 'Where exactly should we meet?'),
        note(3, 11, 'Keep this closing shot.'),
      ],
    }],
  }
}

export async function loadPractice() {
  const response = await fetch('/practice/original.mp4')
  // A missing file can come back as the app's own page.
  if (!response.ok || !response.headers.get('content-type')?.startsWith('video/')) {
    throw new Error('The sample video is missing.')
  }
  return practiceBook(new Blob([await response.blob()], { type: 'video/mp4' }))
}
