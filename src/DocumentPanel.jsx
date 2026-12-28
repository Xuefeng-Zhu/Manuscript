import { useEffect, useRef, useState } from 'react'
import { TriangleAlert, Camera, Check, CheckCheck, Clock, Link2, MapPin, Pencil, Play, Trash2 } from 'lucide-react'
import { time as clock, range } from './review.mjs'
import { anchorFor, originFor, pointFor } from './splice.mjs'
import CheckEdit from './CheckEdit.jsx'
import SignNote from './SignNote.jsx'
import './documentPanel.css'

const FOLLOWS = ['matched', 'suggested', 'uncertain', 'confirmed']

// Phrases a note can follow in the current take. Older notes have none.
function followFor(draft, note) {
  const current = note.side === 'b' && FOLLOWS.includes(note.follow) && draft.segments[note.anchor]
  if (!current) return null
  return {
    text: current.text?.trim(),
    uncertain: note.follow === 'uncertain',
    pending: !!note.needsReview || note.follow === 'suggested' || note.follow === 'uncertain',
    phrases: draft.segments.map((s, index) => ({ ...s, index }))
      .filter(s => s.index === note.anchor || (current.takeId && s.takeId === current.takeId)),
  }
}

function Follow({ follow, confirmed }) {
  const { text, pending, uncertain } = follow
  const [kind, Icon, label, detail] = uncertain ? ['uncertain', TriangleAlert, 'Needs confirmation', 'No clear match']
    : pending ? ['suggested', Clock, 'Suggested', 'Awaiting your approval']
      : confirmed ? ['confirmed', Check, 'Phrase confirmed'] : ['matched', Link2, 'Auto-matched', 'By caption']
  return <div className="dp-follow">
    <div className="dp-line"><strong className={'dp-badge ' + kind}><Icon size={13} aria-hidden="true"/>{label}</strong>
      {detail && <span className="dp-hint">{detail}</span>}</div>
    {!uncertain && text && <q>{text}</q>}
  </div>
}

