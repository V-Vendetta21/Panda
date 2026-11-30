import react from '@vitejs/plugin-react'
import { basename, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

// The mobile app reuses Panda's desktop UI (Island, chat, games, Notebook) and shared logic
// straight from ../src. One swap: iOS WebKit can't play Ogg Vorbis, so the game sounds the
// desktop imports as .ogg resolve to AAC copies made by `npm run sounds`.
const aacSounds = (): Plugin => ({
  name: 'panda-aac-sounds',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source.endsWith('.ogg') && importer?.includes('/games/')) return resolve(import.meta.dirname, 'src/sounds', basename(source, '.ogg') + '.m4a')
    return null
  }
})

export default defineConfig({
  base: './',
  plugins: [aacSounds(), react()],
  // One React and one Motion for both the app and the shared components under ../src.
  resolve: { dedupe: ['react', 'react-dom', 'motion', 'lenis'] },
  server: { fs: { allow: ['..'] } },
  build: { target: 'es2022', sourcemap: false, assetsInlineLimit: 0 }
})
