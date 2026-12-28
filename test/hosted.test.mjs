import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { execFileSync, spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createAPI } from '../server/api.mjs'
import { createSplice } from '../server/splice.mjs'

const publicHost = 'review.example'
const accessCode = 'a'.repeat(32)
const video = {
  'content-type': 'video/mp4', 'x-asl-consent':'yes', 'x-manuscript-access':accessCode,
}
const edit = {
  'content-type': 'application/octet-stream', 'x-manuscript-edit':'1',
  'x-source-bytes':'2', 'x-cut-start':'0', 'x-cut-end':'1',
}
async function send(handler, url, headers, data = Buffer.from('sample'), method = 'POST') {
  const req = Object.assign(Readable.from([data]), {
    url, method, socket:{remoteAddress:'192.0.2.1'},
    headers:{ host:publicHost, origin:'https://'+publicHost, 'x-forwarded-proto':'https',
      'sec-fetch-site':'same-origin','content-length':String(data.length), ...headers }
  })
  const res = Object.assign(new EventEmitter(), {
    setHeader(){}, removeHeader(){},
    writeHead(status){this.status = status},
    end(data){this.body = JSON.parse(data)}
  })
  await handler(req,res,()=>assert.fail('Unexpected fallthrough'))
  return res
}

test('hosted edits require fixed TLS origin, edit consent and bounded lengths', async () => {
  const splice = createSplice({publicHost})
  const post = h => send(splice,'/api/splice',{...edit,'x-edit-consent':'yes',...h})
  for (const h of [
    {'x-edit-consent':undefined}, {origin:undefined}, {host:'other.example'},
    {'x-forwarded-proto':'http'}, {'sec-fetch-site':'cross-site'}, {origin:'https://other.example'},
  ]) assert.equal((await post(h)).status,403)
  for (const h of [{'content-length':undefined},{'content-length':String(2**26)},{'x-source-bytes':String(2**26)}])
    assert.equal((await post(h)).status,413)
  assert.equal((await post({})).status,415)
  assert.equal((await send(createSplice(),'/api/splice',edit)).status,403)
})

test('hosted translation fails closed without a code and rejects missing permission or an invalid clip',async () => {
  const provider = { recognize(){assert.fail('No provider request expected')} }
  const disabled = createAPI({publicHost,provider})
  assert.deepEqual((await send(disabled,'/api/status',{},undefined,'GET')).body,{live:false})
  assert.equal((await send(disabled,'/api/recognize',video)).status,503)
  const api = createAPI({publicHost,provider,accessCode})
  for (const h of [{'x-manuscript-access':undefined},{'x-manuscript-access':'b'.repeat(32)},
    {'x-asl-consent':'no'},{'x-forwarded-proto':undefined},{host:'localhost'},{origin:'http://'+publicHost}]) {
    assert.equal((await send(api,'/api/recognize',{...video,...h})).status,403)
  }
  assert.equal((await send(api,'/api/recognize',video)).status,422)
})

const ffmpeg = ['ffmpeg','ffprobe'].every(name => spawnSync(name,['-version']).status === 0)
test('hosted translation checks video duration, sends only original bytes and limits attempts', {skip:!ffmpeg}, async () => {
  const make = seconds => execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=s=64x64:r=1:d='+seconds,
    '-c:v','libx264','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'])
  const calls = []
  const provider = { async recognize(blob) {
    calls.push(Buffer.from(await blob.arrayBuffer()))
    return {text:'Test',segments:[]}
  } }
  const api = createAPI({publicHost,provider,accessCode})
  const clip = make(1)
  assert.equal((await send(api,'/api/recognize',video,make(92))).status,422)
  assert.equal((await send(api,'/api/recognize',video,clip)).status,200)
  assert.equal((await send(api,'/api/recognize',video,clip)).status,429)
  assert.deepEqual(calls,[clip])
})
