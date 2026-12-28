import { existsSync, readFileSync } from 'node:fs'
import { defineConfig,loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import {createAPI} from './server/api.mjs'
import {createSignSpeak} from './server/signspeak.mjs'
import {createSplice} from './server/splice.mjs'

export default defineConfig(({mode,command,isPreview})=>{
  const env = loadEnv(mode, process.cwd(), ['SIGN_SPEAK_', 'SIGNSPEAK_'])
  const apiKey = env.SIGN_SPEAK_API_KEY?.trim() || env.SIGNSPEAK_API_KEY?.trim()
  function addRoutes(server) {
    const provider = apiKey ? createSignSpeak({apiKey}) : null
    server.middlewares.use(createSplice())
    server.middlewares.use(createAPI({provider}))
  }
  const hasDemo = command === 'serve' && !isPreview && ['before.mp4', 'after.mp4', 'later.mp4', 'after.jpg']
    .every(name => existsSync(new URL(`./public/demo/${name}`, import.meta.url)))
  // Keep private local recordings out of every production build, even on a developer's machine.
  const releaseMedia = {
    name: 'manuscript-release-media', apply: 'build',
    generateBundle() {
      for (const fileName of ['mark.svg', 'practice/original.mp4', 'practice/retake.mp4']) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL('./public/' + fileName, import.meta.url)) })
      }
    }
  }
  return {
    build:{copyPublicDir:false},
    define:{__HAS_DEMO__:JSON.stringify(hasDemo)},
    plugins:[react(),releaseMedia,{name:'manuscript-local', configureServer:addRoutes,configurePreviewServer:addRoutes}],
    optimizeDeps:{exclude:['@ternlight/base']},
    server:{host:'127.0.0.1',port:5196,strictPort:true,cors:false},
    preview:{host:'127.0.0.1',port:5196,strictPort:true,cors:false}
  }
})
