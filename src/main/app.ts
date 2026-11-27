// The single authoritative state for settings, timers, voice capture and chat,
// shared by every native window. Renderers get snapshots; they never hold the truth.

import { BrowserWindow, screen } from 'electron'
import { randomUUID } from 'node:crypto'
import type { Ctx } from '../shared/notebook.ts'
import { effectiveMotion } from '../shared/state.ts'
import type { EffectiveMotion, Feedback, PersistedState, PoseName, Runtime, Snapshot } from '../shared/types.ts'
import type { GeometryProvider } from './geometry/index.ts'
import type { Store } from './store.ts'

export type Listener = () => void

export class Panda {
  readonly store: Store
  readonly geometry: GeometryProvider
  readonly runtime: Runtime
  private pending = false
  private listeners = new Set<Listener>()
  private feedbackTimers = new Map<string, NodeJS.Timeout>()
  /** Temporary pose overrides (falling, happy…) with expiry, highest priority first. */
  private poseOverride: { pose: PoseName; until: number } | null = null
  private lastInteraction = Date.now()
  windows: Partial<Record<'buddy' | 'bubble' | 'island' | 'app' | 'voice', BrowserWindow>> = {}

  constructor(store: Store, geometry: GeometryProvider, dataFile: string) {
    this.store = store
    this.geometry = geometry
    this.runtime = {
      voice: { phase: 'idle', surface: null, mode: 'hold', engine: 'Whisper tiny.en (on this computer)', engineReady: false, error: null, lastTranscript: null },
      requestId: null,
      composer: null,
      islandExpanded: false,
      islandVisible: false,
      bubbleOpen: false,
      buddyVisible: false,
      stunt: null,
      feedback: [],
      pose: 'idle',
      shortcuts: {
        island: { accelerator: '', registered: false },
        talk: { accelerator: '', registered: false }
      },
      displays: [],
      fullscreen: false,
      keys: { claude: false, openai: false, groq: false, custom: false },
      secureStorage: false,
      geometry: geometry.name,
      pendingLaunch: null,
      rps: { open: false, last: null },
      platform: process.platform,
      dataFile
    }
    this.refreshDisplays()
  }

  get state(): PersistedState {
    return this.store.state
  }

  ctx(): Ctx {
    return { now: Date.now(), newId: randomUUID }
  }

  snapshot(): Snapshot {
    return { state: this.store.state, runtime: this.runtime }
  }

  /** Persist a change, then tell every window. Throws if the write fails. */
  async commit(fn: (s: PersistedState) => PersistedState): Promise<void> {
    await this.store.update(fn)
    this.changed()
  }

  /** Runtime changed (or state was committed): coalesce into one broadcast per tick. */
  changed(): void {
    if (this.pending) return
    this.pending = true
    setImmediate(() => {
      this.pending = false
      this.runtime.pose = this.computePose()
      const snap = this.snapshot()
      for (const w of Object.values(this.windows)) {
        if (w && !w.isDestroyed()) w.webContents.send('panda:snapshot', snap)
      }
      for (const l of this.listeners) l()
    })
  }

  onChange(l: Listener): () => void {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  send(target: keyof Panda['windows'], channel: string, ...args: unknown[]): void {
    const w = this.windows[target]
    if (w && !w.isDestroyed()) w.webContents.send(channel, ...args)
  }

  // ---------------------------------------------------------------- feedback

  /**
   * Show feedback in the island and bubble. Routine feedback leaves after the island's
   * auto-collapse delay; errors stay until dismissed or retried.
   */
  feedback(kind: Feedback['kind'], text: string, opts: { retry?: Feedback['retry']; dwellMs?: number } = {}): Feedback {
    const f: Feedback = { id: randomUUID(), kind, text, sticky: kind === 'error', at: Date.now(), retry: opts.retry }
    // One error of a kind at a time: a new one replaces an identical older one.
    this.runtime.feedback = [...this.runtime.feedback.filter((x) => x.text !== text), f].slice(-4)
    if (!f.sticky) {
      const dwell = opts.dwellMs ?? Math.max(2000, this.state.settings.island.autoCollapseMs + 1500)
      this.feedbackTimers.set(
        f.id,
        setTimeout(() => this.dismissFeedback(f.id), dwell)
      )
    }
    this.changed()
    return f
  }

  dismissFeedback(id: string): void {
    clearTimeout(this.feedbackTimers.get(id))
    this.feedbackTimers.delete(id)
    const before = this.runtime.feedback.length
    this.runtime.feedback = this.runtime.feedback.filter((f) => f.id !== id)
    if (this.runtime.feedback.length !== before) this.changed()
  }

  clearErrors(retry?: Feedback['retry']): void {
    const keep = this.runtime.feedback.filter((f) => !(f.kind === 'error' && (!retry || f.retry === retry)))
    if (keep.length !== this.runtime.feedback.length) {
      this.runtime.feedback = keep
      this.changed()
    }
  }

  // ---------------------------------------------------------------- character pose

  /** A short pose that wins over the derived one (falling, landing, happy, curious…). */
  pose(pose: PoseName, ms: number): void {
    this.poseOverride = { pose, until: Date.now() + ms }
    this.changed()
    setTimeout(() => this.changed(), ms + 20)
  }

  clearPose(): void {
    this.poseOverride = null
    this.changed()
  }

  /** For tests: pretend nothing has happened for `ms`. */
  idleFor(ms: number): void {
    this.lastInteraction = Date.now() - ms
    this.tickPose()
  }

  touch(): void {
    const wasAsleep = this.runtime.pose === 'sleeping'
    this.lastInteraction = Date.now()
    if (wasAsleep) this.changed()
  }

  perched = false
  dragging = false
  falling = false

  /** Voice and drag states always win, so the character never acts out of step with them. */
  private computePose(): PoseName {
    if (this.dragging) return 'pickedUp'
    if (this.falling) return 'falling'
    const phase = this.runtime.voice.phase
    if (phase === 'listening' || phase === 'starting') return 'listening'
    if (phase === 'transcribing' || phase === 'thinking' || this.runtime.requestId) return 'thinking'
    if (phase === 'speaking') return 'talking'
    if (this.poseOverride && this.poseOverride.until > Date.now()) return this.poseOverride.pose
    if (this.runtime.bubbleOpen) return 'curious'
    // Mid-stunt the stunt animates Panda; poses would fight it.
    if (this.runtime.stunt) return 'idle'
    const sleepMs = this.state.settings.character.sleepAfterMin * 60_000
    if (sleepMs > 0 && Date.now() - this.lastInteraction > sleepMs && !this.runtime.islandExpanded && !this.runtime.bubbleOpen) return 'sleeping'
    return this.perched ? 'perched' : 'idle'
  }

  /** Called every few seconds so sleep can begin without any other change. */
  tickPose(): void {
    const next = this.computePose()
    if (next !== this.runtime.pose) this.changed()
  }

  // ---------------------------------------------------------------- displays

  refreshDisplays(): void {
    const primary = screen.getPrimaryDisplay().id
    this.runtime.displays = screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      label: d.label || `Display ${i + 1}`,
      primary: d.id === primary,
      workArea: d.workArea,
      scaleFactor: d.scaleFactor
    }))
  }

  /** Effective motion level: the setting, or the OS preference when set to "system". */
  motion(): EffectiveMotion {
    return effectiveMotion(this.state.settings.motion, reducedFromRenderer)
  }
}

/** Renderers report the OS reduced-motion preference (Chromium reads Windows' "Animation effects"). */
export let reducedFromRenderer = false
export function setReducedFromRenderer(v: boolean): void {
  reducedFromRenderer = v
}
