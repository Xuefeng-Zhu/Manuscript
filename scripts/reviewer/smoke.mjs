import http from "node:http"
import { syncBuiltinESMExports } from 'node:module'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
let handler
const render = process.argv.includes('--render')
const target = resolve(process.argv[2],'launch.mjs')
process.argv = [process.argv[0],target,'--port','5247']
delete process.env.SIGN_SPEAK_API_KEY
delete process.env.SIGNSPEAK_API_KEY
globalThis.fetch = () => {throw new Error('Unexpected network request')}
http.createServer = f => {
 handler = f
 return {on(){},listen(port,host,cb){assert.equal(port,5247);assert.equal(host,'127.0.0.1');cb()}}
}
syncBuiltinESMExports()
await import(pathToFileURL(target))
async function request(path,method='GET',headers={}, body) {
 const req={method,url:path,headers:{host:'127.0.0.1:5247',...headers},socket:{remoteAddress:'127.0.0.1'},resume(){},async *iterator(){if(body)yield body}}
 const res=Object.assign(new EventEmitter,{headers:{},statusCode:200,writeHead(status,headers){this.statusCode=status;Object.assign(this.headers,headers);return this},setHeader(k,v){this.headers[k]=v},removeHeader(k){delete this.headers[k]},end(data){this.data=data;this.ended=true}})
 await handler(req,res)
 assert.ok(res.ended)
 return res
}
const index=await request('/')
assert.equal(index.statusCode,200)
assert.equal(index.headers['Content-Type'],'text/html; charset=utf-8')
assert.deepEqual(JSON.parse((await request('/api/status')).data),{live:false})
for(const path of ['/demo/later.mp4','/launch.mjs','/start.sh','/THIRD-PARTY-NOTICES.txt','/qa/camera.html','/assets/../launch.mjs','/.env','/index.html%00','/app/index.html']) assert.equal((await request(path)).statusCode,404)
assert.equal((await request('/','GET',{host:'evil.example:5247'})).statusCode,403)
assert.equal((await request('/','GET',{origin:'http://external.example'})).statusCode,403)
assert.equal((await request('/api/recognize','POST',{origin:'http://127.0.0.1:5247','x-asl-consent':'yes'})).statusCode,503)
assert.equal((await request('/api/splice','POST',{origin:'http://127.0.0.1:5247'})).statusCode,403)
const clip='/practice/original.mp4'
const whole=(await request(clip))
assert.equal(whole.statusCode,200)
assert.equal(whole.headers['Content-Type'],'video/mp4')
for(const [range,expected] of [['bytes=2-5',whole.data.subarray(2,6)],['bytes=6-',whole.data.subarray(6)],['bytes=-3',whole.data.subarray(-3)]]){
 const res=await request(clip,'GET',{range})
 assert.equal(res.statusCode,206)
 assert.deepEqual(res.data,expected)
}
assert.equal((await request(clip,'GET',{range:'bytes=5-2'})).statusCode,416)
assert.equal((await request(clip,'HEAD')).data,undefined)
if(render){
  const take = (await request('/practice/retake.mp4')).data
  const combined = Buffer.concat([whole.data,take])
  const output = await request('/api/splice','POST',{
    origin:'http://127.0.0.1:5247',
    'x-manuscript-edit':'1',
    'x-source-bytes':String(whole.data.length),
    'x-cut-start':'3.0',
    'x-cut-end':'44.0',
    'content-type':'application/octet-stream',
    'content-length':String(combined.length)
  }, combined)
  assert.equal(output.statusCode,200,String(output.statusCode===200?'':output.data))
  assert.equal(output.headers['Content-Type'],'video/mp4')
  assert.equal(output.data.toString('ascii',4,8),'ftyp')
  assert.equal(Number(output.headers['x-video-duration']),42)
  assert.equal(Number(output.headers['x-take-duration']),34)
  console.log('FFmpeg completed an actual render. Output duration',output.headers['x-video-duration'])
}
console.log('Local simulated requests passed. No sockets opened.')
