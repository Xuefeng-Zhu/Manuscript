import {useEffect, useRef, useState} from 'react'
import './filmstrip.css'

const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const steps = [.1, .2, .5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600]
const clock = (seconds, digits = 0) => {
  const unit = 10 ** digits
  const total = Math.round(seconds * unit) / unit
  return `${Math.floor(total / 60)}:${(total % 60).toFixed(digits).padStart(digits ? digits + 3 : 2, '0')}`
}

export default function Filmstrip({draft, time = 0, start, end, onSeek, onRange, pins = []}) {
  const track = useRef(null)
  const canvas = useRef(null)
  const drag = useRef(null)
  const [width, setWidth] = useState(0)
  const duration = Number.isFinite(draft.duration) ? Math.max(0, draft.duration) : 0
  const gap = Math.min(.1, duration)
  const pct = seconds => `${duration ? clamp(seconds / duration, 0, 1) * 100 : 0}%`
  const step = steps.find(value => width * value / (duration || 1) >= 72) || Math.max(3600, duration)
  const ticks = duration && width ? Array.from({length: Math.floor(duration / step + 1e-6) + 1}, (_, index) => index * step) : []

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(track.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const surface = canvas.current
    const context = surface.getContext('2d')
    context.clearRect(0, 0, surface.width, surface.height)
    if (!width || !duration || !(draft.src || draft.blob)) return
    const url = draft.src ? null : URL.createObjectURL(draft.blob)
    const video = document.createElement('video')
    let index = 0
    let count = 0
    let stopped = false
    const seek = () => {
      const target = Math.min((index + .5) * duration / count, Math.max(0, duration - .02))
      video.currentTime = Math.max(.001, target)
    }
    const setup = () => {
      if (stopped || count || !video.videoWidth) return
      const ratio = Math.min(devicePixelRatio || 1, 2)
      surface.width = Math.round(width * ratio)
      surface.height = Math.round(surface.clientHeight * ratio)
      const natural = surface.clientHeight * video.videoWidth / video.videoHeight
      count = clamp(Math.round(width / natural), 1, 40)
      seek()
    }
    const paint = () => {
      if (stopped || !count || index >= count) return
      const left = Math.round(index * surface.width / count)
      const wide = Math.round((index + 1) * surface.width / count) - left
      const scale = Math.max(wide / video.videoWidth, surface.height / video.videoHeight)
      const sw = wide / scale
      const sh = surface.height / scale
      context.drawImage(video, (video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2, sw, sh, left, 0, wide, surface.height)
      index += 1
      if (index < count) seek()
    }
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.addEventListener('loadeddata', setup)
    video.addEventListener('seeked', paint)
    const timer = setTimeout(() => {
      video.src = draft.src || url
      video.load()
    }, 100)
    return () => {
      stopped = true
      clearTimeout(timer)
      video.removeEventListener('loadeddata', setup)
      video.removeEventListener('seeked', paint)
      video.pause()
      video.removeAttribute('src')
      video.load()
      if (url) URL.revokeObjectURL(url)
    }
  }, [draft.src, draft.blob, duration, width])

  const secondsAt = clientX => {
    const box = track.current.getBoundingClientRect()
    return box.width ? clamp((clientX - box.left) / box.width, 0, 1) * duration : 0
  }
  const move = (kind, seconds) => {
    if (kind === 'start') onRange(clamp(seconds, 0, Math.max(0, end - gap)), end)
    else if (kind === 'end') onRange(start, clamp(seconds, Math.min(duration, start + gap), duration))
    else onSeek(clamp(seconds, 0, duration))
  }
  const down = kind => event => {
    if (event.button || !event.isPrimary || !duration) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.focus({preventScroll: true})
    event.currentTarget.setPointerCapture(event.pointerId)
    const at = secondsAt(event.clientX)
    drag.current = {kind, id: event.pointerId, offset: kind === 'time' ? 0 : (kind === 'start' ? start : end) - at}
    if (kind === 'time') move(kind, at)
  }
  const drive = event => {
    if (drag.current?.id !== event.pointerId) return
    event.preventDefault()
    event.stopPropagation()
    move(drag.current.kind, secondsAt(event.clientX) + drag.current.offset)
  }
  const release = event => {
    if (drag.current?.id === event.pointerId) drag.current = null
  }
  const nudge = kind => event => {
    const value = {start, end, time}[kind]
    const amount = event.shiftKey ? 1 : event.altKey ? .01 : .1
    const next = {
      ArrowLeft: value - amount, ArrowDown: value - amount,
      ArrowRight: value + amount, ArrowUp: value + amount,
      PageDown: value - 5, PageUp: value + 5, Home: 0, End: duration,
    }[event.key]
    if (next === undefined || !duration) return
    event.preventDefault()
    event.stopPropagation()
    move(kind, next)
  }
  const slider = (kind, label, value, min, max) => ({
    role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-orientation': 'horizontal',
    'aria-valuemin': min, 'aria-valuemax': max, 'aria-valuenow': value, 'aria-valuetext': clock(value, 2),
    onPointerDown: down(kind), onPointerMove: drive, onPointerUp: release,
    onPointerCancel: release, onLostPointerCapture: release, onKeyDown: nudge(kind),
  })

  return <div className="filmstrip" role="group" aria-label="Video timeline">
    <div className="film-track" ref={track}>
      <div className="film-scrub" {...slider('time', 'Playhead', time, 0, duration)}>
        <div className="film-ticks" aria-hidden="true">
          {ticks.map((at, index) => <span key={index} style={{left: pct(at)}}>
            {width * (duration - at) / duration > 34 && <b>{clock(at, step < 1 ? 1 : 0)}</b>}
          </span>)}
        </div>
        <div className="film-frames">
          <canvas ref={canvas} aria-hidden="true"/>
          <i className="film-dim" style={{left: 0, width: pct(start)}}/>
          <i className="film-dim" style={{left: pct(end), right: 0}}/>
          <i className="film-range" style={{left: pct(start), width: pct(end - start)}}/>
        </div>
      </div>
      <div className="film-handle film-start" style={{left: pct(start)}}
        {...slider('start', 'Selection start', start, 0, Math.max(0, end - gap))}/>
      <div className="film-handle film-end" style={{left: pct(end)}}
        {...slider('end', 'Selection end', end, Math.min(duration, start + gap), duration)}/>
      <i className="film-playhead" aria-hidden="true" style={{left: pct(time)}}/>
      {pins.filter(pin => Number.isFinite(pin.at)).map(pin => {
        const label = `Note at ${clock(pin.at, 1)}${pin.needsReview ? ', needs review' : ''}`
        return <button type="button" key={pin.id} className={`film-pin${pin.needsReview ? ' needs-review' : ''}`}
          style={{left: pct(pin.at)}} aria-label={label} title={label}
          onClick={() => onSeek(clamp(pin.at, 0, duration))}/>
      })}
    </div>
  </div>
}
