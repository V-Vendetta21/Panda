// Panda on a phone or tablet. The Island sits at the top of the app inside the safe area and
// morphs open for chat, the timer and push-to-talk; Home, Games, Notebook and Settings sit
// in a tab bar (phones, narrow iPad split views) or a side rail (iPad, wide windows).

import { useEffect, useMemo, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Haptics, NotificationType } from '@capacitor/haptics'
import type { Snapshot } from '../../src/shared/types.ts'
import { IslandView, type IslandTab } from '../../src/renderer/src/island/IslandView.tsx'
import { ChatView, Composer, TimerView, Toasts } from '../../src/renderer/src/companion/parts.tsx'
import { GamesPanel } from '../../src/renderer/src/games/GamesPanel.tsx'
import { games } from '../../src/renderer/src/games/session.ts'
import { sounds } from '../../src/renderer/src/games/sound.ts'
import { NotebookView } from '../../src/renderer/src/notebook/NotebookView.tsx'
import { useMotion } from '../../src/renderer/src/lib/motion.ts'
import { api, useNow, useSnapshot } from '../../src/renderer/src/lib/use-panda.ts'
import { Sym } from '../../src/renderer/src/symbols/Symbol.tsx'
import { panda } from './bridge.ts'
import type { Tab } from './core/companion.ts'
import { onAppState, onBackButton } from './core/lifecycle.ts'
import { loadUi, saveUi } from './core/storage.ts'
import { onTimerNotificationTap } from './core/notify.ts'
import { PandaCard } from './ui/PandaCard.tsx'
import { SettingsView } from './ui/SettingsView.tsx'

const native = Capacitor.isNativePlatform()
const platform = Capacitor.getPlatform()

const TABS: { id: Tab; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'games', label: 'Games' },
  { id: 'notebook', label: 'Notebook' },
  { id: 'settings', label: 'Settings' }
]

function TabIcon({ id }: { id: Tab }) {
  if (id === 'games') return <Sym name="games" size={22} />
  if (id === 'notebook')
    return (
      <svg className="sym" width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6.5 3.5h10.5a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6.5z" />
        <path d="M6.5 3.5v17M4.5 7.5h3M4.5 12h3M4.5 16.5h3M10.5 8.5h5M10.5 12h4" />
      </svg>
    )
  if (id === 'home') return <Sym name="paw" size={22} />
  // Settings: a marker-drawn slider, in the same stroke style as Panda's symbols.
  return (
    <svg className="sym" width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
      <path d="M4.5 7.5h15M4.5 16.5h15" />
      <circle cx="9" cy="7.5" r="2.4" fill="var(--paper)" />
      <circle cx="15.5" cy="16.5" r="2.4" fill="var(--paper)" />
    </svg>
  )
}

const QUICK = [
  { min: 1, label: '1 min' },
  { min: 5, label: '5 min' },
  { min: 25, label: '25 min focus', name: 'focus' }
]

function Home({ snap, motion, now, cue }: { snap: Snapshot; motion: ReturnType<typeof useMotion>; now: number; cue: { kind: 'nod' | 'happy'; at: number } | null }) {
  const ctx = useMemo(() => ({ surface: 'bubble' as const, preview: false, motion, act: (a: Parameters<typeof api.act>[0]) => void api.act(a) }), [motion])
  const timer = snap.state.timer
  const v = snap.runtime.voice
  return (
    <div className="home">
      <PandaCard motion={motion} cue={cue} listening={v.phase === 'listening' || v.phase === 'starting'} />
      <section className="card home-timer" aria-label="Timer">
        {timer ? (
          <TimerView timer={timer} now={now} ctx={ctx} />
        ) : (
          <>
            <h2>Timer</h2>
            <div className="quick-row">
              {QUICK.map((q) => (
                <button key={q.min} className="tile" onClick={() => api.act({ type: 'timer.start', durationMs: q.min * 60_000, label: q.name })}>
                  {q.label}
                </button>
              ))}
            </div>
            <p className="muted small">Or tap the Island and say “set a 10 minute timer for tea”.</p>
          </>
        )}
      </section>
      <section className="card home-chat" aria-label="Chat with Panda">
        <h2>Chat</h2>
        {snap.state.chat.messages.length ? (
          <ChatView state={snap.state} runtime={snap.runtime} ctx={ctx} limit={30} className="home-chat-log" />
        ) : (
          <p className="muted">Ask Panda for a timer, a note, or to remember something. It all works offline.</p>
        )}
        <div onFocusCapture={(e) => {
          api.claimComposer('bubble')
          const el = e.target as HTMLElement
          setTimeout(() => el.scrollIntoView({ block: 'end', behavior: motion === 'reduced' ? 'auto' : 'smooth' }), 320)
        }}>
          <Composer state={snap.state} runtime={snap.runtime} ctx={ctx} />
        </div>
        {!snap.runtime.islandExpanded && <Toasts runtime={snap.runtime} ctx={ctx} />}
      </section>
    </div>
  )
}

