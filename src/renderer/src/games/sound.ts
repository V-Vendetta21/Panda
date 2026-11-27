// Game sound effects: bundled files (ElevenLabs generations, trimmed and balanced by
// scripts/process_sounds.py), played locally so games work offline. Sounds respect
// quiet mode, the game-sound toggle and the volume; fast inputs never stack loud
// repeats; hover is always silent. Every cue also has a visible counterpart in the UI.

import type { Settings } from '../../../shared/types.ts'
import paperOpen from '../assets/sounds/paper-open.ogg'
import bambooTap from '../assets/sounds/bamboo-tap.ogg'
import tileFlip from '../assets/sounds/tile-flip.ogg'
import stamp1 from '../assets/sounds/stamp-1.ogg'
import stamp2 from '../assets/sounds/stamp-2.ogg'
import stamp3 from '../assets/sounds/stamp-3.ogg'
import stamp4 from '../assets/sounds/stamp-4.ogg'
import inkCatch from '../assets/sounds/ink-catch.ogg'
import miss from '../assets/sounds/miss.ogg'
import clear from '../assets/sounds/clear.ogg'
import pandaNod from '../assets/sounds/panda-nod.ogg'

export const CUES = {
  'paper-open': paperOpen,
  'bamboo-tap': bambooTap,
  'tile-flip': tileFlip,
  'stamp-1': stamp1,
  'stamp-2': stamp2,
  'stamp-3': stamp3,
  'stamp-4': stamp4,
  'ink-catch': inkCatch,
  miss,
  clear,
  'panda-nod': pandaNod
} as const
export type Cue = keyof typeof CUES

/** Per-cue minimum gap, so mashing a key can't machine-gun a sound. */
const MIN_GAP: Partial<Record<Cue, number>> = { 'bamboo-tap': 90, miss: 250, clear: 600, 'panda-nod': 200, 'paper-open': 200 }
const POOL = 3

class SoundBoard {
  private pools = new Map<Cue, HTMLAudioElement[]>()
  private last = new Map<Cue, number>()
  private recent: number[] = []
  private volume = 0.7
  private enabled = true
  /** For tests and the "sound" visual counterpart: the last cues requested. */
  log: { cue: Cue; at: number; played: boolean }[] = []

  configure(s: Settings): void {
    this.enabled = s.games.sound && !s.quiet && s.games.volume > 0
    this.volume = s.games.volume
    if (!this.enabled) this.stopAll()
  }

  private pool(cue: Cue): HTMLAudioElement[] {
    let p = this.pools.get(cue)
    if (!p) {
      p = Array.from({ length: POOL }, () => {
        const a = new Audio(CUES[cue])
        a.preload = 'auto'
        return a
      })
      this.pools.set(cue, p)
    }
    return p
  }

  /** Load everything up front so the first tap isn't late. */
  warm(): void {
    for (const cue of Object.keys(CUES) as Cue[]) this.pool(cue)
  }

  play(cue: Cue, gain = 1): void {
    const now = performance.now()
    const played = this.enabled && now - (this.last.get(cue) ?? -1e9) >= (MIN_GAP[cue] ?? 50)
    this.log.push({ cue, at: Date.now(), played })
    if (this.log.length > 60) this.log.shift()
    if (!played) return
    // No more than three sounds starting in any 150 ms: overlapping turns stay gentle.
    this.recent = this.recent.filter((t) => now - t < 150)
    if (this.recent.length >= 3) return
    this.recent.push(now)
    this.last.set(cue, now)
    const pool = this.pool(cue)
    const a = pool.find((x) => x.paused || x.ended) ?? pool[0]
    a.volume = Math.max(0, Math.min(1, this.volume * gain))
    a.currentTime = 0
    void a.play().catch(() => {})
  }

  /** For tests: where each cue loads from and whether the file decoded. */
  probe(): { cue: Cue; src: string; ready: number; duration: number }[] {
    return [...this.pools.entries()].map(([cue, p]) => ({ cue, src: p[0].currentSrc || p[0].src, ready: p[0].readyState, duration: p[0].duration }))
  }

  stopAll(): void {
    for (const p of this.pools.values()) for (const a of p) a.pause()
  }
}

export const sounds = new SoundBoard()
;(window as unknown as { __pandaSounds?: SoundBoard }).__pandaSounds = sounds
