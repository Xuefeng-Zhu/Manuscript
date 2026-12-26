// Align the English translations only. A signer can revise a passage even when
// both translations are identical. The original clip indices remain authoritative.
export function wording(text) {
  const plain = (text ?? '').normalize('NFKC').toLowerCase().replace(/[’‘]/gu, "'")
  const words = plain.match(/[+-]?\d+(?:[:./,]\d+)*|[\p{L}\p{M}]+(?:'[\p{L}\p{M}]+)*|[$€£%]/gu)
  return (words ?? []).join(' ')
}

const common = new Set('a an the am are is be was were do did does have has had i we you he she they me my our your his her their it this these that those to and or in at of with for on from by as'.split(' '))
const variable = /\b(?:\d+(?:[:./,]\d+)*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g

// A light stem helps find candidates, but never determines transcript equality.
function terms(key) {
  return new Set(key.split(' ').filter(w => w && !common.has(w)).map(w =>
    w.replace(/'s$/, '').replace(/^([a-z]{3,}?)(?:ing|ed|s)$/, '$1')))
}

function counts(keys) {
  const result = new Map()
  for (const key of keys) result.set(key, (result.get(key) ?? 0) + 1)
  return result
}

function windows(keys, opposite) {
  const own = counts(keys), other = counts(opposite)
  const parts = keys.map(terms)
  return keys.map((_, i) => {
    const spans = []
    for (let end = i + 1; end <= Math.min(i + 4, keys.length); end++) {
      if (!keys[end - 1]) break
      const lines = keys.slice(i, end)
      const key = lines.join(' ')
      const pieces = parts.slice(i, end)
      spans.push({
        key, pieces, terms: terms(key), template: key.replace(variable, '#'),
        // Do not spend a verbatim move on a weaker neighboring paraphrase.
        reserved: lines.some(line => own.get(line) <= (other.get(line) ?? 0)),
        indices: pieces.map((_, offset) => i + offset),
      })
    }
    return spans
  })
}

function score(a, b, anchor) {
  const joined = a.indices.length + b.indices.length - 2
  if (a.key === b.key) return anchor - 0.01 * joined
  // Restrict approximate matches to a sentence or a pair of segments. Every
  // piece must contribute a content word so unrelated insertions stay visible.
  if (joined > 1 || a.reserved || b.reserved) return 0
  if (!joined && a.template === b.template) return 0.95
  const shares = (x, y) => x.pieces.every(p => [...p].some(w => y.terms.has(w)))
  if (!shares(a, b) || !shares(b, a)) return 0
  const overlap = [...a.terms].filter(w => b.terms.has(w)).length
  const similarity = 2 * overlap / (a.terms.size + b.terms.size)
  // Require a small improvement over matching either line by itself. A
  // preceding explanation may supply the noun that "it" then refers to.
  return similarity >= 0.5 ? similarity - 0.02 * joined : 0
}

// Recover verbatim moves after the monotone pass. Pair repeated lines in order.
function recoverMoves(rows, oldKeys, newKeys) {
  const removed = new Map()
  for (const row of rows) {
    if (row.kind !== 'removed') continue
    const key = oldKeys[row.a[0]]
    if (!key) continue
    if (!removed.has(key)) removed.set(key, [])
    removed.get(key).push(row)
  }
  const used = new Set()
  for (const row of rows) {
    if (row.kind !== 'added') continue
    const match = removed.get(newKeys[row.b[0]])?.shift()
    if (!match) continue
    row.kind = 'moved'
    row.a = match.a
    used.add(match)
  }
  return rows.filter(row => !used.has(row))
}

// Then recover edited moves among the leftovers. Without order as evidence, a
// pair must be strong and clearly better than anything else using its lines.
function recoverEdits(rows, left, right) {
  const removed = new Set(rows.filter(r => r.kind === 'removed').map(r => r.a[0]))
  const added = new Set(rows.filter(r => r.kind === 'added').map(r => r.b[0]))
  const free = (spans, open) => [...open].flatMap(i =>
    spans[i].filter(span => span.indices.every(k => open.has(k))))
  const candidates = []
  const targets = free(right, added)
  for (const a of free(left, removed)) for (const b of targets) {
    const points = score(a, b, 1)
    if (points) candidates.push({a, b, points})
  }
  const within = (x, y) => x.indices.every(k => y.indices.includes(k))
  const touches = (x, y) => x.indices.some(k => y.indices.includes(k))
  const nested = (x, y) => within(x.a, y.a) && within(x.b, y.b)
  const strong = ({a, b, points}) => {
    const other = terms(b.template)
    const shared = [...terms(a.template)].filter(w => w !== '#' && other.has(w)).length
    return points >= 0.65 && shared >= (a.template === b.template ? 1 : 2)
  }
  const chosen = candidates.filter(c => strong(c) && candidates.every(r => {
    if (r === c || !(touches(r.a, c.a) || touches(r.b, c.b))) return true
    // A shorter or longer span of the same pair is a variant, not a rival.
    return c.points - r.points > (nested(r, c) || nested(c, r) ? 0 : 0.1)
  }))
  const usedA = new Set(chosen.flatMap(c => c.a.indices))
  const pairs = new Map(chosen.flatMap(c => c.b.indices.map(k => [k, c])))
  return rows.flatMap(row => {
    if (row.kind === 'removed') return usedA.has(row.a[0]) ? [] : [row]
    const pair = row.kind === 'added' && pairs.get(row.b[0])
    if (!pair) return [row]
    if (row.b[0] !== pair.b.indices[0]) return []
    const kind = pair.a.key === pair.b.key ? 'moved' : 'changed'
    return [{a: pair.a.indices, b: pair.b.indices, kind}]
  })
}

export function align(before, after) {
  const oldKeys = before.map(s => wording(s.text))
  const newKeys = after.map(s => wording(s.text))
  const left = windows(oldKeys, newKeys), right = windows(newKeys, oldKeys)
  const m = left.length, n = right.length
  // One more exact anchor outweighs every possible fuzzy match. Work from
  // the end, preferring the earliest pair on ties, then removals, then additions.
  const anchor = m + n + 1
  const best = Array.from({length: m + 1}, () => new Float64Array(n + 1))
  const step = Array.from({length: m}, () => Array(n))
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1])
      for (const a of left[i]) for (const b of right[j]) {
        const points = score(a, b, anchor)
        if (!points) continue
        const total = points + best[i + a.indices.length][j + b.indices.length]
        if (total < best[i][j] || (total === best[i][j] && step[i][j])) continue
        best[i][j] = total
        step[i][j] = {a: a.indices, b: b.indices, kind: a.key === b.key ? 'same' : 'changed'}
      }
    }
  }
  const rows = []
  let i = 0, j = 0
  while (i < m || j < n) {
    const pair = step[i]?.[j]
    if (pair) {
      rows.push(pair)
      i += pair.a.length
      j += pair.b.length
    } else if (i < m && (j === n || best[i + 1][j] >= best[i][j + 1])) {
      rows.push({a: [i++], b: [], kind: 'removed'})
    } else {
      rows.push({a: [], b: [j++], kind: 'added'})
    }
  }
  return recoverEdits(recoverMoves(rows, oldKeys, newKeys), left, right)
}