export function App() {
  const snap = useSnapshot()
  const [tab, setTab] = useState<Tab>('home')
  const [appActive, setAppActive] = useState(true)
  const [cue, setCue] = useState<{ kind: 'nod' | 'happy'; at: number } | null>(null)
  const [islandTab, setIslandTab] = useState<IslandTab>('chat')
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const motion = useMotion(snap?.state.settings.motion)
  const timer = snap?.state.timer
  const now = useNow(!!timer && timer.state === 'running', 250)
  const expanded = !!snap?.runtime.islandExpanded
  const stateRef = useRef({ tab, expanded })
  stateRef.current = { tab, expanded }

  useEffect(() => {
    panda.onNavigate = (to) => {
      setTab(to)
      panda.island('collapse')
    }
    panda.onCue = (kind) => {
      setCue({ kind, at: Date.now() })
      if (native && kind === 'happy') void Haptics.notification({ type: NotificationType.Success }).catch(() => {})
    }
    // After a restart in the background, come back to the same tab and the paused round.
    void loadUi().then((ui) => {
      if (!ui) return
      games.restore(ui.games ?? null)
      if (ui.tab === 'games' || ui.tab === 'notebook' || ui.tab === 'settings') setTab(ui.tab)
    })
    const offState = onAppState((active) => {
      panda.setActive(active)
      setAppActive(active)
      if (!active) {
        games.pauseAll()
        sounds.stopAll()
        void saveUi({ tab: stateRef.current.tab, games: games.save() })
      }
    })
    const offBack = onBackButton(() => {
      const s = stateRef.current
      if (s.expanded) return panda.island('collapse'), true
      if (s.tab !== 'home') return setTab('home'), true
      return false
    })
    // A tap on the timer notification lands on the running timer, Island open.
    const offTap = onTimerNotificationTap(() => {
      setTab('home')
      panda.island('expand')
    })
    return () => {
      offState()
      offBack()
      offTap()
    }
  }, [])

  // New tab: back to its top, focus its heading for screen readers.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
    mainRef.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
  }, [tab])

  useEffect(() => {
    document.documentElement.dataset.surface = snap?.state.settings.island.surface ?? 'cream'
    document.documentElement.dataset.motion = motion
  }, [snap?.state.settings.island.surface, motion])

  const islandCtx = useMemo(() => ({ surface: 'island' as const, preview: false, motion, act: (a: Parameters<typeof api.act>[0]) => void api.act(a) }), [motion])
  // Games have their own tab on mobile; the Island keeps chat, the timer and quick actions.
  const islandState = useMemo(
    () => snap && { ...snap.state, settings: { ...snap.state.settings, island: { ...snap.state.settings.island, tiles: snap.state.settings.island.tiles.map((t) => (t.id === 'games' ? { ...t, enabled: false } : t)) } } },
    [snap]
  )
  if (!snap || !islandState) return <div className="m-loading" aria-busy="true" />

  return (
    <div className="m-app" data-tab={tab} data-expanded={expanded || undefined}>
      <header className="m-top">
        <IslandView
          state={islandState}
          runtime={snap.runtime}
          now={now}
          expanded={expanded}
          ctx={islandCtx}
          levels={null}
          simulateLevels={false}
          onToggle={() => api.island(expanded ? 'collapse' : 'expand')}
          onCollapse={() => api.island('collapse')}
          composerRef={composerRef}
          tab={islandTab}
          onTab={setIslandTab}
        />
      </header>
      {expanded && <button className="m-scrim" aria-label="Close the Island" tabIndex={-1} onClick={() => api.island('collapse')} />}
      <div className="m-body" inert={expanded || undefined}>
        <nav className="m-nav" aria-label="Panda">
          {TABS.map((t) => (
            <button key={t.id} className="m-nav-item" aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
              <TabIcon id={t.id} />
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
        <main className="m-main" ref={mainRef}>
          <h1 tabIndex={-1} className="m-title">{TABS.find((t) => t.id === tab)!.label}</h1>
          {tab === 'home' && <Home snap={snap} motion={motion} now={now} cue={cue} />}
          <div className="m-games" hidden={tab !== 'games'}>
            <GamesPanel settings={snap.state.settings} motion={motion} active={tab === 'games' && appActive && !expanded} />
          </div>
          {tab === 'notebook' && <NotebookView snap={snap} reduced={motion === 'reduced'} />}
          {tab === 'settings' && <SettingsView snap={snap} platform={platform} />}
        </main>
      </div>
    </div>
  )
}
