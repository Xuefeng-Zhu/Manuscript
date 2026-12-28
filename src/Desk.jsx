import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, ChevronLeft, ChevronRight, Columns2, Download, Pause, Play, Plus, Redo2, Repeat2, Undo2, Video
} from 'lucide-react'
import { pointFor } from './splice.mjs'
import { isPractice, practiceRange } from './practice.mjs'
import { hosted } from './hosted.mjs'
import Filmstrip from './Filmstrip.jsx'
import DocumentPanel from './DocumentPanel.jsx'
import Retake from './Retake.jsx'
import './desk.css'

const FRAME = 1 / 30
const SHORTEST = 0.1
const INSIDE = 0.005
function clock(seconds) {
  const hundredths = Math.round(seconds * 100)
  return Math.floor(hundredths / 6000) + ':' + (hundredths % 6000 / 100).toFixed(2).padStart(5, '0')
}
const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2]
const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
const modalOpen = () => !!document.querySelector('dialog[open]')

function firstRange(version, draft, side) {
  const { edit } = version
  if (edit && version.b) return { start: edit.start, end: Math.min(draft.duration, edit.start + edit.takeDuration) }
  const ids = version.rows?.[version.index ?? 0]?.[side] ?? []
  const spans = ids.map(i => draft.segments[i]).filter(Boolean)
  const first = spans[0] ?? draft.segments[0]
  return first ? { start: first.start, end: (spans.at(-1) ?? first).end } : { start: 0, end: draft.duration }
}

function fileName(title, draft) {
  const type = draft.blob?.type ?? ''
  const extension = /webm/.test(type) ? 'webm' : /quicktime/.test(type) ? 'mov' : /matroska/.test(type) ? 'mkv' : 'mp4'
  return (title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'video') + '.' + extension
}

// Keep partly typed numbers local until they are committed.
function TimeField({ label, value, min, max, onCommit }) {
  const [text, setText] = useState(null)
  function commit() {
    if (text === null) return
    const next = parseFloat(text)
    if (Number.isFinite(next)) onCommit(clamp(next, min, max))
    setText(null)
  }
  function step(amount) {
    const typed = parseFloat(text)
    const next = (Number.isFinite(typed) ? typed : value) + amount
    onCommit(clamp(Math.round(next * 100) / 100, min, max))
    setText(null)
  }
  return <label className="desk-field"><span aria-hidden="true">{label}</span>
    <input type="number" inputMode="decimal" step="0.01" min={min.toFixed(2)} max={max.toFixed(2)}
      aria-label={label + ' in seconds'} value={text ?? value.toFixed(2)}
      onChange={e => setText(e.target.value)} onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setText(null)
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          step((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 0.1 : 0.01))
        }
      }}/>
    <span aria-hidden="true">s</span>
  </label>
}

function DeskHeader({ book, draft, saveStatus, onHome, onCompare, onAppend, onVersion, onUndo, undone }) {
  const version = book.versions[book.active]
  const parent = version.edit ? book.versions.findIndex(v => v.id === version.edit.parentId) : -1
  const isChild = v => v.edit?.parentId === version.id
  const preferred = book.versions.findIndex(v => isChild(v) && v.id === undone.get(version.id))
  const child = preferred < 0 ? book.versions.findLastIndex(isChild) : preferred
  return <div className="desk-header" role="banner">
    <button className="btn" aria-label="Back to projects" onClick={onHome}><ArrowLeft size={17}/><span className="desk-wide">Projects</span></button>
    <h1 title={book.title}>{book.title}</h1>
    <select className="field desk-version" aria-label="Version" value={book.active} onChange={e => onVersion(+e.target.value)}>
      {book.versions.map((v, i) => <option key={v.id} value={i}>
        {(v.b ? 'Version ' + (i + 1) : 'Original') + (v.edit?.label ? ' · ' + v.edit.label : '')}</option>)}
    </select>
    <span className={'desk-saved' + (saveStatus === 'Not saved' ? ' warn' : '')} role="status">{saveStatus}</span>
    <div className="desk-actions">
      <button className="icon" aria-label="Undo edit" title="Undo edit" disabled={parent < 0} onClick={() => onUndo(parent)}><Undo2 size={19}/></button>
      <button className="icon" aria-label="Redo edit" title="Redo edit" disabled={child < 0} onClick={() => onVersion(child)}><Redo2 size={19}/></button>
      <button className="btn" aria-label="Compare" title="Compare with original" onClick={onCompare}><Columns2 size={17}/><span>Compare</span></button>
      {!isPractice(book) && <button className="btn" aria-label="Add revision" title="Add revision" onClick={onAppend}><Plus size={17}/><span>Add revision</span></button>}
      <a className="btn" aria-label="Download video" title="Download video" href={draft.src} download={fileName(book.title, draft)}><Download size={17}/><span>Download</span></a>
    </div>
  </div>
}

