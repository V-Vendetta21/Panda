// Ink Catch: brush drops are yours, paw drops are Panda's. Tap the lane (or press 1–3) as
// your drop reaches the catch zone; Panda catches its own. In Reduced motion, or with
// Untimed on, the next drop waits in its lane for you: same lanes, same scoring.

import { useEffect, useRef, type KeyboardEvent } from 'react'
import { makeRun, nextDrop, pressLane, startInk, tick, untimedPanda, untimedPress, type Drop, type InkState } from '../../../shared/games/ink-catch.ts'
import { seeded } from '../../../shared/games/rng.ts'
import { Sym } from '../symbols/Symbol.tsx'
import { GameFrame, numberKey, pickHint, Portrait, useGameClock, type GameProps, type Mood } from './Frame.tsx'
import { games, useSession } from './session.ts'
import { sounds } from './sound.ts'

interface Ink {
  ink: InkState
  flash: { lane: number; kind: 'caught' | 'missed' | 'early' | 'panda'; at: number } | null
  /** Untimed: when Panda catches its waiting drop (game clock). */
  pandaAt: number | null
  beat: number
  mood: Mood
  say: string
}

const CATCH_Y = 78 // % down the lane where the catch zone sits

export function startInkCatch(): void {
  sounds.play('paper-open')
  games.start<Ink>('ink', {
    ink: startInk(makeRun(seeded(Date.now() & 0xffffffff))),
    flash: null,
    pandaAt: null,
    beat: 0,
    mood: 'watch',
    say: 'Practice first: catch the brush drop in lane 2.'
  })
}

