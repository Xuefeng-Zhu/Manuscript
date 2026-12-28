import { part, range, time, kinds, status, includesNote } from './review.mjs'

const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')

function readVideo(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

// Manual replay ranges are keyed by side and segment indices, as in the player.
function replay(timing, row, side) {
  const span = timing?.manual?.[side + ':' + row[side].join(',')]
  return span ? '<br><small>Replay · ' + escape(range(span)) + '</small>' : ''
}

export async function exportHTML(project, rows, notes, includeVideos = true, timing = null) {
  const title = escape(project.title)
  const sides = project.b.empty ? ['a'] : ['a', 'b']
  const compared = status(project, 'same') === 'same'
  const pieces = [`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; media-src data:">
<title>${title} · Manuscript review</title>
<style>
body{font:16px/1.55 -apple-system,BlinkMacSystemFont,Arial,sans-serif;max-width:890px;padding:5vw;margin:auto;color:#17181d;overflow-wrap:anywhere}
h1,h2,p{margin:8px 0} small{font:14px monospace;color:#51535a} h2{font-size:19px}
section{border-top:1px solid #cbcad0;padding:20px 0;break-inside:avoid}h1{font-size:32px;line-height:1.2}
div{display:grid;grid-template-columns:1fr 1fr;gap:22px} aside{margin:10px 0;padding:12px 16px;border-left:4px solid #9979d6;background:#f6f4fc}
video{display:block;max-height:420px;width:100%;background:#161618;margin-top:10px}header{margin-bottom:30px}
@media(max-width:600px){div{grid-template-columns:1fr;gap:4px}}
</style></head><body><header><strong>Manuscript / Review</strong><h1>${title}</h1>
<p>${rows.length} passages · ${notes.filter(n => !n.resolved).length} open notes · ${notes.filter(n => n.resolved).length} resolved</p>
<small>${project.practice ? 'ASL practice with reference captions from 2M-Flores-ASL (CC BY-SA 4.0). ' : compared ? 'Labels compare captions. Check the original signing. ' : ''}Source recordings are excluded.</small></header>`]
  for (const [i, row] of rows.entries()) {
    pieces.push('<section><h2>' + (i + 1) + ' · ' + escape(kinds[status(project, row.kind)]) + (row.manual ? ' · Manually paired' : '') + '</h2><div>')
    for (const side of sides) {
      const span = part(project, row, side)
      pieces.push('<p><small>' + (side === 'a' ? 'A' : 'B') + ' · ' + range(span) + '</small>' + replay(timing, row, side) + '<br>' + escape(span?.text ?? 'No passage') + '</p>')
    }
    pieces.push('</div>')
    for (const note of notes.filter(n => includesNote(row, n))) {
      pieces.push('<aside><b>' + (note.resolved ? 'Resolved' : 'Open') + ' · ' + note.side.toUpperCase() +
        (Number.isFinite(note.at) ? ' · ' + time(note.at) : '') + '</b> &nbsp; ')
      if (note.blob) {
        if (includeVideos) pieces.push('Signed note<video muted playsinline controls src="' + escape(await readVideo(note.blob)) + '"></video>')
        else pieces.push('Signed note omitted')
      } else pieces.push(escape(note.text))
      pieces.push('</aside>')
    }
    pieces.push('</section>')
  }
  return pieces.join('') + '</body></html>'
}
