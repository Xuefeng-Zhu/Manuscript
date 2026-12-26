import React, { useEffect, useRef, useState } from 'react'
import { Check, Circle, FileVideo, RotateCcw, Square, Video } from 'lucide-react'
import { Modal } from './Modal.jsx'
import './signnote.css'

const MAX_BYTES = 24 * 1024 * 1024
const LIMIT = 30
const tooLarge = 'Choose a smaller video or record a shorter note. The limit is 24 MiB.'
const unplayable = 'This browser couldn’t play that video. Try another file or record a note.'

function release(session) {
  if (!session) return
  clearTimeout(session.limit)
  clearInterval(session.clock)
  if (session.recorder?.state === 'recording') session.recorder.stop()
  session.stream?.getTracks().forEach(track => track.stop())
  if (session.url) URL.revokeObjectURL(session.url)
}

export default function SignNote({ onClose, onSave }) {
  const active = useRef(null)
  const live = useRef(null)
  const input = useRef(null)
  const [phase, setPhase] = useState('idle')
  const [elapsed, setElapsed] = useState(0)
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => () => {
    release(active.current)
    active.current = null
  }, [])

  function reset(message = '') {
    release(active.current)
    active.current = null
    live.current.srcObject = null
    setPhase('idle')
    setPreview(null)
    setError(message)
  }

  function review(blob) {
    if (!blob.size) return reset(unplayable)
    if (blob.size > MAX_BYTES) return reset(tooLarge)
    reset()
    const note = { blob, url: URL.createObjectURL(blob) }
    active.current = note
    setPreview(note)
    setPhase('checking')
  }

  async function enableCamera() {
    reset()
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      return setError('Camera recording is unavailable here. Choose a video from this device.')
    }
    const session = {}
    active.current = session
    setPhase('opening')
    try {
      session.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      // Permission may arrive after the dialog was closed.
      if (active.current !== session) return release(session)
      session.stream.getVideoTracks()[0].onended = () => {
        if (active.current === session) reset('Camera disconnected. Please try again.')
      }
      live.current.srcObject = session.stream
    } catch (err) {
      if (active.current === session) reset(err.name === 'NotAllowedError'
        ? 'Allow camera access in your browser or choose a video.'
        : 'Couldn’t open the camera. Check your device or choose a video.')
    }
  }

  function stop() {
    const session = active.current
    if (session?.recorder?.state !== 'recording') return
    setPhase('finishing')
    clearInterval(session.clock)
    clearTimeout(session.limit)
    session.recorder.stop()
  }

  function record() {
    const session = active.current
    const failed = () => {
      if (active.current === session) reset('Recording failed. Try again or choose a video.')
    }
    try {
      const recorder = new MediaRecorder(session.stream, { videoBitsPerSecond: 2_500_000 })
      session.recorder = recorder
      const chunks = []
      let size = 0
      recorder.onerror = failed
      recorder.ondataavailable = ({ data }) => {
        if (active.current !== session) return
        size += data.size
        if (size > MAX_BYTES) return reset(tooLarge)
        if (data.size) chunks.push(data)
      }
      recorder.onstop = () => {
        if (active.current === session) review(new Blob(chunks, { type: chunks[0]?.type || recorder.mimeType }))
      }
      recorder.start(250)
      const start = performance.now()
      session.limit = setTimeout(stop, LIMIT * 1000)
      session.clock = setInterval(() => setElapsed(Math.floor((performance.now() - start) / 1000)), 250)
      setElapsed(0)
      setPhase('recording')
    } catch {
      failed()
    }
  }

  const recording = phase === 'recording'
  return (
    <Modal title="Sign a note" onClose={onClose}>
      <div className="stack signnote">
        {phase === 'idle' && <>
          <p>Record up to 30 seconds without sound, or choose a video up to 24 MiB. Your note stays on this device.</p>
          <div className="row signnote-actions">
            <button className="btn primary" onClick={enableCamera}><Video size={17} />Enable camera</button>
            <button className="btn" onClick={() => input.current.click()}><FileVideo size={17} />Choose video</button>
            <input hidden type="file" accept="video/*" ref={input} onChange={event => {
              const file = event.target.files[0]
              event.target.value = ''
              if (file) review(file)
            }} />
          </div>
        </>}
        <video ref={live} hidden={phase === 'idle' || !!preview} muted playsInline autoPlay
          aria-label="Live camera preview" onPlaying={() => {
            if (phase === 'opening') setPhase('ready')
          }} onError={() => { if (active.current?.stream) reset('Unable to preview the camera. Choose a video instead.') }} />
        {phase === 'opening' && <div className="row signnote-actions">
          <span role="status">Opening camera…</span>
          <button className="btn ghost" onClick={() => reset()}>Cancel</button>
        </div>}
        {phase === 'ready' && <>
          <p className="muted">Keep your face and both hands in the frame.</p>
          <div className="row signnote-actions">
            <button className="btn ghost" onClick={() => reset()}>Turn off camera</button>
            <button className="btn primary" onClick={record}><Circle size={14} fill="currentColor" />Start recording</button>
          </div>
        </>}
        {(recording || phase === 'finishing') && <div className="row signnote-actions">
          <span role="status">{recording ? 'Recording' : 'Preparing preview…'}</span>
          <span className="signnote-clock" role="timer">0:{String(elapsed).padStart(2, '0')} / 0:{LIMIT}</span>
          <button className="btn primary" disabled={!recording} onClick={stop}><Square size={14} fill="currentColor" />Stop</button>
        </div>}
        {preview && <>
          <video src={preview.url} controls muted playsInline preload="auto" aria-label="Review signed note"
            onLoadedData={event => event.currentTarget.videoWidth ? setPhase('review') : reset(unplayable)}
            onError={() => reset(unplayable)} />
          {preview.blob instanceof File && <p className="muted">The original video will be saved, including any audio.</p>}
          <div className="row signnote-actions">
            <button className="btn" onClick={preview.blob instanceof File ? () => reset() : enableCamera}>
              <RotateCcw size={16} />{preview.blob instanceof File ? 'Choose again' : 'Retake'}
            </button>
            <button className="btn primary" disabled={phase !== 'review'} onClick={() => onSave(preview.blob)}>
              <Check size={17} />Save note
            </button>
          </div>
        </>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
