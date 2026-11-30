// Bamboo Bluff: three paper tiles, one hides a bamboo shoot. Panda gives two hints; the
// first leaves it open, both together point to one tile. Three quick rounds.

import { useEffect, useRef, type KeyboardEvent } from 'react'
import { describeTile, FEATURE_LABEL, FEATURES, generateRound, judge, ROUNDS, type BluffRound, type Hint, type Tile } from '../../../shared/games/bamboo-bluff.ts'
import { seeded } from '../../../shared/games/rng.ts'
import { Sym } from '../symbols/Symbol.tsx'
import { GameFrame, numberKey, pickHint, Portrait, TOUCH, useGameClock, type GameProps, type Mood } from './Frame.tsx'
import { games, useSession } from './session.ts'
import { sounds } from './sound.ts'

interface Bluff {
  rounds: BluffRound[]
  round: number
  hints: 1 | 2
  /** Game-clock time when Panda gives the second hint by itself. */
  hint2At: number
  picked: number | null
  ruledOut: Hint | null
  score: number
  done: boolean
  beat: number
}

const HINT_DELAY = 3200

function fresh(): Bluff {
  const rng = seeded(Date.now() & 0xffffffff)
  return { rounds: Array.from({ length: ROUNDS }, () => generateRound(rng)), round: 0, hints: 1, hint2At: HINT_DELAY, picked: null, ruledOut: null, score: 0, done: false, beat: 0 }
}

export function startBluff(): void {
  sounds.play('paper-open')
  games.start<Bluff>('bluff', fresh())
}

function TileArt({ tile, flipped, bamboo }: { tile: Tile; flipped: boolean; bamboo: boolean }) {
  return (
    <svg viewBox="0 0 80 90" className="tile-art" aria-hidden="true">
      {flipped ? (
        <>
          <rect x="6" y="6" width="68" height="78" rx="8" className="tile-back" />
          {bamboo ? (
            <g className="shoot">
              <path d="M40 74V30M40 50h0M40 38h0" />
              <path d="M40 40c7-2 11-7 12-14M40 46c-6-1-10-5-11-11" />
            </g>
          ) : (
            <path d="M28 46h24" className="empty" />
          )}
        </>
      ) : (
        <>
          <path
            className="tile-face"
            d={tile.scallop ? 'M6 14q6-8 12 0t12 0 12 0 12 0 12 0 12 0V84H6z' : 'M6 12a6 6 0 0 1 6-6h56a6 6 0 0 1 6 6v72H6z'}
          />
          {tile.stripe && <path d="M6 44h68" className="stripe" />}
          {tile.stamp && (
            <g className="stamp-mark">
              <circle cx="56" cy="66" r="9" />
              <path d="M51 66h10M56 61v10" />
            </g>
          )}
        </>
      )}
    </svg>
  )
}

