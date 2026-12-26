import test from 'node:test'
import assert from 'node:assert/strict'
import { matchPhrase, prepareMeaning } from '../src/meaning.mjs'

const cuesOf = (...texts) => texts.map((text, i) => ({ start: i, end: i + 1, text }))
const engineOf = table => ({
  embed: text => table[text] ?? [0, 0, 0],
  cosineSim: (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0),
})
const old = 'The clinic opens early', near = 'Doctors see patients from dawn', far = 'Parking costs nothing extra'

test('without a model only unique exact old text matches', () => {
  assert.deepEqual(matchPhrase(old, '', cuesOf(far, old + '.')), { index: 1, status: 'matched' })
  assert.equal(matchPhrase(old, '', cuesOf(old, far, old)).status, 'uncertain')
  assert.notEqual(matchPhrase(old, '', cuesOf('The clinic opens early daily', far)).status, 'matched')
  assert.notEqual(matchPhrase('Yes', '', cuesOf('Yes', far)).status, 'matched')
})

test('a clear paraphrase matches and near ties do not', () => {
  const engine = engineOf({ [old]: [1, 0, 0], [near]: [0.9, 0.4, 0], [far]: [0.1, 0, 0.9] })
  assert.deepEqual(matchPhrase(old, '', cuesOf(far, near), engine), { index: 1, status: 'matched' })
  const tied = engineOf({ [old]: [1, 0, 0], [near]: [0.9, 0.4, 0], [far]: [0.88, 0, 0.4] })
  assert.equal(matchPhrase(old, '', cuesOf(far, near), tied).status, 'uncertain')
})

test('changed facts and names need review even when embeddings agree', () => {
  const engine = { embed: text => text === far ? [0, 1] : [1, 0], cosineSim: (a, b) => a[0] * b[0] + a[1] * b[1] }
  for (const [before, after] of [
    ['The clinic opens early', 'The clinic does not open early'],
    ['We meet at 3 on Monday', 'We meet at 4 on Monday'],
    ['We meet there on Monday', 'We meet there on Friday'],
    ['Please ask Maria for help', 'Please ask Carlos for help'],
  ]) assert.deepEqual(matchPhrase(before, '', cuesOf(far, after), engine), { index: 1, status: 'suggested' })
})

test('a sentence split over two captions needs review', () => {
  const engine = engineOf({ [old]: [1, 0, 0], [near]: [0.85, 0.5, 0], [`${near} ${far}`]: [0.98, 0, 0] })
  assert.equal(matchPhrase(old, '', cuesOf(near, far), engine).status, 'suggested')
})

test('notes without old text are never automatic', () => {
  const note = 'Describe the morning appointments', why = 'Why did the clinic change?'
  const engine = engineOf({ [note]: [1, 0, 0], [why]: [1, 0, 0], [near]: [0.9, 0, 0], [far]: [0.75, 0, 0] })
  assert.deepEqual(matchPhrase('', note, cuesOf(far, near), engine), { index: 1, status: 'suggested' })
  assert.equal(matchPhrase('', why, cuesOf(far, near), engine).status, 'uncertain')
  for (const text of ['', undefined, 'Nice']) assert.equal(matchPhrase('', text, cuesOf(far, near), engine).status, 'uncertain')
  assert.deepEqual(matchPhrase(old, note, [], engine), { index: -1, status: 'uncertain' })
})

test('a question never picks its own answer from several phrases', () => {
  const cause = 'The phone battery is nearly empty.', action = 'The phone needs charging.'
  const engine = { embed: text => text === cause ? [0.2, 0.9] : [1, 0], cosineSim: (a, b) => a[0] * b[0] + a[1] * b[1] }
  const open = { index: -1, status: 'uncertain' }
  for (const note of ['Explain why the phone needs charging.', 'Say how this happened', 'Is this right?']) {
    for (const model of [engine, null]) {
      assert.deepEqual(matchPhrase(action, note, cuesOf(cause, action), model), open)
      assert.deepEqual(matchPhrase('', note, cuesOf(cause, action), model), open)
    }
  }
})

test('a scoring failure falls back to wording without throwing', () => {
  const fail = () => { throw new Error('model failed') }
  const daily = 'The clinic opens early daily'
  for (const engine of [{ embed: fail, cosineSim: fail }, { embed: () => [1], cosineSim: fail }]) {
    assert.deepEqual(matchPhrase(old, '', cuesOf(far, daily), engine), { index: 1, status: 'suggested' })
  }
})

test('the local model finds a paraphrase with little shared wording', async () => {
  assert.equal(await prepareMeaning(), true)
  const cues = cuesOf('The weather was sunny at the beach.', 'Physicians treat sick children at the hospital.')
  const result = matchPhrase('Doctors care for ill kids.', '', cues)
  assert.equal(result.index, 1)
  assert.notEqual(result.status, 'uncertain')
})
