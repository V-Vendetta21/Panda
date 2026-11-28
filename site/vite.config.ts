import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Static site: relative asset paths so it works on any host or sub-path (GitHub Pages, a CDN).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'es2022', sourcemap: false }
})
