// Settings → Appearance (scrollbar style) and Settings → Games & sound.

import type { ScrollbarStyle, SettingsPatch, Snapshot } from '../../../shared/types.ts'
import { sounds } from '../games/sound.ts'
import { api } from '../lib/use-panda.ts'

const update = (patch: SettingsPatch) => void api.act({ type: 'settings.update', patch })

const SCROLLBARS: { id: ScrollbarStyle; label: string; line: string }[] = [
  { id: 'paper', label: 'Paper', line: 'Soft cream thumb that blends into the page (default).' },
  { id: 'system', label: 'System', line: 'Your operating system’s own scrollbar.' },
  { id: 'bamboo', label: 'Bamboo', line: 'Slim charcoal track with a bamboo-green thumb.' }
]

export function AppearanceSettings({ snap }: { snap: Snapshot }) {
  const cur = snap.state.settings.appearance.scrollbar
  return (
    <div className="settings-page">
      <h1>Appearance</h1>
      <fieldset className="group">
        <legend>Scrollbar style</legend>
        <div className="seg" role="radiogroup" aria-label="Scrollbar style">
          {SCROLLBARS.map((s) => (
            <button key={s.id} role="radio" aria-checked={cur === s.id} className={cur === s.id ? 'on' : ''} onClick={() => update({ appearance: { scrollbar: s.id } })}>
              {s.label}
            </button>
          ))}
        </div>
        <p className="muted small">{SCROLLBARS.find((s) => s.id === cur)?.line} Applies to the island, the chat bubble, Settings and the Notebook, only where something scrolls. High contrast mode always uses the system scrollbar.</p>
        <div className="scroll-sample" tabIndex={0} role="region" aria-label="Scrollbar sample">
          {['Bamboo grows up to a metre a day.', 'Pandas spend about half the day eating.', 'A new shoot is called a culm.', 'Bamboo is a grass, not a tree.', 'Some bamboo flowers once a century.', 'Scroll back up: the position stays put when you switch styles.'].map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </div>
      </fieldset>
    </div>
  )
}

export function GamesSettings({ snap }: { snap: Snapshot }) {
  const g = snap.state.settings.games
  const quiet = snap.state.settings.quiet
  return (
    <div className="settings-page">
      <h1>Games &amp; sound</h1>
      <p className="lede">Bamboo Bluff, Pawprint Pattern and Ink Catch live in the island’s Games tab. Show, hide or reorder that tab under Island → Contents.</p>
      <fieldset className="group">
        <legend>Game sound</legend>
        <label className="check">
          <input type="checkbox" checked={g.sound} onChange={(e) => update({ games: { sound: e.target.checked } })} />
          Play game sounds
        </label>
        <label className="field">
          Volume {Math.round(g.volume * 100)}%
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={g.volume}
            disabled={!g.sound}
            onChange={(e) => update({ games: { volume: Number(e.target.value) } })}
            onPointerUp={() => {
              sounds.configure({ ...snap.state.settings, games: { ...g, sound: true } })
              sounds.play('bamboo-tap')
            }}
            aria-label="Game sound volume"
          />
        </label>
        {quiet && <p className="muted small">Quiet mode is on, so game sounds stay silent until you turn it off.</p>}
        <p className="muted small">Sounds are bundled with Panda and play on this computer. Every sound has a visual counterpart, so the games work with sound off.</p>
      </fieldset>
      <fieldset className="group">
        <legend>Pace</legend>
        <label className="check">
          <input type="checkbox" checked={g.slowPlayback} onChange={(e) => update({ games: { slowPlayback: e.target.checked } })} />
          Slower playback in Pawprint Pattern
        </label>
        <label className="check">
          <input type="checkbox" checked={g.untimed} onChange={(e) => update({ games: { untimed: e.target.checked } })} />
          Untimed Ink Catch (each drop waits for you; always on with Reduced motion)
        </label>
      </fieldset>
    </div>
  )
}
