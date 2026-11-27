// Panda Island, presentational. The live island and the Settings preview both render
// this; the preview passes labelled sample data and handlers that touch nothing real.
//
// Layout animation owner: Motion Primitives' MorphingPopover owns the shell (the pill
// morphing into the panel around the top-centre anchor). Content inside uses Layerwake
// components and CSS only, so no element has two animation owners.

import type { CSSProperties, ReactNode, RefObject } from 'react'
import { activeProvider, formatClock, pillStatus, timerRemaining } from '../../../shared/state.ts'
import type { PersistedState, Runtime, TileId } from '../../../shared/types.ts'
import { TRANSITIONS } from '../lib/motion.ts'
import { GamesPanel } from '../games/GamesPanel.tsx'
import { AnimatedBackground } from '../vendor/motion-primitives/animated-background.tsx'
import {
  ChatView,
  Composer,
  Icon,
  LaunchConfirm,
  PandaStamp,
  QuickActions,
  RpsGame,
  TimeReadout,
  TimerView,
  Toasts,
  VoiceIndicator,
  type SurfaceCtx
} from '../companion/parts.tsx'
import { ProgressRing } from '../vendor/layerwake/progress-ring.tsx'
import { Sym } from '../symbols/Symbol.tsx'
import { WaveformEqualizer } from '../vendor/layerwake/waveform-equalizer.tsx'
import { MorphingPopover, MorphingPopoverContent, MorphingPopoverTrigger } from '../vendor/motion-primitives/morphing-popover.tsx'

export interface IslandViewProps {
  state: PersistedState
  runtime: Runtime
  now: number
  expanded: boolean
  ctx: SurfaceCtx
  levels: number[] | null
  simulateLevels?: boolean
  onToggle: () => void
  onCollapse: () => void
  onExitComplete?: () => void
  shellRef?: RefObject<HTMLDivElement | null>
  composerRef?: RefObject<HTMLTextAreaElement | null>
  /** Which tab the expanded island shows. */
  tab?: IslandTab
  onTab?: (tab: IslandTab) => void
  /** The compact Games button: switch to Games and expand. */
  onOpenGames?: () => void
}

export type IslandTab = 'chat' | 'games'

const VOICE_LABEL: Record<string, string> = {
  starting: 'Starting mic…',
  listening: 'Listening',
  transcribing: 'Transcribing…',
  thinking: 'Thinking…',
  speaking: 'Speaking'
}

/** The collapsed pill: Panda stamp plus whatever has priority right now. */
function PillContent({ state, runtime, now, ctx, levels, simulateLevels }: Omit<IslandViewProps, 'expanded' | 'onToggle' | 'onCollapse'>) {
  const status = pillStatus(runtime, state.timer)
  const roomy = state.settings.island.size === 'comfortable'
  let body: ReactNode = <span className="pill-name">Panda</span>
  if (status.kind === 'voice') {
    body = (
      <>
        {status.phase === 'listening' && <span className="mic-live small" aria-hidden="true"><Icon.Mic /></span>}
        <span className="pill-text">{VOICE_LABEL[status.phase]}</span>
        {status.phase === 'listening' && (
          <WaveformEqualizer levels={levels ?? undefined} simulate={simulateLevels} bars={8} reduced={ctx.motion === 'reduced'} label={simulateLevels ? 'Sample levels' : 'Microphone'} className="eq mini" />
        )}
      </>
    )
  } else if (status.kind === 'error') {
    body = <span className="pill-text error-text"><Sym name="miss" size={15} /> {status.feedback.text}</span>
  } else if (status.kind === 'timer') {
    const t = status.timer
    const left = timerRemaining(t, now)
    const pct = t.state === 'done' ? 100 : ((t.durationMs - left) / t.durationMs) * 100
    body =
      t.state === 'done' ? (
        <span className="pill-text"><Sym name="win" size={15} /> {t.label || 'Timer'} done</span>
      ) : (
        <>
          <ProgressRing value={pct} label={`${formatClock(left)} left`} size={roomy ? 22 : 18} stroke={3} className="pill-ring" />
          <TimeReadout ms={left} motion={ctx.motion} className="pill-time" />
          {t.state === 'paused' && <span className="pill-sub">paused</span>}
          {roomy && t.label && <span className="pill-sub">{t.label}</span>}
        </>
      )
  } else if (status.kind === 'feedback') {
    body = <span className="pill-text">{status.feedback.kind === 'success' && <Sym name="win" size={15} />} {status.feedback.text}</span>
  }
  return (
    <>
      <PandaStamp size={roomy ? 26 : 20} />
      {body}
    </>
  )
}

