import { useEffect, useRef, useState } from 'react'
import { Captions, Film, X } from 'lucide-react'
import { Modal } from './Modal.jsx'
import { names } from './review.mjs'
import { parseCaptions, recognitionSegments } from './captions.mjs'
import { hosted, validAccess } from './hosted.mjs'
import OriginalRecorder from './OriginalRecorder.jsx'
import './import.css'

const types = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }

function videoType(file) {
  const extension = /\.(mp4|mov|webm)$/i.exec(file.name)?.[1].toLowerCase()
  return types[extension]
}

const limits = {
  local: {
    seconds: 600, bytes: 128 * 1024 ** 2,
    long: 'Choose a video up to 10 minutes long.',
    file: 'Choose a non-empty MP4, WebM or MOV up to 128 MiB.',
  },
  cloud: {
    seconds: 90, bytes: 32 * 1024 ** 2,
    long: 'Sign-Speak translates videos up to 90 seconds long. Add captions or review as one passage.',
    file: 'Sign-Speak translates non-empty MP4, WebM or MOV files up to 32 MiB. Add captions or review as one passage.',
  },
}
const maxCaptions = 2 * 1024 ** 2
const maxTitle = 120

function videoDuration(src, signal, limit) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    const timer = setTimeout(fail, 15000)
    function finish(error) {
      const duration = video.duration
      clearTimeout(timer)
      signal.removeEventListener('abort', fail)
      video.onloadeddata = video.onseeked = video.onerror = null
      video.removeAttribute('src')
      video.load()
      if (error) reject(new Error(error))
      else resolve(duration)
    }
    function fail() { finish('This browser could not play the video. Try an H.264 MP4.') }
    function check() {
      if (video.duration > limit.seconds && video.currentTime > limit.seconds) return finish(limit.long)
      if (!video.videoWidth || !Number.isFinite(video.duration) || video.duration <= 0) return fail()
      finish(video.duration > limit.seconds ? limit.long : null)
    }
    video.onloadeddata = () => {
      if (video.duration !== Infinity) return check()
      // A WebM recording can omit duration until the player reaches its end.
      video.onseeked = check
      video.currentTime = limit.seconds + 1
    }
    signal.addEventListener('abort', fail, { once: true })
    video.onerror = fail
    video.muted = video.playsInline = true
    video.preload = 'auto'
    video.src = src
  })
}

async function translate(file, signal, access) {
  const response = await fetch('/api/recognize', {
    method: 'POST', body: file, signal,
    headers: { 'Content-Type': videoType(file), 'X-ASL-Consent': 'yes',
      ...(hosted && { 'x-manuscript-access': access.trim() }) },
  })
  const result = await response.json()
  if (!response.ok || result.error) throw new Error(result.error || 'Sign-Speak could not translate this video.')
  return result
}

function Picker({ side, file, captions = false, disabled = false, onChange }) {
  const field = captions ? 'captions' : 'video'
  const name = names[side] + ' ' + field
  return (
    <div className="import-file">
      <label title={file?.name}>
        {captions ? <Captions /> : <Film />}
        <span>{file?.name || (captions ? 'Add captions (optional)' : 'Choose ' + name.toLowerCase())}</span>
        <input type="file" disabled={disabled} accept={captions ? '.vtt,.srt' : '.mp4,.mov,.webm'} aria-label={name}
          onChange={e => {
            const selected = e.target.files[0]
            if (selected) onChange(side, field, selected)
            e.target.value = ''
          }} />
      </label>
      {file && <button className="icon" type="button" aria-label={'Remove ' + name}
        onClick={() => onChange(side, field, null)}><X /></button>}
    </div>
  )
}

