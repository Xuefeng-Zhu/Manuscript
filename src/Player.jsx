import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, Columns2, Maximize2, Pause, Play, Repeat2, SkipBack, SkipForward, Timer, VideoOff } from 'lucide-react'
import { Modal } from './Modal.jsx'
import Timing from './Timing.jsx'
import { names, part, range, time } from './review.mjs'
import { wording } from './align.mjs'
import { buffered } from './bounds.mjs'
import { useCuts } from './cuts.jsx'
import './playRanges.css'

const pair = ['a', 'b']
const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2]
const modes = { together: 'Together', sequence: 'A then B', a: 'Original', b: 'Revision' }

const editKey = (side, ids) => side + ':' + ids.join(',')

// Animation frames can arrive late, so stop slightly early to stay clear of
// the first frame after a cut.
const lastFrame = span => Math.max(span.start, span.end - 0.02)
const stopAt = (span, rate) => Math.max((span.start + span.end) / 2, span.end - 0.02 - rate / 60)

function halt(video, span) {
  video.pause()
  if (video.currentTime > lastFrame(span)) video.currentTime = lastFrame(span)
}

function stripFor(draft) {
  return draft.poster?.replace('.jpg', '-strip.jpg')
}

// Local video frames are sampled independently of the playback elements.
function useStrip(draft) {
  const [strip, setStrip] = useState(() => stripFor(draft))
  useEffect(() => {
    if (stripFor(draft)) return
    const video = document.createElement('video')
    const canvas = document.createElement('canvas')
    canvas.width = 160 * 12
    canvas.height = 90
    const context = canvas.getContext('2d')
    const step = draft.duration / 12
    let frame = 0
    video.muted = true
    video.playsInline = true
    video.onloadedmetadata = () => { video.currentTime = step / 2 }
    video.onseeked = () => {
      const scale = Math.min(160 / video.videoWidth, 90 / video.videoHeight)
      const w = scale * video.videoWidth, h = scale * video.videoHeight
      context.drawImage(video, frame * 160 + (160 - w) / 2, (90 - h) / 2, w, h)
      frame++
      if (frame < 12) video.currentTime = (frame + 0.5) * step
      else setStrip(canvas.toDataURL('image/jpeg', 0.75))
    }
    video.src = draft.src
    return () => {
      video.onloadedmetadata = video.onseeked = null
      video.removeAttribute('src')
      video.load()
    }
  }, [draft])
  return strip
}

function Track({ side, draft, span, max, inputRef, onSeek }) {
  const strip = useStrip(draft)
  return (
    <div className="track">
      <span className="letter">{side.toUpperCase()}</span>
      <div className="reel">
        <div className="film" style={{ width: draft.duration / max * 100 + '%' }}>
          {strip && <img alt="" src={strip} draggable={false} />}
          {span && <div className="region" style={{
            left: span.start / draft.duration * 100 + '%',
            width: (span.end - span.start) / draft.duration * 100 + '%',
          }} />}
          <input type="range" aria-label={'Seek ' + names[side]} ref={inputRef} min="0" max={draft.duration} step="0.01"
            className={span ? 'scrubber' : 'scrubber empty'} onChange={e => onSeek(side, +e.target.value)} />
        </div>
      </div>
    </div>
  )
}

function Caption({ side, span, original }) {
  if (!span) return <p className="caption muted">No matching passage</p>
  const words = new Set(wording(original?.text).split(' '))
  // Mark the newly introduced sentence only when the second cue is a closer
  // paraphrase. Avoid implying sign-by-sign correspondence.
  const overlap = s => wording(s.text).split(' ').filter(w => words.has(w)).length
  const best = Math.max(...span.spans.map(overlap))
  return <p className="caption">{span.spans.map((s, i) => {
    const added = side === 'b' && (!original || (span.spans.length > 1 && overlap(s) < best * 0.5))
    return <span key={s.start + '-' + i}>{i > 0 && ' '}{added ? <mark>{s.text}</mark> : s.text}</span>
  })}</p>
}

