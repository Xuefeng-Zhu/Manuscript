import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {align} from '../src/align.mjs'

const demo = JSON.parse(readFileSync(new URL('../src/demo.json', import.meta.url), 'utf8'))
const segments = (...texts) => texts.map(text => ({text}))
const pizza = 'I want to order pizza for dinner tonight.'
const charge = 'I need to charge my phone before leaving.'

function check(before, after) {
  const rows = align(before, after)
  assert.deepEqual(rows.flatMap(r => r.a).sort((x, y) => x - y), before.map((_, i) => i))
  assert.deepEqual(rows.flatMap(r => r.b), after.map((_, i) => i))
  return rows
}

test('recovers a split edit moved across an exact match', () => {
  const b = demo.b.segments
  const rows = check(demo.a.segments, [b[0], b[3], b[1], b[2], b[4]])
  const same = rows.findIndex(r => r.kind === 'same' && r.b[0] === 1)
  const changed = rows.findIndex(r => r.kind === 'changed')
  assert.deepEqual(rows[changed], {a: [1], b: [2, 3], kind: 'changed'})
  assert.ok(changed > same)
})

test('leaves ambiguous displaced edits unpaired', () => {
  const rows = check(segments(charge, pizza),
    segments(pizza, 'I need to charge my phone before work.', 'I need to charge my phone before school.'))
  assert.deepEqual(rows.map(r => r.kind).sort(), ['added', 'added', 'removed', 'same'])
})

test('leaves weak displaced matches unpaired', () => {
  const rows = check(segments(charge, pizza), segments(pizza, 'My phone is dead.'))
  assert.deepEqual(rows.map(r => r.kind).sort(), ['added', 'removed', 'same'])
})

test('keeps repeated exact moves in order', () => {
  const rows = check(segments('Hello there.', 'Hello there.', pizza, charge),
    segments(pizza, charge, 'Hello there.', 'Hello there.'))
  assert.deepEqual(rows.filter(r => r.kind === 'moved'),
    [{a: [0], b: [2], kind: 'moved'}, {a: [1], b: [3], kind: 'moved'}])
})