export default function NewComparison({ current, onClose, onReady }) {
  const [files, setFiles] = useState({ a: {}, b: {} })
  const keep = !!current
  const [mode, setMode] = useState('local')
  const [live, setLive] = useState(null)
  const [consent, setConsent] = useState(false)
  const [access, setAccess] = useState('')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [recording, setRecording] = useState(false)
  const request = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/status', { signal: controller.signal })
      .then(response => response.ok ? response.json() : {})
      .then(data => setLive(data.live === true))
      .catch(() => { if (!controller.signal.aborted) setLive(false) })
    return () => {
      controller.abort()
      request.current?.abort()
    }
  }, [])

  const sides = keep ? ['b'] : ['a', 'b']
  const chosen = sides.filter(side => files[side].video)
  const complete = !!files[sides[0]].video && sides.every(side => files[side].video || !files[side].captions)
  const missing = chosen.filter(side => !files[side].captions && !files[side].translation)
  const cloud = mode === 'cloud' && missing.length > 0
  const ready = complete && !recording && (!cloud || (live && consent && (!hosted || validAccess(access))))

  function close() {
    request.current?.abort()
    onClose()
  }

  function choose(side, field, file) {
    const draft = field === 'video' && files[side].video ? {} : files[side]
    setFiles({ ...files, [side]: { ...draft, [field]: file } })
    setError('')
    setConsent(false)
  }

  async function compare(event) {
    event.preventDefault()
    if (!ready || request.current) return
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    const project = keep ? { title: current.title, a: current.a, b: null } : {
      title: (event.currentTarget.elements.projectTitle.value.trim() || files.a.video.name.replace(/\.[^.]+$/, '').trim())
        .slice(0, maxTitle).trim(),
      a: null, b: null,
    }
    const urls = []
    let side
    setError('')
    try {
      if (!keep && !project.title) throw new Error('Enter a project title.')
      // Finish every local check before uploading either draft.
      for (side of chosen) {
        setProgress('Checking ' + names[side].toLowerCase() + '…')
        const { video, captions, translation } = files[side]
        const limit = cloud && missing.includes(side) ? limits.cloud : limits.local
        if (!videoType(video) || !video.size || video.size > limit.bytes) throw new Error(limit.file)
        if (captions?.size > maxCaptions) throw new Error('Choose a caption file up to 2 MiB.')
        const src = URL.createObjectURL(video)
        urls.push(src)
        const duration = await videoDuration(src, signal, limit)
        project[side] = { src, blob: video, duration,
          source: captions ? 'captions' : translation || cloud ? 'sign-speak' : 'local' }
        if (captions) project[side].segments = parseCaptions(await captions.text(), duration)
        else if (translation) project[side].segments = translation
        else if (!cloud) project[side].segments = [{ start: 0, end: duration, text: 'Full video' }]
        signal.throwIfAborted()
      }
      for (side of cloud ? missing : []) {
        setProgress('Translating ' + names[side].toLowerCase() + '…')
        const { video } = files[side]
        const result = await translate(video, signal, access)
        signal.throwIfAborted()
        const translation = recognitionSegments(result, project[side].duration)
        project[side].segments = translation
        // A later failure should not charge again for the first successful draft.
        const key = side
        setFiles(prev => ({ ...prev, [key]: { ...prev[key], translation } }))
      }
      onReady(project, keep)
      urls.length = 0 // The review now owns these URLs.
    } catch (err) {
      if (!signal.aborted) {
        setError((names[side] ? names[side] + ' · ' : '') + err.message)
        setConsent(false)
      }
    } finally {
      urls.forEach(src => URL.revokeObjectURL(src))
      request.current = null
      if (!signal.aborted) setProgress('')
    }
  }

  return (
    <Modal title={keep ? 'Add revision' : 'New project'} onClose={close} className="import-dialog">
      <form className="stack" onSubmit={compare}>
        {keep ? <p className="muted">Add a revision to <strong>{current.title}</strong>. The original and all notes stay as they are.</p> : (
          <label className="import-title">Project title
            <input className="field" name="projectTitle" maxLength={maxTitle} disabled={!!progress} placeholder="Use original filename" />
          </label>
        )}
        <p className="muted">MP4, WebM or MOV, up to {cloud ? '90 seconds and 32 MiB each to translate, or 10 minutes and 128 MiB with captions' : '10 minutes and 128 MiB each'}.{hosted && ' To edit a video here, keep it within 90 seconds, 32 MiB and 1080p.'}</p>
        <fieldset className="import-source" disabled={!!progress}>
          <legend>{names[sides[0]]} <small>Required</small></legend>
          <Picker side={sides[0]} file={files[sides[0]].video} disabled={recording} onChange={choose} />
          {!keep && !files.a.video && <OriginalRecorder onActive={setRecording}
            onUse={file => choose('a', 'video', file)} />}
          <Picker side={sides[0]} file={files[sides[0]].captions} captions onChange={choose} />
        </fieldset>
        {!keep && (
          <details className="import-second">
            <summary>Add a second version <small>Optional</small></summary>
            <fieldset className="import-source" disabled={!!progress}>
              <legend className="muted">Already have an edited version? Add it now, or do it later.</legend>
              <Picker side="b" file={files.b.video} onChange={choose} />
              <Picker side="b" file={files.b.captions} captions onChange={choose} />
            </fieldset>
          </details>
        )}
        {missing.length > 0 && (
          <fieldset className="import-mode" disabled={!!progress}>
            <legend>Without captions</legend>
            <label className="import-check">
              <input type="radio" name="mode" checked={mode === 'local'}
                onChange={() => { setMode('local'); setConsent(false); setError('') }} />
              <span>Review as one passage <small>{hosted ? 'Creating the project uploads nothing' : 'Stays on this device'}</small></span>
            </label>
            <label className="import-check">
              <input type="radio" name="mode" checked={mode === 'cloud'} disabled={!live}
                onChange={() => { setMode('cloud'); setConsent(false); setError('') }} />
              <span>Translate with Sign-Speak <small>{live === false ? 'Unavailable' : 'Uploads video, uses credits'}</small></span>
            </label>
          </fieldset>
        )}
        {hosted && complete && cloud && live && <label className="import-title">Reviewer access code
          <input className="field" type="password" placeholder="32-character code" required autoComplete="off" spellCheck={false} disabled={!!progress}
            value={access} onChange={e => setAccess(e.target.value)} />
        </label>}
        {progress ? <p role="status">{progress}</p> : complete && cloud && live ? (
          <label className="import-check import-consent">
            <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
            <span>I have permission to send {missing.map(side => names[side]).join(' and ')} to Sign-Speak for translation, including any audio.
              This uses credits. Sign-Speak may retain the video or use it for training.
              Without timestamps, the full clip becomes one passage. {hosted ? 'The video passes through the Manuscript server. Add VTT or SRT to skip translation.' : 'Add VTT or SRT to keep a video local.'}</span>
          </label>
        ) : <p className="muted">
          {files.b.captions && !files.b.video ? 'Choose a revision video to go with its captions.' :
            'Optional VTT or SRT captions split a video into passages, up to 200 and 2 MiB each.'}
        </p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row import-actions">
          <button className="btn ghost" type="button" onClick={close}>Cancel</button>
          <button className="btn primary" type="submit" disabled={!ready || !!progress}>
            {cloud ? 'Translate & ' : ''}{keep ? (cloud ? 'add revision' : 'Add revision') : (cloud ? 'create project' : 'Create project')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