export function InkCatch({ settings, motion, active }: GameProps) {
  const session = useSession<Ink>('ink')
  const board = useRef<HTMLDivElement>(null)
  const g = session?.state
  const untimed = settings.games.untimed || motion === 'reduced'
  useGameClock('ink', session, active, !!g && !g.ink.done)

  const react = (s: Ink, ink: InkState, kind: 'caught' | 'missed' | 'early', lane: number, now: number): Ink => {
    let { mood, say, beat } = s
    if (kind === 'caught') {
      mood = ink.streak > 0 && ink.streak % 4 === 0 ? 'nod' : 'watch'
      say = ink.streak >= 4 ? `Streak of ${ink.streak}. Keep it up.` : 'Caught.'
      if (ink.streak > 0 && ink.streak % 4 === 0) sounds.play('panda-nod', 0.7)
    } else if (kind === 'missed') {
      mood = 'sideeye'
      say = 'That one got away.'
    } else if (kind === 'early') {
      say = 'Not yet. Wait for the line.'
    }
    if (kind !== 'early') beat++
    if (ink.done) {
      const total = ink.caught + ink.missed
      mood = ink.caught >= total * 0.7 ? 'nod' : 'smirk'
      say = ink.caught === total ? 'Not a drop wasted.' : `${ink.caught} of ${total}. Panda caught the rest of its share.`
    }
    return { ...s, ink, flash: { lane, kind, at: now }, mood, say, beat }
  }

  // Timed: the clock drives the drops. Panda catches its own; your late drops are missed.
  useEffect(() => {
    if (!session || !g || untimed || g.ink.done) return
    const { state, events } = tick(g.ink, session.clock)
    if (!events.length) return
    let next: Ink = { ...g, ink: state }
    for (const e of events) {
      if (e.drop.owner === 'panda') {
        sounds.play('ink-catch', 0.5)
        next = { ...next, flash: { lane: e.drop.lane, kind: 'panda', at: session.clock } }
      } else {
        sounds.play('miss')
        next = react(next, state, 'missed', e.drop.lane, session.clock)
      }
    }
    if (state.done) {
      next = react(next, state, 'caught', 0, session.clock)
      if (state.caught >= (state.caught + state.missed) * 0.7) sounds.play('clear')
    }
    games.update<Ink>('ink', (s) => ({ ...s, state: next }))
  }, [session?.clock])

  // Untimed: Panda's waiting drops are caught after a short beat.
  useEffect(() => {
    if (!session || !g || !untimed || g.ink.done) return
    const d = nextDrop(g.ink)
    if (!d || d.owner !== 'panda') return
    if (g.pandaAt === null) {
      games.update<Ink>('ink', (s) => ({ ...s, state: { ...s.state, pandaAt: s.clock + 700, say: `Panda’s drop, lane ${d.lane + 1}.`, mood: 'turn' } }))
    } else if (session.clock >= g.pandaAt) {
      sounds.play('ink-catch', 0.5)
      games.update<Ink>('ink', (s) => ({ ...s, state: { ...s.state, ink: untimedPanda(s.state.ink), pandaAt: null, flash: { lane: d.lane, kind: 'panda', at: s.clock } } }))
    }
  }, [session?.clock, untimed, g?.ink.drops])

  useEffect(() => {
    if (active && session && !session.paused) board.current?.focus()
  }, [active, session?.paused])

  if (!session || !g) return null
  const now = session.clock

  const lane = (l: number) => {
    if (session.paused || g.ink.done) return
    if (untimed) {
      const r = untimedPress(g.ink, l)
      if (r.result === 'none') return
      sounds.play(r.result === 'caught' ? 'ink-catch' : 'miss')
      games.update<Ink>('ink', (s) => {
        let next = react(s.state, r.state, r.result === 'caught' ? 'caught' : 'missed', l, s.clock)
        if (r.drop?.practice && r.result === 'caught') next = { ...next, say: 'Good. Now the real ones.' }
        if (r.state.done && r.state.caught >= (r.state.caught + r.state.missed) * 0.7) sounds.play('clear')
        return { ...s, state: next }
      })
      return
    }
    const r = pressLane(g.ink, l, now)
    if (r.result !== 'early') sounds.play(r.result === 'caught' ? 'ink-catch' : 'miss')
    games.update<Ink>('ink', (s) => {
      let next = react(s.state, r.state, r.result, l, s.clock)
      let clock = s.clock
      if (r.drop?.practice && r.result === 'caught') {
        next = { ...next, say: 'Good. Now the real ones.' }
        clock = Math.min(clock, 3500) // the run starts right after practice
      }
      return { ...s, clock, state: next }
    })
  }

  const onKey = (e: KeyboardEvent) => {
    const n = numberKey(e, 3)
    if (n !== null) {
      e.preventDefault()
      lane(n)
    }
  }

  const visible: { d: Drop; y: number }[] = []
  if (untimed) {
    const d = nextDrop(g.ink)
    if (d) visible.push({ d, y: CATCH_Y })
  } else {
    for (const d of g.ink.drops) {
      if (d.result !== 'pending') continue
      const start = d.at - d.fall
      if (now < start) continue
      visible.push({ d, y: Math.min(CATCH_Y, ((now - start) / d.fall) * CATCH_Y) })
    }
  }
  const mine = g.ink.drops.filter((d) => d.owner === 'player' && !d.practice).length
  const flash = g.flash && now - g.flash.at < 600 ? g.flash : null
  const waiting = untimed ? nextDrop(g.ink) : null

  return (
    <GameFrame
      title="Ink Catch"
      symbol="inkCatch"
      instruction={untimed ? `Each drop waits in its lane. Brush drops are yours: ${pickHint('click the lane', '1, 2 or 3', 'tap the lane')}.` : `Brush drops are yours: ${pickHint('click the lane', '1, 2 or 3', 'tap the lane')} as the drop reaches the line. Paw drops are Panda’s.`}
      settings={settings}
      session={session}
      game="ink"
      onRestart={startInkCatch}
    >
      <Portrait mood={g.mood} say={g.say} symbol={g.ink.done ? 'win' : 'inkCatch'} beat={g.beat} />
      <div className="ink-board" ref={board} tabIndex={0} onKeyDown={onKey} role="group" aria-label="Three lanes" data-untimed={untimed || undefined} data-motion={motion}>
        {[0, 1, 2].map((l) => (
          <button key={l} className={`lane ${flash?.lane === l ? `flash-${flash.kind}` : ''}`} onClick={() => lane(l)} aria-label={`Lane ${l + 1} (key ${l + 1})`}>
            {visible
              .filter((v) => v.d.lane === l)
              .map(({ d, y }) => (
                <span key={d.id} className={`ink-drop ${d.owner}`} style={{ top: `${y}%` }} aria-hidden="true">
                  <Sym name="drop" size={26} strokeWidth={2.2} />
                  <span className="owner-mark">
                    <Sym name={d.owner === 'panda' ? 'paw' : 'brush'} size={12} strokeWidth={2.4} />
                  </span>
                </span>
              ))}
            <span className="catch-zone" style={{ top: `${CATCH_Y}%` }} aria-hidden="true" />
            <span className="cup" aria-hidden="true">
              <Sym name="inkCatch" size={22} />
            </span>
            <span className="lane-num">{l + 1}</span>
          </button>
        ))}
        <span className="zone-label" style={{ top: `calc(${CATCH_Y}% - 27px)` }}>
          Catch zone
        </span>
      </div>
      <p className="sr-only" aria-live="polite">
        {waiting ? `${waiting.owner === 'player' ? 'Your' : 'Panda’s'} drop in lane ${waiting.lane + 1}.` : ''}
      </p>
      <div className="game-actions">
        <span className="round-count">
          {g.ink.drops[0].result === 'pending' ? 'Practice drop' : `Caught ${g.ink.caught} of ${mine}`} · Streak {g.ink.streak} · Best {g.ink.bestStreak}
        </span>
        <label className="check inline small">
          <input type="checkbox" checked={settings.games.untimed} disabled={motion === 'reduced'} onChange={(e) => void window.panda.act({ type: 'settings.update', patch: { games: { untimed: e.target.checked } } })} />
          Untimed{motion === 'reduced' ? ' (on with Reduced motion)' : ''}
        </label>
        {g.ink.done && (
          <button className="btn small primary" onClick={startInkCatch} autoFocus>
            <Sym name="restart" size={14} /> Play again
          </button>
        )}
      </div>
    </GameFrame>
  )
}
