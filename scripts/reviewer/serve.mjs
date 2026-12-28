import { serve } from './static.mjs'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { createAPI } from 'manuscript/api'
import { createSplice } from 'manuscript/splice'
import { createSignSpeak } from 'manuscript/signspeak'

const args = process.argv.slice(2)
const fail = message => { console.error(message); process.exit(1) }
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 14)) fail('Manuscript needs Node.js 22.14 or later.')
let port = 5196, openBrowser = false, live = false
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--live') live = true
  else if (args[i] === '--open') openBrowser = true
  else if (args[i] === '--port' && /^\d{4,5}$/.test(args[i+1])) port = Number(args[++i])
  else fail('Usage: node launch.mjs [--port 5196] [--open] [--live]')
}
if (port < 1024 || port > 65535) fail('Choose a port between 1024 and 65535.')
const key = live ? process.env.SIGN_SPEAK_API_KEY?.trim() : ''
if (live && !key) fail('For optional live translation, set your own SIGN_SPEAK_API_KEY in this terminal. Omit --live to use Manuscript offline.')
delete process.env.SIGN_SPEAK_API_KEY
delete process.env.SIGNSPEAK_API_KEY
const address = '127.0.0.1:' + port
const origin = 'http://' + address
const api = createAPI({ provider: key ? createSignSpeak({apiKey:key}) : null })
const splice = createSplice()

// The path table is generated at packaging time. HTTP requests never select disk paths.
const assets = new Map(__ASSETS__.map(([path, type]) => {
  let bytes
  try { bytes = readFileSync(new URL('./app/' + path, import.meta.url)) }
  catch { fail('Could not open ' + path + '. Extract the full ZIP before launching.') }
  return ['/' + path, { type, bytes }]
}))
assets.set('/', assets.get('/index.html'))

const server = createServer(async (req,res) => {
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Referrer-Policy','no-referrer')
  if (req.headers.host !== address || req.socket.remoteAddress !== '127.0.0.1' ||
      (req.headers.origin && req.headers.origin !== origin)) return res.writeHead(403).end()
  try {
    await splice(req, res, () => api(req,res,() => serve(req,res,assets)))
  } catch {
    if (res.headersSent) res.destroy()
    else res.writeHead(500).end()
  }
})

const env = { PATH: [process.env.PATH,'/opt/homebrew/bin','/usr/local/bin'].filter(Boolean).join(':') }
const inspect = (name,flag) => spawnSync(name, ['-hide_banner', flag], { env, encoding:'utf8', timeout: 6000 })
const encoder = inspect('ffmpeg','-encoders')
if (encoder.status !== 0 || !/\blibx264\b/.test(encoder.stdout) || inspect('ffprobe','-version').status !== 0)
  console.warn('For video replacement, install FFmpeg with libx264 and ffprobe on PATH, then restart Manuscript.')
server.on('error', e => fail(e.code === 'EADDRINUSE' ? 'Port '+port+' is busy. Stop the other server or run node launch.mjs --port '+(port === 5197 ? 5198 : 5197)+' for a separate library.' : 'Could not start Manuscript on ' + address))
server.listen(port, '127.0.0.1', () => {
  console.log('Manuscript ' + __VERSION__ + '  ' + origin + '/')
  console.log(live ? 'Live translations use your own Sign-Speak credits.' : 'Offline mode. Live Sign-Speak requests are disabled.')
  console.log('Keep this window open. Press Control-C to stop.')
  if (openBrowser && process.platform === 'darwin') {
    const child = spawn('/usr/bin/open', [origin + '/'], { stdio:'ignore',env })
    child.on('error', () => console.warn('Open the local address above in your browser.'))
    child.unref()
  }
})
