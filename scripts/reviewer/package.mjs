import { createHash } from 'node:crypto'
import { readFile, writeFile, lstat, mkdir, readdir, chmod } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isAbsolute, extname, resolve, dirname, join } from 'node:path'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

const [, , src, dest, version, mode] = process.argv
assert.ok(!mode || mode === '--hosted')
const hosted = mode === '--hosted'
assert.ok([src,dest].every(p => p && isAbsolute(p)) && /^[a-f0-9]{7,40}$/.test(version || ''),
  'Usage: node package.mjs /absolute/clean/build /absolute/new/folder <commit-id>')
const tools = dirname(fileURLToPath(import.meta.url))
const source = resolve(src), target = resolve(dest)
assert.ok(source !== target && !target.startsWith(source + '/'), 'Use an independent output directory.')
const dist = join(source,'dist')
const modules = join(source,'node_modules')
const extensions = {
  '.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8','.woff2':'font/woff2','.wasm':'application/wasm','.mp4':'video/mp4'
}
const files = []
const check = (name,code) => {
  const blocked = [
    /-----BEGIN [A-Z ]*PRIVATE KEY|github_pat_|gh[pousr]_[a-z0-9]{30,}|\bBearer [A-Za-z0-9_.-]{30,}|s8k_[a-z0-9_-]{10,}/i,
    /\/Users\/|\/private\/tmp\/|sourceMappingURL=|data:video|data:audio|data:image\/(png|jpeg|webp);base64/i,
    /Dinner plans|phone is dead|order pizza for dinner|before I leave\.|\/demo\/[\w-]+\.mp4/i
  ]
  for (const re of blocked) assert.ok(!re.test(code), 'Unexpected private data, source map, media or transcript in '+name+' ('+re.source+')')
}

for (const item of await readdir(dist,{recursive:true})) {
  const stat = await lstat(join(dist,item))
  if (stat.isDirectory() && ['assets','practice'].includes(item)) continue
  assert.ok(stat.isFile() && (/^(?:index\.html|mark\.svg|practice\/(?:original|retake)\.mp4)$/.test(item) ||
    /^assets\/[a-zA-Z0-9_.-]+-[a-zA-Z0-9_-]{8,}\.(js|css|wasm|woff2)$/.test(item)), 'Unexpected distribution entry '+item)
  const bytes = await readFile(join(dist,item))
  assert.ok(bytes.length, 'Empty asset '+item)
  const ext = extname(item)
  if (['.html','.js','.css','.svg'].includes(ext)) check(item,bytes.toString())
  if (ext === '.mp4') {
    const media = JSON.parse(execFileSync('ffprobe', ['-v','error','-f','mov','-protocol_whitelist','file',
      '-show_entries','stream=codec_type,codec_name','-of','json',join(dist,item)],{encoding:'utf8'}))
    assert.deepEqual(media.streams,[{codec_type:'video',codec_name:'h264'}],'Expected one silent H.264 track in '+item)
    const original = join(source,'public',item)
    assert.ok((await lstat(original)).isFile() && (await readFile(original)).equals(bytes), 'Practice video does not match approved source.')
  }
  files.push([item,extensions[ext],bytes])
}
files.sort(([a],[b])=>a.localeCompare(b))
for (const path of ['index.html','mark.svg','practice/original.mp4','practice/retake.mp4'])
  assert.ok(files.some(([n])=>n===path), 'Missing '+path)
for (const ext of ['.js','.css','.woff2','.wasm']) assert.ok(files.some(([n])=>n.endsWith(ext)), 'Missing '+ext)
const landing = files.find(([n])=>n==='index.html')[2].toString()
for (const [,file] of landing.matchAll(/(?:src|href)="\/([^"]+)"/g)) assert.ok(files.some(([n])=>n===file),'Missing referenced entry '+file)
const notices = ['Manuscript '+version+'\nThird-party notices\n\n'+(hosted ?
  'Node.js and FFmpeg run on the Manuscript server.' :
  'Node.js, FFmpeg and ffprobe are provided by the reviewer. They are separate installations.')]
