// Ink Catch: cooperative timing. Drops fall in three lanes into paper cups. Brush drops are
// yours (tap the lane, or press 1–3, as the drop reaches the catch zone); paw drops are
// Panda's and are caught automatically. One practice drop first, then a short run that
// speeds up a little. The same rules drive an untimed mode where each drop waits for you.

import type { Rng } from './rng.ts'

export type Owner = 'panda' | 'player'
export type DropResult = 'pending' | 'caught' | 'missed'

export interface Drop {
  id: number
  lane: 0 | 1 | 2
  owner: Owner
  /** Game-clock ms when the drop reaches the catch zone. */
  at: number
  /** How long it is visible while falling. */
  fall: number
  result: DropResult
  practice?: boolean
}

/** Half-width of the catch window around `at`, ms. */
export const WINDOW = 280
/** Two of your drops never need input closer together than this. */
export const PLAYER_GAP = WINDOW * 2 + 260

export interface InkState {
  drops: Drop[]
  streak: number
  bestStreak: number
  caught: number
  missed: number
  done: boolean
}

/**
 * Build a run: one practice drop, then `count` drops. Spacing shrinks from 1400 to
 * 850 ms and fall time from 1700 to 1250 ms; your drops are kept PLAYER_GAP apart.
 */
export function makeRun(rng: Rng, count = 16): Drop[] {
  const drops: Drop[] = [{ id: 0, lane: 1, owner: 'player', at: 2600, fall: 2200, result: 'pending', practice: true }]
  let t = 5200
  let lastPlayer = -Infinity
  let pandaRun = 0
  for (let i = 0; i < count; i++) {
    const k = i / Math.max(1, count - 1)
    const spacing = 1400 - 550 * k
    const fall = 1700 - 450 * k
    // Roughly half are yours, never more than two of Panda's in a row.
    let owner: Owner = rng() < 0.55 || pandaRun >= 2 ? 'player' : 'panda'
    if (owner === 'player' && t - lastPlayer < PLAYER_GAP) owner = 'panda'
    pandaRun = owner === 'panda' ? pandaRun + 1 : 0
    const lane = Math.floor(rng() * 3) as 0 | 1 | 2
    drops.push({ id: i + 1, lane, owner, at: Math.round(t), fall: Math.round(fall), result: 'pending' })
    if (owner === 'player') lastPlayer = t
    t += spacing
  }
  return drops
}

export function startInk(drops: Drop[]): InkState {
  return { drops, streak: 0, bestStreak: 0, caught: 0, missed: 0, done: false }
}

const finish = (s: InkState): InkState => ({ ...s, done: s.drops.every((d) => d.result !== 'pending') })

function resolve(s: InkState, id: number, result: 'caught' | 'missed'): InkState {
  const d = s.drops.find((x) => x.id === id)
  if (!d || d.result !== 'pending') return s
  const drops = s.drops.map((x) => (x.id === id ? { ...x, result } : x))
  const counted = !d.practice && d.owner === 'player'
  const streak = result === 'caught' ? s.streak + 1 : 0
  return finish({
    ...s,
    drops,
    streak: d.practice ? s.streak : streak,
    bestStreak: d.practice ? s.bestStreak : Math.max(s.bestStreak, streak),
    caught: s.caught + (counted && result === 'caught' ? 1 : 0),
    missed: s.missed + (counted && result === 'missed' ? 1 : 0)
  })
}

/** Advance the game clock: Panda catches its own drops; your late drops are missed. */
export function tick(s: InkState, now: number): { state: InkState; events: { drop: Drop; result: 'caught' | 'missed' }[] } {
  let state = s
  const events: { drop: Drop; result: 'caught' | 'missed' }[] = []
  for (const d of s.drops) {
    if (d.result !== 'pending') continue
    if (d.owner === 'panda' && now >= d.at) {
      state = resolve(state, d.id, 'caught')
      events.push({ drop: d, result: 'caught' })
    } else if (d.owner === 'player' && !d.practice && now > d.at + WINDOW) {
      state = resolve(state, d.id, 'missed')
      events.push({ drop: d, result: 'missed' })
    }
  }
  return { state, events }
}

/** The player drop you can act on now, if any. */
export function catchable(s: InkState, now: number): Drop | null {
  return s.drops.find((d) => d.owner === 'player' && d.result === 'pending' && (d.practice ? now >= d.at - WINDOW : Math.abs(now - d.at) <= WINDOW)) ?? null
}

/**
 * You pressed a lane. Matching lane inside the window: caught. Wrong lane while one of
 * your drops is in the window: that drop is missed. Nothing in the window: ignored.
 */
export function pressLane(s: InkState, lane: number, now: number): { state: InkState; result: 'caught' | 'missed' | 'early'; drop: Drop | null } {
  const d = catchable(s, now)
  if (!d) return { state: s, result: 'early', drop: null }
  const result = d.lane === lane ? 'caught' : 'missed'
  if (d.practice && result === 'missed') return { state: s, result: 'missed', drop: d } // practice: just try again
  return { state: resolve(s, d.id, result), result, drop: d }
}

// ---- untimed: one drop at a time, same lane rule and scoring

/** The next unresolved drop, in order. */
export const nextDrop = (s: InkState): Drop | null => s.drops.filter((d) => d.result === 'pending').sort((a, b) => a.at - b.at)[0] ?? null

/** Untimed: resolve Panda's next drop (it always catches). */
export function untimedPanda(s: InkState): InkState {
  const d = nextDrop(s)
  return d && d.owner === 'panda' ? resolve(s, d.id, 'caught') : s
}

/** Untimed: your answer for the waiting drop. */
export function untimedPress(s: InkState, lane: number): { state: InkState; result: 'caught' | 'missed' | 'none'; drop: Drop | null } {
  const d = nextDrop(s)
  if (!d || d.owner !== 'player') return { state: s, result: 'none', drop: null }
  const result = d.lane === lane ? 'caught' : 'missed'
  if (d.practice && result === 'missed') return { state: s, result: 'missed', drop: d }
  return { state: resolve(s, d.id, result), result, drop: d }
}

export const runLength = (drops: Drop[]) => Math.max(...drops.map((d) => d.at)) + WINDOW