export function IslandView(props: IslandViewProps) {
  const { state, runtime, now, expanded, ctx, onToggle, onCollapse, onExitComplete, shellRef, composerRef } = props
  const s = state.settings.island
  const enabled = s.tiles.filter((t) => t.enabled).map((t) => t.id)
  const hasGames = enabled.includes('games')
  const tiles = enabled.filter((t) => t !== 'games')
  // Tabs follow the tile order from Settings: Games before Chat if it was dragged above.
  const tabs: IslandTab[] = hasGames ? (enabled.indexOf('games') < Math.min(...['chat', 'timer', 'actions'].map((t) => (enabled.includes(t as TileId) ? enabled.indexOf(t as TileId) : 99))) ? ['games', 'chat'] : ['chat', 'games']) : ['chat']
  const tab: IslandTab = hasGames && props.tab === 'games' ? 'games' : 'chat'
  const style = { '--island-opacity': s.opacity, '--accent': s.accent } as CSSProperties
  const provider = activeProvider(state.settings, runtime)

  const tile = (id: TileId) => {
    if (id === 'chat')
      return (
        <section key="chat" className="island-tile tile-chat" aria-label="Chat">
          {state.chat.messages.length || runtime.requestId ? (
            <ChatView state={state} runtime={runtime} ctx={ctx} limit={8} className="island-chat" />
          ) : (
            <p className="muted hint">Say or type a request. Try “set a 20 minute timer”.</p>
          )}
        </section>
      )
    if (id === 'timer')
      return (
        <section key="timer" className="island-tile tile-timer" aria-label="Timer">
          <TimerView timer={state.timer} now={now} ctx={ctx} compact />
        </section>
      )
    return (
      <section key="actions" className="island-tile tile-actions" aria-label="Quick actions">
        <QuickActions state={state} ctx={ctx} />
      </section>
    )
  }

  return (
    <div className="island-root" data-surface={s.surface} data-size={s.size} data-motion={ctx.motion} style={style}>
      <div className="island-shell" ref={shellRef} data-hit>
        <MorphingPopover open={expanded} transition={TRANSITIONS[ctx.motion]} onExitComplete={onExitComplete} className="island-anchor">
          <MorphingPopoverTrigger className="pill" onClick={onToggle} aria-label="Open Panda Island">
            <PillContent {...props} />
          </MorphingPopoverTrigger>
          <MorphingPopoverContent className="panel" data-tab={tab} initialFocus={tab === 'chat' ? composerRef : undefined} layout={ctx.motion !== 'reduced'}>
            <header className="panel-head">
              <PandaStamp size={22} />
              <span className="panel-title">Panda</span>
              <span className={`mode-pill ${provider.remote ? 'remote' : ''}`} title={provider.remote ? `Open-ended questions go to ${provider.label}` : 'Everything stays on this computer'}>
                {provider.label}
              </span>
              <button className="icon-btn" onClick={onCollapse} aria-label="Close (Esc)" title="Close (Esc)">
                <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
                  <path d="M5 5l10 10M15 5L5 15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
              </button>
            </header>
            {hasGames && (
              <div className="island-tabs" role="tablist" aria-label="Island sections" onKeyDown={(e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                e.preventDefault()
                const next = tabs[(tabs.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
                props.onTab?.(next)
                const list = e.currentTarget
                requestAnimationFrame(() => list.querySelector<HTMLElement>(`[data-id="${next}"]`)?.focus())
              }}>
                <AnimatedBackground value={tab} onValueChange={(id) => props.onTab?.(id as IslandTab)} className="island-tab-bg" transition={ctx.motion === 'reduced' ? { duration: 0 } : TRANSITIONS[ctx.motion]}>
                  {tabs.map((t) => (
                    <button key={t} data-id={t} className="island-tab" role="tab" aria-selected={tab === t} tabIndex={tab === t ? 0 : -1} aria-controls={`island-tab-${t}`}>
                      <Sym name={t === 'games' ? 'games' : 'chat'} size={15} /> {t === 'games' ? 'Games' : 'Chat'}
                    </button>
                  ))}
                </AnimatedBackground>
              </div>
            )}
            <VoiceIndicator runtime={runtime} ctx={ctx} levels={props.levels} simulate={props.simulateLevels} />
            <LaunchConfirm runtime={runtime} ctx={ctx} />
            {tab === 'chat' ? (
              <div className="tab-body" id="island-tab-chat" role={hasGames ? 'tabpanel' : undefined}>
                <RpsGame runtime={runtime} ctx={ctx} />
                {tiles.map(tile)}
                <Composer state={state} runtime={runtime} ctx={ctx} inputRef={composerRef} />
              </div>
            ) : null}
            {hasGames && (
              <div className="tab-body" id="island-tab-games" role="tabpanel" hidden={tab !== 'games'}>
                <GamesPanel settings={state.settings} motion={ctx.motion} active={expanded && tab === 'games' && !ctx.preview} preview={ctx.preview} />
              </div>
            )}
            <Toasts runtime={runtime} ctx={ctx} />
          </MorphingPopoverContent>
        </MorphingPopover>
        {hasGames && !expanded && (
          <button className="pill games-btn" onClick={props.onOpenGames} aria-label="Open games" title="Games">
            <Sym name="games" size={18} />
          </button>
        )}
      </div>
    </div>
  )
}
