// Settings → Island, with a live preview. The preview renders the real island
// component with labelled sample data and inert handlers: it never touches the
// microphone, timers or chat. Every change is saved and applied to the running island.

import { useMemo, useRef, useState } from 'react'
import { effectiveMotion } from '../../../shared/state.ts'
import type { ChatMessage, EffectiveMotion, IslandSettings as IslandCfg, MotionPreset, Runtime, Snapshot, TileId, Timer } from '../../../shared/types.ts'
import { IslandView } from '../island/IslandView.tsx'
import { useSystemReduced } from '../lib/motion.ts'
import { api, useNow } from '../lib/use-panda.ts'
import { REVEAL_EASING, REVEAL_MS, revealCircle } from '../vendor/layerwake/shared/circle-reveal.ts'
import { DragReorderList } from '../vendor/layerwake/drag-reorder-list.tsx'
import { ShortcutField } from './ShortcutField.tsx'

const TILE_LABEL: Record<TileId, string> = { chat: 'Chat', timer: 'Timer', actions: 'Quick actions', games: 'Games' }
const ACCENTS = ['#557446', '#2f6f73', '#8a5a12', '#7d4a8c', '#9c3b2c', '#2a2c3b']
type Sample = 'idle' | 'listening' | 'timer'

export function IslandSettings({ snap }: { snap: Snapshot }) {
  const s = snap.state.settings.island
  const set = (patch: Partial<IslandCfg>) => void api.act({ type: 'settings.update', patch: { island: patch } })
  const systemReduced = useSystemReduced()
  const motion = effectiveMotion(snap.state.settings.motion, systemReduced)
  const [sample, setSample] = useState<Sample>('timer')
  const [expanded, setExpanded] = useState(false)
  const previewRef = useRef<HTMLDivElement>(null)
  const [reveal, setReveal] = useState<{ color: string; clip: string } | null>(null)

  // Surface switch: a circle of the new surface grows from the control you pressed,
  // confined to the preview (Layerwake's revealCircle). Reduced motion: instant.
  const switchSurface = (surface: 'cream' | 'charcoal', trigger: HTMLElement) => {
    const box = previewRef.current
    if (!box || motion === 'reduced' || surface === s.surface) {
      set({ surface })
      return
    }
    const c = revealCircle(trigger.getBoundingClientRect(), box.getBoundingClientRect())
    setReveal({ color: surface === 'charcoal' ? '#23242f' : '#fbf6f0', clip: `circle(0px at ${c.x}px ${c.y}px)` })
    requestAnimationFrame(() => {
      const el = box.querySelector<HTMLElement>('.reveal')
      const anim = el?.animate(
        { clipPath: [`circle(0px at ${c.x}px ${c.y}px)`, `circle(${c.r}px at ${c.x}px ${c.y}px)`] },
        { duration: REVEAL_MS, easing: REVEAL_EASING, fill: 'forwards' }
      )
      const done = () => {
        set({ surface })
        setTimeout(() => setReveal(null), 60)
      }
      if (anim) anim.onfinish = done
      else done()
    })
  }

  return (
    <div className="settings-page">
      <h1>Island</h1>
      <p className="lede">Panda Island sits at the top centre of your screen: a small status pill that opens into chat, Hold to talk, and your tiles.</p>

      <section className="preview-wrap" aria-label="Island preview">
        <div className="preview-bar">
          <span className="sample-tag">Sample data</span>
          <div className="seg" role="radiogroup" aria-label="Preview state">
            {(['idle', 'listening', 'timer'] as const).map((k) => (
              <button key={k} role="radio" aria-checked={sample === k} className={sample === k ? 'on' : ''} onClick={() => setSample(k)}>
                {k === 'idle' ? 'Idle' : k === 'listening' ? 'Listening' : 'Timer'}
              </button>
            ))}
          </div>
          <label className="check inline">
            <input type="checkbox" checked={expanded} onChange={(e) => setExpanded(e.target.checked)} /> Expanded
          </label>
        </div>
        <div className="preview" ref={previewRef} data-surface-preview={s.surface}>
          <div className="preview-screen" style={{ paddingTop: Math.min(40, s.topOffset) }}>
            <Preview snap={snap} sample={sample} expanded={expanded} motion={motion} onToggle={() => setExpanded((v) => !v)} />
          </div>
          {reveal && <div className="reveal" style={{ background: reveal.color, clipPath: reveal.clip }} />}
        </div>
        <p className="muted small">
          The preview uses made-up messages, a pretend timer and simulated microphone levels. Your real microphone, timers and chat aren’t touched.
        </p>
      </section>

      <fieldset className="group">
        <legend>Visibility</legend>
        <div className="seg" role="radiogroup" aria-label="Island visibility">
          {(
            [
              ['always', 'Always show'],
              ['activity', 'Show during activity'],
              ['off', 'Off']
            ] as const
          ).map(([v, label]) => (
            <button key={v} role="radio" aria-checked={s.visibility === v} className={s.visibility === v ? 'on' : ''} onClick={() => set({ visibility: v })}>
              {label}
            </button>
          ))}
        </div>
        <p className="muted small">
          {s.visibility === 'activity'
            ? 'Appears while a timer runs, while you talk, or when Panda has something to say. The shortcut still opens it any time.'
            : s.visibility === 'off'
              ? 'The island is off. The tray and the bubble beside Panda still work, and the shortcut opens the bubble.'
              : 'Always visible as a small pill.'}
        </p>
      </fieldset>

      <fieldset className="group">
        <legend>Placement</legend>
        <div className="seg" role="radiogroup" aria-label="Which display">
          {(
            [
              ['primary', 'Primary display'],
              ['follow', 'Follow my active display'],
              ['display', 'Choose a display']
            ] as const
          ).map(([v, label]) => (
            <button key={v} role="radio" aria-checked={s.placement === v} className={s.placement === v ? 'on' : ''} onClick={() => set({ placement: v, displayId: v === 'display' ? (s.displayId ?? snap.runtime.displays[0]?.id ?? null) : s.displayId })}>
              {label}
            </button>
          ))}
        </div>
        {s.placement === 'display' && (
          <label className="field">
            Display
            <select value={s.displayId ?? ''} onChange={(e) => set({ displayId: Number(e.target.value) })}>
              {snap.runtime.displays.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label} · {d.workArea.width}×{d.workArea.height}
                  {d.primary ? ' (primary)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        {s.placement === 'display' && s.displayId !== null && !snap.runtime.displays.some((d) => d.id === s.displayId) && (
          <p className="warn-box">That display isn’t connected. The island is on your primary display until it’s back.</p>
        )}
        <label className="field">
          Gap from the top: {s.topOffset} px
          <input type="range" min={0} max={120} step={2} value={s.topOffset} onChange={(e) => set({ topOffset: Number(e.target.value) })} />
        </label>
      </fieldset>

      <fieldset className="group">
        <legend>Appearance</legend>
        <div className="row">
          <span className="label">Size</span>
          <div className="seg" role="radiogroup" aria-label="Island size">
            {(['compact', 'comfortable'] as const).map((v) => (
              <button key={v} role="radio" aria-checked={s.size === v} className={s.size === v ? 'on' : ''} onClick={() => set({ size: v })}>
                {v === 'compact' ? 'Compact' : 'Comfortable'}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <span className="label">Surface</span>
          <div className="seg" role="radiogroup" aria-label="Island surface">
            {(['cream', 'charcoal'] as const).map((v) => (
              <button key={v} role="radio" aria-checked={s.surface === v} className={s.surface === v ? 'on' : ''} onClick={(e) => switchSurface(v, e.currentTarget)}>
                {v === 'cream' ? 'Cream' : 'Charcoal'}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <span className="label">Accent</span>
          <div className="swatches" role="radiogroup" aria-label="Accent colour">
            {ACCENTS.map((c) => (
              <button key={c} role="radio" aria-checked={s.accent === c} aria-label={c} className={`swatch ${s.accent === c ? 'on' : ''}`} style={{ background: c }} onClick={() => set({ accent: c })} />
            ))}
            <input type="color" aria-label="Custom accent colour" value={s.accent} onChange={(e) => set({ accent: e.target.value })} />
          </div>
        </div>
        <label className="field">
          Background opacity: {Math.round(s.opacity * 100)}%
          <input type="range" min={55} max={100} value={Math.round(s.opacity * 100)} onChange={(e) => set({ opacity: Number(e.target.value) / 100 })} />
          <span className="muted small">Text, the timer and the microphone indicator always stay fully opaque.</span>
        </label>
      </fieldset>

      <fieldset className="group">
        <legend>Contents</legend>
        <p className="muted small">Drag the handles, or use the arrow buttons, to order the tiles in the open island. The microphone indicator always appears while you’re recording.</p>
        <DragReorderList
          label="Island tiles"
          reduced={motion === 'reduced'}
          items={s.tiles.map((t) => ({ id: t.id, label: TILE_LABEL[t.id] }))}
          onReorder={(items) => set({ tiles: items.map((it) => s.tiles.find((t) => t.id === it.id)!) })}
          renderExtra={(item) => {
            const t = s.tiles.find((x) => x.id === item.id)!
            return (
              <label className="switch" title={t.enabled ? 'Shown' : 'Hidden'}>
                <input
                  type="checkbox"
                  checked={t.enabled}
                  aria-label={`Show ${item.label}`}
                  onChange={(e) => set({ tiles: s.tiles.map((x) => (x.id === t.id ? { ...x, enabled: e.target.checked } : x)) })}
                />
                <span>{t.enabled ? 'On' : 'Off'}</span>
              </label>
            )
          }}
        />
      </fieldset>

      <fieldset className="group">
        <legend>Behavior</legend>
        <ShortcutField which="island" label="Island shortcut" status={snap.runtime.shortcuts.island} isMac={snap.runtime.platform === 'darwin'} />
        <label className="field">
          After an action, fold back in: {(s.autoCollapseMs / 1000).toFixed(1)} s
          <input type="range" min={1000} max={15000} step={500} value={s.autoCollapseMs} onChange={(e) => set({ autoCollapseMs: Number(e.target.value) })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={s.hideInFullscreen} onChange={(e) => set({ hideInFullscreen: e.target.checked })} />
          Hide the island while a full-screen app is in front
        </label>
      </fieldset>

      <fieldset className="group">
        <legend>Motion</legend>
        <MotionChooser value={snap.state.settings.motion} systemReduced={systemReduced} />
        <p className="muted small">Applies to the island, Panda and Settings. Open the preview (“Expanded”) to see the selected preset.</p>
      </fieldset>

      <button className="btn" onClick={() => void api.act({ type: 'settings.resetIsland' })}>
        Reset island to defaults
      </button>
    </div>
  )
}

export function MotionChooser({ value, systemReduced }: { value: MotionPreset; systemReduced: boolean }) {
  return (
    <div className="seg" role="radiogroup" aria-label="Motion">
      {(
        [
          ['system', `Match system (${systemReduced ? 'Reduced' : 'Full'})`],
          ['full', 'Full'],
          ['subtle', 'Subtle'],
          ['reduced', 'Reduced']
        ] as const
      ).map(([v, label]) => (
        <button key={v} role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => void api.act({ type: 'settings.update', patch: { motion: v } })}>
          {label}
        </button>
      ))}
    </div>
  )
}

/** The island component with sample data. Handlers do nothing real. */
function Preview({ snap, sample, expanded, motion, onToggle }: { snap: Snapshot; sample: Sample; expanded: boolean; motion: EffectiveMotion; onToggle: () => void }) {
  const now = useNow(sample === 'timer', 1000)
  const base = useMemo(() => Date.now(), [])
  const state = useMemo(() => {
    const messages: ChatMessage[] = [
      { id: 's1', role: 'user', text: 'Set a 20 minute timer', at: base, status: 'done', via: 'voice' },
      { id: 's2', role: 'panda', text: 'Timer set for 20 minutes.', at: base, status: 'done', by: 'local' }
    ]
    const timer: Timer | null =
      sample === 'timer'
        ? { id: 'sample', label: 'focus', durationMs: 20 * 60_000, state: 'running', endsAt: base + 12 * 60_000 + 34_000, remainingMs: 0, startedAt: base, completedAt: null, notified: false }
        : null
    return { ...snap.state, chat: { messages, draft: '' }, timer }
  }, [snap.state, sample, base])
  const runtime: Runtime = {
    ...snap.runtime,
    voice: { ...snap.runtime.voice, phase: sample === 'listening' ? 'listening' : 'idle', surface: 'island', mode: 'hold' },
    feedback: [],
    requestId: null,
    composer: 'island',
    pendingLaunch: null,
    rps: { open: false, last: null }
  }
  const ctx = useMemo(() => ({ surface: 'island' as const, preview: true, motion, act: () => {} }), [motion])
  return (
    <div className="preview-island">
      <IslandView state={state} runtime={runtime} now={now} expanded={expanded} ctx={ctx} levels={null} simulateLevels={sample === 'listening'} onToggle={onToggle} onCollapse={onToggle} />
    </div>
  )
}