function Note({ note, point, was, follow, onCheck, onJump, onChange, onMove, onRemove }) {
  const [draft, setDraft] = useState(null)
  const [removing, setRemoving] = useState(false)
  const unmapped = point == null
  const pending = !!follow?.pending
  // The follow tag can outlive its phrase, so check the note as well.
  const unplaced = !!note.needsReview || note.follow === 'suggested' || note.follow === 'uncertain'
  const blocked = unplaced && !note.resolved
  const hint = unmapped ? 'Move this note first' : follow ? 'Review the match first' : 'Keep or move the position first'
  const root = useRef(null)
  const view = [draft != null, removing, unplaced, unmapped, !!follow].join()
  const shown = useRef(view)
  // An action can remove its own button, so keep focus inside the note.
  useEffect(() => {
    if (shown.current === view) return
    shown.current = view
    if (document.activeElement === document.body) root.current.querySelector('button:not(:disabled)')?.focus()
  }, [view])
  function check(e) {
    // Safari does not focus a clicked button, and the dialog returns focus here.
    e.currentTarget.focus()
    onCheck()
  }
  function save(e) {
    e.preventDefault()
    if (!draft.trim()) return
    onChange({ text: draft.trim() })
    setDraft(null)
  }
  return <li ref={root} className={'dp-note' + (note.resolved ? ' resolved' : '') + (note.needsReview || pending ? ' check' : '')}>
    <div className="dp-line">
      {unmapped ? <span className="dp-flag">Original only</span>
        : <button className="dp-jump" aria-label={'Jump to ' + clock(point)} onClick={() => onJump(point)}><Play size={12}/>Jump to {clock(point)}</button>}
      {!unmapped && was != null && clock(was) !== clock(point) && <span className="dp-was">was {clock(was)}</span>}
      {note.needsReview && !unmapped && !follow && onCheck && <button className="dp-flag edit" title="Compare before and after" onClick={check}>Check edit</button>}
      {note.resolved && <span className="dp-done"><CheckCheck size={14} aria-hidden="true"/>Resolved</span>}
    </div>
    {draft != null ? <form onSubmit={save} onKeyDown={e => {
      if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.stopPropagation(); setDraft(null) }
    }}>
      <textarea aria-label="Edit note" autoFocus rows={3} maxLength={2000} value={draft} onChange={e => setDraft(e.target.value)}/>
      <div className="dp-tools">
        <button className="btn small primary" disabled={!draft.trim()}>Save</button>
        <button type="button" className="btn small" onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form> : note.url ? <video src={note.url} aria-label="Signed feedback" controls muted playsInline preload="metadata"/>
      : <p className="dp-text">{note.text}</p>}
    {unmapped && <p className="dp-hint">This moment is not in the current video.</p>}
    {follow && !unmapped && <Follow follow={follow} confirmed={note.follow === 'confirmed'}/>}
    {unplaced && !unmapped && !follow && <p className="dp-hint">Estimated position · adjust if needed</p>}
    {(unplaced || unmapped || follow) && <div className="dp-tools">
      {follow && !unmapped && <button className={'btn small' + (pending ? ' primary' : '')} onClick={check}>{pending ? 'Review match' : 'Change phrase'}</button>}
      {unplaced && !unmapped && !follow && <button className="btn small" onClick={() => onChange({ needsReview: false, follow: undefined })}><Check size={14}/>Keep position</button>}
      <button className="btn small" title="Pin this note to the current playhead" onClick={onMove}><MapPin size={14}/>Move here</button>
    </div>}
    {removing ? <div className="dp-confirm" role="group" aria-label="Confirm removal">
      <span>Remove this note from this version only?</span>
      <div className="dp-tools">
        <button className="btn small" autoFocus onClick={() => setRemoving(false)}>Keep note</button>
        <button className="btn small" onClick={onRemove}>Remove note</button>
      </div>
    </div> : draft == null && <div className="dp-tools">
      {blocked && <span className="dp-hint" id={'resolve-' + note.id}>{hint}</span>}
      <button className="dp-link" disabled={blocked} title={blocked ? hint : undefined} aria-describedby={blocked ? 'resolve-' + note.id : undefined}
        onClick={() => onChange({ resolved: !note.resolved })}>{note.resolved ? 'Reopen' : 'Resolve'}</button>
      {!note.url && <button className="icon" aria-label="Edit note" title="Edit note" onClick={() => setDraft(note.text ?? '')}><Pencil size={17}/></button>}
      <button className="icon" aria-label="Remove note" title="Remove note" onClick={() => setRemoving(true)}><Trash2 size={17}/></button>
    </div>}
  </li>
}

function Passages({ segments, time, start, end, onPick }) {
  const list = useRef(null)
  const live = segments.findIndex(s => time >= s.start && time < s.end)
  // Scroll only this list, never the page around it.
  useEffect(() => {
    const box = list.current, item = box.children[live]
    if (!item || box.scrollHeight <= box.clientHeight) return
    const top = item.offsetTop - box.scrollTop
    if (top < 0 || top + item.offsetHeight > box.clientHeight) box.scrollTop = item.offsetTop
  }, [live])
  return <ol className="dp-list" ref={list}>
    {segments.map((s, i) => <li key={i}>
      <button className={'dp-passage' + (s.start === start && s.end === end ? ' selected' : '')}
        aria-current={i === live ? 'true' : undefined} onClick={() => onPick(s)}>
        <span className="dp-num">{i + 1}</span>
        <span className="dp-label"><strong>{s.text?.trim() || 'No captions'}</strong><small>{range(s)}</small></span>
      </button>
    </li>)}
  </ol>
}

