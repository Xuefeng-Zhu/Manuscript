import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRight, ArrowUpDown, Camera, CheckCheck, CircleCheck, Clapperboard, Command, Download,
  Eye, Info as InfoIcon, Link2, MessageSquare, Pencil, Play, Plus, RefreshCw, SendHorizontal, SlidersHorizontal, Trash2
} from 'lucide-react'
import '@fontsource-variable/plus-jakarta-sans'
import './style.css'
import './editor.css'
import { align } from './align.mjs'
import { hosted } from './hosted.mjs'
import { carryNotes, follow, includesNote, kinds, names, part, range, time } from './review.mjs'
import { DownloadReview, Info, Pairing, Shortcuts } from './Dialogs.jsx'
import SignNote from './SignNote.jsx'
import Studio from './Studio.jsx'
import Player from './Player.jsx'
import privateSample from './demo.json'
import later from './later.json'
import whole from './whole.json'

const sample = __HAS_DEMO__ ? privateSample : null
const laterSample = __HAS_DEMO__ ? { ...sample, b: later } : null
const isSample = project => project === sample || project === laterSample

const icons = {
  same: CircleCheck, changed: RefreshCw, added: Plus, removed: Trash2, moved: ArrowUpDown,
  original: Clapperboard, review: Eye,
}

const uncaptioned = project => project.a.source === 'local' || project.b.source === 'local'

// Without text on both sides, wording cannot support Same, Added or Removed.
// Nor does unchanged text show that a retaken passage is signed the same.
function classify(project, rows) {
  const kind = project.b.empty ? 'original' : uncaptioned(project) ? 'review' : null
  if (kind) return rows.map(r => r.kind === kind ? r : { ...r, kind })
  const retaken = r => r.b.some(i => project.retakes?.some(span =>
    span.start < project.b.segments[i].end - 0.001 && span.end > project.b.segments[i].start + 0.001))
  return rows.map(r => r.kind === 'same' && retaken(r) ? { ...r, kind: 'review' } : r)
}

function firstRows(project) {
  const { a, b } = project
  if (b.empty) return a.segments.map((_, i) => ({ a: [i], b: [], kind: 'original' }))
  // A local draft has several segments only after edits, all from the one original passage.
  if (uncaptioned(project) && a.segments.length === 1 && (b.segments.length === 1 || a.source === b.source)) {
    return [{ a: [0], b: b.segments.map((_, i) => i), kind: 'review' }]
  }
  return classify(project, align(a.segments, b.segments))
}

const sampleNotes = __HAS_DEMO__ ? [{ id: 'sample', text: 'Why does the phone need charging?', side: 'a', anchor: 1, resolved: false }] : []

function Header({ project, open, studio, onHome }) {
  return <header className="editor-header">
    <button className="btn home" aria-label="Back to projects" onClick={onHome}><ArrowLeft size={17}/>Projects</button>
    {studio && <button className="btn" onClick={studio.onEditor}><Pencil size={16}/>Back to editor</button>}
    <button className="project" title="About this project" onClick={() => open('info')}>
      <span>{project.title}</span>
      {!studio && <small>Sample</small>}
    </button>
    {studio && <>
      <select className="field versions" aria-label="Version" value={studio.active} onChange={e => studio.onVersion(+e.target.value)}>
        {studio.versions.map((v, i) => <option key={v.id} value={i}>{v.b ? 'Version ' + (i + 1) : 'Original only'}</option>)}
      </select>
      <span className={'save-status' + (studio.saveStatus === 'Not saved' ? ' warn' : '')} role="status">{studio.saveStatus}</span>
    </>}
    <div className="actions">
      <button className="btn command" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={() => open('shortcuts')}><Command size={18}/></button>
      {studio && !project.practice && <button className="btn create" aria-label="Add revision" onClick={studio.onAppend}><Plus size={18}/><span>Add revision</span></button>}
      <button className="btn primary" aria-label="Export review" onClick={() => open('export')}><Download size={17}/><span>Export review</span></button>
    </div>
  </header>
}

