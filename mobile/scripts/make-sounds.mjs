// AAC (.m4a) copies of Panda's bundled game sounds for the mobile build: iOS WebKit plays
// AAC but not Ogg Vorbis. Same masters, same levels.   node scripts/make-sounds.mjs
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

const src = resolve(import.meta.dirname, '../../src/renderer/src/assets/sounds')
const out = resolve(import.meta.dirname, '../src/sounds')
for (const f of readdirSync(src).filter((f) => f.endsWith('.ogg'))) {
  const dest = join(out, basename(f, '.ogg') + '.m4a')
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(src, f), '-c:a', 'aac', '-b:a', '96k', dest], { stdio: 'inherit' })
  if (r.status !== 0) process.exit(r.status ?? 1)
  console.log(dest)
}
