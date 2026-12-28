const practice = 'haldarsvik-asl-v1'
const cue = (start, end, text) => ({ start, end, text })

export const practiceRange = { start: 3, end: 44 }
export const isPractice = book => book?.practice === practice

// Adapted 2M-Flores-ASL reference captions for /practice/retake.mp4, relative to the take.
export function practiceTake() {
  return { segments: [cue(0, 12, 'Take half an hour to explore the village on foot.'), cue(12, 34, 'Marble doves sit on some tombs in the churchyard.')] }
}

export function practiceBook(blob) {
  const now = Date.now()
  const note = (anchor, at, text) => ({ id: crypto.randomUUID(), side: 'a', anchor, at, text, resolved: false })
  return {
    id: crypto.randomUUID(), title: 'Practice · Haldarsvík', practice, createdAt: now, updatedAt: now, active: 0,
    a: {
      src: URL.createObjectURL(blob), blob, duration: 49, source: 'captions',
      segments: [
        cue(0, 3, 'A walk through Haldarsvík'), cue(3, 25, 'Marble doves sit on some tombs in the churchyard.'),
        cue(25, 44, 'Take half an hour to explore the village on foot.'), cue(44, 49, 'ASL footage and credits'),
      ],
    },
    versions: [{
      id: crypto.randomUUID(), createdAt: now, b: null,
      notes: [
        note(1, 6, 'Keep the detail about the doves.'),
        note(2, 25, 'Is the half hour clear?'),
        note(3, 45, 'Keep the source credit visible.'),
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
