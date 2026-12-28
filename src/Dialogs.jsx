import { useState } from 'react'
import { Check, Download, Link2, Undo2 } from 'lucide-react'
import { Modal } from './Modal.jsx'
import { part, names, range, relink } from './review.mjs'
import { exportHTML } from './export.mjs'

const sources = { local: 'Local video · no captions', captions: 'Imported captions', 'sign-speak': 'Sign-Speak · IRIS 5 Gaze' }

export function Info({ project, demo, later, local, onClose }) {
  const source = side => project[side].empty ? 'Not added yet' : project.practice ? '2M-Flores-ASL · reference captions · CC BY-SA 4.0' : sources[project[side].source] ?? 'Sample · IRIS 5 Gaze'
  const manual = project.a.source === 'local' || project.b.source === 'local'
  return <Modal title="About this project" onClose={onClose}>
    <div className="stack">
      <h3>{project.title}</h3>
      {['a', 'b'].map(s => <div className="row split" key={s}><b>{names[s]}</b><span className="muted">{source(s)}</span></div>)}
      {!local && !demo && <p>This test uses the same edited videos as the sample. Each full recording was translated once, not clip by clip.</p>}
      {__HAS_DEMO__ && demo === true && <p>The sample uses edited <a href="https://app.theneo.io/sign-speak/sign-speak-api/sample-sentences"
        target="_blank" rel="noreferrer">Sign-Speak test clips</a>. Each clip was translated separately. The timing was shifted to fit each edit.</p>}
      {__HAS_DEMO__ && later && <p>This is the next revision. It reorders the same clips used in the previous one, so the pizza passage now comes before the phone explanation. Notes on the original carry over. Notes on a revision stay with that revision.</p>}
      {__HAS_DEMO__ && demo && !later && <p>Check the new explanation in passage 2. Then watch both takes of passage 3. The English matches, even though the videos differ.</p>}
      {project.b.empty ? <p>Review the original on its own. Add a revision when you have one to compare.</p> :
        manual ? <p>A video here has no captions, so Manuscript cannot compare the wording. Passages are marked “Review”. Use Edit pairing to match them, then compare the signing yourself.</p> :
        <p>Manuscript aligns English wording. “Same” means the words match after normalization. Facial expression, timing and other changes in the signing still need human review.</p>}
      <p className="muted">{local ? 'Videos, notes, pairing and timing are saved in this browser. Clearing its site data deletes them. Download a backup from Projects to keep a copy, including the videos.' :
        'The sample is not saved. Changes are lost when you leave or reload.'}</p>
    </div>
  </Modal>
}

export function Shortcuts({ onClose }) {
  return <Modal title="Keyboard shortcuts" onClose={onClose}>
    <div className="stack keys">
      {[['Play or pause', 'Space'], ['Previous or next passage', '← / →'], ['Step through frames', ', / .'],
        ['Loop passage', 'L'], ['Write a note', 'N'], ['Edit pairing', 'E'], ['Keyboard shortcuts', '?'], ['Close dialog', 'Esc']]
        .map(([label, key]) => <div className="row split" key={key}><span>{label}</span><kbd>{key}</kbd></div>)}
    </div>
  </Modal>
}

export function Pairing({ project, rows, index, onClose, onSave, undo }) {
  const row = rows[index]
  const fixed = row.a.length ? 'a' : 'b'
  const side = fixed === 'a' ? 'b' : 'a'
  const [first, setFirst] = useState(row[side][0] ?? -1)
  const [last, setLast] = useState(row[side].at(-1) ?? -1)
  const chosen = first === -1 ? [] : Array.from({ length: last - first + 1 }, (_, i) => i + first)
  const span = part(project, row, fixed)
  const conflicts = rows.filter((r, i) => i !== index && r[fixed].length && r[side].some(n => chosen.includes(n)))
  function options(min) {
    return project[side].segments.map((s, i) => i < min ? null :
      <option key={i} value={i}>{i + 1} · {s.text || range(s)}</option>)
  }
  return <Modal title="Edit pairing" onClose={onClose}>
    <div className="stack pairing">
      <div><span className="muted">{names[fixed]} · {range(span)}</span><h3>{span.text || 'No captions'}</h3></div>
      <p>Choose the matching passage in the {names[side].toLowerCase()}. Include consecutive sentences when one idea spans several captions.</p>
      <label>Starts with
        <select className="field" value={first} onChange={e => { setFirst(+e.target.value); setLast(+e.target.value) }}>
          <option value="-1">No matching passage</option>{options(0)}
        </select>
      </label>
      {first >= 0 && <label>Ends with
        <select className="field" value={last} onChange={e => setLast(+e.target.value)}>{options(first)}</select>
      </label>}
      {conflicts.length > 0 && <p className="warn">This breaks {conflicts.length} existing {conflicts.length === 1 ? 'pair' : 'pairs'}. Notes stay with their source.</p>}
      <div className="row end">
        {undo && <button className="btn ghost" onClick={undo}><Undo2 size={16}/>Undo pairing</button>}
        <button className="btn primary" disabled={String(row[side]) === String(chosen)}
          onClick={() => onSave(relink(project, rows, index, side, chosen))}><Link2 size={17}/>Apply pairing</button>
      </div>
    </div>
  </Modal>
}

export function DownloadReview({ project, rows, notes, timing, onClose }) {
  const count = notes.filter(n => n.blob).length
  const captioned = ['a', 'b'].filter(s => !project[s].empty && project[s].segments?.some(p => p.text))
  const [videos, setVideos] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function download() {
    setBusy(true)
    try {
      const html = await exportHTML(project, rows, notes, videos, timing)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
      link.download = (project.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 80) || 'Manuscript') + ' - review.html'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 60000)
      onClose()
    } catch {
      setError('Could not export this review. Try excluding signed videos.')
      setBusy(false)
    }
  }
  return <Modal title="Export review" onClose={onClose}>
    <div className="stack">
      <h3>{project.title}</h3>
      <div className="row"><Check size={18} color="var(--lime)" />{rows.length} passages · {notes.length} {notes.length === 1 ? 'note' : 'notes'}</div>
      <p>Save a standalone HTML file with the current {project.b.empty ? 'original' : 'paired'} passages, timings{captioned.length === 2 ? ', both translations' : captioned.length ? `, ${names[captioned[0]].toLowerCase()} captions` : ''} and note status. It opens offline and excludes the source {project.b.empty ? 'recording' : 'recordings'}.</p>
      {!!count && <label className="row"><input type="checkbox" checked={videos} onChange={e => setVideos(e.target.checked)} />
        Include signed feedback ({count}), including any audio in imported videos</label>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row end"><button className="btn primary" disabled={busy} onClick={download}><Download size={17}/>{busy ? 'Preparing…' : 'Download HTML'}</button></div>
    </div>
  </Modal>
}
