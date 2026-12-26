import { useEffect, useId, useRef, useState } from 'react'
import { Eye, Pause, Play, RotateCcw } from 'lucide-react'
import { Modal } from './Modal.jsx'
import { names } from './review.mjs'
import './timing.css'

const sides = ['a', 'b']
const defaults = { before: 0.35, after: 2 }
const gap = 0.01
const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
const round = n => Math.round(n * 100) / 100
const floor = n => Math.floor(n * 100 + 1e-6) / 100
const show = span => `${span.start.toFixed(2)}–${span.end.toFixed(2)} s`

function Stepper({ label, name, value, min, max, disabled, less, more, onChange, onFocus, children }) {
  const id = useId()
  const [draft, setDraft] = useState(null)
  const number = draft?.trim() ? Number(draft) : NaN
  const invalid = draft !== null && !(number >= min && number <= max)
  const commit = n => onChange(clamp(round(n), min, max))
  function type(text) {
    setDraft(text)
    const n = text.trim() ? Number(text) : NaN
    if (n >= min && n <= max) commit(n)
  }
  function finish() {
    if (Number.isFinite(number)) commit(number)
    setDraft(null)
  }
  return <div className="timing-control">
    <div className="timing-label"><label htmlFor={id}>{label}</label>{children}</div>
    <div className="timing-stepper">
      <button type="button" className="btn" aria-label={`${name}: 0.1 seconds ${less}`}
        disabled={disabled || value <= min} onClick={() => commit(value - 0.1)}>−0.1</button>
      <input id={id} className="field" type="number" inputMode="decimal" step="0.01" min={min} max={max}
        aria-label={name + ' in seconds'} aria-invalid={invalid} aria-describedby={invalid ? id + 'hint' : undefined}
        disabled={disabled} value={draft ?? (disabled ? '' : value.toFixed(2))}
        onFocus={onFocus} onChange={e => type(e.target.value)} onBlur={finish}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); finish() } }} />
      <button type="button" className="btn" aria-label={`${name}: 0.1 seconds ${more}`}
        disabled={disabled || value >= max} onClick={() => commit(value + 0.1)}>+0.1</button>
    </div>
    {invalid && <p className="error" id={id + 'hint'}>Enter {min.toFixed(2)}–{max.toFixed(2)} seconds.</p>}
  </div>
}

