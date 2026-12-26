function copy(value) {
  if (Array.isArray(value)) return value.map(copy)
  if (value && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copy(item)]))
  }
  return value
}

const drafts = book => [book.a, ...book.versions.map(v => v.b)].filter(Boolean)
const notes = book => book.versions.flatMap(v => v.notes ?? [])
const media = book => [...drafts(book), ...notes(book)].filter(item => item.blob)

// In-memory copies of videos the user chose, by the original. The open book may
// still hold the original, which stops being readable once it is moved or removed.
const copies = new WeakMap()

export function stripURLs(book) {
  const next = copy(book)
  for (const item of media(next)) item.blob = copies.get(item.blob) ?? item.blob
  for (const draft of drafts(next)) delete draft.src
  for (const note of notes(next)) delete note.url
  return next
}

export function hydrateBook(stored) {
  const book = stripURLs(stored)
  const urls = new Map()
  const url = blob => {
    if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob))
    return urls.get(blob)
  }
  try {
    for (const draft of drafts(book)) draft.src = url(draft.blob)
    for (const note of notes(book)) if (note.blob) note.url = url(note.blob)
  } catch (error) {
    urls.forEach(src => URL.revokeObjectURL(src))
    throw error
  }
  return book
}

export function releaseBook(book) {
  const urls = new Set([...drafts(book).map(d => d.src), ...notes(book).map(n => n.url)])
  for (const src of urls) if (src?.startsWith('blob:')) URL.revokeObjectURL(src)
}

function summarize(book, revision) {
  // Each version keeps its own copy of carried notes, so only the active one counts.
  const version = book.versions[book.active]
  return {
    summaryFormat: 2,
    id: book.id, revision, title: book.title, createdAt: book.createdAt, updatedAt: book.updatedAt,
    versionCount: book.versions.length,
    openCount: (version?.notes ?? []).filter(n => !n.resolved).length,
    duration: (version?.b ?? book.a).duration,
  }
}

let connection

function connect() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('manuscript', 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('summaries', { keyPath: 'id' })
      db.createObjectStore('books', { keyPath: 'id' })
      db.createObjectStore('media', { keyPath: ['book', 'id'] })
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      db.onclose = () => { connection = null }
      db.onversionchange = () => { db.close(); connection = null }
      resolve(db)
    }
  }).catch(error => { connection = null; throw error })
  return connection
}

const done = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

// Resolve only once committed. The callback may await requests, nothing else.
async function transact(mode, stores, run) {
  const db = await connect()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode)
    let result, failure
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('Could not access saved projects.'))
    run(...stores.map(name => tx.objectStore(name))).then(value => { result = value }, error => {
      failure = error
      try { tx.abort() } catch { reject(error) }
    })
  })
}

const all = ['summaries', 'books', 'media']
const owned = id => IDBKeyRange.bound([id], [id, []])
const mediaIds = new WeakMap()
// The stored revision this tab last read or wrote, by book.
const seen = new Map()

function conflict(message) {
  const error = new Error(message)
  error.name = 'ConflictError'
  return error
}

export async function listBooks() {
  const list = await transact('readonly', ['summaries', 'books'], async (summaries, books) => {
    const list = await done(summaries.getAll())
    // Summaries saved by earlier versions may be outdated, so derive them again.
    return Promise.all(list.map(async item => {
      if (item.summaryFormat === 2 && item.revision) return item
      const record = await done(books.get(item.id))
      return record ? summarize(record.book, record.revision) : item
    }))
  })
  return list.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function readBook(id) {
  const book = await transact('readonly', ['books', 'media'], async (books, files) => {
    const [record, saved] = await Promise.all([done(books.get(id)), done(files.getAll(owned(id)))])
    if (!record) throw new Error('This project is no longer in your library.')
    const blobs = new Map(saved.map(file => [file.id, file.blob]))
    for (const item of [...drafts(record.book), ...notes(record.book)]) {
      if (!item.media) continue
      item.blob = blobs.get(item.media)
      if (!item.blob) throw new Error('A video in this project is missing.')
      mediaIds.set(item.blob, item.media)
      delete item.media
    }
    seen.set(id, record.revision)
    return record.book
  })
  return hydrateBook(book)
}

// Writes run in call order, so quick autosaves never conflict with each other.
let queue = Promise.resolve()
function enqueue(task) {
  const result = queue.then(task)
  queue = result.catch(() => {})
  return result
}

// Copy each new video once. Restored videos are slices of the backup file, so
// they need this as much as chosen files do.
async function secure(blob) {
  const known = copies.get(blob) ?? blob
  if (mediaIds.has(known)) return known
  let bytes
  try {
    bytes = await blob.arrayBuffer()
  } catch {
    throw new Error('A video could not be read. It may have been moved or removed.')
  }
  const saved = typeof blob.name === 'string'
    ? new File([bytes], blob.name, { type: blob.type, lastModified: blob.lastModified })
    : new Blob([bytes], { type: blob.type })
  mediaIds.set(saved, crypto.randomUUID())
  copies.set(blob, saved)
  return saved
}

export async function saveBook(book) {
  const record = { id: book.id, revision: crypto.randomUUID(), book: stripURLs(book) }
  if (drafts(record.book).some(d => !d.blob)) throw new Error('This project has no local video file to save.')
  const summary = summarize(record.book, record.revision)
  return enqueue(async () => {
    const files = new Map()
    for (const item of media(record.book)) {
      const blob = await secure(item.blob)
      item.media = mediaIds.get(blob)
      files.set(item.media, blob)
      delete item.blob
    }
    await transact('readwrite', all, async (summaries, books, store) => {
      const [current, keys] = await Promise.all([done(books.get(book.id)), done(store.getAllKeys(owned(book.id)))])
      if (!current && seen.has(book.id)) throw conflict('This project was deleted in another tab.')
      if (current && current.revision !== seen.get(book.id)) {
        throw conflict('This project was changed in another tab. Reopen it to continue.')
      }
      const kept = new Set(keys.map(key => key[1]))
      for (const [id, blob] of files) if (!kept.has(id)) store.put({ book: book.id, id, blob })
      for (const id of kept) if (!files.has(id)) store.delete([book.id, id])
      books.put(record)
      summaries.put(summary)
    })
    seen.set(book.id, record.revision)
  })
}

// Compare with the revision the user saw in the list.
function checkRevision(record, expected) {
  if (!record) throw conflict('This project was deleted in another tab.')
  if (record.revision !== expected) {
    throw conflict('This project was changed in another tab. Check the updated list and try again.')
  }
}

export async function renameBook(id, title, expected) {
  return enqueue(async () => {
    const revision = crypto.randomUUID()
    const previous = await transact('readwrite', ['summaries', 'books'], async (summaries, books) => {
      const record = await done(books.get(id))
      checkRevision(record, expected)
      const book = { ...record.book, title, updatedAt: Date.now() }
      books.put({ id, revision, book })
      summaries.put(summarize(book, revision))
      return record.revision
    })
    if (seen.get(id) === previous) seen.set(id, revision)
  })
}

export async function removeBook(id, expected) {
  return enqueue(async () => {
    await transact('readwrite', all, async (summaries, books, files) => {
      checkRevision(await done(books.get(id)), expected)
      summaries.delete(id)
      books.delete(id)
      files.delete(owned(id))
    })
    seen.delete(id)
  })
}
