// Pawprint Pattern: cooperative memory. Panda taps two stamps; you repeat the trail and
// add one; Panda plays the whole trail back and adds another. Each successful repeat
// plus addition by you is one exchange; three exchanges win. A wrong stamp ends the round.

import type { Rng } from './rng.ts'

export const STAMPS = ['paw', 'sprout', 'crescent', 'tuft'] as const
export type Stamp = 0 | 1 | 2 | 3
export const STAMP_LABEL = ['Paw', 'Sprout', 'Crescent', 'Tuft'] as const
export const EXCHANGES_TO_WIN = 3

export type PawPhase = 'panda' | 'player' | 'won' | 'broken'

export interface PawState {
  trail: Stamp[]
  phase: PawPhase
  /** How far into the trail the player has repeated. */
  pos: number
  exchanges: number
  /** Where the trail broke: the expected stamp and what was pressed. */
  broke: { at: number; expected: Stamp; pressed: Stamp } | null
}

const rand = (rng: Rng) => Math.floor(rng() * 4) as Stamp

/** Panda opens with two stamps. */
export function startPaw(rng: Rng): PawState {
  return { trail: [rand(rng), rand(rng)], phase: 'panda', pos: 0, exchanges: 0, broke: null }
}

/** Panda's turn is over (playback done): your turn. */
export function toPlayer(s: PawState): PawState {
  return s.phase === 'panda' ? { ...s, phase: 'player', pos: 0 } : s
}

export type PressResult = { state: PawState; event: 'repeat' | 'added' | 'won' | 'wrong' | 'ignored' }

/**
 * You pressed a stamp. While repeating, it must match the trail. Once the trail is
 * repeated, the next press is your addition, which completes an exchange.
 */
export function press(s: PawState, stamp: Stamp): PressResult {
  if (s.phase !== 'player') return { state: s, event: 'ignored' }
  if (s.pos < s.trail.length) {
    if (s.trail[s.pos] !== stamp) {
      return { state: { ...s, phase: 'broken', broke: { at: s.pos, expected: s.trail[s.pos], pressed: stamp } }, event: 'wrong' }
    }
    return { state: { ...s, pos: s.pos + 1 }, event: 'repeat' }
  }
  const trail = [...s.trail, stamp]
  const exchanges = s.exchanges + 1
  if (exchanges >= EXCHANGES_TO_WIN) return { state: { ...s, trail, exchanges, phase: 'won', pos: 0 }, event: 'won' }
  return { state: { ...s, trail, exchanges, phase: 'panda', pos: 0 }, event: 'added' }
}

/** Panda adds its stamp after replaying the trail. */
export function pandaAdds(s: PawState, rng: Rng): PawState {
  if (s.phase !== 'panda' || s.exchanges === 0) return s
  return { ...s, trail: [...s.trail, rand(rng)] }
}

/** Same trail, from the top: offered after a break. */
export function replay(s: PawState): PawState {
  return { ...s, phase: 'panda', pos: 0, broke: null }
}

/** Playback speed per stamp, ms. */
export const stepMs = (slow: boolean) => (slow ? 950 : 600)
