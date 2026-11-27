// Pawprint Pattern: Panda taps stamps, you repeat the trail and add one; Panda replays it
// and adds another. Three exchanges win. Each stamp has a shape, a label, a key (1–4) and
// its own pitch, so the trail reads the same with the sound off.

import { useEffect, useRef, type KeyboardEvent } from 'react'
import { EXCHANGES_TO_WIN, pandaAdds, press, replay, STAMP_LABEL, STAMPS, startPaw, stepMs, toPlayer, type PawState, type Stamp } from '../../../shared/games/pawprint.ts'
import { seeded } from '../../../shared/games/rng.ts'
import { Sym } from '../symbols/Symbol.tsx'
import { GameFrame, numberKey, Portrait, useGameClock, type GameProps, type Mood } from './Frame.tsx'
import { games, useSession } from './session.ts'
import { sounds, type Cue } from './sound.ts'

interface Paw {
  paw: PawState
  seed: number
  /** Panda's playback: index of the next stamp to show, and when (game clock). */
  play: { index: number; nextAt: number; addDone: boolean } | null
  lit: { stamp: Stamp; until: number; by: 'panda' | 'you' } | null
  beat: number
}

const STAMP_CUE: Cue[] = ['stamp-1', 'stamp-2', 'stamp-3', 'stamp-4']

export function startPawprint(): void {
  sounds.play('paper-open')
  const seed = Date.now() & 0xffffffff
  games.start<Paw>('paw', { paw: startPaw(seeded(seed)), seed, play: { index: 0, nextAt: 700, addDone: false }, lit: null, beat: 0 })
}

