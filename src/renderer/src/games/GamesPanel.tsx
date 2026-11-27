// The Games tab: all three games as compact cards, then the game itself. Leaving the tab
// or hiding the island pauses the round; coming back offers Resume.

import { useEffect } from 'react'
import type { EffectiveMotion, Settings } from '../../../shared/types.ts'
import { Sym, type SymbolName } from '../symbols/Symbol.tsx'
import { AnimatedGroup } from '../vendor/motion-primitives/animated-group.tsx'
import { BambooBluff, startBluff } from './BambooBluff.tsx'
import { InkCatch, startInkCatch } from './InkCatch.tsx'
import { Pawprint, startPawprint } from './Pawprint.tsx'
import { games, useGames, type GameId } from './session.ts'
import { sounds } from './sound.ts'
import './games.css'

const CARDS: { id: GameId; title: string; line: string; symbol: SymbolName; start: () => void }[] = [
  { id: 'bluff', title: 'Bamboo Bluff', line: 'Two hints, three tiles. Find Panda’s bamboo.', symbol: 'bambooBluff', start: startBluff },
  { id: 'paw', title: 'Pawprint Pattern', line: 'Take turns building a stamp trail from memory.', symbol: 'pawprint', start: startPawprint },
  { id: 'ink', title: 'Ink Catch', line: 'Catch your brush drops while Panda catches its own.', symbol: 'inkCatch', start: startInkCatch }
]

export function GamesPanel({ settings, motion, active, preview = false }: { settings: Settings; motion: EffectiveMotion; active: boolean; preview?: boolean }) {
  const store = useGames()

  useEffect(() => sounds.configure(settings), [settings])
  useEffect(() => sounds.warm(), [])
  // Leaving the Games tab, collapsing or hiding the island: pause and silence.
  useEffect(() => {
    const stop = () => {
      games.pauseAll()
      sounds.stopAll()
    }
    if (!active) stop()
    return active ? stop : undefined // also when the panel unmounts (island collapsed)
  }, [active])

  const game = store.active
  const paused = !!(game && store.sessions[game]?.paused)
  // Back on the tab with a paused round: Resume gets the focus (Enter resumes).
  useEffect(() => {
    if (active && paused) requestAnimationFrame(() => document.querySelector<HTMLElement>('.game .paused button')?.focus())
  }, [active, paused])
  if (game && !preview) {
    const props = { settings, motion, active }
    return game === 'bluff' ? <BambooBluff {...props} /> : game === 'paw' ? <Pawprint {...props} /> : <InkCatch {...props} />
  }

  const cards = CARDS.map((c) => {
    const s = store.sessions[c.id]
    return (
      <article key={c.id} className="game-card">
        <Sym name={c.symbol} size={30} />
        <div className="card-text">
          <h3>{c.title}</h3>
          <p>{c.line}</p>
        </div>
        {s?.paused ? (
          <div className="card-actions">
            <button className="btn small primary" onClick={() => games.open(c.id)} aria-label={`Resume ${c.title}`}>
              <Sym name="play" size={13} /> Resume
            </button>
          </div>
        ) : (
          <button className="btn small primary" onClick={() => !preview && c.start()} aria-label={`Play ${c.title}`}>
            <Sym name="play" size={13} /> Play
          </button>
        )}
      </article>
    )
  })
  return (
    <section className="games-picker" aria-label="Games">
      {motion === 'reduced' ? <div className="cards">{cards}</div> : <AnimatedGroup className="cards" preset={motion === 'full' ? 'blur-slide' : 'fade'}>{cards}</AnimatedGroup>}
    </section>
  )
}
