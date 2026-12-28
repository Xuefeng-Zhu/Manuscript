import { useEffect, useMemo, useRef, useState } from 'react'
import { listBooks, readBook, saveBook, releaseBook, removeBook, renameBook } from './library.mjs'
import { backupBook, restoreBook } from './archive.mjs'
import { carryNotes } from './review.mjs'
import { editedVersion } from './splice.mjs'
import { isPractice, loadPractice } from './practice.mjs'
import Desk from './Desk.jsx'
import Library from './Library.jsx'
import { Modal } from './Modal.jsx'
import NewComparison from './NewComparison.jsx'

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)
const reason = (message, err) => message + (err?.message ? ' ' + err.message : '')

function revision(b, details) {
  return { id: crypto.randomUUID(), createdAt: Date.now(), b: b ?? null, notes: [], ...details }
}

// Only timing for the original still applies when the revision is replaced.
function carryTiming(timing) {
  if (!timing) return undefined
  const manual = Object.entries(timing.manual ?? {}).filter(([key]) => key.startsWith('a:'))
  return {
    ...(timing.padding && { padding: { ...timing.padding } }),
    manual: Object.fromEntries(manual.map(([key, span]) => [key, { ...span }])),
  }
}

// Replaced spans in this version since its last whole import. Later edits shift
// or trim the earlier spans.
function retakes(versions, version) {
  let spans = []
  const edits = [], visited = new Set()
  for (let v = version; v?.edit && !visited.has(v.id); v = versions.find(p => p.id === v.edit.parentId)) {
    visited.add(v.id)
    edits.unshift(v.edit)
  }
  for (const { start, end, takeDuration } of edits) {
    const shift = takeDuration - (end - start)
    spans = spans.flatMap(span => [
      { start: span.start, end: Math.min(span.end, start) },
      { start: Math.max(span.start, end) + shift, end: span.end + shift },
    ]).filter(span => span.end > span.start)
    spans.push({ start, end: start + takeDuration })
  }
  return spans
}

// Writes never overlap. Each pass saves the latest book, including edits made
// while the previous pass was running.
function useAutosave() {
  const [book, setBook] = useState(null)
  const [status, setStatus] = useState('Saved')
  const [failure, setFailure] = useState('')
  const latest = useRef(null)
  const edits = useRef(0)
  const saved = useRef(0)
  const running = useRef(null)
  const timer = useRef(null)
  const dirty = () => edits.current !== saved.current

  async function drain() {
    try {
      while (dirty()) {
        const pass = edits.current
        await saveBook(latest.current)
        saved.current = Math.max(saved.current, pass)
      }
      setStatus('Saved')
      setFailure('')
      return true
    } catch (err) {
      setStatus('Not saved')
      setFailure(reason('Your latest changes are not saved.', err))
      return false
    }
  }

  function flush() {
    clearTimeout(timer.current)
    if (running.current) return running.current
    if (!dirty()) return Promise.resolve(true)
    setStatus('Saving…')
    running.current = drain().finally(() => { running.current = null })
    return running.current
  }

  function change(update, delay = 300) {
    latest.current = { ...update(latest.current), updatedAt: Date.now() }
    edits.current++
    setBook(latest.current)
    setStatus('Saving…')
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, delay)
  }

  // Replace the open book. Callers flush first, unless discarding on purpose.
  function load(next) {
    clearTimeout(timer.current)
    latest.current = next
    saved.current = edits.current
    setBook(next)
    setStatus('Saved')
    setFailure('')
  }

  useEffect(() => {
    const hidden = () => { if (document.visibilityState === 'hidden') flush() }
    const leaving = e => {
      if (!dirty()) return
      flush()
      e.preventDefault()
      e.returnValue = ''
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', flush)
    window.addEventListener('beforeunload', leaving)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', leaving)
      flush()
    }
  }, [])

  return { book, latest, status, failure, change, flush, load }
}