export function Pawprint({ settings, motion, active }: GameProps) {
  const session = useSession<Paw>('paw')
  const board = useRef<HTMLDivElement>(null)
  const g = session?.state
  const step = stepMs(settings.games.slowPlayback)
  useGameClock('paw', session, active, !!g && (g.play !== null || g.lit !== null))

  // Panda's turn runs on the game clock: replay the trail, then (after the first round) add one.
  useEffect(() => {
    if (!session || !g) return
    const now = session.clock
    if (g.lit && now >= g.lit.until) games.update<Paw>('paw', (s) => ({ ...s, state: { ...s.state, lit: null } }))
    const p = g.play
    if (!p || now < p.nextAt) return
    const trail = g.paw.trail
    if (p.index < trail.length) {
      const st = trail[p.index]
      sounds.play(STAMP_CUE[st], 0.9)
      games.update<Paw>('paw', (s) => ({ ...s, state: { ...s.state, lit: { stamp: st, until: now + step * 0.7, by: 'panda' }, play: { ...p, index: p.index + 1, nextAt: now + step } } }))
      return
    }
    if (g.paw.exchanges > 0 && !p.addDone) {
      const added = pandaAdds(g.paw, seeded(g.seed + trail.length))
      const st = added.trail[added.trail.length - 1]
      sounds.play(STAMP_CUE[st], 0.9)
      sounds.play('panda-nod', 0.6)
      games.update<Paw>('paw', (s) => ({
        ...s,
        state: { ...s.state, paw: added, lit: { stamp: st, until: now + step * 0.7, by: 'panda' }, play: { ...p, addDone: true, nextAt: now + step }, beat: s.state.beat + 1 }
      }))
      return
    }
    games.update<Paw>('paw', (s) => ({ ...s, state: { ...s.state, paw: toPlayer(s.state.paw), play: null } }))
  }, [session?.clock, g?.play?.index])

  useEffect(() => {
    if (active && session && !session.paused) board.current?.focus()
  }, [active, session?.paused])

  if (!session || !g) return null
  const phase = g.paw.phase

  const tap = (st: Stamp) => {
    if (phase !== 'player' || session.paused) return
    const r = press(g.paw, st)
    sounds.play(STAMP_CUE[st])
    const lit = { stamp: st, until: session.clock + 350, by: 'you' as const }
    if (r.event === 'wrong') sounds.play('miss')
    if (r.event === 'added') setTimeout(() => sounds.play('panda-nod', 0.8), 200)
    if (r.event === 'won') setTimeout(() => sounds.play('clear'), 250)
    games.update<Paw>('paw', (s) => ({
      ...s,
      state: {
        ...s.state,
        paw: r.state,
        lit,
        // After your addition, Panda replays the full trail and adds one.
        play: r.event === 'added' ? { index: 0, nextAt: s.clock + step + 400, addDone: false } : s.state.play,
        beat: r.event === 'repeat' ? s.state.beat : s.state.beat + 1
      }
    }))
  }

  const doReplay = () => {
    sounds.play('paper-open')
    games.update<Paw>('paw', (s) => ({ ...s, state: { ...s.state, paw: replay(s.state.paw), play: { index: 0, nextAt: s.clock + 500, addDone: true }, beat: s.state.beat + 1 } }))
  }

  const onKey = (e: KeyboardEvent) => {
    const n = numberKey(e, 4)
    if (n !== null) {
      e.preventDefault()
      tap(n as Stamp)
    }
  }

  let mood: Mood = 'turn'
  let say = 'Watch the trail.'
  let symbol: 'pawprint' | 'win' | 'miss' = 'pawprint'
  if (phase === 'player') {
    mood = 'watch'
    say = g.paw.pos < g.paw.trail.length ? `Your turn. Repeat ${g.paw.trail.length} stamps, then add one.` : 'Now add one of your own.'
  } else if (phase === 'panda' && g.paw.exchanges > 0 && g.play?.addDone) {
    mood = 'smirk'
    say = 'And one from me.'
  } else if (phase === 'won') {
    mood = 'nod'
    say = 'Three exchanges. We make a decent pair.'
    symbol = 'win'
  } else if (phase === 'broken') {
    mood = 'sideeye'
    say = `The trail broke at stamp ${g.paw.broke!.at + 1}.`
    symbol = 'miss'
  }

  return (
    <GameFrame
      title="Pawprint Pattern"
      symbol="pawprint"
      instruction="Panda taps stamps. Repeat the trail, then add one. Click the stamps or press 1 to 4."
      settings={settings}
      session={session}
      game="paw"
      onRestart={startPawprint}
    >
      <Portrait mood={mood} say={say} symbol={symbol} beat={g.beat} />
      <div className="turn-banner" data-turn={phase === 'player' ? 'you' : phase === 'panda' ? 'panda' : 'over'}>
        {phase === 'panda' ? (
          <>
            <Sym name="paw" size={16} /> Panda’s turn: watch
          </>
        ) : phase === 'player' ? (
          <>
            <Sym name="brush" size={16} /> Your turn: {Math.min(g.paw.pos, g.paw.trail.length)} of {g.paw.trail.length} repeated
          </>
        ) : phase === 'won' ? (
          <>
            <Sym name="win" size={16} /> Cleared: {EXCHANGES_TO_WIN} exchanges
          </>
        ) : (
          <>
            <Sym name="miss" size={16} /> Trail broken
          </>
        )}
      </div>
      <div className="paw-board" ref={board} tabIndex={0} onKeyDown={onKey} role="group" aria-label="Four stamps" data-turn={phase} data-motion={motion}>
        {STAMPS.map((name, i) => (
          <button
            key={name}
            className={`stamp ${g.lit?.stamp === i ? `lit lit-${g.lit.by}` : ''}`}
            onClick={() => tap(i as Stamp)}
            disabled={phase !== 'player'}
            aria-label={`${STAMP_LABEL[i]} (key ${i + 1})`}
            aria-pressed={g.lit?.stamp === i}
          >
            <Sym name={name} size={30} strokeWidth={2.2} />
            <span className="stamp-label">{STAMP_LABEL[i]}</span>
            <kbd>{i + 1}</kbd>
          </button>
        ))}
      </div>
      <div className="exchanges" aria-label={`${g.paw.exchanges} of ${EXCHANGES_TO_WIN} exchanges`}>
        {Array.from({ length: EXCHANGES_TO_WIN }, (_, i) => (
          <span key={i} className={i < g.paw.exchanges ? 'done' : ''} />
        ))}
        <span className="ex-label">Exchanges {g.paw.exchanges} / {EXCHANGES_TO_WIN}</span>
      </div>
      {phase === 'broken' && g.paw.broke && (
        <div className="trail-break" role="status">
          <ol className="trail" aria-label="The trail">
            {g.paw.trail.map((st, i) => (
              <li key={i} className={i === g.paw.broke!.at ? 'break' : i < g.paw.broke!.at ? 'ok' : ''}>
                <Sym name={STAMPS[st]} size={16} />
                <span>{STAMP_LABEL[st]}</span>
              </li>
            ))}
          </ol>
          <p>
            Stamp {g.paw.broke.at + 1} was <strong>{STAMP_LABEL[g.paw.broke.expected]}</strong>; you pressed {STAMP_LABEL[g.paw.broke.pressed]}.
          </p>
        </div>
      )}
      <div className="game-actions">
        <label className="check inline small">
          <input
            type="checkbox"
            checked={settings.games.slowPlayback}
            onChange={(e) => void window.panda.act({ type: 'settings.update', patch: { games: { slowPlayback: e.target.checked } } })}
          />
          Slower playback
        </label>
        {phase === 'broken' && (
          <button className="btn small primary" onClick={doReplay} autoFocus>
            <Sym name="restart" size={14} /> Replay the trail
          </button>
        )}
        {phase === 'won' && (
          <button className="btn small primary" onClick={startPawprint} autoFocus>
            <Sym name="restart" size={14} /> Play again
          </button>
        )}
      </div>
    </GameFrame>
  )
}
