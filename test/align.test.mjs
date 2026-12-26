import test from 'node:test'
import assert from 'node:assert/strict'
import { align, wording } from '../src/align.mjs'
import demo from '../src/demo.json' with {type:'json'}

const clips = (...lines) => lines.map((text, i) => ({text, start: i * 3, end: i * 3 + 2.5}))
const compare = (a, b) => align(clips(...a), clips(...b))
const pizza = 'I want to order pizza for dinner tonight.'
const phone = 'I need to charge my phone before leaving.'
const hello = 'Nice to meet you.'

test('Dinner plans preserves both new phone phrases and separates the unrelated ending', () => {
  assert.deepEqual(align(demo.a.segments,demo.b.segments), [
    {a:[0],b:[0],kind:'same'},
    {a:[1],b:[1,2],kind:'changed'},
    {a:[2],b:[3],kind:'same'},
    {a:[3],b:[],kind:'removed'},
    {a:[],b:[4],kind:'added'},
  ])
})

test('wording compares the translation only, ignoring surface punctuation and clip durations', () => {
  assert.equal(wording("  My phone’s dead!\nOkay?"), "my phone's dead okay")
  assert.notEqual(wording('Can'), wording("Can't"))
  assert.notEqual(wording('Pay $12.50'), wording('Pay $1250'))
  const a = [{text: pizza, start: 0.3, end: 3.466}]
  const b = [{text: pizza.toUpperCase(), start: 12, end: 15.6}]
  assert.deepEqual(align(a,b), [{a:[0],b:[0],kind:'same'}])
})

test('exact split and merge preserve all original indices', () => {
  const split = ['I want to', 'order pizza', 'for dinner tonight.']
  assert.deepEqual(compare([pizza],split), [{a:[0],b:[0,1,2],kind:'same'}])
  assert.deepEqual(compare(split,[pizza]), [{a:[0,1,2],b:[0],kind:'same'}])
  assert.deepEqual(compare(split, ['I want to order','pizza for dinner tonight.']),
    [{a:[0,1,2],b:[0,1],kind:'same'}])
})

test('a cut and an insertion stay distinct, in their surrounding context', () => {
  assert.deepEqual(compare([hello,phone,pizza], [hello,'We play outside.',pizza]), [
    {a:[0],b:[0],kind:'same'},
    {a:[1],b:[],kind:'removed'},
    {a:[],b:[1],kind:'added'},
    {a:[2],b:[2],kind:'same'},
  ])
})

test('revised phone passage aligns without consuming unrelated new text', () => {
  const rows = compare([phone,pizza], ["My phone’s dead.",'I need to charge it before leaving.',hello,pizza])
  assert.deepEqual(rows.find(r => r.a.includes(0))?.kind, 'changed')
  assert.ok(rows.find(r => r.a.includes(0)).b.includes(1))
  assert.deepEqual(rows.slice(-2), [{a:[],b:[2],kind:'added'}, {a:[1],b:[3],kind:'same'}])
})

test('fuzzy matches allow a split when both new segments contribute meaning', () => {
  assert.deepEqual(compare([pizza], ['I want to order pizza.', 'For dinner today.']),
    [{a:[0],b:[0,1],kind:'changed'}])
  assert.deepEqual(compare([pizza], ['She loves tea.', 'I want to order pizza for dinner tomorrow.']),
    [{a:[],b:[0],kind:'added'}, {a:[0],b:[1],kind:'changed'}])
})

test('numbers, time, negation and grammatical edits remain visible', () => {
  for (const [a,b] of [
    ['I have three books.', 'I have four books.'],
    ['At 3:45.', 'At 3:40.'],
    ['Friday', 'Monday'],
    ['I will order pizza.', 'I will not order pizza.'],
    ['We play outside.', 'We played outside.'],
    ['My mom made coffee.', 'My mother made coffee.'],
  ]) assert.deepEqual(compare([a],[b]), [{a:[0],b:[0],kind:'changed'}], a)
})

test('a reordered line appears once, at its new position', () => {
  assert.deepEqual(compare([hello,phone,pizza], [phone,pizza,hello]), [
    {a:[1],b:[0],kind:'same'},
    {a:[2],b:[1],kind:'same'},
    {a:[0],b:[2],kind:'moved'},
  ])
})

test('an exact move beats a plausible replacement near the old position', () => {
  const meeting = 'Please meet on Monday.'
  assert.deepEqual(compare([meeting,hello,pizza], ['Please meet on Friday.',hello,pizza,meeting]), [
    {a:[],b:[0],kind:'added'},
    {a:[1],b:[1],kind:'same'},
    {a:[2],b:[2],kind:'same'},
    {a:[0],b:[3],kind:'moved'},
  ])
})

test('repeated passages do not reuse the same source or swallow a deletion', () => {
  assert.deepEqual(compare([hello,hello,pizza], [hello,pizza,hello]), [
    {a:[0],b:[0],kind:'same'}, {a:[2],b:[1],kind:'same'}, {a:[1],b:[2],kind:'moved'},
  ])
  assert.deepEqual(compare([hello,hello,pizza], [hello,pizza]), [
    {a:[0],b:[0],kind:'same'}, {a:[1],b:[],kind:'removed'}, {a:[2],b:[1],kind:'same'},
  ])
})

test('complete deterministic coverage for short drafts including missing and blank text', () => {
  const drafts = [[], [pizza], [pizza, hello], [hello,hello,pizza], [null,'',phone],
    ['We order pizza.', phone, pizza], ['I want to order','pizza for dinner tonight.', phone]]
  for (const a of drafts) for (const b of drafts) {
    const rows = compare(a,b)
    assert.deepEqual(rows, compare(a,b))
    assert.deepEqual(rows.flatMap(r=>r.a).sort((x,y)=>x-y), Object.keys(a).map(Number))
    assert.deepEqual(rows.flatMap(r=>r.b), Object.keys(b).map(Number))
    assert.ok(rows.every(r => r.a.length || r.b.length))
  }
})
