import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import { TRANSITIONS, useMotion } from '../lib/motion.ts'
import { api, useSnapshot } from '../lib/use-panda.ts'
import { NotebookView } from '../notebook/NotebookView.tsx'
import { AnimatedBackground } from '../vendor/motion-primitives/animated-background.tsx'
import { IslandSettings } from './IslandSettings.tsx'
import { AppearanceSettings, GamesSettings } from './more-sections.tsx'
import { AppsSettings, CharacterSettings, GeneralSettings, MemorySettings, VoiceChatSettings } from './sections.tsx'
import '../styles/tokens.css'
import '../styles/scrollbar.css'
import '../companion/companion.css'
import './app.css'

const SECTIONS = [
  ['island', 'Island'],
  ['character', 'Panda'],
  ['voice', 'Voice & chat'],
  ['games', 'Games & sound'],
  ['appearance', 'Appearance'],
  ['memory', 'Memory'],
  ['apps', 'Quick actions'],
  ['general', 'General'],
  ['notebook', 'Notebook']
] as const
type Section = (typeof SECTIONS)[number][0]

function App() {
  const snap = useSnapshot()
  const [section, setSection] = useState<Section>('island')
  const motion = useMotion(snap?.state.settings.motion)
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => api.onAppSection((s) => SECTIONS.some(([id]) => id === s) && setSection(s as Section)), [])

  // Arrow keys move between tabs; selection never waits on the animation.
  const onKey = (e: KeyboardEvent) => {
    const i = SECTIONS.findIndex(([id]) => id === section)
    const next = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? SECTIONS.length - 1 : null
    if (next === null) return
    e.preventDefault()
    const id = SECTIONS[(next + SECTIONS.length) % SECTIONS.length][0]
    setSection(id)
    requestAnimationFrame(() => tabs.current?.querySelector<HTMLElement>(`[data-id="${id}"]`)?.focus())
  }

  if (!snap) return null
  return (
    <MotionConfig transition={TRANSITIONS[motion]} reducedMotion={motion === 'reduced' ? 'always' : 'never'}>
      <div className="app" data-motion={motion}>
        <nav className="tabs" ref={tabs} role="tablist" aria-orientation="vertical" aria-label="Settings sections" onKeyDown={onKey}>
          <div className="brand">Panda</div>
          <AnimatedBackground value={section} onValueChange={(id) => setSection(id as Section)} className="tab-bg" transition={TRANSITIONS[motion]}>
            {SECTIONS.map(([id, label]) => (
              <button key={id} data-id={id} role="tab" aria-selected={section === id} aria-controls="panel" tabIndex={section === id ? 0 : -1} className={`tab ${id === 'notebook' ? 'tab-secondary' : ''}`}>
                {label}
              </button>
            ))}
          </AnimatedBackground>
        </nav>
        <main id="panel" role="tabpanel" className="content">
          {section === 'island' && <IslandSettings snap={snap} />}
          {section === 'character' && <CharacterSettings snap={snap} />}
          {section === 'voice' && <VoiceChatSettings snap={snap} />}
          {section === 'games' && <GamesSettings snap={snap} />}
          {section === 'appearance' && <AppearanceSettings snap={snap} />}
          {section === 'memory' && <MemorySettings snap={snap} />}
          {section === 'apps' && <AppsSettings snap={snap} />}
          {section === 'general' && <GeneralSettings snap={snap} />}
          {section === 'notebook' && (
            <div className="settings-page">
              <h1>Notebook</h1>
              <NotebookView snap={snap} reduced={motion === 'reduced'} />
            </div>
          )}
        </main>
      </div>
    </MotionConfig>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