function Rail({ project, rows, notes, index, filter, changeFilter, visible, select, open }) {
  const current = useRef(null)
  const list = useRef(null)
  useEffect(() => {
    if (current.current && list.current.scrollHeight > list.current.clientHeight) {
      const link = current.current, scroller = list.current
      const top = link.offsetTop - scroller.scrollTop
      if (top < 0 || top + link.offsetHeight > scroller.clientHeight) scroller.scrollTop = link.offsetTop
    }
  }, [index, filter])
  const single = project.b.empty, manual = uncaptioned(project)
  const changes = rows.filter(r => r.kind !== 'same').length
  const captions = project.a.source === 'captions' || project.b.source === 'captions'
  const origin = project.practice ? (hosted ? 'Reference captions · pre-rendered sample' : 'Reference captions · offline') : manual ? (single ? 'No captions added.' : 'Not compared automatically. Pair passages yourself.') :
    captions ? 'Based on captions.' : 'IRIS 5 translations.'
  return <aside className="rail" aria-label="Passages">
    <div className="row split rail-head"><h2>Passages</h2>
      {!single && <button className="btn small" aria-label="Edit pairing" title="Edit pairing (E)" onClick={() => open('pair')}><SlidersHorizontal size={18}/></button>}</div>
    {!single && !manual && <div className="tabs">
      <button aria-pressed={!filter} onClick={() => changeFilter(false)}>All <span>{rows.length}</span></button>
      <button aria-pressed={filter} disabled={!changes} onClick={() => changeFilter(true)}>Changes <span>{changes}</span></button>
    </div>}
    <div className="passages" ref={list}>
      {visible.map(i => {
        const r = rows[i]
        const Icon = icons[r.kind]
        const label = part(project, r, 'a')?.text || part(project, r, 'b')?.text || 'No captions'
        const feedback = notes.filter(n => includesNote(r, n))
        const NoteIcon = feedback.every(n => n.resolved) ? CheckCheck : MessageSquare
        return <button key={i} ref={i === index ? current : null} aria-current={index === i ? 'true' : undefined}
          className={'passage ' + r.kind} onClick={() => select(i)} title={label}>
          <span className="num">{i + 1}</span><Icon className="status-icon" size={21}/>
          <span className="excerpt"><span className="row">
            <span className="tag" title={r.kind === 'same' ? 'Matching caption text' : undefined}>{kinds[r.kind]}</span>
            {r.manual && <Link2 size={15} aria-label="Manually paired"/>}
            {!!feedback.length && <span className="counter"><NoteIcon size={16}/>{feedback.length}</span>}
          </span><strong>{label}</strong></span>
        </button>
      })}
    </div>
    <button className="disclaimer" onClick={() => open('info')}><InfoIcon size={17}/>{origin}{!project.practice && ' Check the signing.'}</button>
  </aside>
}

// A note with an unconfirmed position stays open until it is kept, moved or matched in the editor.
const awaitsReview = n => !n.resolved && (!!n.needsReview || ['suggested', 'uncertain'].includes(n.follow))

function Notes({ notes, project, row, open, toggle, onAdd, onEdit, onRemove, mark, jump, input, revise, switched }) {
  const [text, setText] = useState('')
  const [at, setAt] = useState(null)
  const [panel, setPanel] = useState(null)
  const trigger = useRef(null)
  const heading = useRef(null)
  const a = part(project, row, 'a'), b = part(project, row, 'b')
  function type(value) {
    if (!value) setAt(null)
    else if (!text) setAt(mark())
    setText(value)
  }
  function show(e, id, draft) {
    trigger.current = e.currentTarget
    setPanel({ id, draft })
  }
  function dismiss() {
    setPanel(null)
    trigger.current?.focus()
  }
  return <section className="notes">
    <div className="row split">
      <h2 ref={heading} tabIndex={-1}>Review notes</h2>
      <div className="row end">
        {isSample(project) && <button className="btn small" onClick={revise}><RefreshCw size={15}/>
          {project === sample ? 'Try next revision' : 'Previous revision'}</button>}
        <button className="btn small" onClick={() => open('sign')}><Camera size={17}/>Sign a note</button>
      </div>
    </div>
    {switched && <p className="switched" role="status">
      {switched.from || switched.to
        ? `Revision timing · ${switched.from ? range(switched.from) : 'absent'} → ${switched.to ? range(switched.to) : 'absent'}`
        : 'This passage is absent from both revisions.'}
      {switched.reopened && <><br/>Original notes reopened.</>}
    </p>}
    <div aria-live="polite">
      {notes.map(n => <div key={n.id} className={'note' + (n.resolved ? ' closed' : '')}>
        <div className="origin"><MessageSquare size={18}/><span className="tag">{names[n.side]}</span></div>
        {panel?.id === n.id && panel.draft != null ? <form className="note-edit" onSubmit={e => {
          e.preventDefault()
          if (panel.draft.trim()) { onEdit(n.id, panel.draft.trim()); dismiss() }
        }} onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) dismiss() }}>
          <input className="field" aria-label="Edit note" autoFocus value={panel.draft} maxLength="2000"
            onChange={e => setPanel({ ...panel, draft: e.target.value })}/>
          <button className="btn small primary" disabled={!panel.draft.trim()}>Save</button>
          <button type="button" className="btn small" onClick={dismiss}>Cancel</button>
        </form> : <div className="note-text">{n.url ? <video src={n.url} aria-label="Signed feedback" controls muted playsInline/> : n.text}</div>}
        <div className="mapping">{Number.isFinite(n.at) && project[n.side].source === 'local'
          ? <button className="btn small jump" onClick={() => jump(n.side, n.at)}><Play size={13}/>Jump to {time(n.at)}</button>
          : <>{a && range(a)}{a && b && <ArrowRight size={14}/>}{b && range(b)}</>}</div>
        <div className="note-actions">
          {awaitsReview(n) && <span id={'review-' + n.id}>Go Back to editor and confirm this note’s position before resolving.</span>}
          <button className="btn small" disabled={awaitsReview(n)} aria-describedby={awaitsReview(n) ? 'review-' + n.id : undefined}
            onClick={() => toggle(n.id)}>{n.resolved ? <><CheckCheck size={15}/>Reopen</> : 'Resolve'}</button>
          {n.id !== 'sample' && <>
            {!n.url && <button className="icon" aria-label="Edit note" title="Edit note" onClick={e => show(e, n.id, n.text)}><Pencil size={17}/></button>}
            <button className="icon" aria-label="Remove note" title="Remove note" onClick={e => show(e, n.id)}><Trash2 size={17}/></button>
          </>}
        </div>
        {panel?.id === n.id && panel.draft == null && <div className="note-confirm" role="group" aria-label="Confirm removal"
          onKeyDown={e => { if (e.key === 'Escape') dismiss() }}>
          <span>Remove this note from the current version only?</span>
          <button className="btn small" autoFocus onClick={dismiss}>Keep note</button>
          <button className="btn small" onClick={() => { onRemove(n.id); setPanel(null); heading.current.focus() }}>Remove note</button>
        </div>}
      </div>)}
    </div>
    <form className="compose" onSubmit={e => {
      e.preventDefault()
      if (text.trim()) { onAdd({ text: text.trim(), ...(at != null && { at }) }); type('') }
    }}>
      <input aria-label="Write a note" ref={input} placeholder="Add a note on this passage…" value={text}
        onChange={e => type(e.target.value)} maxLength="2000"/>
      {at != null && <span className="note-at">at {time(at)}</span>}
      <button className="icon" aria-label="Add note" disabled={!text.trim()}><SendHorizontal size={19}/></button>
    </form>
  </section>
}

