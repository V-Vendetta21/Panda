// Pieces shared by Panda Island and the speech bubble. They read the same snapshot and
// send the same actions, so both surfaces show one conversation, one timer, one draft.

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { activeProvider, formatClock, timerRemaining } from '../../../shared/state.ts'
import type { Action, EffectiveMotion, PersistedState, Runtime, Surface, Timer } from '../../../shared/types.ts'
import { api } from '../lib/use-panda.ts'
import { ChatTypingRelay } from '../vendor/layerwake/chat-typing-relay.tsx'
import { ProgressRing } from '../vendor/layerwake/progress-ring.tsx'
import { ToastStack } from '../vendor/layerwake/toast-stack.tsx'
import { WaveformEqualizer } from '../vendor/layerwake/waveform-equalizer.tsx'
import { AnimatedGroup } from '../vendor/motion-primitives/animated-group.tsx'
import { SlidingNumber } from '../vendor/motion-primitives/sliding-number.tsx'
import { Sym } from '../symbols/Symbol.tsx'

export type Act = (a: Action) => void

/** In the Settings preview everything is inert: nothing reaches the real session. */
export interface SurfaceCtx {
  surface: Surface
  preview: boolean
  motion: EffectiveMotion
  act: Act
}

// ---------------------------------------------------------------- icons

export function PandaStamp({ size = 22 }: { size?: number }) {
  return <img className="stamp" src={stampSrc} width={size} height={size} alt="" draggable={false} />
}
import stampSrc from '../assets/panda.png'

const Mic = () => (
  <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
    <rect x="7" y="2.5" width="6" height="10" rx="3" fill="currentColor" />
    <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
)

export const Icon = { Mic }

// ---------------------------------------------------------------- timer

