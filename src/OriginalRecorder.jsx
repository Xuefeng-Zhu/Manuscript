import { useEffect, useRef, useState } from 'react'
import { Check, Circle, RotateCcw, Square, Video } from 'lucide-react'

// Stop just short of the import limits so a full-length recording still passes validation.
const LIMIT = 595
const MAX_BYTES = 126 * 1024 ** 2
const formats = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']

const clock = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')

function release(session) {
  if (!session) return
  clearInterval(session.clock)
  if (session.recorder && session.recorder.state !== 'inactive') session.recorder.stop()
  session.stream?.getTracks().forEach(track => track.stop())
  if (session.url) URL.revokeObjectURL(session.url)
}

export default function OriginalRecorder({ onActive, onUse }) {
  const active = useRef(null)
  const live = useRef(null)
  const [phase, setPhase] = useState('idle')
  const [elapsed, setElapsed] = useState(0)
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => () => {
    release(active.current)
    active.current = null
    onActive(false)
  }, [])

  useEffect(() => { onActive(phase !== 'idle') }, [phase])

  function reset(message = '') {
    release(active.current)
    active.current = null
    if (live.current) live.current.srcObject = null
    setPhase('idle')
    setPreview(null)
    setElapsed(0)
    setError(message)
  }

  async function openCamera() {
    reset()
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      return setError('Camera recording is unavailable here. Choose a video file instead.')
    }
    const session = {}
    active.current = session
    setPhase('opening')
    try {
      session.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      })
      // Permission may arrive after the recorder was closed.
      if (active.current !== session) return release(session)
      session.stream.getVideoTracks()[0].onended = () => {
        if (active.current !== session) return
        // Keep what was already recorded when the camera drops out.
        if (session.recorder) stop()
        else reset('Camera disconnected. Please try again.')
      }
      live.current.srcObject = session.stream
    } catch (err) {
      if (active.current === session) reset(err.name === 'NotAllowedError'
        ? 'Allow camera access in your browser, or choose a video file.'
        : 'Couldn’t open the camera. Check your device, or choose a video file.')
    }
  }

  function stop() {
    const session = active.current
    if (!session?.recorder || session.stopping) return
    session.stopping = true
    clearInterval(session.clock)
    setPhase('finishing')
    if (session.recorder.state !== 'inactive') session.recorder.stop()
  }

  function review(chunks, mimeType) {
    const type = /mp4/i.test(chunks[0]?.type || mimeType) ? 'mp4' : 'webm'
    const file = new File(chunks, 'Recorded original.' + type, { type: 'video/' + type })
    if (!file.size) return reset('Nothing was recorded. Please try again.')
    reset()
    const take = { file, url: URL.createObjectURL(file) }
    active.current = take
    setPreview(take)
    setPhase('checking')
  }

  function record() {
    const session = active.current
    const failed = () => {
      if (active.current === session) reset('Recording failed. Try again, or choose a video file.')
    }
    try {
      const mimeType = formats.find(type => MediaRecorder.isTypeSupported(type))
      // This bitrate keeps a full-length recording under the file size limit.
      const recorder = new MediaRecorder(session.stream, { ...(mimeType && { mimeType }), videoBitsPerSecond: 1_600_000 })
      const chunks = []
      let size = 0
      recorder.onerror = failed
      recorder.ondataavailable = ({ data }) => {
        if (active.current !== session || !data.size) return
        chunks.push(data)
        size += data.size
        if (size > MAX_BYTES) stop()
      }
      recorder.onstop = () => {
        if (active.current === session) review(chunks, recorder.mimeType)
      }
      recorder.start(1000)
      session.recorder = recorder
      const start = performance.now()
      session.clock = setInterval(() => {
        const seconds = Math.floor((performance.now() - start) / 1000)
        setElapsed(Math.min(seconds, LIMIT))
        if (seconds >= LIMIT) stop()
      }, 250)
      setPhase('recording')
    } catch {
      failed()
    }
  }

  const unplayable = 'This browser couldn’t play the recording. Try again, or choose a video file.'
  const recording = phase === 'recording'
  return (
    <div className="recorder">
      {phase === 'idle' && <button className="btn" type="button" onClick={openCamera}><Video size={17} />Record original</button>}
      <video ref={live} hidden={phase === 'idle' || !!preview} muted playsInline autoPlay aria-label="Live camera preview"
        onPlaying={() => setPhase(now => now === 'opening' ? 'ready' : now)} />
      {phase === 'opening' && <div className="row recorder-actions">
        <span role="status">Opening camera…</span>
        <button className="btn small" type="button" onClick={() => reset()}>Cancel</button>
      </div>}
      {phase === 'ready' && <div className="row recorder-actions">
        <span className="muted">Up to 10 minutes, no sound</span>
        <button className="btn small" type="button" onClick={() => reset()}>Turn off camera</button>
        <button className="btn primary" type="button" onClick={record}><Circle size={14} fill="currentColor" />Start recording</button>
      </div>}
      {(recording || phase === 'finishing') && <div className="row recorder-actions">
        <span role="status">{recording ? 'Recording' : 'Preparing preview…'}</span>
        <span className="recorder-clock" role="timer">{clock(elapsed)}</span>
        <button className="btn small" type="button" onClick={() => reset()}>Discard</button>
        <button className="btn primary" type="button" disabled={!recording} onClick={stop}><Square size={14} fill="currentColor" />Stop</button>
      </div>}
      {preview && <>
        <video src={preview.url} controls muted playsInline preload="auto" aria-label="Review recorded original"
          onLoadedData={e => e.currentTarget.videoWidth ? setPhase('review') : reset(unplayable)}
          onError={() => reset(unplayable)} />
        <div className="row recorder-actions">
          <button className="btn small" type="button" onClick={() => reset()}>Discard</button>
          <button className="btn small" type="button" onClick={openCamera}><RotateCcw size={15} />Retake</button>
          <button className="btn primary" type="button" disabled={phase !== 'review'}
            onClick={() => { onUse(preview.file); reset() }}><Check size={17} />Use recording</button>
        </div>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
