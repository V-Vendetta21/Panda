import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { IslandView, type IslandTab } from './IslandView.tsx'
import { games } from '../games/session.ts'
import { sounds } from '../games/sound.ts'
import { useLevels } from '../companion/parts.tsx'
import { reportSize, useHitArea } from '../lib/hit.ts'
import { useMotion } from '../lib/motion.ts'
import { api, useNow, useSnapshot } from '../lib/use-panda.ts'
import '../styles/tokens.css'
import '../styles/scrollbar.css'
import '../companion/companion.css'
import './island.css'

function Island() {
  const snap = useSnapshot()
  const shellRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const expanded = !!snap?.runtime.islandExpanded
  // Keep the window big until the panel has finished morphing back into the pill.
  const [morphing, setMorphing] = useState(false)
  const [tab, setTab] = useState<IslandTab>('chat')
  const motion = useMotion(snap?.state.settings.motion)
  const timer = snap?.state.timer
  const now = useNow(!!timer && timer.state === 'running', 250)
  const levels = useLevels(snap?.runtime.voice.phase === 'listening')
  useHitArea()

  useEffect(() => {
    if (expanded) setMorphing(true)
  }, [expanded])

  // Collapsing or hiding the island pauses any round right away (the panel's exit
  // animation keeps its old props for a moment, so this lives here, not in the panel).
  useEffect(() => {
    const pause = () => {
      games.pauseAll()
      sounds.stopAll()
    }
    if (!expanded) pause()
    const onVis = () => document.hidden && pause()
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [expanded])

  // Report the rendered footprint so the native window hugs it.
  useEffect(() => {
    if (morphing && !expanded) return
    return reportSize(shellRef.current, (s) => api.islandResize(s), 14)
  }, [snap === null, expanded, morphing])

  useEffect(
    () =>
      api.onFocusComposer(() => {
        setTab('chat')
        requestAnimationFrame(() => requestAnimationFrame(() => composerRef.current?.focus()))
      }),
    []
  )
  // The panel's height limit follows the work area, so boards fit small displays.
  useEffect(() => {
    const set = () => document.documentElement.style.setProperty('--avail-h', `${window.screen.availHeight}px`)
    set()
    window.addEventListener('resize', set)
    return () => window.removeEventListener('resize', set)
  }, [])

  // Esc closes the panel unless something inside handled it (a recording, a menu…).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !snap?.runtime.islandExpanded) return
      const v = snap.runtime.voice
      if (v.phase === 'listening' || v.phase === 'starting') api.voiceCancel()
      else api.island('collapse')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [snap])

  // Releasing the talk shortcut ends a hold-to-talk recording.
  useEffect(() => {
    if (!snap) return
    const parts = snap.state.settings.talkShortcut.toLowerCase().split('+')
    const onUp = (e: KeyboardEvent) => {
      const v = snap.runtime.voice
      if (v.mode !== 'hold' || (v.phase !== 'listening' && v.phase !== 'starting')) return
      const k = e.key.toLowerCase()
      const name = k === ' ' ? 'space' : k
      if (parts.includes(name) || (k === 'control' && parts.includes('control')) || (k === 'alt' && parts.includes('alt')) || (k === 'shift' && parts.includes('shift'))) {
        api.voiceRelease()
      }
    }
    window.addEventListener('keyup', onUp)
    return () => window.removeEventListener('keyup', onUp)
  }, [snap])

  const ctx = useMemo(
    () => ({ surface: 'island' as const, preview: false, motion, act: (a: Parameters<typeof api.act>[0]) => void api.act(a) }),
    [motion]
  )
  if (!snap) return null
  return (
    <IslandView
      state={snap.state}
      runtime={snap.runtime}
      now={now}
      expanded={expanded}
      ctx={ctx}
      levels={levels}
      onToggle={() => api.island(expanded ? 'collapse' : 'expand')}
      onCollapse={() => api.island('collapse')}
      onExitComplete={() => setMorphing(false)}
      shellRef={shellRef}
      composerRef={composerRef}
      tab={tab}
      onTab={setTab}
      onOpenGames={() => {
        setTab('games')
        api.island('games')
      }}
    />
  )
}

createRoot(document.getElementById('root')!).render(<Island />)