function Expanded({ side, draft, span, rate, onClose }) {
  const ref = useRef(null)
  useEffect(() => { ref.current.playbackRate = rate }, [rate])
  useEffect(() => {
    const video = ref.current
    if (video.currentTime < span.start || video.currentTime > lastFrame(span)) video.currentTime = span.start
    let frame = requestAnimationFrame(function tick() {
      if (!video.paused && !video.seeking && video.currentTime >= stopAt(span, video.playbackRate)) halt(video, span)
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [span.start, span.end])
  return <Modal className="wide" title={names[side] + '  ·  ' + range(span)} onClose={onClose}>
    <video aria-label={names[side]} ref={ref} src={draft.src} controls muted playsInline autoPlay
      onSeeking={e => {
        const video = e.currentTarget
        if (video.currentTime > lastFrame(span) + 0.001) video.currentTime = lastFrame(span)
        else if (video.currentTime < span.start - 0.001) video.currentTime = span.start
      }}
      onPlay={e => {
        const video = e.currentTarget
        if (video.currentTime >= stopAt(span, video.playbackRate) || video.currentTime < span.start) video.currentTime = span.start
      }} />
    <p className="caption">{span.text}</p>
  </Modal>
}

export default function Player({ project, rows, index, select, previous, next, modal, openModal, controller, initialTiming, onTimingChange }) {
  const row = rows[index]
  const solo = !!project.b.empty
  const sides = solo ? ['a'] : pair
  const cutsA = useCuts(project.a), cutsB = useCuts(solo ? null : project.b)
  const [padding, setPadding] = useState(() => ({ before: 0.35, after: 2, ...initialTiming?.padding }))
  const [manual, setManual] = useState(() => ({ ...initialTiming?.manual }))
  const [revision, setRevision] = useState(0)
  const auto = (s, pad, r = row) => {
    const span = part(project, r, s)
    return span && buffered(project[s], r[s], span, pad, s === 'a' ? cutsA : cutsB)
  }
  const editFor = (s, r = row) => manual[editKey(s, r[s])] ?? null
  const spanFor = (s, r = row) => {
    const span = part(project, r, s)
    return span && { ...span, ...(editFor(s, r) ?? auto(s, padding, r)) }
  }
  const raw = { a: part(project, row, 'a'), b: part(project, row, 'b') }
  const edits = { a: editFor('a'), b: editFor('b') }
  const a = spanFor('a'), b = spanFor('b')
  const spans = { a, b }
  // Cuts can arrive during playback, so running frames read the latest spans.
  const live = useRef(spans)
  live.current = spans
  const settled = useRef({ row, revision, spans })
  const videos = { a: useRef(null), b: useRef(null) }
  const tracks = { a: useRef(null), b: useRef(null) }
  const pending = useRef(null)
  const run = useRef(null)
  const started = useRef(false)
  const looping = useRef(false)
  const speed = useRef(1)
  const done = useRef(new Set())
  const firstRow = useRef(row)
  const [loop, setLoop] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  const [mode, setMode] = useState('together')
  const [side, setSide] = useState('b')
  const [message, setMessage] = useState('')
  const active = spans[side] ? side : a ? 'a' : 'b'
  const available = sides.filter(s => spans[s])
  const effective = available.length === 1 ? available[0] : mode
  const max = Math.max(project.a.duration, project.b.duration)
  const step = max <= 10 ? 1 : max <= 23 ? 2 : max <= 55 ? 5 : 10
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step)

  function pause() {
    if (run.current) cancelAnimationFrame(run.current.frame)
    run.current = null
    for (const s of sides) videos[s].current?.pause()
    setPlaying(false)
  }

  function seekTo(s, seconds) {
    const el = videos[s].current
    if (el && Math.abs(el.currentTime - seconds) > 0.001) el.currentTime = seconds
    if (tracks[s].current) tracks[s].current.value = seconds
  }

  function reset(preview = false, times = null) {
    pause()
    setMessage('')
    for (const s of available) {
      const posterTime = project[s].posterAt
      const showPoster = preview && posterTime >= spans[s].start && posterTime < spans[s].end
      seekTo(s, times?.[s] ?? (showPoster ? posterTime : spans[s].start))
    }
    started.current = !!times
    done.current.clear()
  }

  useLayoutEffect(() => {
    if (row !== firstRow.current) firstRow.current = null
    reset(!pending.current && !!firstRow.current, pending.current)
    pending.current = null
    return () => {
      if (run.current) cancelAnimationFrame(run.current.frame)
      run.current = null
    }
  }, [row, revision])

  // When cuts arrive late, keep the reader's place and only move frames that
  // showed the old start or now fall outside the range.
  useLayoutEffect(() => {
    const old = settled.current
    settled.current = { row, revision, spans }
    if (old.row !== row || old.revision !== revision) return
    for (const s of available) {
      const was = old.spans[s], now = spans[s], el = videos[s].current
      if (was.start === now.start && was.end === now.end) continue
      const waiting = !started.current && Math.abs(el.currentTime - was.start) < 0.01
      if (waiting || el.currentTime < now.start) seekTo(s, now.start)
      else if (el.currentTime > lastFrame(now)) seekTo(s, lastFrame(now))
    }
  }, [row, revision, a?.start, a?.end, b?.start, b?.end])

  useEffect(() => {
    const hidden = () => { if (document.hidden) pause() }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [])

  function play() {
    const queue = effective === 'sequence' ? [['a'], ['b']] :
      [effective === 'together' ? available : [effective]]
    const session = { frame: 0 }
    run.current = session
    setMessage('')
    setPlaying(true)
    const finished = s => done.current.has(s) || videos[s].current.currentTime >= stopAt(live.current[s], speed.current)
    const beginning = !started.current || queue.flat().every(finished)
    started.current = true
    if (beginning) {
      done.current.clear()
      for (const s of queue.flat()) seekTo(s, live.current[s].start)
    } else if (effective === 'sequence') {
      if (finished('a')) queue.shift()
    } else queue[0] = queue[0].filter(s => !finished(s))

    function startNext(restart) {
      const group = queue.shift()
      if (!group) {
        pause()
        started.current = false
        if (looping.current) play()
        return
      }
      if (group.length === 1) setSide(group[0])
      for (const s of group) {
        const el = videos[s].current
        const { start } = live.current[s]
        if (restart || el.currentTime < start) seekTo(s, start)
        el.playbackRate = speed.current
        el.play().catch(error => {
          if (run.current === session && error.name !== 'AbortError') {
            pause()
            setMessage('Playback failed. Check that this browser supports the video format.')
          }
        })
      }
      const unfinished = new Set(group)
      function tick() {
        if (run.current !== session) return
        for (const s of unfinished) {
          const el = videos[s].current
          const span = live.current[s]
          if (!el.seeking && (el.currentTime >= stopAt(span, el.playbackRate) || el.ended)) {
            halt(el, span)
            done.current.add(s)
            unfinished.delete(s)
          }
          tracks[s].current.value = el.currentTime
        }
        if (!unfinished.size) startNext(true)
        else session.frame = requestAnimationFrame(tick)
      }
      session.frame = requestAnimationFrame(tick)
    }
    startNext(beginning)
  }

  // Padded ranges can overlap. Stay on the current passage while it covers the
  // pointer, then prefer the passage whose source timing is closest.
  function find(s, seconds) {
    const gap = span => Math.max(span.start - seconds, seconds - span.end, 0)
    let hit = index
    if (!spans[s] || gap(spans[s]) > 0) {
      let best = [Infinity, Infinity]
      rows.forEach((r, i) => {
        const span = spanFor(s, r)
        if (!span) return
        const score = [gap(span), gap(part(project, r, s))]
        if (score[0] < best[0] || (score[0] === best[0] && score[1] < best[1])) { hit = i; best = score }
      })
    }
    const other = s === 'a' ? 'b' : 'a'
    const span = spanFor(s, rows[hit]), peer = spanFor(other, rows[hit])
    const fraction = Math.min(1, Math.max(0, (seconds - span.start) / (span.end - span.start)))
    return { index: hit, times: {
      [s]: seconds,
      [other]: peer ? Math.min(lastFrame(peer), peer.start + (peer.end - peer.start) * fraction) : 0,
    } }
  }

  function saveTiming(pad, changed) {
    pause()
    pending.current = null
    firstRow.current = null
    const next = { ...manual }
    for (const s of sides) {
      if (!row[s].length) continue
      if (changed[s]) next[editKey(s, row[s])] = changed[s]
      else delete next[editKey(s, row[s])]
    }
    setPadding(pad)
    setManual(next)
    onTimingChange?.({ padding: pad, manual: next })
    setRevision(n => n + 1)
    openModal(null)
  }

  function scrub(s, seconds) {
    pause()
    setSide(s)
    const hit = find(s, seconds)
    if (hit.index === index) reset(false, hit.times)
    else {
      pending.current = hit.times
      select(hit.index, true)
    }
  }

  // Within the current passage, move only the requested side to the exact time.
  function jump(s, seconds) {
    if (!sides.includes(s) || !videos[s].current || !Number.isFinite(seconds)) return
    const target = Math.min(project[s].duration, Math.max(0, seconds))
    const span = spans[s]
    if (!span || target < span.start || target > span.end) return scrub(s, target)
    pause()
    setMessage('')
    setSide(s)
    seekTo(s, target)
    started.current = true
    done.current.delete(s)
  }

  const toggle = () => playing ? pause() : play()
  const toggleLoop = () => { looping.current = !looping.current; setLoop(looping.current) }
  useLayoutEffect(() => {
    controller.current = { toggle, toggleLoop, pause, reset: () => reset(false), nudge: by => {
      const el = videos[active].current
      scrub(active, Math.min(project[active].duration, Math.max(0, el.currentTime + by)))
    }, position: s => Number(videos[s]?.current?.currentTime) || 0, jump }
  })

  return <>
    {!solo && <div className="mobile-side" aria-label="Visible draft">
      {sides.map(s => <button key={s} aria-pressed={s === active} disabled={!spans[s]}
        onClick={() => { setSide(s); if (mode !== 'together') { pause(); setMode(s) } }}>
        {s.toUpperCase()} · {names[s]}</button>)}
    </div>}
    <div className={'previews' + (solo ? ' solo' : '')}>
      {sides.map(s => <section key={s} className={'preview ' + (s === active ? 'primary-view' : '')} aria-label={names[s]}>
        <div className="draft-title"><span className="letter">{s.toUpperCase()}</span>
          <h2>{names[s]}</h2><span className="time">{range(spans[s])}</span></div>
        <div className="screen">
          <video src={project[s].src} ref={videos[s]} muted playsInline preload="auto"
            poster={project[s].poster} aria-label={names[s] + (project.practice ? ' sample animation' : ' ASL video')}
            hidden={!spans[s]} onClick={toggle} onError={() => setMessage('Unable to play this video in your browser.')} />
          {spans[s] ? <button className="icon expand" aria-label={'Expand ' + names[s]} onClick={() => openModal(s)}>
            <Maximize2 size={17}/></button>
            : <div className="missing"><VideoOff size={27} />{s === 'a' ? 'New in revision' : 'Removed from revision'}</div>}
        </div>
        <Caption side={s} span={spans[s]} original={a} />
      </section>)}
    </div>
    {message && <p className="error" role="alert">{message}</p>}
    <div className="transport">
      <div className="cluster">
        <button className="icon" aria-label="Previous passage" title="Previous passage (←)" onClick={previous} disabled={!previous}><SkipBack fill="currentColor" /></button>
        <button className="play" aria-label={playing ? 'Pause' : 'Play passage'} title="Play or pause (Space)" onClick={toggle}>
          {playing ? <Pause fill="currentColor" size={21}/> : <Play className="triangle" fill="currentColor" size={21}/>}</button>
        <button className="icon" aria-label="Next passage" title="Next passage (→)" onClick={next} disabled={!next}><SkipForward fill="currentColor" /></button>
        <button className="icon loop" aria-label="Loop passage" title="Loop passage (L)" aria-pressed={loop} onClick={toggleLoop}><Repeat2 size={22} /></button>
        <button className={'icon timing' + (edits.a || edits.b ? ' edited' : '')} aria-label="Playback timing" title="Playback timing" aria-haspopup="dialog" onClick={() => openModal('timing')}><Timer size={19} /></button>
        <label className="speed">{rate}×<select value={rate} aria-label="Playback speed" onChange={e => {
          speed.current = +e.target.value
          setRate(speed.current)
          for (const s of sides) videos[s].current.playbackRate = speed.current
        }}>{speeds.map(x => <option key={x} value={x}>{x}×</option>)}</select></label>
      </div>
      {!solo && <label className="mode">{effective === 'sequence' ? <ArrowRight size={17}/> : <Columns2 size={17} />}
        {modes[effective]}{available.length > 1 && <ChevronDown size={16}/>}
        <select value={effective} disabled={available.length === 1} aria-label="Playback mode" onChange={e => {
          reset(false)
          setMode(e.target.value)
          if (sides.includes(e.target.value)) setSide(e.target.value)
        }}>{Object.entries(modes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
      </label>}
    </div>
    <div className="tracks">
      <div className="ruler" style={{ '--tick': step / max * 100 + '%' }} aria-hidden="true">
        {ticks.map(t => <span key={t} style={{ left: t / max * 100 + '%' }}>{time(t, false)}</span>)}
      </div>
      {sides.map(s => <Track key={s} side={s} draft={project[s]} span={spans[s]} max={max} inputRef={tracks[s]} onSeek={scrub} />)}
    </div>
    {modal === 'timing' && <Timing project={project} raw={raw} auto={auto} edits={edits} padding={padding}
      onSave={saveTiming} onClose={() => openModal(null)}/>}
    {sides.includes(modal) && <Expanded draft={project[modal]} side={modal} span={spans[modal]} onClose={() => openModal(null)} rate={rate}/>}
  </>
}