function Review({ project, initialNotes, initialRows, initialIndex, initialTiming, switched, saved, replace, studio, onHome }) {
  const [rows, setRows] = useState(() => initialRows ?? firstRows(project))
  const [notes, setNotes] = useState(initialNotes)
  const [timing, setTiming] = useState(initialTiming)
  const [index, setIndex] = useState(() => initialIndex ?? Math.max(0, rows.findIndex(r => notes.some(n => includesNote(r,n)))))
  const [status, setStatus] = useState(switched)
  const workspace = useRef(null)
  const [filter, setFilter] = useState(false)
  const [modal, setModal] = useState(null)
  const [undo, setUndo] = useState(null)
  const input = useRef(null)
  const player = useRef(null)
  const row = rows[index]
  const visible = rows.map((_, i) => i).filter(i => !filter || rows[i].kind !== 'same')
  const position = visible.indexOf(index)
  const previous = position > 0 ? () => select(visible[position - 1]) : undefined
  const next = position < visible.length - 1 ? () => select(visible[position + 1]) : undefined
  const signedAt = useRef(null)
  // Captioned notes are anchored by segment, so only local videos need a time.
  function mark() {
    const side = row.a.length ? 'a' : 'b'
    if (project[side].source !== 'local') return null
    player.current.pause()
    const seconds = player.current.position(side)
    return Number.isFinite(seconds) ? seconds : null
  }
  const open = which => {
    player.current.pause()
    if (which === 'sign') signedAt.current = mark()
    setModal(which)
  }
  const close = () => setModal(null)
  function select(i, scrubbing = false) {
    if (!visible.includes(i)) setFilter(false)
    if (i === index && !scrubbing) player.current.reset()
    setIndex(i)
  }
  function changeFilter(value) {
    setFilter(value)
    if (value && row.kind === 'same') setIndex(rows.findIndex(r => r.kind !== 'same'))
  }
  function add(details) {
    const side = row.a.length ? 'a' : 'b'
    setNotes([...notes, { ...details, id: crypto.randomUUID(), side, anchor: row[side][0], resolved: false }])
    close()
  }
  function revise() {
    const other = project === sample ? laterSample : sample
    const nextRows = saved?.rows ?? align(other.a.segments, other.b.segments)
    const target = follow(project, rows, index, other, nextRows)
    const reopened = notes.some(n => n.side === 'a' && includesNote(nextRows[target.index], n))
    replace({
      project: other, rows: nextRows, index: target.index,
      notes: [...carryNotes(notes), ...(saved?.notes ?? [])],
      saved: { rows, notes: notes.filter(n => n.side === 'b') },
      switched: { from: part(project, target.from, 'b'), to: part(other, nextRows[target.index], 'b'), reopened },
    })
  }
  function update(result, reversing = false) {
    setUndo(reversing ? null : { rows, index, notes })
    if (!reversing) {
      setNotes(notes.map(n => {
        const was = rows.find(r => includesNote(r,n)), now = result.rows.find(r => includesNote(r,n))
        return was !== now ? { ...n, resolved: false } : n
      }))
    } else {
      // Undo pairing without reverting note text edited since.
      setNotes(notes.map(n => ({ ...n, resolved: (result.notes.find(old => old.id === n.id) ?? n).resolved })))
    }
    setFilter(false)
    setRows(classify(project, result.rows))
    setIndex(result.index)
    close()
  }
  function leave() {
    player.current.pause()
    if (studio) return studio.onHome()
    for (const n of [...notes, ...(saved?.notes ?? [])]) if (n.url) URL.revokeObjectURL(n.url)
    onHome()
  }
  useEffect(() => {
    studio?.onChange({ rows, index, notes, timing })
  }, [rows, index, notes, timing])
  useEffect(() => {
    if (index !== initialIndex || rows !== initialRows) setStatus(null)
  }, [index, rows])
  useEffect(() => {
    function keyboard(e) {
      if (modal || document.querySelector('dialog[open]') || e.altKey || e.metaKey || e.ctrlKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return
      if (e.key === ' ' && e.target.closest('button:not(.passage[aria-current])')) return
      const actions = {
        ' ': player.current.toggle, l: player.current.toggleLoop, arrowleft: previous, arrowright: next,
        n: () => input.current.focus(), e: project.b.empty ? undefined : () => open('pair'), '?': () => open('shortcuts'),
        ',': () => player.current.nudge(-1/30), '.': () => player.current.nudge(1/30),
      }
      const fn = actions[e.key.toLowerCase()]
      if (fn) { e.preventDefault(); fn() }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  })
  return <>
    <Header project={project} open={open} onHome={leave}
      studio={studio && { ...studio, onAppend: () => { player.current.pause(); studio.onAppend() } }}/>
    <main className="editor">
      <div className="workspace" ref={workspace}>
        <Player controller={player} {...{project, rows, index, previous, next, select, modal}} openModal={open}
          initialTiming={timing} onTimingChange={setTiming}/>
        <Notes key={index} project={project} row={row} notes={notes.filter(n => includesNote(row,n))} open={open}
          input={input} onAdd={add} mark={mark} jump={(side, at) => player.current.jump(side, at)}
          onEdit={(id, text) => setNotes(notes.map(n => n.id === id ? { ...n, text } : n))}
          onRemove={id => setNotes(notes.filter(n => n.id !== id))} revise={revise} switched={index === initialIndex && rows === initialRows && status} toggle={id => setNotes(notes.map(n => n.id === id ? { ...n, resolved: !n.resolved } : n))}/>
      </div>
      <Rail {...{ project, rows, notes, index, filter, changeFilter, visible, open }} select={i => {
        select(i)
        if (matchMedia('(max-width:900px)').matches) workspace.current.scrollIntoView({ block: 'start' })
      }}/>
    </main>
    {modal === 'sign' && <SignNote onClose={close} onSave={blob => add({
      blob, url: URL.createObjectURL(blob), ...(signedAt.current != null && { at: signedAt.current }),
    })}/>}
    {modal === 'pair' && <Pairing {...{project, rows, index}} onSave={update} onClose={close} undo={undo ? () => update(undo, true) : null}/>}
    {modal === 'info' && <Info project={project} demo={isSample(project)} later={project === laterSample} local={!!studio} onClose={close}/>}
    {modal === 'shortcuts' && <Shortcuts onClose={close}/>}
    {modal === 'export' && <DownloadReview {...{project, rows, notes, timing}} onClose={close}/>}
  </>
}

const reviewWhole = __HAS_DEMO__ && import.meta.env.DEV && new URLSearchParams(location.search).get('review') === 'whole'

const example = project => ({ project, notes: sampleNotes, key: 0 })

function App() {
  const [session, setSession] = useState(() => reviewWhole ? example(whole) : null)
  if (!session) return <Studio Review={Review} onSample={__HAS_DEMO__ ? () => setSession(example(sample)) : undefined}
    onWhole={__HAS_DEMO__ && import.meta.env.DEV ? () => setSession(example(whole)) : undefined}/>
  return <Review key={session.key} project={session.project} initialNotes={session.notes}
    initialRows={session.rows} initialIndex={session.index} switched={session.switched} saved={session.saved}
    onHome={() => setSession(null)} replace={next => setSession({ ...next, key: session.key + 1 })}/>
}

createRoot(document.getElementById('root')).render(<App />)