function Guide({ version, ready, onSwap, onReset }) {
  const waiting = version.notes.some(n => n.needsReview)
  const step = !version.b
    ? ready ? 'The doves come first. Try a shorter edit that opens with the walk.'
      : 'Select the two signed passages again to try the new edit.'
    : waiting ? 'The ideas switched places. Choose Review match to check where the question belongs.'
      : 'Use Resolve when the feedback is addressed. Compare both versions or undo the edit.'
  return <section className="desk-guide" aria-label="Practice guide">
    <div>
      <small>ASL practice · 2M-Flores-ASL · reference captions · CC BY-SA 4.0{hosted && <> · pre-rendered sample · <a href="/ASL-CREDITS.md" target="_blank" rel="noopener noreferrer">Credits</a></>}</small>
      <p role="status">{step}</p>
    </div>
    {!version.b && <button className="btn primary" onClick={ready ? onSwap : onReset}>
      {ready ? <><Play size={16}/>Preview sample swap</> : 'Select both lines'}</button>}
  </section>
}

function usePlayback(draft, range) {
  const video = useRef(null)
  const pending = useRef(range.start)
  const previewing = useRef(false)
  const latest = useRef({})
  const [time, setTime] = useState(range.start)
  const [playing, setPlaying] = useState(false)
  const [loop, setLoop] = useState(false)
  const [rate, setRate] = useState(1)
  const [error, setError] = useState('')
  latest.current = { range, loop }

  // Scrubbing outpaces decoding, so only the newest waiting seek is kept.
  function settle() {
    const el = video.current
    if (!el || pending.current === null || el.readyState < 1 || el.seeking) return
    const target = pending.current
    pending.current = null
    if (Math.abs(el.currentTime - target) > 0.001) el.currentTime = target
  }
  function move(seconds) {
    const target = clamp(seconds, 0, draft.duration)
    pending.current = target
    setTime(target)
    settle()
  }
  function pause() {
    previewing.current = false
    video.current?.pause()
  }
  function seek(seconds) {
    if (!Number.isFinite(seconds)) return
    pause()
    move(seconds)
  }
  function start() {
    if (modalOpen()) return
    setError('')
    video.current.playbackRate = rate
    video.current.play().catch(err => {
      if (err.name !== 'AbortError') setError('Playback failed. Check that this browser supports the video format.')
    })
  }
  function play() {
    const outside = time < range.start || time >= range.end - FRAME
    if (loop && outside) move(range.start)
    else if (time >= draft.duration - FRAME) move(0)
    start()
  }
  function preview() {
    previewing.current = true
    move(range.start)
    start()
  }
  function finish() {
    const { range: span, loop: again } = latest.current
    if (again) {
      move(span.start)
      if (video.current.paused) start()
    } else if (previewing.current) seek(Math.max(span.start, span.end - 0.02))
  }

  useEffect(() => {
    if (!playing) return
    let frame = requestAnimationFrame(function tick() {
      const el = video.current
      if (modalOpen()) return pause()
      if (!el.seeking && pending.current === null) {
        setTime(Math.min(draft.duration, el.currentTime))
        const bounded = previewing.current || latest.current.loop
        if (bounded && el.currentTime >= latest.current.range.end - 0.02) finish()
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing])
  useEffect(() => {
    const hidden = () => { if (document.hidden) pause() }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [])

  return {
    time, playing, loop, rate, error, seek, pause, preview,
    toggle: () => playing ? pause() : play(),
    toggleLoop: () => setLoop(!loop),
    changeRate: value => { setRate(value); video.current.playbackRate = value },
    props: {
      ref: video, onLoadedMetadata: settle, onSeeked: settle, onEnded: finish,
      onPlay: () => setPlaying(true), onPause: () => setPlaying(false),
      onError: () => setError('Unable to play this video in your browser.'),
    },
  }
}

function Editor(props) {
  const { book, onNotes, onApply } = props
  const version = book.versions[book.active]
  const draft = version.b || book.a
  const side = version.b ? 'b' : 'a'
  const { duration } = draft
  const practice = isPractice(book)
  const [range, setRange] = useState(() => practice && !version.b ? practiceRange : firstRange(version, draft, side))
  const [retaking, setRetaking] = useState(false)
  const player = usePlayback(draft, range)
  const { time, playing, seek, pause } = player
  const { start, end } = range
  const ready = practice && !version.b && start === practiceRange.start && end === practiceRange.end
  const pins = useMemo(() => (version.notes ?? []).flatMap(note => {
    const at = pointFor(book, note)
    return at == null ? [] : [{ id: note.id, at, needsReview: !!note.needsReview }]
  }), [book, version])

  function select(from, to) {
    if (!Number.isFinite(from) || !Number.isFinite(to)) return
    const low = clamp(Math.min(from, to), 0, Math.max(0, duration - SHORTEST))
    const next = { start: low, end: clamp(Math.max(from, to), Math.min(duration, low + SHORTEST), duration) }
    setRange(next)
    return next
  }
  // The end is exclusive, so inspect the last frame that is still included.
  function adjust(edge, value) {
    const next = edge === 'start' ? select(value, end) : select(start, value)
    if (next) seek(edge === 'start' ? next.start : Math.max(next.start, next.end - INSIDE))
  }
  function dragEdge(from, to) {
    if (from !== start) adjust('start', from)
    else if (to !== end) adjust('end', to)
  }
  const markIn = () => select(time, time < end ? end : duration)
  const markOut = () => select(time > start ? start : 0, time)
  function replace() {
    pause()
    setRetaking(true)
  }
  const leaving = action => (...args) => { pause(); action(...args) }

  useEffect(() => {
    function keyboard(e) {
      if (e.defaultPrevented || retaking || modalOpen() || e.altKey || e.metaKey || e.ctrlKey) return
      if (e.target.closest?.('input, select, textarea, video[controls], [contenteditable], [role=slider]')) return
      if (e.key === ' ' && e.target.closest?.('button, a')) return
      const actions = {
        ' ': player.toggle, arrowleft: () => seek(time - FRAME), arrowright: () => seek(time + FRAME),
        i: markIn, o: markOut, l: player.toggleLoop,
      }
      const action = actions[e.key.toLowerCase()]
      if (action) { e.preventDefault(); action() }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  })

  return <div className="desk">
    <DeskHeader {...props} draft={draft} onHome={leaving(props.onHome)} onCompare={leaving(props.onCompare)}
      onAppend={leaving(props.onAppend)} onVersion={leaving(props.onVersion)}
      onUndo={leaving(props.onUndo)}/>
    {practice && <Guide version={version} ready={ready} onSwap={replace}
      onReset={() => { setRange(practiceRange); seek(practiceRange.start) }}/>}
    <div className="desk-body" role="main">
      <section className="desk-stage" aria-label="Video editor">
        <div className="desk-screen">
          <video {...player.props} src={draft.src} poster={draft.poster} muted playsInline preload="auto"
            aria-label={book.title + ' signed video'} onClick={player.toggle}/>
        </div>
        {player.error && <p className="error" role="alert">{player.error}</p>}
        <div className="desk-transport" role="group" aria-label="Playback">
          <button className="icon" aria-label="Previous frame" title="Previous frame (←)" onClick={() => seek(time - FRAME)}><ChevronLeft/></button>
          <button className="desk-play" aria-label={playing ? 'Pause' : 'Play'} title="Play or pause (Space)" onClick={player.toggle}>
            {playing ? <Pause fill="currentColor" size={20}/> : <Play className="triangle" fill="currentColor" size={20}/>}</button>
          <button className="icon" aria-label="Next frame" title="Next frame (→)" onClick={() => seek(time + FRAME)}><ChevronRight/></button>
          <span className="desk-clock">{clock(time)} <span>/ {clock(duration)}</span></span>
          <div className="desk-options">
            <button className="btn small" aria-label="Preview selection" title="Preview selection" onClick={player.preview}><Play size={14}/><span>Preview selection</span></button>
            <button className="icon loop" aria-label="Loop selection" title="Loop selection (L)" aria-pressed={player.loop} onClick={player.toggleLoop}><Repeat2 size={20}/></button>
            <select className="field desk-speed" aria-label="Playback speed" value={player.rate} onChange={e => player.changeRate(+e.target.value)}>
              {speeds.map(value => <option key={value} value={value}>{value}×</option>)}
            </select>
          </div>
        </div>
        <div className="desk-timeline" role="group" aria-label="Timeline">
          <Filmstrip draft={draft} time={time} start={start} end={end} onSeek={seek} onRange={dragEdge} pins={pins}/>
        </div>
        <div className="desk-selection" role="group" aria-label="Selection">
          <TimeField label="Start" value={start} min={0} max={Math.max(0, end - SHORTEST)} onCommit={value => adjust('start', value)}/>
          <button className="btn small" title="Set start to the playhead (I)" onClick={markIn}>Mark in</button>
          <TimeField label="End" value={end} min={Math.min(duration, start + SHORTEST)} max={duration} onCommit={value => adjust('end', value)}/>
          <button className="btn small" title="Set end to the playhead (O)" onClick={markOut}>Mark out</button>
          <span className="desk-length" title="Selection length">{(end - start).toFixed(2)} s <span>selected</span></span>
          {!practice && <button className="btn primary desk-replace" onClick={replace}><Video size={18}/>Replace selection</button>}
        </div>
      </section>
      <div className="desk-document">
        <DocumentPanel book={book} time={time} start={start} end={end} onRange={select} onSeek={seek} onPause={pause} onNotes={onNotes}/>
      </div>
    </div>
    {retaking && <Retake draft={draft} start={start} end={end} practice={ready} onApply={onApply} onClose={() => setRetaking(false)}/>}
  </div>
}

export default function Desk(props) {
  const version = props.book.versions[props.book.active]
  return <Editor key={version.id} {...props}/>
}
