import { createServer } from 'node:http'
import { readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAPI } from 'manuscript/api'
import { createSplice } from 'manuscript/splice'
import { createSignSpeak } from 'manuscript/signspeak'
import { serve } from '../reviewer/static.mjs'

const publicHost = 'manuscript-asl.fly.dev'
const key = process.env.SIGN_SPEAK_API_KEY?.trim()
const accessCode = process.env.MANUSCRIPT_ACCESS_CODE?.trim()
delete process.env.SIGN_SPEAK_API_KEY
delete process.env.MANUSCRIPT_ACCESS_CODE
const provider = key && accessCode ? createSignSpeak({ apiKey: key }) : null
const api = createAPI({ publicHost, provider, accessCode })
const splice = createSplice({ publicHost })

// One process per container. Remove interrupted jobs before taking requests.
for (const name of readdirSync(tmpdir())) {
  if (/^manuscript-(splice|check)-[A-Za-z0-9]{6}$/.test(name)) {
    rmSync(join(tmpdir(),name), { recursive:true, force:true })
  }
}
const assets = new Map(__ASSETS__.map(([path, type]) =>
  ['/'+path, { type, bytes:readFileSync(new URL('./app/'+path, import.meta.url)) }]))
assets.set('/', assets.get('/index.html'))
assets.set('/api/practice/splice', assets.get('/practice/revision.mp4'))
assets.delete('/practice/revision.mp4')

const server = createServer(async (req,res) => {
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Permissions-Policy','camera=(self), microphone=(self), geolocation=()')
  const { host, origin } = req.headers
  if (host !== publicHost || req.headers['x-forwarded-proto'] !== 'https' ||
      (origin && origin !== 'https://' + publicHost)) return res.writeHead(403).end()
  const path = req.url.split('?')[0]
  try {
    if (path === '/api/practice/splice') {
      // These bounds are asserted against the actual FFmpeg output at build time.
      for (const [name,value] of Object.entries({
        'x-video-duration':'42', 'x-take-duration':'34', 'x-cut-start':'3', 'x-cut-end':'44'
      })) res.setHeader(name,value)
      return serve(req,res,assets)
    }
    await splice(req,res,() => api(req,res,() => serve(req,res,assets)))
  } catch {
    if (res.headersSent) res.destroy()
    else res.writeHead(500).end()
  }
})
server.requestTimeout = 120_000
server.listen(8080, '0.0.0.0', () => console.log('Manuscript '+__VERSION__+' listening on 8080.'))
