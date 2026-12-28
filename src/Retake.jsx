import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Circle, FileVideo, Languages, Play, RotateCcw, Square, Video, VolumeX } from 'lucide-react'
import { Modal } from './Modal.jsx'
import { prepareMeaning } from './meaning.mjs'
import { blockedReason, translateTake, translationStatus } from './translateTake.mjs'
import { practiceTake } from './practice.mjs'
import { hosted, validAccess } from './hosted.mjs'
import './retake.css'

const noTranslation = { stage: '', recognition: null, error: '' }

// Notes can still be matched by hand if the local model is unavailable.
function prepareNotes(signal) {
  return new Promise(resolve => {
    signal.addEventListener('abort', resolve, { once: true })
    Promise.resolve().then(prepareMeaning).catch(() => {}).then(resolve)
  })
}

const MAX_MIB = hosted ? 32 : 128
const MAX_BYTES = MAX_MIB * 1024 * 1024
const HOSTED_SECONDS = 90
// Hosted recordings stop early and use a lower bitrate to stay within the server's limits.
const LIMIT = hosted ? HOSTED_SECONDS - 1 : 120
const BITRATE = hosted ? 2_500_000 : 5_000_000
const COUNTDOWN = 3
const cameraPhases = ['opening', 'ready', 'countdown', 'recording', 'finishing']
const tooLarge = `That take is over ${MAX_MIB} MiB. Use a shorter or smaller video.`
const unplayable = 'This browser couldn’t play that video. Try another file or record a take.'

const seconds = value => value.toFixed(2) + ' s'
function clock(value) {
  const hundredths = Math.round(value * 100)
  return Math.floor(hundredths / 6000) + ':' + (hundredths % 6000 / 100).toFixed(2).padStart(5, '0')
}
const elapsedTime = value => Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0')

function release(session) {
  if (!session) return
  clearTimeout(session.limit)
  clearInterval(session.clock)
  if (session.recorder && session.recorder.state !== 'inactive') session.recorder.stop()
  session.stream?.getTracks().forEach(track => track.stop())
  if (session.url) URL.revokeObjectURL(session.url)
}