export default function DocumentPanel({ book, time, start, end, onRange, onSeek, onPause, onNotes }) {
  const [tab, setTab] = useState('notes')
  const [text, setText] = useState('')
  const [pin, setPin] = useState(null)
  const [signing, setSigning] = useState(null)
  const [checking, setChecking] = useState(null)
  const version = book.versions[book.active]
  const draft = version.b || book.a
  const side = version.b ? 'b' : 'a'
  const notes = version.notes
  const items = notes.map(note => ({ note, point: pointFor(book, note) ?? null, origin: originFor(book, note), follow: followFor(draft, note) }))
    .sort((x, y) => (x.point ?? Infinity) === (y.point ?? Infinity) ? 0 : (x.point ?? Infinity) - (y.point ?? Infinity))

  const checked = items.find(({ note, point, origin, follow }) => note.id === checking && point != null && (origin || follow))

  function here() {
    const at = Math.min(draft.duration, Math.max(0, time || 0))
    return { side, at, anchor: anchorFor(draft, at) }
  }
  // A pin taken in one version means nothing in another.
  const pinned = pin?.version === version.id ? pin.place : null
  const add = (details, place) => onNotes([...notes, { id: crypto.randomUUID(), ...details, ...place, resolved: false }])
  const change = (id, details) => onNotes(notes.map(n => n.id === id ? { ...n, ...details } : n))
  function type(value) {
    if (!value) setPin(null)
    else if (!text || !pinned) {
      onPause()
      setPin({ version: version.id, place: here() })
    }
    setText(value)
  }
  function submit(e) {
    e.preventDefault()
    if (!text.trim()) return
    add({ text: text.trim() }, pinned ?? here())
    type('')
  }
  function move(id) {
    onPause()
    const place = here()
    onNotes(notes.map(n => {
      if (n.id !== id) return n
      const { unmapped, follow, ...rest } = n
      return { ...rest, ...place, needsReview: false }
    }))
  }
  function jump(point) {
    onPause()
    onSeek(point)
  }

  return <aside className="dp" aria-label="Notes and passages">
    <div className="dp-tabs">
      <button aria-pressed={tab === 'notes'} onClick={() => setTab('notes')}>Notes <span>{notes.length}</span></button>
      <button aria-pressed={tab === 'passages'} onClick={() => setTab('passages')}>Passages</button>
    </div>
    {tab === 'passages' ? <Passages key={version.id} segments={draft.segments} {...{ time, start, end }}
      onPick={s => { onRange(s.start, s.end); onSeek(s.start) }}/> : <>
      {items.length ? <ul className="dp-list" key={version.id}>
        {items.map(({ note, point, origin, follow }) => <Note key={note.id} note={note} point={point} was={origin?.at} follow={follow} onJump={jump}
          onCheck={!origin && !follow ? undefined : () => { onPause(); setChecking(note.id) }}
          onChange={details => change(note.id, details)} onMove={() => move(note.id)}
          onRemove={() => onNotes(notes.filter(n => n.id !== note.id))}/>)}
      </ul> : <p className="dp-list dp-empty">No notes yet. Pause on a moment to write or sign one.</p>}
      <form className="dp-compose" onSubmit={submit}>
        <textarea aria-label="Write a note" placeholder="Write a note" rows={2} maxLength={2000} value={text}
          onChange={e => type(e.target.value)} onKeyDown={e => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) submit(e)
          }}/>
        <div className="dp-tools">
          <span className="dp-pin"><MapPin size={13}/>{clock((pinned ?? here()).at)}</span>
          <button type="button" className="btn small" onClick={() => { onPause(); setSigning(here()) }}><Camera size={15}/>Sign a note</button>
          <button className="btn small primary" disabled={!text.trim()}>Add note</button>
        </div>
      </form>
    </>}
    {checked && <CheckEdit note={checked.note} before={checked.origin}
      after={{ draft, at: checked.point }} onClose={() => setChecking(null)}
      phrases={checked.follow?.phrases} initial={checked.follow?.uncertain ? null : checked.note.anchor}
      onConfirm={phrase => {
        change(checked.note.id, { follow: 'confirmed', needsReview: false, at: phrase.start, anchor: phrase.index })
        setChecking(null)
      }}
      onKeep={() => { change(checked.note.id, { needsReview: false, follow: undefined }); setChecking(null) }}/>}
    {signing && <SignNote onClose={() => setSigning(null)} onSave={blob => {
      add({ blob, url: URL.createObjectURL(blob) }, signing)
      setSigning(null)
    }}/>}
  </aside>
}
