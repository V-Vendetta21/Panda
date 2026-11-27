import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import { defaultClientConditions, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const PAGES = ['buddy', 'bubble', 'island', 'app', 'voice'] as const

// The CSP goes into the built HTML only: the dev server needs inline module preambles
// for React refresh, which a strict CSP would block. Only the hidden voice page may
// compile WebAssembly and load the bundled speech model from panda-asset://.
const csp: Plugin = {
  name: 'panda-csp',
  apply: 'build',
  transformIndexHtml(html, ctx) {
    const voice = ctx.filename.endsWith('voice.html')
    const policy = [
      "default-src 'none'",
      voice ? "script-src 'self' 'wasm-unsafe-eval' panda-asset:" : "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      voice ? "connect-src 'self' panda-asset:" : "connect-src 'none'",
      voice ? "worker-src 'self' blob:" : "worker-src 'none'",
      voice ? "media-src 'self' blob:" : "media-src 'self' data:",
      "base-uri 'none'",
      "form-action 'none'"
    ].join('; ')
    return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`)
  }
}

export default defineConfig({
  main: {
    build: {
      rolldownOptions: { input: { index: resolve('src/main/index.ts') } }
    }
  },
  preload: {
    build: {
      // Sandboxed preloads can't require sibling chunks: build each one self-contained.
      isolatedEntries: true,
      externalizeDeps: false,
      rolldownOptions: {
        input: { index: resolve('src/preload/index.ts'), voice: resolve('src/preload/voice.ts') },
        // Sandboxed preloads must be CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    root: resolve('src/renderer'),
    plugins: [react(), csp],
    // onnxruntime-web: load the WASM runtime from panda-asset://ort/ (shipped once in
    // resources) instead of bundling a second 26 MB copy into the renderer.
    resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
    worker: { format: 'es' },
    build: {
      minify: true,
      chunkSizeWarningLimit: 4000,
      rolldownOptions: {
        input: Object.fromEntries(PAGES.map((p) => [p, resolve(`src/renderer/${p}.html`)]))
      }
    }
  }
})
