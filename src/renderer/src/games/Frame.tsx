// Shared game chrome: the Panda portrait, Back to games / Restart / Quit / sound,
// the instruction line, Resume after a pause, and the game clock.

import { useEffect, useRef, type ReactNode } from 'react'
import type { EffectiveMotion, Settings } from '../../../shared/types.ts'
import { api } from '../lib/use-panda.ts'
import { Sym, type SymbolName } from '../symbols/Symbol.tsx'
import baseSrc from '../assets/panda-base.png'
import pupilsSrc from '../assets/panda-pupils.png'
import pandaSrc from '../assets/panda.png'
import rig from '../assets/rig.json'
import { games, type GameId, type Session } from './session.ts'
import { sounds } from './sound.ts'

export type Mood = 'idle' | 'watch' | 'clue' | 'turn' | 'sideeye' | 'nod' | 'smirk'

export interface GameProps {
  settings: Settings
  motion: EffectiveMotion
  /** The board is on screen and the island is open: the clock may run. */
  active: boolean
}

const pupilOrigin = `50% ${(rig.pupils.bottom * 100).toFixed(2)}%`

/**
 * Panda in a little frame, with the same half-lidded eyes and crooked smirk as on the
 * desktop: side-eye after a bad move, a nod when things go well, a paw raised for clues.
 * `beat` changes replay the reaction; in Reduced motion the pose holds without moving.
 */
export function Portrait({ mood, say, symbol, beat = 0 }: { mood: Mood; say: string; symbol?: SymbolName; beat?: number }) {
  return (
    <div className="portrait-row">
      <div className="portrait" data-mood={mood} key={`${mood}-${beat}`} aria-hidden="true">
        <img className="p-sprite" src={pandaSrc} alt="" />
        <img className="p-base" src={baseSrc} alt="" />
        <img className="p-pupils" src={pupilsSrc} alt="" style={{ transformOrigin: pupilOrigin }} />
        <svg className="p-paw" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <ellipse cx="12" cy="14" rx="7" ry="6.5" fill="#3a3a4c" stroke="#2a2c3b" strokeWidth="2" />
          <circle cx="9" cy="13" r="1.4" fill="#5b5b6e" />
          <circle cx="15" cy="13" r="1.4" fill="#5b5b6e" />
        </svg>
      </div>
      <p className="speech" role="status" aria-live="polite">
        {symbol && <Sym name={symbol} size={16} />}
        <span>{say}</span>
      </p>
    </div>
  )
}

/** Advance a session's game clock while the board is active and not paused. */
export function useGameClock(game: GameId, session: Session<unknown> | undefined, active: boolean, running: boolean): void {
  const last = useRef<number | null>(null)
  useEffect(() => {
    if (!session || !active || session.paused || !running) {
      last.current = null
      return
    }
    let raf = 0
    const step = (t: number) => {
      // dt is capped: a stalled frame never jumps the game forward.
      const dt = last.current === null ? 0 : Math.min(100, t - last.current)
      last.current = t
      if (dt > 0) games.update(game, (s) => ({ ...s, clock: s.clock + dt }))
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [game, session?.paused, active, running, session === undefined])
}

export function GameFrame({
  title,
  symbol,
  instruction,
  settings,
  session,
  game,
  onRestart,
  children
}: {
  title: string
  symbol: SymbolName
  instruction: string
  settings: Settings
  session: Session<unknown> | undefined
  game: GameId
  onRestart: () => void
  children: ReactNode
}) {
  const soundOn = settings.games.sound && !settings.quiet
  return (
    <section className="game" aria-label={title}>
      <header className="game-head">
        <button className="btn small ghost back" onClick={() => games.open(null)}>
          <Sym name="back" size={14} /> Back to games
        </button>
        <h3 className="game-title">
          <Sym name={symbol} size={18} /> {title}
        </h3>
        <button
          className="icon-btn"
          aria-pressed={soundOn}
          aria-label={soundOn ? 'Game sound on' : 'Game sound off'}
          title={settings.quiet ? 'Quiet mode is on' : soundOn ? 'Game sound on' : 'Game sound off'}
          onClick={() => void api.act({ type: 'settings.update', patch: { games: { sound: !settings.games.sound } } })}
        >
          <Sym name={soundOn ? 'soundOn' : 'muted'} size={17} />
        </button>
      </header>
      <p className="instruction">{instruction}</p>
      {session?.paused ? (
        <div className="paused" role="group" aria-label="Paused">
          <Sym name="pause" size={18} /> <span>Paused.</span>
          <button
            className="btn small primary"
            autoFocus
            onClick={() => {
              sounds.play('paper-open')
              games.update(game, (s) => ({ ...s, paused: false }))
            }}
          >
            <Sym name="play" size={14} /> Resume
          </button>
        </div>
      ) : (
        children
      )}
      <footer className="game-foot">
        <button className="btn small ghost" onClick={onRestart}>
          <Sym name="restart" size={14} /> Restart
        </button>
        <button className="btn small ghost" onClick={() => games.quit(game)}>
          <Sym name="close" size={14} /> Quit game
        </button>
      </footer>
    </section>
  )
}

/** Keys 1..n on a focused board. */
export function numberKey(e: { key: string }, n: number): number | null {
  const k = Number(e.key)
  return Number.isInteger(k) && k >= 1 && k <= n ? k - 1 : null
}

/** A touch-first screen (phones, tablets): game copy says "tap" and leaves out key hints. */
export const TOUCH = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches

/** "click it or press 1, 2 or 3" on a computer, "tap it" on a touch screen. */
export function pickHint(click: string, keys: string, tap: string): string {
  return TOUCH ? tap : `${click} or press ${keys}`
}