export function TimeReadout({ ms, motion, className = '' }: { ms: number; motion: EffectiveMotion; className?: string }) {
  const total = Math.ceil(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const text = formatClock(ms)
  if (motion === 'reduced') return <span className={`time ${className}`}>{text}</span>
  return (
    <span className={`time ${className}`} aria-label={text}>
      {h > 0 && (
        <>
          <SlidingNumber value={h} />:
        </>
      )}
      <SlidingNumber value={m} padStart={h > 0} />:<SlidingNumber value={s} padStart />
    </span>
  )
}

/** Countdown from the timer's end time; announces completion once. */
export function TimerView({ timer, now, ctx, compact = false }: { timer: Timer | null; now: number; ctx: SurfaceCtx; compact?: boolean }) {
  const announced = useRef<string | null>(null)
  const [announce, setAnnounce] = useState('')
  useEffect(() => {
    if (timer?.state === 'done' && announced.current !== timer.id) {
      announced.current = timer.id
      setAnnounce(`${timer.label || 'Timer'} done`)
    }
  }, [timer])

  if (!timer) {
    return (
      <div className="timer-empty">
        <span className="muted">No timer.</span>
        <div className="chips">
          {[5, 10, 25].map((min) => (
            <button key={min} className="chip" onClick={() => ctx.act({ type: 'timer.start', durationMs: min * 60_000 })}>
              {min} min
            </button>
          ))}
        </div>
      </div>
    )
  }
  const left = timerRemaining(timer, now)
  const pct = timer.state === 'done' ? 100 : ((timer.durationMs - left) / timer.durationMs) * 100
  const label = `${timer.label ? `${timer.label} timer` : 'Timer'}: ${timer.state === 'done' ? 'done' : `${formatClock(left)} left${timer.state === 'paused' ? ', paused' : ''}`}`
  return (
    <div className={`timer ${compact ? 'compact' : ''}`} data-state={timer.state}>
      <ProgressRing value={pct} label={label} size={compact ? 34 : 46} stroke={compact ? 4 : 5} />
      <div className="timer-text" role="timer" aria-label={label}>
        <TimeReadout ms={left} motion={ctx.motion} className="timer-time" />
        <span className="timer-sub">{timer.state === 'done' ? 'Done' : timer.state === 'paused' ? 'Paused' : timer.label || 'Timer'}</span>
      </div>
      <div className="timer-actions">
        {timer.state === 'running' && <button className="btn small" onClick={() => ctx.act({ type: 'timer.pause' })}>Pause</button>}
        {timer.state === 'paused' && <button className="btn small" onClick={() => ctx.act({ type: 'timer.resume' })}>Resume</button>}
        {timer.state !== 'done' ? (
          <button className="btn small ghost" onClick={() => ctx.act({ type: 'timer.cancel' })}>Cancel</button>
        ) : (
          <button className="btn small" onClick={() => ctx.act({ type: 'timer.dismiss' })}>Dismiss</button>
        )}
      </div>
      <span className="sr-only" aria-live="assertive">{announce}</span>
    </div>
  )
}

// ---------------------------------------------------------------- chat

export function ChatView({ state, runtime, ctx, limit = 40, className = '' }: { state: PersistedState; runtime: Runtime; ctx: SurfaceCtx; limit?: number; className?: string }) {
  const msgs = state.chat.messages.slice(-limit)
  const last = msgs[msgs.length - 1]
  const typing = runtime.requestId && (!last || last.role !== 'panda' || !last.text) ? 'Panda' : null
  return (
    <ChatTypingRelay
      className={className}
      label="Conversation with Panda"
      typing={typing}
      messages={msgs
        .filter((m) => !(m.status === 'streaming' && !m.text))
        .map((m) => ({
          id: m.id,
          from: m.role === 'user' ? (m.via === 'voice' ? 'You (voice)' : 'You') : m.by === 'claude' ? 'Panda · Claude' : 'Panda',
          text: m.text,
          mine: m.role === 'user',
          status: m.status,
          extra:
            m.status === 'error' ? (
              <span className="msg-error">
                {m.error ?? 'That didn’t work.'}{' '}
                <button className="btn small" onClick={() => ctx.act({ type: 'chat.retry' })}>Retry</button>
              </span>
            ) : null
        }))}
    />
  )
}

// ---------------------------------------------------------------- voice

export function useLevels(active: boolean): number[] | null {
  const [levels, setLevels] = useState<number[] | null>(null)
  useEffect(() => {
    if (!active) {
      setLevels(null)
      return
    }
    return api.onLevels(setLevels)
  }, [active])
  return levels
}

/** Shown only for real states: "Listening" appears after capture has actually started. */
export function VoiceIndicator({ runtime, ctx, levels, simulate = false }: { runtime: Runtime; ctx: SurfaceCtx; levels: number[] | null; simulate?: boolean }) {
  const v = runtime.voice
  if (v.phase === 'idle' && !runtime.requestId) return null
  const stop = (fn: () => void) => () => !ctx.preview && fn()
  let body: ReactNode
  if (v.phase === 'starting') body = <span className="voice-status">Starting the microphone…</span>
  else if (v.phase === 'listening') {
    body = (
      <>
        <span className="mic-live" aria-hidden="true"><Mic /></span>
        <WaveformEqualizer levels={levels ?? undefined} simulate={simulate} bars={14} reduced={ctx.motion === 'reduced'} label={simulate ? 'Sample levels' : 'Microphone'} className="eq" />
        <span className="voice-hint">{v.mode === 'hold' ? 'Release to send' : 'Press again or Stop to send'}</span>
        <button className="btn small" onClick={stop(() => api.voiceStop())}>Send</button>
        <button className="btn small ghost" onClick={stop(() => api.voiceCancel())}>Cancel</button>
      </>
    )
  } else if (v.phase === 'transcribing') body = <span className="voice-status">Transcribing on this computer…</span>
  else if (v.phase === 'speaking') {
    body = (
      <>
        <span className="voice-status">Speaking…</span>
        <button className="btn small" onClick={stop(() => api.stopSpeaking())}>Stop</button>
      </>
    )
  } else {
    body = (
      <>
        <span className="voice-status">Thinking…</span>
        <button className="btn small" onClick={() => ctx.act({ type: 'chat.cancel' })}>Stop</button>
      </>
    )
  }
  return (
    <div className="voice" data-phase={v.phase} role="status" aria-live="polite">
      {body}
    </div>
  )
}

/** Press and hold (mouse, touch, or Space/Enter) to record; release to send. */
export function TalkButton({ ctx, runtime }: { ctx: SurfaceCtx; runtime: Runtime }) {
  const held = useRef(false)
  const v = runtime.voice
  const live = (v.phase === 'listening' || v.phase === 'starting') && v.surface === ctx.surface
  const start = () => {
    if (ctx.preview || held.current) return
    held.current = true
    api.voiceStart(ctx.surface, 'hold')
  }
  const end = () => {
    if (!held.current) return
    held.current = false
    api.voiceRelease()
  }
  return (
    <button
      className={`btn talk ${live ? 'live' : ''}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        start()
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault()
          start()
        }
      }}
      onKeyUp={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault()
          end()
        }
      }}
      onBlur={end}
      aria-pressed={live}
      title={runtime.voice.engineReady ? 'Hold to talk' : runtime.voice.error ?? 'Speech model is loading'}
    >
      <Mic /> {live ? 'Release to send' : 'Hold to talk'}
    </button>
  )
}

// ---------------------------------------------------------------- composer

/**
 * The one composer. Only the surface that owns it can type; the other shows the
 * draft and a button to bring it over. The draft lives in main, so moving between
 * the bubble and the island (or closing either) keeps it.
 */
export function Composer({ state, runtime, ctx, inputRef }: { state: PersistedState; runtime: Runtime; ctx: SurfaceCtx; inputRef?: React.RefObject<HTMLTextAreaElement | null> }) {
  const owner = runtime.composer === ctx.surface || ctx.preview
  const [text, setText] = useState(state.chat.draft)
  const local = useRef<HTMLTextAreaElement>(null)
  const ref = inputRef ?? local
  const editing = useRef(false)
  const s = state.settings
  const active = activeProvider(s, runtime)

  // Take the shared draft whenever this surface (re)gains the composer.
  useEffect(() => {
    if (!editing.current || !owner) setText(state.chat.draft)
  }, [owner, state.chat.draft])

  useEffect(() => {
    if (!owner || ctx.preview) return
    const t = setTimeout(() => {
      editing.current = false
      if (text !== state.chat.draft) ctx.act({ type: 'chat.draft', text })
    }, 220)
    return () => clearTimeout(t)
  }, [text, owner, ctx, state.chat.draft])

  if (!owner) {
    const elsewhere = runtime.composer === 'island' ? 'the island' : 'the bubble'
    return (
      <div className="composer moved">
        <span className="muted">Typing in {elsewhere}{state.chat.draft ? `: “${state.chat.draft.slice(0, 40)}${state.chat.draft.length > 40 ? '…' : ''}”` : '.'}</span>
        <button className="btn small" onClick={() => api.claimComposer(ctx.surface)}>Continue here</button>
      </div>
    )
  }

  const send = () => {
    if (ctx.preview || !text.trim()) return
    const value = text
    setText('')
    editing.current = false
    ctx.act({ type: 'chat.send', text: value, via: ctx.surface === 'island' ? 'island' : 'typed' })
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send()
    }
  }
  return (
    <div className="composer">
      <div className="composer-row">
        <textarea
          ref={ref}
          className="composer-input"
          rows={1}
          value={text}
          placeholder={ctx.preview ? 'Ask Panda…' : 'Ask Panda, or “20 minute timer”'}
          aria-label="Message Panda"
          onChange={(e) => {
            editing.current = true
            setText(e.target.value)
          }}
          onKeyDown={onKey}
          disabled={ctx.preview}
        />
        <button className="btn primary send" onClick={send} disabled={!text.trim() || ctx.preview} aria-label="Send">
          Send
        </button>
      </div>
      <div className="composer-tools">
        <TalkButton ctx={ctx} runtime={runtime} />
        <button
          className="btn small ghost"
          aria-pressed={s.voice.speakReplies}
          onClick={() => ctx.act({ type: 'settings.update', patch: { voice: { speakReplies: !s.voice.speakReplies } } })}
          title={s.voice.speakReplies ? 'Mute spoken replies' : 'Speak replies aloud'}
        >
          {s.voice.speakReplies ? 'Voice on' : 'Muted'}
        </button>
        <span className="mode" title={active.remote ? `Open-ended questions go to ${active.label}` : 'Everything stays on this computer'}>
          {active.remote ? (
            <>
              <span className="dot remote" /> {active.label}
              <label className="ctx-chip">
                <input
                  type="checkbox"
                  checked={s.chat.includeMemory}
                  onChange={(e) => ctx.act({ type: 'settings.update', patch: { chat: { includeMemory: e.target.checked } } })}
                />
                share memory
              </label>
            </>
          ) : (
            <>
              <span className="dot local" /> Local
            </>
          )}
        </span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- quick actions, launch, game, toasts

export function QuickActions({ state, ctx }: { state: PersistedState; ctx: SurfaceCtx }) {
  const items: { key: string; label: string; run: () => void }[] = [
    { key: 't5', label: '5 min timer', run: () => ctx.act({ type: 'timer.start', durationMs: 5 * 60_000 }) },
    { key: 't25', label: '25 min focus', run: () => ctx.act({ type: 'timer.start', durationMs: 25 * 60_000, label: 'focus' }) },
    { key: 'rps', label: 'Rock paper scissors', run: () => ctx.act({ type: 'chat.send', text: 'rock paper scissors', via: 'island' }) },
    { key: 'nb', label: 'Notebook', run: () => !ctx.preview && api.openApp('notebook') },
    ...state.settings.apps.map((a) => ({ key: a.id, label: `Open ${a.name}`, run: () => ctx.act({ type: 'app.request', appId: a.id }) }))
  ]
  const tiles = items.map((it) => (
    <button key={it.key} className="tile" onClick={it.run}>
      {it.label}
    </button>
  ))
  if (ctx.motion === 'reduced') return <div className="tiles">{tiles}</div>
  return (
    <AnimatedGroup className="tiles" preset={ctx.motion === 'full' ? 'blur-slide' : 'fade'}>
      {tiles}
    </AnimatedGroup>
  )
}

export function LaunchConfirm({ runtime, ctx }: { runtime: Runtime; ctx: SurfaceCtx }) {
  const p = runtime.pendingLaunch
  if (!p) return null
  return (
    <div className="confirm" role="alertdialog" aria-label={`Open ${p.name}?`}>
      <span>
        Open <strong>{p.name}</strong>?
      </span>
      <button className="btn small primary" onClick={() => ctx.act({ type: 'app.confirm' })} autoFocus>
        Open
      </button>
      <button className="btn small ghost" onClick={() => ctx.act({ type: 'app.decline' })}>
        Cancel
      </button>
    </div>
  )
}

const RPS_LABEL = { rock: 'Rock', paper: 'Paper', scissors: 'Scissors' } as const
const RPS_LINE = { win: 'You win. Fine.', lose: 'I win. As expected.', draw: 'Draw. Again?' } as const

export function RpsGame({ runtime, ctx }: { runtime: Runtime; ctx: SurfaceCtx }) {
  if (!runtime.rps.open) return null
  const last = runtime.rps.last
  return (
    <div className="rps" role="group" aria-label="Rock paper scissors">
      <div className="rps-row">
        {(['rock', 'paper', 'scissors'] as const).map((c) => (
          <button key={c} className="tile with-sym" onClick={() => ctx.act({ type: 'rps.play', choice: c })}>
            <Sym name={c} size={18} /> {RPS_LABEL[c]}
          </button>
        ))}
        <button className="btn small ghost" onClick={() => ctx.act({ type: 'rps.close' })} aria-label="Close the game">
          Done
        </button>
      </div>
      <p className="rps-result" aria-live="polite">
        {last && <Sym name={last.result === 'lose' ? 'miss' : 'win'} size={16} />}{' '}
        {last ? `You: ${last.you}. Panda: ${last.panda}. ${RPS_LINE[last.result]}` : 'Best of one. No pressure.'}
      </p>
    </div>
  )
}

export function Toasts({ runtime, ctx }: { runtime: Runtime; ctx: SurfaceCtx }) {
  return (
    <ToastStack
      contained
      max={3}
      onDismiss={(id) => ctx.act({ type: 'feedback.dismiss', id })}
      toasts={runtime.feedback.map((f) => ({
        id: f.id,
        message: f.text,
        kind: f.kind,
        action:
          f.retry === 'chat'
            ? { label: 'Retry', onClick: () => ctx.act({ type: 'chat.retry' }) }
            : f.retry === 'voice'
              ? { label: 'Try again', onClick: () => !ctx.preview && api.voiceStart(ctx.surface, 'toggle') }
              : undefined
      }))}
    />
  )
}
