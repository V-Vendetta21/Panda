// Bamboo Bluff: Panda hides a bamboo shoot under one of three paper tiles and gives two
// hints. After the first hint more than one tile still fits; both together fit exactly one.
// Clues are generated from the actual tiles and every round is checked for a unique answer.

import { pick, shuffle, type Rng } from './rng.ts'

export type Feature = 'stripe' | 'scallop' | 'stamp'
export const FEATURES: Feature[] = ['stripe', 'scallop', 'stamp']

/** Readable names, so the puzzle works without colour and with a screen reader. */
export const FEATURE_LABEL: Record<Feature, { yes: string; no: string }> = {
  stripe: { yes: 'striped', no: 'no stripe' },
  scallop: { yes: 'scalloped edge', no: 'straight edge' },
  stamp: { yes: 'stamped', no: 'no stamp' }
}

export interface Tile {
  stripe: boolean
  scallop: boolean
  stamp: boolean
}

export interface Hint {
  feature: Feature
  value: boolean
  text: string
}

export interface BluffRound {
  tiles: Tile[]
  answer: number
  hints: [Hint, Hint]
}

export const ROUNDS = 3

const HINT_TEXT: Record<Feature, { yes: string; no: string }> = {
  stripe: { yes: 'It’s under a striped tile.', no: 'No stripe on its tile.' },
  scallop: { yes: 'Its tile has a scalloped edge.', no: 'Its tile has a straight edge.' },
  stamp: { yes: 'Look for a stamp.', no: 'Its tile isn’t stamped.' }
}

export function hint(feature: Feature, value: boolean): Hint {
  return { feature, value, text: HINT_TEXT[feature][value ? 'yes' : 'no'] }
}

export const fits = (t: Tile, h: Hint) => t[h.feature] === h.value

/** Tiles that satisfy every given hint. */
export function candidates(tiles: Tile[], hints: Hint[]): number[] {
  return tiles.map((t, i) => (hints.every((h) => fits(t, h)) ? i : -1)).filter((i) => i >= 0)
}

/** A round is valid when hint 1 leaves 2+ tiles and both hints leave exactly the answer. */
export function isValid(r: BluffRound): boolean {
  const first = candidates(r.tiles, [r.hints[0]])
  const both = candidates(r.tiles, r.hints)
  return first.length >= 2 && first.includes(r.answer) && both.length === 1 && both[0] === r.answer
}

export function describeTile(t: Tile): string {
  return FEATURES.map((f) => FEATURE_LABEL[f][t[f] ? 'yes' : 'no']).join(', ')
}

export function generateRound(rng: Rng): BluffRound {
  for (let attempt = 0; attempt < 500; attempt++) {
    const combos: Tile[] = []
    for (let n = 0; n < 8; n++) combos.push({ stripe: !!(n & 1), scallop: !!(n & 2), stamp: !!(n & 4) })
    const tiles = shuffle(rng, combos).slice(0, 3)
    const answer = Math.floor(rng() * 3)
    const all: Hint[] = FEATURES.flatMap((f) => [hint(f, true), hint(f, false)]).filter((h) => fits(tiles[answer], h))
    const firsts = shuffle(rng, all).filter((h) => candidates(tiles, [h]).length >= 2)
    for (const h1 of firsts) {
      const seconds = all.filter((h2) => h2.feature !== h1.feature && candidates(tiles, [h1, h2]).length === 1)
      if (seconds.length) {
        const round: BluffRound = { tiles, answer, hints: [h1, pick(rng, seconds)] }
        if (isValid(round)) return round
      }
    }
  }
  throw new Error('could not build a Bamboo Bluff round')
}

/** What a pick means: correct, or which revealed hint the picked tile breaks. */
export function judge(r: BluffRound, picked: number, hintsShown: number): { correct: boolean; ruledOutBy: Hint | null } {
  if (picked === r.answer) return { correct: true, ruledOutBy: null }
  const broken = r.hints.find((h) => !fits(r.tiles[picked], h)) ?? null
  void hintsShown
  return { correct: false, ruledOutBy: broken }
}