export default function Retake({ draft, start, end, practice = false, onApply, onClose }) {
  const active = useRef(null)
  const request = useRef(null)
  const output = useRef(null)
  const finished = useRef(false)
  const live = useRef(null)
  const player = useRef(null)
  const joining = useRef(false)
  const [phase, setPhase] = useState(practice ? 'rendering' : 'idle')
  const [count, setCount] = useState(COUNTDOWN)
  const [elapsed, setElapsed] = useState(0)
  const [take, setTake] = useState(null)
  const [playable, setPlayable] = useState(false)
  const [result, setResult] = useState(null)
  const [label, setLabel] = useState('')
  const [error, setError] = useState('')
  const job = useRef(null)
  const [available, setAvailable] = useState(null)
  const [translation, setTranslation] = useState(noTranslation)
  const [editConsent, setEditConsent] = useState(false)
  const [access, setAccess] = useState('')

  useEffect(() => {
    if (practice) return
    const controller = new AbortController()
    translationStatus(controller.signal)
      .then(setAvailable)
      .catch(() => { if (!controller.signal.aborted) setAvailable(false) })
    return () => {
      controller.abort()
      job.current?.abort()
      job.current = null
    }
  }, [])

  function clearTranslation() {
    job.current?.abort()
    job.current = null
    setTranslation(noTranslation)
  }

  async function translate() {
    if (practice || finished.current || phase !== 'result' || !playable || !available || job.current || translation.recognition) return
    const { takeDuration } = result
    if (blockedReason(take.blob, takeDuration) || (hosted && !validAccess(access))) return
    const controller = new AbortController()
    job.current = controller
    setTranslation({ stage: 'sending', recognition: null, error: '' })
    try {
      const recognition = await translateTake(take.blob, takeDuration, controller.signal, access)
      if (job.current !== controller) return
      setTranslation({ stage: 'matching', recognition, error: '' })
      await prepareNotes(controller.signal)
      if (job.current !== controller) return
      setTranslation({ stage: '', recognition, error: '' })
    } catch (err) {
      if (job.current === controller) setTranslation({ stage: '', recognition: null, error: err.message })
    } finally {
      if (job.current === controller) job.current = null
    }
  }

  // A finished translation is kept, so skipping the local step never pays twice.
  function stopTranslation() {
    job.current?.abort()
    job.current = null
    setTranslation(now => ({ ...now, stage: '' }))
  }

  function discardOutput() {
    request.current?.abort()
    request.current = null
    if (output.current) URL.revokeObjectURL(output.current.src)
    output.current = null
  }

  useEffect(() => {
    finished.current = false
    return () => {
      finished.current = true
      release(active.current)
      active.current = null
      discardOutput()
    }
  }, [])

  // Runs after the effect above, whose cleanup aborts this request on unmount.
  useEffect(() => {
    if (practice) startPractice()
  }, [])

  function reset(message = '') {
    release(active.current)
    active.current = null
    discardOutput()
    clearTranslation()
    if (live.current) live.current.srcObject = null
    setEditConsent(false)
    setTake(null)
    setPlayable(false)
    setResult(null)
    setPhase('idle')
    setError(message)
  }

  function close() {
    if (finished.current) return
    finished.current = true
    release(active.current)
    active.current = null
    discardOutput()
    onClose()
  }

  function review(blob, uploaded = false) {
    if (!blob.size) return reset(unplayable)
    if (blob.size > MAX_BYTES) return reset(tooLarge)
    reset()
    const next = { blob, uploaded, url: URL.createObjectURL(blob) }
    active.current = next
    setTake(next)
    setPhase('take')
  }

  function checkTake(video) {
    if (!video.videoWidth) return reset(unplayable)
    if (hosted) {
      const { duration, videoWidth: width, videoHeight: height } = video
      if (Math.max(width, height) > 1920 || Math.min(width, height) > 1080) return reset('That take is larger than 1080p. Choose a smaller video.')
      // Recorded WebM can report an infinite duration, which the server checks instead.
      if (Number.isFinite(duration)) {
        if (duration > HOSTED_SECONDS) return reset('That take is over 90 seconds. Use a shorter video.')
        if (draft.duration - (end - start) + duration > HOSTED_SECONDS) return reset('The edited video would be over 90 seconds. Use a shorter take.')
      }
    }
    setPlayable(true)
  }

  async function enableCamera() {
    reset()
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      return setError('Camera recording is unavailable here. Choose a video instead.')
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

  function countdown() {
    const session = active.current
    let left = COUNTDOWN
    setCount(left)
    setPhase('countdown')
    session.clock = setInterval(() => {
      left -= 1
      if (left) return setCount(left)
      clearInterval(session.clock)
      if (active.current === session) record(session)
    }, 1000)
  }

  function cancelCountdown() {
    clearInterval(active.current?.clock)
    setPhase('ready')
  }

  function stop() {
    const session = active.current
    if (session?.recorder?.state !== 'recording') return
    setPhase('finishing')
    clearInterval(session.clock)
    clearTimeout(session.limit)
    session.recorder.stop()
  }

  function record(session) {
    const failed = () => {
      if (active.current === session) reset('Recording failed. Try again or choose a video.')
    }
    try {
      const recorder = new MediaRecorder(session.stream, { videoBitsPerSecond: BITRATE })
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
      const began = performance.now()
      session.limit = setTimeout(stop, LIMIT * 1000)
      session.clock = setInterval(() => setElapsed(Math.floor((performance.now() - began) / 1000)), 250)
      setElapsed(0)
      setPhase('recording')
    } catch {
      failed()
    }
  }

  function backToTake(message = '') {
    discardOutput()
    setEditConsent(false)
    setResult(null)
    setPhase(practice ? 'failed' : 'take')
    setError(message)
  }

  async function startPractice() {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setError('')
    setPhase('rendering')
    prepareMeaning()
    let clip
    try {
      if (!hosted) {
        const response = await fetch('/practice/retake.mp4', { signal: controller.signal })
        // A missing file can come back as the app's own page.
        if (!response.ok || /^text\//.test(response.headers.get('content-type') ?? '')) throw new Error()
        clip = await response.blob()
      }
      const recognition = await practiceTake()
      if (request.current !== controller) return
      setTranslation({ stage: '', recognition, error: '' })
    } catch {
      if (request.current === controller) backToTake('Couldn’t load the practice take. Please try again.')
      return
    }
    request.current = null
    await render(clip)
  }

  async function render(clip) {
    const prepared = hosted && practice
    if ((!clip && !prepared) || request.current) return
    if (hosted && !practice && !editConsent) return
    if (!prepared && draft.blob.size > MAX_BYTES) return backToTake(`The current video is over the ${MAX_MIB} MiB editing limit.`)
    if (hosted && !practice && draft.duration > HOSTED_SECONDS) return backToTake('The current video is over the 90 second editing limit.')
    const controller = new AbortController()
    request.current = controller
    setError('')
    setPhase('rendering')
    try {
      const response = prepared ? await fetch('/api/practice/splice', { signal: controller.signal }) : await fetch('/api/splice', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-manuscript-edit': '1',
          'x-source-bytes': String(draft.blob.size),
          'x-cut-start': start.toFixed(6),
          'x-cut-end': end.toFixed(6),
          ...(hosted && { 'x-edit-consent': 'yes' }),
        },
        body: new Blob([draft.blob, clip]),
        signal: controller.signal,
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        throw new Error(body?.error || 'Couldn’t build the preview. Please try again.')
      }
      const duration = Number(response.headers.get('x-video-duration'))
      const takeDuration = Number(response.headers.get('x-take-duration'))
      const cutStart = Number(response.headers.get('x-cut-start') ?? NaN)
      const cutEnd = Math.min(draft.duration, Number(response.headers.get('x-cut-end') ?? NaN))
      const bytes = await response.blob()
      if (request.current !== controller) return
      if (!bytes.size || !(duration > 0) || !(takeDuration > 0) || !(cutEnd > cutStart)) throw new Error('The edited video was incomplete. Please try again.')
      const blob = new Blob([bytes], { type: 'video/mp4' })
      request.current = null
      output.current = { blob, src: URL.createObjectURL(blob), duration, takeDuration, start: cutStart, end: cutEnd }
      setPlayable(false)
      setResult(output.current)
      setPhase('result')
    } catch (err) {
      if (request.current !== controller) return
      backToTake(err instanceof TypeError ? hosted
        ? 'Couldn’t reach the Manuscript server. Check your connection and try again.'
        : 'Couldn’t reach the local editor. Check that it’s running and try again.' : err.message)
    }
  }

  const cut = result ?? { start, end }
  const joinStart = Math.max(0, cut.start - 1)
  const joinEnd = result ? Math.min(result.duration, cut.start + result.takeDuration + 1) : 0

  function playJoins() {
    const video = player.current
    if (!video) return
    joining.current = true
    video.currentTime = joinStart
    // Autoplay can be blocked; the controls remain available.
    video.play().catch(() => {})
  }

  function followJoins(event) {
    const video = event.currentTarget
    if (!joining.current || video.seeking || video.currentTime < joinEnd) return
    joining.current = false
    video.pause()
  }

  function apply() {
    const edited = output.current
    if (finished.current || phase !== 'result' || !playable || !edited || job.current) return
    finished.current = true
    output.current = null
    release(active.current)
    active.current = null
    onApply({ ...edited, label: label.trim(), recognition: translation.recognition })
  }

  const camera = cameraPhases.includes(phase)
  const recording = phase === 'recording'
  const rendering = phase === 'rendering'
  const translating = !!translation.stage
  const phrases = translation.recognition?.segments ?? []
  const blocked = practice || !result ? '' : blockedReason(take.blob, result.takeDuration)
    || (available === false ? 'Sign-Speak isn’t set up here. You can still apply this take.' : '')
  const change = result ? result.duration - draft.duration : 0
  const changeText = Math.abs(change) < 0.005 ? 'Same length' : (change > 0 ? '+' : '−') + seconds(Math.abs(change))

  return (
    <Modal title="Replace selection" onClose={close} className="retake-dialog">
      <div className="retake">
        <dl className="retake-facts">
          <div><dt>Selected</dt><dd>{clock(cut.start)}<ArrowRight size={13} aria-label="to" />{clock(cut.end)}</dd></div>
          <div><dt>Old length</dt><dd>{seconds(cut.end - cut.start)}</dd></div>
          {result && <div className="retake-new"><dt>New length</dt><dd>{seconds(result.takeDuration)}</dd></div>}
          {result && <div className="retake-new"><dt>Full video</dt><dd>{clock(result.duration)} <small>{changeText}</small></dd></div>}
        </dl>
        <div className="retake-stage">
          {phase === 'idle' && <div className="retake-empty">
            <p>Record a new take or choose a video to replace this selection.</p>
            <div className="row">
              <button className="btn primary" onClick={enableCamera}><Video size={17} />Record take</button>
              <label className="btn retake-file"><FileVideo size={17} />Choose video
                <input type="file" aria-label="Replacement video" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                  // Dismissing the file picker must not also close the dialog.
                  onCancel={event => event.stopPropagation()}
                  onChange={event => {
                    const file = event.target.files[0]
                    event.target.value = ''
                    if (!file) return
                    if (/\.(mp4|webm|mov)$/i.test(file.name)) review(file, true)
                    else setError('Choose an MP4, WebM or MOV video.')
                  }} />
              </label>
            </div>
            <small>MP4, WebM or MOV · up to {MAX_MIB} MiB{hosted && ', 90 seconds and 1080p. The current and edited videos have the same limits.'}</small>
          </div>}
          <video ref={live} hidden={!camera} muted playsInline autoPlay aria-label="Live camera preview"
            onPlaying={() => setPhase(now => now === 'opening' ? 'ready' : now)} />
          {phase === 'countdown' && <div className="retake-count" role="status">{count}</div>}
          {take && !result && <video key={take.url} src={take.url} controls muted playsInline preload="auto" aria-label="Replacement take"
            onLoadedData={event => checkTake(event.currentTarget)}
            onError={() => reset(unplayable)} />}
          {rendering && <div className="retake-busy" role="status">{hosted && practice ? 'Loading the sample edit…' : 'Building preview…'}</div>}
          {result && <video key={result.src} ref={player} src={result.src} controls playsInline preload="auto" aria-label="Edited video preview"
            onLoadedData={() => { setPlayable(true); playJoins() }} onTimeUpdate={followJoins}
            onSeeking={event => {
              const at = event.currentTarget.currentTime
              if (at < joinStart - 0.1 || at > joinEnd + 0.1) joining.current = false
            }}
            onError={() => backToTake('This browser couldn’t play the edited video. Please try again.')} />}
        </div>
        {phase === 'ready' && <p className="muted">Keep your face and both hands in the frame.</p>}
        {!practice && (take || result) && <>
          <label className="retake-label"><span>New passage label <small>Optional</small></span>
            <input className="field" value={label} maxLength="200" placeholder="Your own description"
              disabled={rendering} onChange={event => setLabel(event.target.value)} />
          </label>
          <p className="retake-audio"><VolumeX size={16} />{result
            ? 'Check the sound across both joins before applying.'
            : take.uploaded ? 'Audio from this video may not be kept. Check the sound in the preview.'
              : 'This take has no sound. The replaced section may be silent.'}</p>
        </>}
        {hosted && !practice && phase === 'take' && <label className="retake-edit-consent">
          <input type="checkbox" checked={editConsent} onChange={event => setEditConsent(event.target.checked)} />
          <span>I agree to send the entire current draft and this take, including any audio, to the Manuscript server to build this preview.
            They are processed temporarily and deleted after the job.</span>
        </label>}
        {practice && phase === 'result' && <section className="retake-translate retake-reference" aria-label="Reference captions">
          <div><strong>Reference captions</strong>
            <small>{hosted && 'Pre-rendered sample. '}Adapted from 2M-Flores-ASL. No live translation or upload.</small></div>
          <ol tabIndex={0} aria-label="Reference phrases">
            {phrases.map((phrase, i) => <li key={i}>{phrase.text}</li>)}
          </ol>
        </section>}
        {!practice && phase === 'result' && <section className="retake-translate" aria-label="Take translation">
          <div className="retake-translate-row">
            <div role="status">{translation.stage === 'sending' ? 'Translating this take… This can take up to 4 minutes. Canceling may still use credits.'
              : translation.stage === 'matching' ? 'Translated. Getting ready to match notes on this device…'
                : translation.recognition?.timed === false ? <><strong>Translated without usable timing</strong>
                  <small>Sign-Speak responded, but didn’t give usable phrase times. The whole take will be offered for review.</small></>
                : phrases.length ? <strong>{phrases.length} translated {phrases.length === 1 ? 'phrase' : 'phrases'}</strong>
                  : blocked ? <small id="retake-consent">{blocked}</small>
                    : <div id="retake-consent"><strong>Optional Sign-Speak translation</strong>
                      <small>Only this take and its audio go to Sign-Speak. Notes stay here. Translation uses credits and Sign-Speak may retain a copy. {hosted && 'The take passes through the Manuscript server. '}Click to confirm you have permission.</small></div>}</div>
            {translating
              ? <button className="btn small" onClick={stopTranslation}>{translation.stage === 'sending' ? 'Cancel translation' : 'Skip'}</button>
              : !phrases.length && <button className="btn small" aria-describedby="retake-consent"
                disabled={!available || !!blocked || !playable || (hosted && !validAccess(access))} onClick={event => { if (event.detail < 2) translate() }}>
                <Languages size={15} />{translation.error ? 'Try again' : 'Translate this take'}</button>}
          </div>
          {hosted && available && !blocked && !phrases.length && <label className="retake-label"><span>Reviewer access code</span>
            <input className="field" type="password" placeholder="32-character code" required autoComplete="off" spellCheck={false} disabled={translating}
              value={access} onChange={event => setAccess(event.target.value)} />
          </label>}
          {phrases.length > 0 && <ol tabIndex={0} aria-label="Translated phrases">
            {phrases.map((phrase, i) => <li key={i}>{phrase.text}</li>)}
          </ol>}
          {translation.error && <p className="error" role="alert">{translation.error} Trying again may use more credits. You can also apply without a translation.</p>}
        </section>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row retake-actions">
          {recording || phase === 'finishing'
            ? <span className="retake-clock"><Circle size={10} fill="currentColor" />
              <span role="timer" aria-label="Recording time">{elapsedTime(elapsed)} / {elapsedTime(LIMIT)}</span></span>
            : <button className="btn ghost" onClick={close}>Cancel</button>}
          {phase === 'opening' && <span role="status">Opening camera…</span>}
          {(phase === 'opening' || phase === 'ready') && <button className="btn" onClick={() => reset()}><ArrowLeft size={16} />Back</button>}
          {phase === 'ready' && <button className="btn primary" onClick={countdown}><Circle size={14} fill="currentColor" />Start recording</button>}
          {phase === 'countdown' && <button className="btn" onClick={cancelCountdown}>Stop countdown</button>}
          {(recording || phase === 'finishing') && <button className="btn primary" disabled={!recording} onClick={stop}><Square size={14} fill="currentColor" />Stop</button>}
          {phase === 'take' && <>
            <button className="btn" onClick={take.uploaded ? () => reset() : enableCamera}><RotateCcw size={16} />{take.uploaded ? 'Choose again' : 'Retake'}</button>
            <button className="btn primary" disabled={!playable || (hosted && !editConsent)} onClick={() => render(take.blob)}><Play size={16} />Preview replacement</button>
          </>}
          {phase === 'failed' && <button className="btn primary" onClick={startPractice}><RotateCcw size={16} />Try again</button>}
          {rendering && !practice && <button className="btn" onClick={() => backToTake()}><ArrowLeft size={16} />Back</button>}
          {phase === 'result' && <>
            {!practice && <button className="btn" disabled={translating} onClick={() => backToTake()}><ArrowLeft size={16} />Back</button>}
            <button className="btn" disabled={!playable} onClick={playJoins}><RotateCcw size={16} />Replay joins</button>
            <button className="btn primary" disabled={!playable || translating} onClick={apply}><Check size={17} />Apply replacement</button>
          </>}
        </div>
      </div>
    </Modal>
  )
}