export default function Studio({ Review, onSample, onWhole }) {
  const { book, latest, status, failure, change, flush, load } = useAutosave()
  const [books, setBooks] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [comparing, setComparing] = useState(false)
  // A replacement that could not be applied, kept so it can be tried again.
  const [unapplied, setUnapplied] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const busy = useRef(false)
  // Last undone child of each version, kept for this session only.
  const undone = useRef(new Map())

  // One library action at a time, so two books can never open together.
  async function run(message, task) {
    if (busy.current) return
    busy.current = true
    setLoading(true)
    setError('')
    try {
      await task()
    } catch (err) {
      setError(reason(message, err))
    } finally {
      busy.current = false
      setLoading(false)
    }
  }
  const refresh = async () => setBooks(await listBooks())
  const showLibrary = () => run('Could not load your projects.', refresh)
  useEffect(() => { showLibrary() }, [])

  async function read(id) {
    const found = await readBook(id)
    if (!found) throw new Error('This project no longer exists.')
    return found
  }
  const openBook = id => run('Could not open this project.', async () => load(await read(id)))
  const listed = id => books.find(b => b.id === id)?.revision
  // After a conflict, show what the other tab changed along with the error.
  async function update(task) {
    try {
      await task()
    } catch (err) {
      if (err?.name === 'ConflictError') await refresh().catch(() => {})
      throw err
    }
    await refresh()
  }
  const deleteBook = id => run('Could not delete this project.', () => update(() => removeBook(id, listed(id))))
  const rename = (id, title) => run('Could not rename this project.', async () => {
    if (!title.trim()) return
    await update(() => renameBook(id, title.trim(), listed(id)))
  })
  const backup = id => run('Could not back up this project.', async () => {
    const found = await read(id)
    try { await backupBook(found) } finally { releaseBook(found) }
  })
  const importFile = file => run('Could not restore this backup.', async () => {
    const restored = await restoreBook(file)
    try {
      await saveBook(restored)
    } catch (err) {
      releaseBook(restored)
      throw err
    }
    load(restored)
  })
  const startPractice = () => run('Could not open the sample.', async () => {
    const sample = await loadPractice()
    change(() => sample, 0)
  })

  function create({ title, a, b }) {
    const now = Date.now()
    setAdding(false)
    setComparing(false)
    setError('')
    change(() => ({ id: crypto.randomUUID(), title, createdAt: now, a, active: 0, versions: [revision(b)] }), 0)
  }
  function append({ title, b }) {
    setAdding(false)
    change(old => {
      const { notes, timing } = old.versions[old.active]
      const next = revision(b, { notes: carryNotes(notes), timing: carryTiming(timing) })
      return { ...old, title: title || old.title, active: old.versions.length, versions: [...old.versions, next] }
    }, 0)
    setComparing(true)
  }
  function applyEdit(result) {
    try {
      const next = editedVersion(latest.current, result)
      undone.current.delete(next.edit.parentId)
      change(old => ({ ...old, active: old.versions.length, versions: [...old.versions, next] }), 0)
      setUnapplied(null)
      setComparing(false)
    } catch (err) {
      setUnapplied({ result, message: reason('Could not apply this replacement.', err) })
      // Remount the editor, so its replacement dialog cannot stay stuck behind the error.
      setAttempt(n => n + 1)
    }
  }
  function dropEdit() {
    URL.revokeObjectURL(unapplied.result.src)
    setUnapplied(null)
  }

  function leave() {
    const old = latest.current
    setAdding(false)
    setComparing(false)
    if (unapplied) dropEdit()
    load(null)
    // Let the players unmount before their videos are revoked.
    setTimeout(() => releaseBook(old))
    showLibrary()
  }
  async function goHome() {
    if (await flush() && latest.current) leave()
  }

  const version = book?.versions[book.active]
  const project = useMemo(() => book && {
    title: book.title, a: book.a, practice: isPractice(book),
    b: version.b ?? { src: '', duration: book.a.duration, segments: [], empty: true },
    retakes: retakes(book.versions, version),
  }, [book?.title, book?.a, book?.practice, version?.id, version?.b])
  // Bound to one version, so a late call cannot write into another.
  const onChange = useMemo(() => state => {
    const old = latest.current?.versions.find(v => v.id === version?.id)
    if (!old || Object.keys(state).every(key => same(old[key], state[key]))) return
    change(current => ({ ...current, versions: current.versions.map(v => v.id === old.id ? { ...v, ...state } : v) }))
  }, [version?.id])
  const onNotes = notes => change(current => ({
    ...current, versions: current.versions.map(v => v.id === version.id ? { ...v, notes } : v),
  }), 0)
  const onVersion = i => {
    if (latest.current.versions[i] && i !== latest.current.active) change(old => ({ ...old, active: i }), 0)
  }
  const onUndo = i => {
    const { active, versions } = latest.current
    const child = versions[active]
    if (versions[i] && child.edit?.parentId === versions[i].id) undone.current.set(versions[i].id, child.id)
    onVersion(i)
  }

  const dialog = adding && !isPractice(book) && <NewComparison current={book ? { a: book.a, title: book.title } : null}
    onClose={() => setAdding(false)} onReady={book ? append : create}/>
  if (!book) return <>
    <Library {...{ books, loading, error, onSample, onWhole }} onNew={() => { if (!busy.current) setAdding(true) }}
      onPractice={startPractice} onOpen={openBook} onDelete={deleteBook} onRename={rename} onBackup={backup} onImport={importFile}/>
    {dialog}
  </>

  async function rescue() {
    setError('')
    try { await backupBook(latest.current) } catch (err) { setError(reason('Could not download a backup.', err)) }
  }
  const discard = () => {
    if (window.confirm('Return to your projects and lose the unsaved changes?')) leave()
  }
  return <>
    {failure && <div className="row" role="alert" style={{ padding: '10px 20px', flexWrap: 'wrap', gap: 10 }}>
      <span className="error">{failure} {error}</span>
      <button className="btn small primary" onClick={flush}>Try again</button>
      <button className="btn small" onClick={rescue}>Download backup</button>
      <button className="btn small ghost" onClick={discard}>Leave without saving</button>
    </div>}
    {comparing ? <Review key={version.id} project={project} initialNotes={version.notes} initialRows={version.rows}
      initialIndex={version.index} initialTiming={version.timing} studio={{
        onHome: goHome,
        onEditor: () => setComparing(false),
        onAppend: () => setAdding(true),
        onVersion,
        active: book.active, versions: book.versions, saveStatus: status, onChange,
      }}/>
      : <Desk key={version.id + ':' + attempt} book={book} saveStatus={status} onHome={goHome}
        onCompare={() => setComparing(true)} onAppend={() => setAdding(true)} onVersion={onVersion}
        onUndo={onUndo} undone={undone.current} onNotes={onNotes} onApply={applyEdit}/>}
    {dialog}
    {unapplied && <Modal title="Replacement not applied" onClose={dropEdit}>
      <p className="error" role="alert">{unapplied.message}</p>
      <div className="row end">
        <button className="btn" onClick={dropEdit}>Discard replacement</button>
        <button className="btn primary" onClick={() => applyEdit(unapplied.result)}>Try again</button>
      </div>
    </Modal>}
  </>
}
