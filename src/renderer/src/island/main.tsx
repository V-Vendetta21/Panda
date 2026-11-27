import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { IslandView } from './IslandView.tsx'
import { useLevels } from '../companion/parts.tsx'
import { reportSize, useHitArea } from '../lib/hit.ts'
import { useMotion } from '../lib/motion.ts'
import { api, useNow, useSnapshot } from '../lib/use-panda.ts'
import '../styles/tokens.css'
import '../companion/companion.css'
import './island.css'

function Island() {
  const snap = useSnapshot()
  const shellRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const expanded = !!snap?.runtime.islandExpanded
  // Keep the window big until the panel has finished morphing back into the pill.
  const [morphing, setMorphing] = useState(false)
  const motion = useMotion(snap?.state.settings.motion)
  const timer = snap?.state.timer
  const now = useNow(!!timer && timer.state === 'running', 250)
  const levels = useLevels(snap?.runtime.voice.phase === 'listening')
  useHitArea()

  useEffect(() => {
    if (expanded) setMorphing(true)
  }, [expanded])

  // Report the rendered footprint so the native window hugs it.
  useEffect(() => {
    if (morphing && !expanded) return
    return reportSize(shellRef.current, (s) => api.islandResize(s), 14)
  }, [snap === null, expanded, morphing])

  useEffect(() => api.onFocusComposer(() => requestAnimationFrame(() => composerRef.current?.focus())), [])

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
    />
  )
}

createRoot(document.getElementById('root')!).render(<Island />)
