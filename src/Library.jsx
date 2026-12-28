import { useRef, useState } from 'react'
import { ArrowRight, Download, Film, HardDrive, MessageSquare, Pencil, Play, Plus, Search, Trash2, Upload, Video } from 'lucide-react'
import { Modal } from './Modal.jsx'
import { hosted } from './hosted.mjs'
import './library.css'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const length = s => {
  const total = Math.round(s || 0)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
const updated = at => new Date(at).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })

function Rename({ book, onClose, onRename }) {
  const [title, setTitle] = useState(book.title)
  const submit = e => {
    e.preventDefault()
    if (title.trim() !== book.title) onRename(book.id, title.trim())
    onClose()
  }
  return <Modal title="Rename project" onClose={onClose}>
    <form className="stack" onSubmit={submit}>
      <label className="lib-label">Project name
        <input className="field" value={title} maxLength={120} autoFocus onChange={e => setTitle(e.target.value)}/></label>
      <div className="row end">
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!title.trim()}>Save name</button>
      </div>
    </form>
  </Modal>
}

function Remove({ book, onClose, onDelete, onBackup }) {
  return <Modal title="Delete project?" onClose={onClose}>
    <div className="stack">
      <p className="lib-wrap"><strong>{book.title}</strong> and its videos, versions and comments will be permanently removed from this browser.</p>
      <p className="muted">To keep a copy, download a backup first.</p>
      <div className="row end">
        <button className="btn ghost" onClick={() => onBackup(book.id)}><Download size={17}/>Download backup</button>
        <button className="btn" autoFocus onClick={onClose}>Cancel</button>
        <button className="btn lib-danger" onClick={() => { onDelete(book.id); onClose() }}>Delete project</button>
      </div>
    </div>
  </Modal>
}

function Practice({ loading, onPractice }) {
  return <button className="lib-sample lib-practice" disabled={loading} onClick={onPractice}>
    <span className="lib-strip" aria-hidden="true"><i/><i/><i/><i/></span>
    <span><strong>Try a sample edit</strong><small>Real ASL · reference captions · no uploads</small></span>
    <ArrowRight size={20}/>
  </button>
}

function Start({ loading, onNew, onPractice, onSample }) {
  return <section className="lib-start">
    <div className="lib-task">
      <h1>Write in sign.</h1>
      <p className="lib-lede">Edit a signed video like a document, one passage at a time.</p>
      <button className="btn primary lib-cta" onClick={onNew}><Plus size={18}/>New project</button>
      <p className="muted lib-hint">Record with your camera or import a video.</p>
      <Practice loading={loading} onPractice={onPractice}/>
    </div>
    <ul className="lib-how">
      <li><Film size={20}/><div><strong>Select a passage</strong><span>Mark where it starts and ends on a timeline of frames from your video.</span></div></li>
      <li><Video size={20}/><div><strong>Replace just that part</strong><span>Sign a passage again without recording the whole video.</span></div></li>
      <li><MessageSquare size={20}/><div><strong>Keep comments in place</strong><span>When a cut changes the timing, comments move with their passage.</span></div></li>
    </ul>
    {onSample && <button className="lib-sample" onClick={onSample}>
      <img src="/demo/after.jpg" alt=""/>
      <span><strong>View a comparison example</strong><small>Two annotated drafts of a short ASL video. Read-only.</small></span>
      <ArrowRight size={20}/>
    </button>}
  </section>
}

