import { useEffect, useRef, useState } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { Modal } from './Modal.jsx'
import { time as clock } from './review.mjs'

const LEAD = 1
const TAIL = 1.5
const DRIFT = 0.15

export default function CheckEdit({ note, before, after, onKeep, onClose }) {
  const left = useRef(null)
  const right = useRef(null)
  const frame = useRef(0)
  const [error, setError] = useState('')
  // A shared lead keeps both note positions on screen at the same moment.
  const lead = Math.min(LEAD, before.at, after.at)

  function replay() {
    cancelAnimationFrame(frame.current)
    setError('')
    const clips = [[left.current, before], [right.current, after]].map(([el, { at, draft }]) =>
      ({ el, start: at - lead, stop: Math.min(draft.duration, at + TAIL), done: false }))
    const each = test => clips.every(({ el }) => test(el))
    clips.forEach(({ el }) => el.pause())
    let phase = 'load'
    function tick() {
      if (phase === 'load' && each(el => el.readyState >= 1)) {
        clips.forEach(({ el, start }) => { el.playbackRate = 1; el.currentTime = start })
        phase = 'seek'
      } else if (phase === 'seek' && each(el => !el.seeking && el.readyState >= 3)) {
        clips.forEach(({ el }) => el.play().catch(err => {
          if (err.name !== 'AbortError') setError('Playback failed. Use the controls on each video.')
        }))
        phase = 'play'
      } else if (phase === 'play') {
        for (const clip of clips) {
          if (clip.done || (!clip.el.ended && clip.el.currentTime < clip.stop)) continue
          clip.el.pause()
          clip.done = true
        }
        if (clips.every(clip => clip.done)) return
        // Using the native controls ends the synchronized replay.
        if (clips.some(({ el, start, done }) => !done && (el.paused || el.currentTime < start - DRIFT))) {
          clips.forEach(({ el }) => el.pause())
          return
        }
        const [x, y] = clips
        const target = y.start + x.el.currentTime - x.start
        if (!x.done && !y.done && each(el => !el.seeking) && Math.abs(y.el.currentTime - target) > DRIFT) y.el.currentTime = target
      }
      frame.current = requestAnimationFrame(tick)
    }
    tick()
  }
  useEffect(() => {
    replay()
    return () => cancelAnimationFrame(frame.current)
  }, [])

  const clip = (label, ref, { at, draft }) => <figure>
    <figcaption><strong>{label}</strong><span>{clock(at)}</span></figcaption>
    <video ref={ref} src={draft.src} aria-label={label + ' the edit'} controls muted playsInline preload="auto"
      onError={() => setError('Unable to play one of these videos in your browser.')}/>
  </figure>
  return <Modal title="Check edit" className="wide" onClose={onClose}>
    <div className="dp-check">
      <div className="dp-check-note">{note.url
        ? <video src={note.url} aria-label="Signed feedback" controls muted playsInline preload="metadata"/>
        : <p className="dp-text">{note.text}</p>}</div>
      <div className="dp-clips">{clip('Before', left, before)}{clip('After', right, after)}</div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row end">
        <button className="btn" onClick={replay}><RotateCcw size={16}/>Replay both</button>
        <button className="btn primary" onClick={onKeep}><Check size={17}/>Keep position</button>
      </div>
    </div>
  </Modal>
}