function Preview({ side, src, span, edge }) {
  const ref = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState('')
  const still = edge === 'start' ? span.start : Math.max(span.start, span.end - 0.04)
  function seek() {
    ref.current.pause()
    if (ref.current.readyState) ref.current.currentTime = still
  }
  useEffect(seek, [still, edge])
  useEffect(() => {
    if (!playing) return
    let frame
    const tick = () => {
      const video = ref.current
      if (!video.seeking && video.currentTime >= span.end - 0.01) seek()
      else frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, still, span.end])
  function toggle() {
    const video = ref.current
    if (playing) return video.pause()
    video.currentTime = edge === 'start' ? span.start : Math.max(span.start, span.end - 1)
    setError('')
    video.play().catch(e => { if (e.name !== 'AbortError') setError('Playback failed. Try again.') })
  }
  return <div className="timing-preview">
    <video ref={ref} src={src} muted playsInline preload="auto" aria-label={`${names[side]} ${edge} preview`}
      onLoadedMetadata={seek} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onError={() => setError('Unable to play this video in your browser.')} />
    <div className="row split">
      <span>{names[side]} · {edge} <span className="timing-time">{span[edge].toFixed(2)} s</span></span>
      <button type="button" className="btn small" onClick={toggle}>
        {playing ? <Pause size={15}/> : <Play size={15}/>}{playing ? 'Pause' : edge === 'start' ? 'Play passage' : 'Play last second'}</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </div>
}

export default function Timing({ project, raw, auto, edits, padding, onSave, onClose }) {
  const [pad, setPad] = useState(() => ({ ...defaults, ...padding }))
  const [manual, setManual] = useState(() => ({ a: edits?.a ?? null, b: edits?.b ?? null }))
  const limit = side => floor(project[side]?.duration || 0)
  const shownSides = project.b?.empty === true ? ['a'] : sides
  const sourceLabel = side => ['local', 'captions'].includes(project[side]?.source) ? 'Source' : 'Recognized'
  const available = shownSides.filter(s => raw[s] && project[s]?.src && limit(s) > gap)
  const [focus, setFocus] = useState({ side: available[0], edge: 'start' })

  function effective(side) {
    const span = manual[side] ?? auto(side, pad) ?? raw[side]
    const max = limit(side)
    const start = clamp(round(span.start), 0, round(max - gap))
    return { start, end: clamp(round(span.end), round(start + gap), max) }
  }
  function move(side, edge, value) {
    setManual({ ...manual, [side]: { ...effective(side), [edge]: value } })
    setFocus({ side, edge })
  }
  const setPadding = (key, value) => setPad({ ...pad, [key]: value })

  return <Modal title="Playback timing" onClose={onClose} className="timing-dialog">
    <div className="timing-layout">
      <div className="timing-viewer">
        {focus.side && <Preview key={focus.side} side={focus.side} edge={focus.edge}
          src={project[focus.side].src} span={effective(focus.side)} />}
        <p className="muted timing-note">Timing only changes playback. Review notes keep their original timestamps.</p>
      </div>
      <div className="stack timing-controls">
      <section aria-labelledby="timing-padding">
        <div className="timing-heading"><h3 id="timing-padding">Automatic padding</h3>
          <button type="button" className="btn ghost small" disabled={pad.before === defaults.before && pad.after === defaults.after}
            onClick={() => setPad(defaults)}><RotateCcw size={14}/>Defaults</button></div>
        <p className="muted">Applies to every passage without manual timing.</p>
        <div className="timing-pair">
          <Stepper label="Lead-in" name="Lead-in" value={pad.before} min={0} max={3} less="less" more="more"
            onChange={n => setPadding('before', n)} />
          <Stepper label="Tail" name="Tail" value={pad.after} min={0} max={3} less="less" more="more"
            onChange={n => setPadding('after', n)} />
        </div>
      </section>
      {shownSides.map(side => {
        const enabled = available.includes(side)
        const span = enabled ? effective(side) : { start: 0, end: 0 }
        return <section key={side} className="timing-side" aria-labelledby={'timing-' + side}>
          <div className="timing-heading">
            <h3 id={'timing-' + side}><span className="letter">{side.toUpperCase()}</span>{names[side]}</h3>
            <span className="muted">{!enabled ? 'Unavailable' : manual[side] ? 'Manual' : 'Automatic'}</span>
            <button type="button" className="btn ghost small" aria-label={`Reset ${names[side]} to automatic`}
              disabled={!manual[side]} onClick={() => setManual({ ...manual, [side]: null })}><RotateCcw size={14}/>Reset</button>
          </div>
          {enabled ? <p className="timing-ranges"><span>{sourceLabel(side)} <b>{show(raw[side])}</b></span>
            <span>Plays <b>{show(span)}</b></span></p>
            : <p className="muted">{raw[side] ? 'This video is unavailable.' : 'No matching passage in this draft.'}</p>}
          <div className="timing-pair">
            {['start', 'end'].map(edge => {
              const label = edge === 'start' ? 'Start' : 'End'
              const shown = focus.side === side && focus.edge === edge
              return <Stepper key={edge} label={label} name={`${names[side]} ${edge}`} value={span[edge]}
                min={edge === 'start' ? 0 : round(span.start + gap)} max={edge === 'start' ? round(span.end - gap) : limit(side)}
                disabled={!enabled} less="earlier" more="later" onChange={n => move(side, edge, n)}
                onFocus={() => setFocus({ side, edge })}>
                <button type="button" className="btn ghost small" disabled={!enabled} aria-pressed={shown}
                  aria-label={`Preview ${names[side]} ${edge}`} onClick={() => setFocus({ side, edge })}><Eye size={15}/>Preview</button>
              </Stepper>
            })}
          </div>
        </section>
      })}
      </div>
      <div className="row end timing-actions">
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" onClick={() => onSave(pad, manual)}>Save timing</button>
      </div>
    </div>
  </Modal>
}
