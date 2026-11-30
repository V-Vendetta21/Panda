// Panda's companion on a phone or tablet. The same actions as the desktop app (typed or
// spoken chat parsed into timers, memory, notes; settings; the Notebook), on the same shared
// logic in src/shared/. Platform specifics go through adapters: storage, notify, voice,
// lifecycle. The UI talks to this only through window.panda (see bridge.ts), exactly as the
// desktop renderer talks to Electron, so Panda's Island, chat, games and Notebook components
// run here unchanged.

import { localReply, parseIntent, type Intent } from '../../../src/shared/intents.ts'
import { applyNotebookAction, DomainError, selectedProject, type Ctx } from '../../../src/shared/notebook.ts'
import {
  ActionError,
  addMemory,
  applySettingsPatch,
  DEFAULT_ISLAND,
  findMemory,
  formatClock,
  formatDuration,
  pauseTimer,
  resumeTimer,
  settleTimer,
  startTimer,
  timerRemaining,
  updateMemory
} from '../../../src/shared/state.ts'
import { LIMITS, type Action, type ActionResult, type ChatMessage, type Feedback, type PersistedState, type PoseName, type Rps, type Runtime, type Snapshot, type Surface } from '../../../src/shared/types.ts'
import { askNotifyPermission, cancelTimerNotifications, notifyPermission, syncTimerNotifications } from './notify.ts'
import { loadState, saveState } from './storage.ts'
import { askVoicePermission, startListening, stopListening, VOICE_ENGINE, voiceAvailability } from './voice.ts'

export type Tab = 'home' | 'games' | 'notebook' | 'settings'

