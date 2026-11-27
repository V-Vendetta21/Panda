import { activeProvider } from '../../../shared/state.ts'
import { useEffect, useMemo, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ChatView,
  Composer,
  LaunchConfirm,
  PandaStamp,
  RpsGame,
  TimerView,
  Toasts,
  useLevels,
  VoiceIndicator
} from '../companion/parts.tsx'
import { reportSize, useHitArea } from '../lib/hit.ts'
import { useMotion } from '../lib/motion.ts'
import { api, useNow, useSnapshot } from '../lib/use-panda.ts'
import '../styles/tokens.css'
import '../styles/scrollbar.css'
import '../companion/companion.css'
import './bubble.css'

/** The speech bubble beside the character: the same chat, timer and draft as the island. */
function Bubble() {
  const snap = useSnapshot()
  const card = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const motion = useMotion(snap?.state.settings.motion)
  const timer = snap?.state.timer
  const now = useNow(!!timer && timer.state === 'running', 250)
  const levels = useLevels(snap?.runtime.voice.phase === 'listening')
  useHitArea()

  useEffect(() => reportSize(card.current, (s) => api.bubbleResize(s), 6), [snap === null])
  useEffect(() => api.onFocusComposer(() => requestAnimationFrame(() => composerRef.current?.focus())), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const v = snap?.runtime.voice
      if (v && (v.phase === 'listening' || v.phase === 'starting')) api.voiceCancel()
      else api.bubble('close')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [snap])

  const ctx = useMemo(() => ({ surface: 'bubble' as const, preview: false, motion, act: (a: Parameters<typeof api.act>[0]) => void api.act(a) }), [motion])
  if (!snap) return null
  const { state, runtime } = snap
  const provider = activeProvider(state.settings, runtime)
  return (
    <div className="bubble-root" data-motion={motion}>
      <div className="bubble" ref={card} data-hit>
        <header className="bubble-head">
          <PandaStamp size={22} />
          <strong>Panda</strong>
          <span className={`mode-pill ${provider.remote ? 'remote' : ''}`}>{provider.label}</span>
          <button className="icon-btn" onClick={() => api.openApp('notebook')} title="Notebook" aria-label="Open the notebook">
            <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M5 3h9a2 2 0 0 1 2 2v12H6a2 2 0 0 1-2-2V4a1 1 0 0 1 1-1Zm2 4h6M7 10h6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
          </button>
          <button className="icon-btn" onClick={() => api.openApp('island')} title="Settings" aria-label="Settings">
            <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><circle cx="10" cy="10" r="3" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
          </button>
          <button className="icon-btn" onClick={() => api.bubble('close')} aria-label="Close (Esc)" title="Close (Esc)">
            <svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          </button>
        </header>
        {timer && <TimerView timer={timer} now={now} ctx={ctx} compact />}
        <VoiceIndicator runtime={runtime} ctx={ctx} levels={levels} />
        <LaunchConfirm runtime={runtime} ctx={ctx} />
        <RpsGame runtime={runtime} ctx={ctx} />
        {state.chat.messages.length || runtime.requestId ? (
          <ChatView state={state} runtime={runtime} ctx={ctx} className="bubble-chat" />
        ) : (
          <p className="muted intro">I’m listening. Sort of. Try “20 minute timer”, “remember that …”, or “rock paper scissors”.</p>
        )}
        <Composer state={state} runtime={runtime} ctx={ctx} inputRef={composerRef} />
        <Toasts runtime={runtime} ctx={ctx} />
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Bubble />)
