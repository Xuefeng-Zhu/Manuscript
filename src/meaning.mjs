import { wording } from './align.mjs'

const strong = 0.8, plausible = 0.42
const clearLead = 0.12, slightLead = 0.05
const maxWords = 80 // The model reads at most 128 tokens.

let model = null, loading = null

// Resolves to whether the local model is ready. A failed load can be retried.
export function prepareMeaning() {
  loading ??= import('@ternlight/base').then(({ embed, cosineSim }) => {
    embed('ready')
    model = { embed, cosineSim }
    return true
  }).catch(() => {
    loading = null
    return false
  })
  return loading
}

const common = new Set('a an the am are is be been was were do did does have has had i we you he she they me him us them my our your his her their its it this these that those there to and or but so if in at of with for on from by as when then because after before what why how who where which'.split(' '))
const negative = /^(?:no|not|never|none|nobody|nothing|nowhere|neither|nor|without|cannot|.+n't)$/
const quantity = /^(?:[+-]?\d.*|[$€£%]|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half|twice|first|second|third|today|tonight|tomorrow|yesterday|(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december)$/
const asks = /[?？]|\b(?:who|whom|whose|what|when|where|which|why|how|explain\w*|explanation|clarif\w+|reasons?)\b|^\s*(?:is|are|was|were|do|does|did|has|have|can|could|will|would|should)\b/i

const words = text => wording(text).split(' ').filter(Boolean)
const content = text => words(text).filter(w => !common.has(w))
const substantive = text => words(text).length >= 3 && content(text).length >= 2

// Capitals inside a sentence. A first word is covered by the substitution check.
const names = text => [...(text ?? '').matchAll(/(?<=[\p{L}\p{N},;:'’)-]\s+)\p{Lu}[\p{L}\p{M}'’-]*/gu)]
  .flatMap(m => content(m[0]))

// Embeddings place contradictions close together, so compare hard facts by word.
function sameFacts(before, after) {
  const facts = text => {
    const all = words(text)
    return JSON.stringify([all.filter(w => negative.test(w)).length,
      all.filter(w => quantity.test(w) || w === 'pm').sort()])
  }
  if (facts(before) !== facts(after)) return false
  const x = new Set(content(before)), y = new Set(content(after))
  if (names(before).some(w => !y.has(w)) || names(after).some(w => !x.has(w))) return false
  // Mostly shared wording with a word swapped may name someone or something else.
  const shared = [...x].filter(w => y.has(w)).length
  return !(shared < x.size && shared < y.size && shared >= Math.min(x.size, y.size) / 2)
}

const caches = new WeakMap()

// Only caption vectors are kept, and only while their caption array is in use.
function vectorsFor(cues, engine) {
  let cache = caches.get(cues)
  if (cache?.engine !== engine) caches.set(cues, cache = { engine, vectors: new Map() })
  return text => {
    let vector = cache.vectors.get(text)
    if (!vector) {
      vector = engine.embed(text)
      if (cache.vectors.size >= 400) cache.vectors.clear()
      cache.vectors.set(text, vector)
    }
    return vector
  }
}

const clip = text => (text ?? '').trim().split(/\s+/).slice(0, maxWords).join(' ')
const isLong = text => (text ?? '').trim().split(/\s+/).length > maxWords

function scorer(cues, engine) {
  if (!engine) return text => text ? cue => lexical(text, cue) : null
  const vectorOf = vectorsFor(cues, engine)
  return text => {
    if (!text) return null
    const vector = engine.embed(clip(text))
    return cue => wording(cue) ? engine.cosineSim(vector, vectorOf(clip(cue))) : 0
  }
}

// The best cue, and how far it is ahead of the next one.
function leader(scores) {
  const index = scores.indexOf(Math.max(...scores))
  return { index, score: scores[index], lead: scores[index] - Math.max(0, ...scores.filter((_, i) => i !== index)) }
}

// Find the new cue that a note belongs to. Only 'matched' is safe without
// review. An unresolved index is a starting point for the reviewer, or -1.
export function matchPhrase(oldText, noteText, cues, engine = model) {
  if (!cues?.length) return { index: -1, status: 'uncertain' }
  // Resembling a question does not make a phrase its answer, and repeating the
  // old line does not either. Leave the choice open.
  if (cues.length > 1 && asks.test(noteText ?? '')) return { index: -1, status: 'uncertain' }
  try {
    return compare(oldText, noteText, cues, engine)
  } catch {
    // A model failure must not block the edit. Compare by wording instead.
    return compare(oldText, noteText, cues, null)
  }
}

function compare(oldText, noteText, cues, engine) {
  const key = wording(oldText), known = substantive(oldText)
  const same = cues.flatMap((cue, i) => key && wording(cue.text) === key ? [i] : [])
  if (same.length === 1 && known) return { index: same[0], status: 'matched' }
  if (same.length > 1) return { index: same[0], status: 'uncertain' }

  const question = asks.test(noteText ?? '')
  const old = known ? oldText : '', note = content(noteText).length >= 2 ? noteText : ''
  if (!old && !note) return { index: Math.max(0, same[0] ?? 0), status: 'uncertain' }
  const score = scorer(cues, engine)
  const byOld = score(old), byNote = score(note)
  const oldScores = byOld && cues.map(cue => byOld(cue.text))
  const noteScores = byNote && cues.map(cue => byNote(cue.text))
  const scores = cues.map((_, i) => !oldScores ? noteScores[i] : !noteScores ? oldScores[i]
    : 0.5 * oldScores[i] + 0.5 * noteScores[i])
  const best = leader(scores), { index } = best
  const support = Math.max(oldScores?.[index] ?? 0, noteScores?.[index] ?? 0)
  if (!(support >= plausible) || best.lead < slightLead) {
    return { index, status: 'uncertain' }
  }
  const review = { index, status: 'suggested' }
  if (!engine || !old || question || isLong(old) || isLong(cues[index].text)) return review

  const source = leader(oldScores), feedback = noteScores && leader(noteScores)
  if (source.index !== index || source.score < strong || source.lead < clearLead) return review
  if (feedback && feedback.index !== index && feedback.score >= plausible) return review
  if (!sameFacts(old, cues[index].text)) return review
  // One old sentence may now be spread over two captions.
  const isSplit = [[index - 1, index], [index, index + 1]].some(pair => pair.every(i => cues[i])
    && byOld(pair.map(i => cues[i].text).join(' ')) > source.score)
  return isSplit ? review : { index, status: 'matched' }
}

function lexical(text, cue) {
  const x = new Set(content(text)), y = new Set(content(cue))
  return x.size && y.size ? 2 * [...x].filter(w => y.has(w)).length / (x.size + y.size) : 0
}
