import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCaptions, recognitionSegments } from '../src/captions.mjs'

test('reads WebVTT identifiers, cue settings, multi-line text and formatting', () => {
  const vtt = '\uFEFFWEBVTT - Example\nKind: captions\n\nNOTE skip\nannotation\n\n' +
    'first\n00:00.120 --> 00:01.900 align:start\n<v Jane><i>Fish</i> &amp;\nchips</v>\n\n' +
    '00:02.000 --> 00:03.001\n&lt;3'
  assert.deepEqual(parseCaptions(vtt, 3), [
    { start: 0.12, end: 1.9, text: 'Fish & chips' },
    { start: 2, end: 3, text: '<3' },
  ])
})

test('reads SRT with CRLF and returns cues in playback order', () => {
  const srt = '1\r\n00:01:00,500 --> 00:01:02,010\r\nLater\r\n\r\n2\r\n00:00:02,000 --> 00:00:03,333\r\nEarlier'
  assert.deepEqual(parseCaptions(srt, 70), [
    { start: 2, end: 3.333, text: 'Earlier' },
    { start: 60.5, end: 62.01, text: 'Later' },
  ])
})

test('rejects missing cues, broken timing, empty text, and cues outside the clip', () => {
  for (const invalid of [
    'WEBVTT\n', 'not captions', '00:01.000 --> 00:00.900\nBackwards',
    '00:60.000 --> 01:01.000\nMalformed', '00:01.000 --> 00:01.500',
    '00:01.000 --> 00:04.000\nToo long', '00:01.000 --> 00:02.000\nOne\n00:02.000 --> 00:03.000\nTwo',
  ]) assert.throws(() => parseCaptions(invalid, 3))
})

test('applies the 200 passage bound to caption and provider inputs', () => {
  const cue = '00:00.000 --> 00:01.000\nHi\n\n'
  assert.equal(parseCaptions(cue.repeat(200), 3).length, 200)
  assert.throws(() => parseCaptions(cue.repeat(201), 3), /200/)
  const segments = Array(201).fill({ start: 0, end: 1, text: 'Hi' })
  assert.throws(() => recognitionSegments({ segments }, 3), /200/)
})

test('uses the whole video only when provider timing is absent', () => {
  const segments = [{ start: 1.2, end: 2, text: 'Hello' }]
  assert.deepEqual(recognitionSegments({ segments, text: 'Hello' }, 3), segments)
  assert.deepEqual(recognitionSegments({ segments: [], text: ' Hello ' }, 3), [{ start: 0, end: 3, text: 'Hello' }])
  assert.throws(() => recognitionSegments({ segments: [] }, 3), /no translation/)
})