/** Mobile has no remote chat provider: everything here works on the device, offline. */
export const MOBILE_FALLBACK = 'I can do timers, memory, notes and games here on your phone. Open-ended questions need the desktop app with a chat provider.'

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`)

function initialRuntime(platform: string): Runtime {
  return {
    voice: { phase: 'idle', surface: null, mode: 'toggle', engine: VOICE_ENGINE, engineReady: false, error: null, lastTranscript: null },
    requestId: null,
    composer: 'bubble',
    islandExpanded: false,
    islandVisible: true,
    bubbleOpen: false,
    buddyVisible: true,
    stunt: null,
    feedback: [],
    pose: 'idle',
    shortcuts: { island: { accelerator: '', registered: false }, talk: { accelerator: '', registered: false } },
    displays: [],
    fullscreen: false,
    keys: { claude: false, openai: false, groq: false, custom: false },
    secureStorage: false,
    geometry: 'none (phone)',
    pendingLaunch: null,
    rps: { open: false, last: null },
    platform,
    dataFile: 'on this device'
  }
}

export class MobilePanda {
  state!: PersistedState
  runtime: Runtime
  private listeners = new Set<(s: Snapshot) => void>()
  private timerHandle: ReturnType<typeof setTimeout> | null = null
  private feedbackTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private collapseTimer: ReturnType<typeof setTimeout> | null = null
  private poseTimer: ReturnType<typeof setTimeout> | null = null
  private poseOverride: { pose: PoseName; until: number } | null = null
  private active = true
  private askedNotify = false
  /** A cue for the home-screen Panda (nod on a saved thing, happy on a timer done). */
  onCue: (cue: 'nod' | 'happy') => void = () => {}
  /** Navigation requests from the core (a timer notification tap, the Island's Games button). */
  onNavigate: (to: Tab) => void = () => {}

  constructor(platform: string) {
    this.runtime = initialRuntime(platform)
  }

  ctx(): Ctx {
    return { now: Date.now(), newId }
  }

  async load(): Promise<void> {
    this.state = await loadState(this.ctx())
    // Mobile doesn't speak replies (not every WebView has speech synthesis) and has no providers.
    this.state = { ...this.state, settings: { ...this.state.settings, voice: { speakReplies: false }, chat: { ...this.state.settings.chat, provider: 'local' } } }
    void voiceAvailability().then((a) => {
      this.runtime.voice = { ...this.runtime.voice, engineReady: a === 'ready' || a === 'needs-permission', error: a === 'unavailable' ? 'Voice recognition isn’t available on this device. Type instead.' : null }
      this.changed()
    })
    this.checkTimer(true)
    this.mirrorTimer()
  }

  // ---------------------------------------------------------------- snapshot plumbing

  snapshot(): Snapshot {
    this.runtime.pose = this.computePose()
    return { state: this.state, runtime: { ...this.runtime } }
  }

  subscribe(cb: (s: Snapshot) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  changed(): void {
    const s = this.snapshot()
    this.listeners.forEach((l) => l(s))
  }

  private async commit(fn: (s: PersistedState) => PersistedState): Promise<void> {
    this.state = fn(this.state)
    this.changed()
    await saveState(this.state)
  }

  private computePose(): PoseName {
    const v = this.runtime.voice.phase
    if (v === 'listening' || v === 'starting') return 'listening'
    if (v === 'transcribing') return 'thinking'
    if (this.poseOverride && this.poseOverride.until > Date.now()) return this.poseOverride.pose
    return 'idle'
  }

  pose(pose: PoseName, ms: number): void {
    this.poseOverride = { pose, until: Date.now() + ms }
    if (this.poseTimer) clearTimeout(this.poseTimer)
    this.poseTimer = setTimeout(() => this.changed(), ms + 20)
    this.changed()
  }

  feedback(kind: Feedback['kind'], text: string, opts: { retry?: Feedback['retry']; dwellMs?: number } = {}): void {
    const f: Feedback = { id: newId(), kind, text, sticky: kind === 'error', at: Date.now(), retry: opts.retry }
    this.runtime.feedback = [...this.runtime.feedback.filter((x) => x.text !== text), f].slice(-3)
    if (!f.sticky) this.feedbackTimers.set(f.id, setTimeout(() => this.dismissFeedback(f.id), opts.dwellMs ?? 3500))
    this.changed()
  }

  dismissFeedback(id: string): void {
    clearTimeout(this.feedbackTimers.get(id))
    this.feedbackTimers.delete(id)
    const before = this.runtime.feedback.length
    this.runtime.feedback = this.runtime.feedback.filter((f) => f.id !== id)
    if (this.runtime.feedback.length !== before) this.changed()
  }

  private clearErrors(retry?: Feedback['retry']): void {
    const keep = this.runtime.feedback.filter((f) => !(f.kind === 'error' && (!retry || f.retry === retry)))
    if (keep.length !== this.runtime.feedback.length) {
      this.runtime.feedback = keep
      this.changed()
    }
  }

  // ---------------------------------------------------------------- the Island

  island(cmd: 'expand' | 'collapse' | 'toggle' | 'games'): void {
    if (cmd === 'games') {
      this.onNavigate('games')
      return
    }
    const open = cmd === 'toggle' ? !this.runtime.islandExpanded : cmd === 'expand'
    if (this.collapseTimer) clearTimeout(this.collapseTimer)
    this.collapseTimer = null
    if (!open && (this.runtime.voice.phase === 'listening' || this.runtime.voice.phase === 'starting')) void this.voiceCancel()
    this.runtime.islandExpanded = open
    if (open) this.runtime.composer = 'island'
    else if (this.runtime.composer === 'island') this.runtime.composer = 'bubble'
    this.changed()
  }

  /** One composer at a time: the Island's or the Home chat's (the draft is shared). */
  claimComposer(surface: Surface): void {
    if (this.runtime.composer === surface) return
    this.runtime.composer = surface
    this.changed()
  }

  /** After an action started from the Island, fold back into the pill (and the countdown). */
  private scheduleAutoCollapse(): void {
    if (this.collapseTimer) clearTimeout(this.collapseTimer)
    this.collapseTimer = setTimeout(() => {
      if (this.runtime.voice.phase !== 'idle' || this.state.chat.draft.trim()) return
      this.island('collapse')
    }, this.state.settings.island.autoCollapseMs)
  }

  // ---------------------------------------------------------------- lifecycle

  /** Background: end voice capture, keep timers exact. Foreground: settle anything that finished. */
  setActive(active: boolean): void {
    if (active === this.active) return
    this.active = active
    if (!active && this.runtime.voice.phase !== 'idle') void this.voiceCancel()
    this.mirrorTimer()
    if (active) this.checkTimer(false)
  }

  // ---------------------------------------------------------------- dispatcher

  async act(action: Action, surface: Surface | null = 'island'): Promise<ActionResult> {
    try {
      const createdId = await this.run(action, surface)
      return { ok: true, snapshot: this.snapshot(), createdId }
    } catch (err) {
      if (err instanceof ActionError || err instanceof DomainError) return { ok: false, error: err.message }
      console.error('[panda] action failed', action.type, err)
      return { ok: false, error: 'Panda couldn’t save that. Nothing changed; try again.' }
    }
  }

  private async run(a: Action, surface: Surface | null): Promise<string | undefined> {
    switch (a.type) {
      case 'timer.start':
        await this.startTimer(a.durationMs, a.label ?? '')
        return
      case 'timer.pause':
        await this.commitTimer((t) => pauseTimer(t, Date.now()))
        this.feedback('info', 'Timer paused')
        return
      case 'timer.resume':
        await this.commitTimer((t) => resumeTimer(t, Date.now()))
        this.feedback('success', 'Timer resumed')
        return
      case 'timer.cancel':
      case 'timer.dismiss': {
        if (!this.state.timer && a.type === 'timer.cancel') throw new ActionError('There’s no timer running.')
        await this.commitTimer(() => null)
        if (a.type === 'timer.cancel') this.feedback('info', 'Timer cancelled')
        return
      }
      case 'memory.add':
        return this.remember(a.text)
      case 'memory.update':
        await this.commit((s) => ({ ...s, memory: updateMemory(s.memory, a.id, a.text, Date.now()) }))
        return
      case 'memory.forget':
        if (!this.state.memory.some((m) => m.id === a.id)) throw new ActionError('That memory no longer exists.')
        await this.commit((s) => ({ ...s, memory: s.memory.filter((m) => m.id !== a.id) }))
        this.feedback('info', 'Forgotten')
        return
      case 'chat.send':
        await this.send(a.text, a.via ?? 'typed', surface)
        return
      case 'chat.cancel':
      case 'chat.retry':
        return
      case 'chat.clear':
        await this.commit((s) => ({ ...s, chat: { ...s.chat, messages: [] } }))
        return
      case 'chat.draft':
        if (this.state.chat.draft !== a.text) await this.commit((s) => ({ ...s, chat: { ...s.chat, draft: a.text } }))
        return
      case 'app.request':
      case 'app.confirm':
      case 'app.decline':
        this.runtime.pendingLaunch = null
        this.changed()
        return
      case 'rps.play':
        this.playRps(a.choice)
        return
      case 'rps.close':
        this.runtime.rps = { open: false, last: null }
        this.changed()
        return
      case 'feedback.dismiss':
        this.dismissFeedback(a.id)
        return
      case 'settings.update':
        await this.commit((s) => ({ ...s, settings: applySettingsPatch(s.settings, a.patch) }))
        return
      case 'settings.resetIsland':
        await this.commit((s) => ({ ...s, settings: { ...s.settings, island: structuredClone(DEFAULT_ISLAND) } }))
        return
      case 'notebook': {
        let created: string | undefined
        await this.commit((s) => {
          const r = applyNotebookAction(s.notebook, a.action, this.ctx())
          created = r.createdId
          return { ...s, notebook: r.state }
        })
        if (a.action.type === 'addNote' || a.action.type === 'setNextStep') this.onCue('nod')
        return created
      }
    }
  }

  // ---------------------------------------------------------------- timers

  private async startTimer(ms: number, label: string): Promise<void> {
    const replaced = this.state.timer && this.state.timer.state !== 'done'
    await this.commitTimer(() => startTimer(ms, label, this.ctx()))
    void this.offerNotifications()
    this.feedback('success', `${replaced ? 'Timer replaced' : 'Timer started'} · ${formatClock(ms)}${label ? ` · ${label}` : ''}`)
    this.onCue('nod')
  }

  /** Every timer change goes through here: saved, re-armed, and mirrored to the OS. */
  private async commitTimer(fn: (t: PersistedState['timer']) => PersistedState['timer']): Promise<void> {
    await this.commit((s) => ({ ...s, timer: fn(s.timer) }))
    this.armTimer()
    this.mirrorTimer()
  }

  /**
   * OS notifications only stand in for Panda while it's away: scheduled when the app goes to
   * the background (or the timer changes while it's there), cancelled when it comes back.
   * In the foreground the Island shows the countdown and the completion, so a timer is never
   * announced twice.
   */
  private mirrorTimer(): void {
    const job = this.active ? cancelTimerNotifications() : syncTimerNotifications(this.state.timer, (t) => `Ends at ${new Date(t.endsAt!).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`)
    void job.catch((e) => console.warn('[panda] notification sync failed', e))
  }

  /** The first timer is a deliberate action: a good moment to ask for notifications. */
  private async offerNotifications(): Promise<void> {
    if (this.askedNotify) return
    this.askedNotify = true
    if ((await notifyPermission()) === 'prompt') await askNotifyPermission()
  }

  /** One wake-up at the deadline. Timers count from their saved end time, so locking the phone,
   *  switching apps or relaunching never makes them drift. */
  private armTimer(): void {
    if (this.timerHandle) clearTimeout(this.timerHandle)
    this.timerHandle = null
    const t = this.state.timer
    if (!t || t.state !== 'running' || t.endsAt === null) return
    this.timerHandle = setTimeout(() => this.checkTimer(false), Math.min(Math.max(0, t.endsAt - Date.now()), 60_000) + 15)
  }

  /**
   * Settle a timer whose end has passed. Announced once (the `notified` flag is saved first).
   * If it ended while Panda was in the background or closed, the OS notification already told
   * you, so Panda only records it quietly in the chat instead of popping a second alert.
   */
  checkTimer(launching: boolean): void {
    const t = this.state.timer
    const settled = settleTimer(t, Date.now())
    if (settled !== t && settled && !settled.notified) {
      const whileAway = launching || !this.active || Date.now() - (settled.completedAt ?? Date.now()) > 5_000
      void this.commit((s) => ({ ...s, timer: { ...settled, notified: true } })).then(() => {
        const name = settled.label ? `${settled.label} timer` : 'Timer'
        if (!whileAway) {
          this.feedback('success', `${name} done`, { dwellMs: 8000 })
          this.pose('happy', 2400)
          this.onCue('happy')
        }
        void this.say(`${name} done${whileAway ? ' (while you were away).' : '.'}`)
      })
      return
    }
    this.armTimer()
  }

  // ---------------------------------------------------------------- memory, chat

  private async remember(text: string): Promise<string> {
    let id = ''
    await this.commit((s) => {
      const r = addMemory(s.memory, text, this.ctx())
      id = r.entry.id
      return { ...s, memory: r.list }
    })
    this.feedback('success', 'Saved to memory')
    this.onCue('nod')
    return id
  }

  private async say(text: string): Promise<void> {
    const msg: ChatMessage = { id: newId(), role: 'panda', text, at: Date.now(), status: 'done', by: 'local' }
    await this.commit((s) => ({ ...s, chat: { ...s.chat, messages: [...s.chat.messages, msg].slice(-LIMITS.chatHistory) } }))
  }

  async send(raw: string, via: 'typed' | 'voice' | 'island', surface: Surface | null): Promise<void> {
    const text = raw.trim()
    if (!text) throw new ActionError('Type or say something first.')
    if (text.length > LIMITS.chatChars) throw new ActionError('That’s a bit long for chat. Try a note instead.')
    this.clearErrors('chat')
    await this.commit((s) => ({
      ...s,
      chat: {
        draft: via === 'voice' ? s.chat.draft : '',
        messages: [...s.chat.messages, { id: newId(), role: 'user' as const, text, at: Date.now(), status: 'done' as const, via }].slice(-LIMITS.chatHistory)
      }
    }))
    await this.handleIntent(parseIntent(text))
    if (surface === 'island' && this.runtime.islandExpanded) this.scheduleAutoCollapse()
  }

  private async handleIntent(intent: Intent): Promise<void> {
    const reply = (t: string) => this.say(t)
    try {
      switch (intent.kind) {
        case 'timer.start':
          await this.startTimer(intent.ms, intent.label)
          return reply(`Timer set for ${formatDuration(intent.ms)}${intent.label ? ` (${intent.label})` : ''}.`)
        case 'timer.pause':
          await this.run({ type: 'timer.pause' }, null)
          return reply('Paused.')
        case 'timer.resume':
          await this.run({ type: 'timer.resume' }, null)
          return reply('Resumed.')
        case 'timer.cancel':
          await this.run({ type: 'timer.cancel' }, null)
          return reply('Timer’s off.')
        case 'timer.status': {
          const t = this.state.timer
          if (!t || t.state === 'done') return reply('No timer running.')
          return reply(`${formatClock(timerRemaining(t, Date.now()))} left${t.state === 'paused' ? ', paused' : ''}.`)
        }
        case 'memory.add':
          await this.remember(intent.text)
          return reply(`Noted. I’ll remember that ${intent.text.replace(/^I\b/, 'you').replace(/\bmy\b/gi, 'your')}.`)
        case 'memory.list': {
          const list = this.state.memory
          if (!list.length) return reply('Nothing yet. Say “remember that …” and I’ll keep it.')
          return reply(`I remember: ${list.slice(-5).map((m) => m.text).join('; ')}.`)
        }
        case 'memory.forget': {
          const m = findMemory(this.state.memory, intent.query)
          if (!m) return reply('I couldn’t find that in my memory. Settings lists everything.')
          await this.run({ type: 'memory.forget', id: m.id }, null)
          return reply(`Forgotten: “${m.text}”.`)
        }
        case 'note': {
          const project = selectedProject(this.state.notebook)!
          await this.run({ type: 'notebook', action: { type: 'addNote', projectId: project.id, text: intent.text } }, null)
          this.feedback('success', `Saved to Notebook · ${project.name}`)
          return reply(`In the notebook, under ${project.name}.`)
        }
        case 'app.open':
          return reply('Opening other apps is a desktop thing. On your phone I can do timers, notes, memory and games.')
        case 'rps':
          this.runtime.rps = { open: true, last: null }
          this.changed()
          return reply('Rock, paper or scissors. Pick one.')
        case 'smalltalk':
          return reply(localReply(intent.topic))
        case 'chat':
          return reply(MOBILE_FALLBACK)
      }
    } catch (err) {
      if (err instanceof ActionError || err instanceof DomainError) {
        await reply(err.message)
        this.feedback('error', err.message)
        return
      }
      throw err
    }
  }

  private playRps(you: Rps): void {
    const all: Rps[] = ['rock', 'paper', 'scissors']
    const panda = all[Math.floor(Math.random() * 3)]
    const beats: Record<Rps, Rps> = { rock: 'scissors', paper: 'rock', scissors: 'paper' }
    const result = you === panda ? 'draw' : beats[you] === panda ? 'win' : 'lose'
    this.runtime.rps = { open: true, last: { you, panda, result } }
    if (result === 'lose') this.pose('happy', 1600)
    this.changed()
  }

  // ---------------------------------------------------------------- voice

  /** Push-to-talk: always from a deliberate press in Panda, never in the background. */
  async voiceStart(surface: Surface, mode: 'hold' | 'toggle'): Promise<void> {
    const v = this.runtime.voice
    if (v.phase === 'listening' || v.phase === 'starting') {
      if (v.mode === 'toggle') await this.voiceStop()
      return
    }
    if (!this.active) return
    const avail = await voiceAvailability()
    if (avail === 'unavailable') return this.voiceFail('Voice recognition isn’t available on this device. Type your request instead.')
    if (avail === 'denied') return this.voiceFail('Speech recognition is turned off for Panda. Allow it in the system settings, or type instead.')
    if (avail === 'needs-permission' && !(await askVoicePermission())) return this.voiceFail('Panda needs permission to listen. You can still type.')
    this.clearErrors('voice')
    this.runtime.voice = { ...v, phase: 'starting', surface, mode, error: null, lastTranscript: null }
    this.runtime.islandExpanded = true
    this.changed()
    try {
      await startListening((t) => {
        this.runtime.voice = { ...this.runtime.voice, lastTranscript: t }
        this.changed()
      })
      if (this.runtime.voice.phase === 'starting') {
        this.runtime.voice = { ...this.runtime.voice, phase: 'listening' }
        this.changed()
      }
    } catch {
      this.voiceFail('Couldn’t start listening. Check the microphone permission, or type instead.')
    }
  }

  private voiceFail(message: string): void {
    this.runtime.voice = { ...this.runtime.voice, phase: 'idle', surface: null, error: message }
    this.feedback('error', message, { retry: 'voice' })
  }

  async voiceStop(): Promise<void> {
    const v = this.runtime.voice
    if (v.phase !== 'listening' && v.phase !== 'starting') return
    this.runtime.voice = { ...v, phase: 'transcribing' }
    this.changed()
    const text = await stopListening()
    this.runtime.voice = { ...this.runtime.voice, phase: 'idle', surface: null, lastTranscript: text || null }
    this.changed()
    if (text) await this.act({ type: 'chat.send', text, via: 'voice' }, 'island')
    else this.feedback('info', 'Didn’t catch that. Try again, or type it.')
  }

  async voiceRelease(): Promise<void> {
    if (this.runtime.voice.mode === 'hold') await this.voiceStop()
  }

  async voiceCancel(): Promise<void> {
    if (this.runtime.voice.phase === 'idle') return
    await stopListening()
    this.runtime.voice = { ...this.runtime.voice, phase: 'idle', surface: null }
    this.changed()
  }
}
