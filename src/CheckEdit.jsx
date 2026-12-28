import { useEffect, useId, useRef, useState } from 'react'
import { Check, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { Modal } from './Modal.jsx'
import { time as clock, range } from './review.mjs'

const LEAD = 1
const TAIL = 1.5
const DRIFT = 0.15

// The timed caption containing a side's position. A lone segment may only be a placeholder.
function cueAt(side) {
  const segments = side?.draft.segments ?? []
  if (segments.length < 2) return undefined
  return segments.findLast(s => !s.untimed && s.text?.trim() && s.start <= side.at && side.at < s.end)
}

// With phrases, the note moves only to a phrase the reviewer confirms.
export default function CheckEdit({ note, before, after: estimate, phrases, initial = null, onKeep, onConfirm, onClose }) {
  const left = useRef(null)
  const right = useRef(null)
  const frame = useRef(0)
  const group = useId()
  const options = useRef(null)
  // Keep the initial choice open. Tab goes to the options before the native video controls.
  useEffect(() => {
    options.current?.focus({ preventScroll: true })
  }, [])
  const [controls, setControls] = useState(false)
  const [error, setError] = useState('')
  const [choice, setChoice] = useState(initial)
  const chosen = phrases?.find(p => p.index === choice)
  const after = chosen ? { ...estimate, at: chosen.start, end: chosen.end } : estimate
  const cues = phrases ? [cueAt(before), cueAt(after)] : []
  const paired = cues.length > 0 && cues.every(Boolean)
  // A shared lead keeps both note positions on screen at the same moment.
  // Paired captions also keep it from reaching into the previous caption.
  const lead = Math.min(LEAD, before?.at ?? LEAD, after.at,
    ...(paired ? [before.at - cues[0].start, after.at - cues[1].start] : []))

  function replay() {
    cancelAnimationFrame(frame.current)
    setError('')
    const old = paired ? { ...before, end: cues[0].end } : before
    const revised = paired ? { ...after, end: chosen?.end ?? cues[1].end } : after
    const clips = [[left.current, old], [right.current, revised]].filter(([, side]) => side).map(([el, { at, end = 0, draft }]) =>
      ({ el, start: at - lead, stop: Math.min(draft.duration, end > at ? end : at + TAIL), done: false }))
    const each = test => clips.every(({ el }) => test(el))
    clips.forEach(({ el }) => el.pause())
    let phase = 'load'
    function tick() {
      if (phase === 'load' && each(el => el.readyState >= 1)) {
        clips.forEach(({ el, start }) => { el.playbackRate = 1; el.currentTime = start })
        phase = 'seek'
      } else if (phase === 'seek' && each(el => !el.seeking && el.readyState >= 3)) {
        clips.forEach(({ el }) => el.play().catch(err => {
          if (err.name !== 'AbortError') { setControls(true); setError('Playback failed. Use the controls on each video.') }
        }))
        phase = 'play'
      } else if (phase === 'play') {
        for (const clip of clips) {
          if (clip.done || (!clip.el.ended && clip.el.currentTime < clip.stop)) continue
          clip.el.pause()
          // Decoding may cross a cut between frames. Leave the last frame inside the phrase visible.
          if (clip.el.currentTime >= clip.stop && clip.stop < clip.el.duration) {
            clip.el.currentTime = Math.max(clip.start, clip.stop - 1 / 30)
          }
          clip.done = true
        }
        if (clips.every(clip => clip.done)) return
        // Using the native controls ends the synchronized replay.
        if (clips.some(({ el, start, done }) => !done && (el.paused || el.currentTime < start - DRIFT))) {
          clips.forEach(({ el }) => el.pause())
          return
        }
        const [x, y] = clips
        if (y && !x.done && !y.done && each(el => !el.seeking)) {
          const target = y.start + x.el.currentTime - x.start
          if (Math.abs(y.el.currentTime - target) > DRIFT) y.el.currentTime = target
        }
      }
      frame.current = requestAnimationFrame(tick)
    }
    tick()
  }
  useEffect(() => {
    replay()
    return () => cancelAnimationFrame(frame.current)
  }, [choice])

  const clip = (label, ref, { at, draft }) => <figure>
    <figcaption><strong>{label}</strong><span>{clock(at)}</span></figcaption>
    <video ref={ref} src={draft.src} aria-label={label + ' the edit'} controls={controls} muted playsInline preload="auto"
      onError={() => setError('Unable to play one of these videos in your browser.')}/>
  </figure>
  return <Modal title={phrases ? 'Review match' : 'Check edit'} className="wide" onClose={onClose}>
    <div className="dp-check">
      <div className="dp-check-head">
        <div className="dp-check-note">{note.url
          ? <video src={note.url} aria-label="Signed feedback" controls muted playsInline preload="metadata"/>
          : <p className="dp-text">{note.text}</p>}</div>
        <button className="btn small" aria-pressed={controls} onClick={() => setControls(c => !c)}>
          <SlidersHorizontal size={15} aria-hidden="true"/>Player controls
        </button>
      </div>
      <div className={'dp-clips' + (before ? '' : ' single')}>{before && clip('Before', left, before)}{clip('After', right, after)}</div>
      {!before && <p className="dp-hint">The original moment is not available to compare.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {phrases && <fieldset className="dp-phrases">
        <legend ref={options} tabIndex={-1}>Which phrase in the new take does this note belong to?</legend>
        <div className="dp-options">{phrases.map(p => <label key={p.index} className="dp-option">
          <input type="radio" name={group} checked={p.index === choice} onChange={() => setChoice(p.index)}/>
          <span className="dp-label"><strong>{p.text?.trim() || 'No captions'}</strong><small>{range(p)}</small></span>
        </label>)}</div>
      </fieldset>}
      {phrases && <p className="dp-hint">Confirming the position leaves the note open. Matching captions can miss changes in handshape, expression and space.</p>}
      <div className="row end dp-actions">
        {phrases && !chosen && <span className="dp-hint dp-choose">Choose a phrase to confirm</span>}
        {phrases && <button className="btn" onClick={onClose}>Cancel</button>}
        <button className="btn" onClick={replay}><RotateCcw size={16}/>{before ? 'Replay both' : 'Replay'}</button>
        {phrases ? <button className="btn primary" disabled={!chosen} onClick={() => onConfirm(chosen)}><Check size={17}/>Confirm phrase</button>
          : <button className="btn primary" onClick={onKeep}><Check size={17}/>Keep position</button>}
      </div>
    </div>
  </Modal>
}