for (const name of ['@fontsource-variable/plus-jakarta-sans','@ternlight/base','lucide-react','react','react-dom','scheduler','vite','rolldown']) {
  const dir = join(modules,name)
  const meta = JSON.parse(await readFile(join(dir,'package.json'),'utf8'))
  const license = await readFile(join(dir,name==='vite' ? 'LICENSE.md':'LICENSE'),'utf8')
  notices.push(name+' '+meta.version+'\n'+(name==='vite' ? license.split('# Licenses of bundled dependencies')[0] : license).trim())
  if (name === 'rolldown') notices.push('Rolldown acknowledgements\n'+await readFile(join(dir,'THIRD-PARTY-LICENSE'),'utf8'))
}
const { rolldown } = await import(pathToFileURL(join(modules,'rolldown/dist/index.mjs')).href)
const entryFile = hosted ? join(tools,'../fly/serve.mjs') : join(tools,'serve.mjs')
const webUI = files.some(([name,,bytes]) => name.endsWith('.js') && bytes.includes('/api/practice/splice'))
assert.equal(webUI, hosted, 'Rebuild for the matching target. For Fly, use npm run build -- --mode hosted.')
if (hosted) {
  for (const [name, expected] of Object.entries({
    'practice/original.mp4':'94c47c09241e502bd23d87c2d6153b0a9fa4bd51853cef7016767e495614e16a',
    'practice/retake.mp4':'2efad8a3cbea43ba334aba260108891cc5760671edca0c8edc37b11c871c79c3'
  })) {
    assert.equal(createHash('sha256').update(files.find(([file]) => file === name)[2]).digest('hex'),expected,
      'Check ASL rights before changing hosted practice footage.')
  }
  const { renderPractice } = await import(join(source,'server/splice.mjs'))
  const { practiceRange } = await import(join(source,'src/practice.mjs'))
  const result = await renderPractice(join(dist,'practice'), practiceRange)
  assert.deepEqual([result.start,result.end,result.takeSeconds,result.seconds],[3,44,34,42])
  files.push(['practice/revision.mp4','video/mp4',result.video])
  files.push(['ASL-CREDITS.md','text/plain; charset=utf-8',await readFile(join(source,'ASL-CREDITS.md'))])
  files.push(['THIRD-PARTY-NOTICES.txt','text/plain; charset=utf-8',Buffer.from(notices.join('\n\n--------------------\n\n'))])
}
const build = await rolldown({
  input:entryFile, platform:'node',
  plugins:[{name:'manuscript-build',transform(code,id){
    if (id === entryFile) return code.replace('__VERSION__',JSON.stringify(version)).replace('__ASSETS__',JSON.stringify(files.map(([name,type])=>[name,type])))
  },resolveId(id){
    if (/^manuscript\/(splice|api|signspeak)$/.test(id)) return join(source,'server',id.slice(11)+'.mjs')
  }}],
})
let output
try { ({output}=await build.generate({format:'esm',minify:true,sourcemap:false})) }
finally { await build.close() }
assert.equal(output.length,1)
const [entry]=output
assert.equal(entry.type,'chunk')
assert.ok(entry.imports.every(i=>i.startsWith('node:')) && !entry.dynamicImports.length, 'Runtime needs an external module.')
assert.ok(entry.code.includes('iris.5.gaze') && entry.code.includes('libx264') && entry.code.includes('practice/original.mp4'))
check('launch.mjs',entry.code)
await mkdir(target)
for (const dir of ['app','app/assets','app/practice']) await mkdir(join(target,dir))
for (const [item,,bytes] of files) await writeFile(join(target,'app',item),bytes)
await writeFile(join(target,'launch.mjs'),entry.code+'\n')
if (hosted) {
  for (const file of ['Dockerfile','fly.toml']) await writeFile(join(target,file),await readFile(join(tools,'../fly',file)))
  console.log('Prepared isolated Fly context for Manuscript '+version)
  process.exit(0)
}
await writeFile(join(target,'THIRD-PARTY-NOTICES.txt'),notices.join('\n\n--------------------\n\n')+'\n')
for(const name of ['Open Manuscript.command','start.sh']){
  await writeFile(join(target,name),await readFile(join(tools,name)))
  await chmod(join(target,name),0o755)
}
await writeFile(join(target,'ASL-CREDITS.md'),await readFile(join(source,'ASL-CREDITS.md')))
await writeFile(join(target,'START-HERE.md'),await readFile(join(tools,'START-HERE.md')))
console.log('Packaged Manuscript %s at %s (%d approved static files and bundled Node server).',version,target,files.length)