export function BambooBluff({ settings, motion, active }: GameProps) {
  const session = useSession<Bluff>('bluff')
  const board = useRef<HTMLDivElement>(null)
  const g = session?.state
  const r = g ? g.rounds[g.round] : null
  useGameClock('bluff', session, active, !!g && !g.done && g.picked === null && g.hints === 1)

  // Panda's second hint, on the game clock (so a pause holds it back too).
  useEffect(() => {
    if (!session || !g || g.hints !== 1 || g.picked !== null) return
    if (session.clock >= g.hint2At) {
      sounds.play('panda-nod')
      games.update<Bluff>('bluff', (s) => ({ ...s, state: { ...s.state, hints: 2, beat: s.state.beat + 1 } }))
    }
  }, [session?.clock])

  useEffect(() => {
    if (active && session && !session.paused) board.current?.focus()
  }, [active, session?.paused, g?.round])

  if (!session || !g || !r) return null

  const pickTile = (i: number) => {
    if (g.picked !== null || g.done || session.paused) return
    const j = judge(r, i, g.hints)
    sounds.play('tile-flip')
    sounds.play(j.correct ? 'panda-nod' : 'miss')
    games.update<Bluff>('bluff', (s) => ({ ...s, state: { ...s.state, picked: i, ruledOut: j.ruledOutBy, score: s.state.score + (j.correct ? 1 : 0), hints: 2, beat: s.state.beat + 1 } }))
  }

  const next = () => {
    if (g.round + 1 >= ROUNDS) {
      if (g.score >= 2) sounds.play('clear')
      games.update<Bluff>('bluff', (s) => ({ ...s, state: { ...s.state, done: true, beat: s.state.beat + 1 } }))
      return
    }
    sounds.play('paper-open')
    games.update<Bluff>('bluff', (s) => ({
      ...s,
      clock: 0,
      state: { ...s.state, round: s.state.round + 1, hints: 1, hint2At: HINT_DELAY, picked: null, ruledOut: null, beat: s.state.beat + 1 }
    }))
  }

  const onKey = (e: KeyboardEvent) => {
    const n = numberKey(e, 3)
    if (n !== null) {
      e.preventDefault()
      pickTile(n)
    } else if ((e.key === 'Enter' || e.key === ' ') && g.picked !== null && e.target === board.current) {
      e.preventDefault()
      next()
    } else if (e.key === 'h' && g.hints === 1 && g.picked === null) {
      games.update<Bluff>('bluff', (s) => ({ ...s, clock: s.state.hint2At }))
    }
  }

  const correct = g.picked !== null && g.picked === r.answer
  let mood: Mood = g.hints === 1 ? 'clue' : 'smirk'
  let say = g.hints === 1 ? r.hints[0].text : `${r.hints[0].text} And: ${r.hints[1].text.charAt(0).toLowerCase()}${r.hints[1].text.slice(1)}`
  let symbol: 'win' | 'miss' | 'bambooBluff' = 'bambooBluff'
  if (g.done) {
    mood = g.score >= 2 ? 'nod' : 'sideeye'
    say = g.score === 3 ? 'Three for three. Fine, you can stay.' : g.score === 2 ? 'Two of three. Respectable.' : 'Bamboo stays hidden. My bamboo.'
    symbol = g.score >= 2 ? 'win' : 'miss'
  } else if (g.picked !== null) {
    mood = correct ? 'nod' : 'sideeye'
    say = correct ? 'Yep. That’s my bamboo.' : `Not that one: ${g.ruledOut ? g.ruledOut.text.replace(/\.$/, '').toLowerCase() : 'the hints said otherwise'}.`
    symbol = correct ? 'win' : 'miss'
  }

  return (
    <GameFrame
      title="Bamboo Bluff"
      symbol="bambooBluff"
      instruction={`Panda hides a bamboo shoot under one tile and gives two hints. Pick a tile: ${pickHint('click it', '1, 2 or 3', 'tap it')}.`}
      settings={settings}
      session={session}
      game="bluff"
      onRestart={startBluff}
    >
      <Portrait mood={mood} say={say} symbol={symbol} beat={g.beat} />
      <p className="hints" aria-label="Hints">
        <span className="hint-chip">Hint 1: {r.hints[0].text}</span>
        {g.hints === 2 ? (
          <span className="hint-chip">Hint 2: {r.hints[1].text}</span>
        ) : (
          <button className="btn small ghost" onClick={() => games.update<Bluff>('bluff', (s) => ({ ...s, clock: s.state.hint2At }))}>
            {TOUCH ? 'Next hint' : 'Next hint (H)'}
          </button>
        )}
      </p>
      {!g.done ? (
        <div className="bluff-board" ref={board} tabIndex={0} onKeyDown={onKey} role="group" aria-label={`Round ${g.round + 1} of ${ROUNDS}. Three tiles.`} data-motion={motion}>
          {r.tiles.map((t, i) => {
            const flipped = g.picked !== null && (i === g.picked || i === r.answer)
            const broken = g.picked === i && !correct && g.ruledOut
            return (
              <button
                key={i}
                className={`bluff-tile ${flipped ? 'flipped' : ''} ${g.picked !== null && i === r.answer ? 'answer' : ''} ${broken ? 'broken' : ''}`}
                onClick={() => pickTile(i)}
                onFocus={(e) => e.currentTarget.matches(':focus-visible') && sounds.play('bamboo-tap', 0.6)}
                disabled={g.picked !== null}
                aria-label={`Tile ${i + 1}: ${describeTile(t)}${flipped ? (i === r.answer ? '. The bamboo is here.' : '. Empty.') : ''}`}
              >
                <TileArt tile={t} flipped={flipped} bamboo={i === r.answer} />
                <span className="tile-num">{i + 1}</span>
                <span className="features">
                  {FEATURES.map((f) => (
                    <span key={f} className={`feat ${broken && g.ruledOut!.feature === f ? 'ruled' : ''}`}>
                      {FEATURE_LABEL[f][t[f] ? 'yes' : 'no']}
                    </span>
                  ))}
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <div className="result" role="status">
          <Sym name={g.score >= 2 ? 'win' : 'miss'} size={22} />
          <strong>
            {g.score} of {ROUNDS}
          </strong>{' '}
          found.
        </div>
      )}
      <div className="game-actions">
        <span className="round-count">{g.done ? 'All rounds done' : `Round ${g.round + 1} of ${ROUNDS} · ${g.score} found`}</span>
        {g.done ? (
          <button className="btn small primary" onClick={startBluff} autoFocus>
            <Sym name="restart" size={14} /> Play again
          </button>
        ) : (
          g.picked !== null && (
            <button className="btn small primary" onClick={next} autoFocus>
              {g.round + 1 >= ROUNDS ? 'See the score' : 'Next round'} <Sym name="forward" size={14} />
            </button>
          )
        )}
      </div>
    </GameFrame>
  )
}