export default function Library({ books = [], loading, error, onNew, onPractice, onOpen, onDelete, onRename, onSample, onWhole, onBackup, onImport }) {
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState(null)
  const file = useRef(null)
  const filled = books.length > 0
  const found = books.filter(b => b.title.toLowerCase().includes(query.trim().toLowerCase()))
  const book = dialog && books.find(b => b.id === dialog.id)
  const close = () => setDialog(null)
  const choose = e => {
    const picked = e.target.files[0]
    e.target.value = ''
    if (picked) onImport(picked)
  }
  return <div className="library">
    <header>
      <div className="brand"><img src="/mark.svg" alt=""/>Manuscript</div>
      <div className="lib-actions">
        <input ref={file} type="file" accept=".manuscript" hidden onChange={choose}/>
        <button className="btn" aria-label="Import backup" disabled={loading} onClick={() => file.current.click()}><Upload size={17}/>Import<span className="lib-extra">backup</span></button>
        {filled && <button className="btn primary" aria-label="New project" onClick={onNew}><Plus size={18}/>New<span className="lib-extra">project</span></button>}
      </div>
    </header>
    <main>
      {error && <p className="error lib-error" role="alert">{error.message || String(error)}</p>}
      {loading && !filled ? <p className="muted lib-loading" role="status">Loading projects…</p> : <>
        {!filled && <Start {...{ loading, onNew, onPractice, onSample }}/>}
        {filled && <section aria-labelledby="lib-title">
          <div className="lib-head">
            <h1 id="lib-title">Projects <span className="muted">{books.length}</span></h1>
            <label className="lib-search"><Search size={17}/>
              <input type="search" aria-label="Search projects" placeholder="Search projects" value={query} onChange={e => setQuery(e.target.value)}/></label>
          </div>
          <Practice loading={loading} onPractice={onPractice}/>
          {found.length > 0
            ? <ul className="lib-list">{found.map(b => <Project key={b.id} book={b} onOpen={onOpen} onBackup={onBackup}
                ask={type => setDialog({ type, id: b.id })}/>)}</ul>
            : <div className="lib-none" role="status"><p>No projects match “{query.trim()}”.</p>
                <button className="btn small" onClick={() => setQuery('')}>Clear search</button></div>}
        </section>}
        <footer className="lib-foot">
          <p className="muted"><HardDrive size={17}/>{hosted
            ? 'Projects are saved in this browser. Edit previews and translations send video to a server, only after you agree. Backups include your videos.'
            : 'Projects are stored only in this browser. Backups include your videos.'}</p>
          {((filled && onSample) || onWhole) && <div className="lib-links">
            {filled && onSample && <button className="btn small ghost" onClick={onSample}><Play size={15}/>Comparison example</button>}
            {onWhole && <button className="btn small ghost" onClick={onWhole}>Full-length example</button>}
          </div>}
        </footer>
      </>}
    </main>
    {book && dialog.type === 'rename' && <Rename book={book} onClose={close} onRename={onRename}/>}
    {book && dialog.type === 'delete' && <Remove book={book} onClose={close} onDelete={onDelete} onBackup={onBackup}/>}
  </div>
}

function Project({ book, onOpen, onBackup, ask }) {
  return <li className="lib-project">
    <button className="lib-open" onClick={() => onOpen(book.id)}>
      <span className="lib-name">{book.title}</span>
      <span className="lib-meta">
        <span className="lib-time">{length(book.duration)}</span>
        <span>{plural(book.versionCount, 'version')}</span>
        <span>Updated <time dateTime={new Date(book.updatedAt).toISOString()}>{updated(book.updatedAt)}</time></span>
      </span>
    </button>
    <span className={'lib-status' + (book.openCount ? ' waiting' : '')}>
      {book.openCount ? plural(book.openCount, 'open comment') : 'No open comments'}</span>
    <div className="lib-tools">
      <button className="icon" aria-label={`Rename ${book.title}`} title="Rename" onClick={() => ask('rename')}><Pencil size={18}/></button>
      <button className="icon" aria-label={`Download backup of ${book.title}`} title="Download backup" onClick={() => onBackup(book.id)}><Download size={18}/></button>
      <button className="icon" aria-label={`Delete ${book.title}`} title="Delete" onClick={() => ask('delete')}><Trash2 size={18}/></button>
    </div>
  </li>
}
