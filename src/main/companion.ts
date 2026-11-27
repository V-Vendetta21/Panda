// Every user-facing action, from typing, voice, island tiles, the bubble or Settings,
// runs through `act`. Chat turns are parsed into the same actions, so a spoken
// "20 minute timer" and the 20:00 tile take one path.

import { app, Notification, powerMonitor, shell } from 'electron'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { localReply, OFFLINE_FALLBACK, parseIntent, type Intent } from '../shared/intents.ts'
import { applyNotebookAction, DomainError, selectedProject } from '../shared/notebook.ts'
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
} from '../shared/state.ts'
import { LIMITS, type Action, type ChatProvider, type ActionResult, type ChatMessage, type PersistedState, type Rps, type Surface } from '../shared/types.ts'
import type { Panda } from './app.ts'
import type { IslandController } from './island.ts'
import { describeError, streamReply } from './llm.ts'
import type { VoiceController } from './voice.ts'

export class Companion {
  private timerHandle: NodeJS.Timeout | null = null
  private request: { id: string; abort: AbortController; replyId: string; surface: Surface | null; fromVoice: boolean } | null = null
  onSettingsChanged: (prev: PersistedState['settings']) => void = () => {}

  private p: Panda
  private island: IslandController
  private voice: VoiceController

  constructor(p: Panda, island: IslandController, voice: VoiceController) {
    this.p = p
    this.island = island
    this.voice = voice
  }

  start(): void {
    // Settle a timer that ended while Panda was closed, then keep a precise wake-up.
    this.checkTimer()
    powerMonitor.on('resume', () => this.checkTimer())
    powerMonitor.on('unlock-screen', () => this.checkTimer())
  }

  // ---------------------------------------------------------------- dispatcher

  async act(action: Action, surface: Surface | null = null): Promise<ActionResult> {
    try {
      const createdId = await this.run(action, surface)
      return { ok: true, snapshot: this.p.snapshot(), createdId }
    } catch (err) {
      if (err instanceof ActionError || err instanceof DomainError) return { ok: false, error: err.message }
      console.error('[panda] action failed', action.type, err)
      return { ok: false, error: 'Panda couldn’t save that to disk. Nothing changed; try again.' }
    }
  }

  private async run(a: Action, surface: Surface | null): Promise<string | undefined> {
    switch (a.type) {
      case 'timer.start':
        await this.startTimer(a.durationMs, a.label ?? '')
        return
      case 'timer.pause':
        await this.commitTimer((t) => pauseTimer(t, Date.now()))
        this.p.feedback('info', 'Timer paused')
        return
      case 'timer.resume':
        await this.commitTimer((t) => resumeTimer(t, Date.now()))
        this.p.feedback('success', 'Timer resumed')
        return
      case 'timer.cancel':
      case 'timer.dismiss': {
        const had = this.p.state.timer
        if (!had && a.type === 'timer.cancel') throw new ActionError('There’s no timer running.')
        await this.p.commit((s) => ({ ...s, timer: null }))
        this.armTimer()
        if (a.type === 'timer.cancel') this.p.feedback('info', 'Timer cancelled')
        return
      }
      case 'memory.add': {
        const entry = await this.remember(a.text)
        return entry
      }
      case 'memory.update':
        await this.p.commit((s) => ({ ...s, memory: updateMemory(s.memory, a.id, a.text, Date.now()) }))
        return
      case 'memory.forget': {
        if (!this.p.state.memory.some((m) => m.id === a.id)) throw new ActionError('That memory no longer exists.')
        await this.p.commit((s) => ({ ...s, memory: s.memory.filter((m) => m.id !== a.id) }))
        this.p.feedback('info', 'Forgotten')
        return
      }
      case 'chat.send':
        await this.send(a.text, a.via ?? 'typed', surface)
        return
      case 'chat.cancel':
        this.cancelRequest('cancelled')
        return
      case 'chat.retry':
        await this.retry(surface)
        return
      case 'chat.clear':
        this.cancelRequest('cancelled')
        await this.p.commit((s) => ({ ...s, chat: { ...s.chat, messages: [] } }))
        return
      case 'chat.draft':
        // Drafts are shared by the bubble and the island; only the active composer writes.
        if (this.p.state.chat.draft !== a.text) await this.p.commit((s) => ({ ...s, chat: { ...s.chat, draft: a.text } }))
        return
      case 'app.request':
        this.requestLaunch(a.appId)
        return
      case 'app.confirm':
        await this.confirmLaunch()
        return
      case 'app.decline':
        this.p.runtime.pendingLaunch = null
        this.p.changed()
        return
      case 'rps.play':
        this.playRps(a.choice)
        return
      case 'rps.close':
        this.p.runtime.rps = { open: false, last: null }
        this.p.changed()
        return
      case 'feedback.dismiss':
        this.p.dismissFeedback(a.id)
        return
      case 'settings.update': {
        const prev = this.p.state.settings
        await this.p.commit((s) => ({ ...s, settings: applySettingsPatch(s.settings, a.patch) }))
        this.onSettingsChanged(prev)
        return
      }
      case 'settings.resetIsland': {
        const prev = this.p.state.settings
        await this.p.commit((s) => ({ ...s, settings: { ...s.settings, island: structuredClone(DEFAULT_ISLAND) } }))
        this.onSettingsChanged(prev)
        this.p.feedback('success', 'Island reset to defaults')
        return
      }
      case 'notebook': {
        let created: string | undefined
        await this.p.commit((s) => {
          const r = applyNotebookAction(s.notebook, a.action, this.p.ctx())
          created = r.createdId
          return { ...s, notebook: r.state }
        })
        if (a.action.type === 'addNote' || a.action.type === 'setNextStep') this.nod()
        return created
      }
    }
  }

  private nod(): void {
    this.p.send('buddy', 'buddy:cue', 'nod')
  }

  // ---------------------------------------------------------------- timers

  private async startTimer(ms: number, label: string): Promise<void> {
    const replaced = this.p.state.timer && this.p.state.timer.state !== 'done'
    const t = startTimer(ms, label, this.p.ctx())
    await this.p.commit((s) => ({ ...s, timer: t }))
    this.armTimer()
    this.p.feedback('success', `${replaced ? 'Timer replaced' : 'Timer started'} · ${formatClock(ms)}${label ? ` · ${label}` : ''}`)
    this.nod()
  }

  private async commitTimer(fn: (t: PersistedState['timer']) => PersistedState['timer']): Promise<void> {
    await this.p.commit((s) => ({ ...s, timer: fn(s.timer) }))
    this.armTimer()
  }

  /** One precise wake-up at the end time; re-armed on start, resume, wake from sleep. */
  private armTimer(): void {
    if (this.timerHandle) clearTimeout(this.timerHandle)
    this.timerHandle = null
    const t = this.p.state.timer
    if (!t || t.state !== 'running' || t.endsAt === null) return
    // setTimeout drifts across sleep; the end time doesn't. Cap the wait and re-check.
    const wait = Math.min(Math.max(0, t.endsAt - Date.now()), 60_000)
    this.timerHandle = setTimeout(() => this.checkTimer(), wait + 15)
  }

  private checkTimer(): void {
    const t = this.p.state.timer
    const settled = settleTimer(t, Date.now())
    if (settled !== t && settled && !settled.notified) {
      void this.p
        .commit((s) => ({ ...s, timer: { ...settled, notified: true } }))
        .then(() => this.timerDone(settled.label, Date.now() - (settled.completedAt ?? Date.now()) > 60_000))
        .catch((err) => console.error('[panda] timer save failed', err))
      return
    }
    this.armTimer()
  }

  /** Announced exactly once, even across restarts (the `notified` flag is saved first). */
  private timerDone(label: string, whileAway: boolean): void {
    const text = `${label ? `${label} timer` : 'Timer'} done${whileAway ? ' (it finished while Panda was away)' : ''}`
    this.p.feedback('success', text, { dwellMs: 8000 })
    this.p.pose('happy', 2400)
    if (!this.p.state.settings.quiet) this.p.send('voice', 'voice:command', { type: 'chime', quiet: false })
    if (!this.p.state.settings.quiet && Notification.isSupported()) new Notification({ title: 'Panda', body: text, silent: true }).show()
    this.say(text.replace(' (it finished while Panda was away)', '.'), null)
  }

  // ---------------------------------------------------------------- memory

  private async remember(text: string): Promise<string> {
    let id = ''
    await this.p.commit((s) => {
      const r = addMemory(s.memory, text, this.p.ctx())
      id = r.entry.id
      return { ...s, memory: r.list }
    })
    this.p.feedback('success', 'Saved to memory')
    this.nod()
    return id
  }

  // ---------------------------------------------------------------- chat

  private async append(msg: ChatMessage): Promise<void> {
    await this.p.commit((s) => ({ ...s, chat: { ...s.chat, messages: [...s.chat.messages, msg].slice(-LIMITS.chatHistory) } }))
  }

  private async patchMessage(id: string, patch: Partial<ChatMessage>): Promise<void> {
    await this.p.commit((s) => ({
      ...s,
      chat: { ...s.chat, messages: s.chat.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) }
    }))
  }

  /** Panda says something (and speaks it, if spoken replies are on). */
  private async say(text: string, surface: Surface | null, by: ChatProvider = 'local'): Promise<void> {
    await this.append({ id: randomUUID(), role: 'panda', text, at: Date.now(), status: 'done', by })
    if (surface || this.p.runtime.voice.surface) this.voice.speak(text)
  }

  /** A new message interrupts anything in flight; its stale result is then ignored. */
  async send(raw: string, via: 'typed' | 'voice' | 'island', surface: Surface | null): Promise<void> {
    const text = raw.trim()
    if (!text) throw new ActionError('Type or say something first.')
    if (text.length > LIMITS.chatChars) throw new ActionError('That’s a bit long for chat. Try a note instead.')
    this.cancelRequest('cancelled')
    this.p.clearErrors('chat')
    this.p.touch()
    await this.p.commit((s) => ({
      ...s,
      chat: {
        draft: via === 'voice' ? s.chat.draft : '',
        messages: [...s.chat.messages, { id: randomUUID(), role: 'user' as const, text, at: Date.now(), status: 'done' as const, via }].slice(-LIMITS.chatHistory)
      }
    }))
    const fromVoice = via === 'voice'
    const intent = parseIntent(text)
    if (intent.kind === 'chat') {
      // Return as soon as the request is under way; the reply streams into the chat,
      // and Stop / a new message can interrupt it meanwhile.
      void this.askClaude(text, surface, fromVoice).catch((err) => console.error('[panda] chat failed', err))
      return
    }
    await this.handleIntent(intent, surface)
    if (fromVoice || via === 'island') this.afterAction(surface)
  }

  /** Fold the island away after an action you started from it, if you aren't busy there. */
  private afterAction(surface: Surface | null): void {
    if (surface === 'island' && this.p.runtime.islandExpanded) this.island.scheduleAutoCollapse()
  }

  private async handleIntent(intent: Intent, surface: Surface | null): Promise<void> {
    const reply = (t: string) => this.say(t, surface)
    try {
      switch (intent.kind) {
        case 'timer.start':
          await this.startTimer(intent.ms, intent.label)
          return reply(`Timer set for ${formatDuration(intent.ms)}${intent.label ? ` (${intent.label})` : ''}.`)
        case 'timer.pause':
          await this.run({ type: 'timer.pause' }, surface)
          return reply('Paused.')
        case 'timer.resume':
          await this.run({ type: 'timer.resume' }, surface)
          return reply('Resumed.')
        case 'timer.cancel':
          await this.run({ type: 'timer.cancel' }, surface)
          return reply('Timer’s off.')
        case 'timer.status': {
          const t = this.p.state.timer
          if (!t || t.state === 'done') return reply('No timer running.')
          return reply(`${formatClock(timerRemaining(t, Date.now()))} left${t.state === 'paused' ? ', paused' : ''}.`)
        }
        case 'memory.add':
          await this.remember(intent.text)
          return reply(`Noted. I’ll remember that ${intent.text.replace(/^I\b/, 'you').replace(/\bmy\b/gi, 'your')}.`)
        case 'memory.list': {
          const list = this.p.state.memory
          if (!list.length) return reply('Nothing yet. Say “remember that …” and I’ll keep it.')
          return reply(`I remember: ${list.slice(-5).map((m) => m.text).join('; ')}.${list.length > 5 ? ' (More in Settings, under Memory.)' : ''}`)
        }
        case 'memory.forget': {
          const m = findMemory(this.p.state.memory, intent.query)
          if (!m) return reply('I couldn’t find that in my memory. Settings lists everything, under Memory.')
          await this.run({ type: 'memory.forget', id: m.id }, surface)
          return reply(`Forgotten: “${m.text}”.`)
        }
        case 'note': {
          const nb = this.p.state.notebook
          const project = selectedProject(nb)!
          await this.run({ type: 'notebook', action: { type: 'addNote', projectId: project.id, text: intent.text } }, surface)
          this.p.feedback('success', `Saved to Notebook · ${project.name}`)
          return reply(`In the notebook, under ${project.name}.`)
        }
        case 'app.open': {
          const q = intent.name.toLowerCase()
          const appEntry = this.p.state.settings.apps.find((x) => x.name.toLowerCase() === q) ?? this.p.state.settings.apps.find((x) => x.name.toLowerCase().includes(q) || q.includes(x.name.toLowerCase()))
          if (!appEntry) return reply(`“${intent.name}” isn’t in my app list. Add it in Settings, under Quick actions.`)
          this.requestLaunch(appEntry.id)
          return reply(`Open ${appEntry.name}? Confirm to launch it.`)
        }
        case 'rps':
          this.p.runtime.rps = { open: true, last: null }
          this.p.changed()
          return reply('Rock, paper or scissors. Pick one.')
        case 'smalltalk':
          return reply(localReply(intent.topic))
        case 'chat':
          return
      }
    } catch (err) {
      if (err instanceof ActionError || err instanceof DomainError) {
        await reply(err.message)
        this.p.feedback('error', err.message)
        return
      }
      throw err
    }
  }

  private async askClaude(_question: string, surface: Surface | null, fromVoice: boolean): Promise<void> {
    const settings = this.p.state.settings
    const provider = settings.chat.provider
    if (provider === 'local' || !this.p.runtime.keys[provider]) {
      await this.say(OFFLINE_FALLBACK, surface)
      if (fromVoice) this.afterAction(surface)
      return
    }
    const id = randomUUID()
    const replyId = randomUUID()
    const abort = new AbortController()
    this.request = { id, abort, replyId, surface, fromVoice }
    this.p.runtime.requestId = id
    if (fromVoice) this.voice.thinking(true)
    this.p.changed()
    await this.append({ id: replyId, role: 'panda', text: '', at: Date.now(), status: 'streaming', by: provider })
    if (this.request?.id !== id) return // cancelled before it even started
    const history = this.p.state.chat.messages.filter((m) => m.id !== replyId).slice(-12)
    let last = 0
    try {
      const cfg = { provider, model: settings.chat.models[provider], customBaseUrl: settings.chat.customBaseUrl }
      const result = await streamReply(cfg, history, settings.chat.includeMemory ? this.p.state.memory : null, {
        signal: abort.signal,
        onText: (t) => {
          // Ignore anything from a request that was cancelled or replaced.
          if (this.request?.id !== id) return
          const now = Date.now()
          if (now - last > 80) {
            last = now
            void this.patchMessage(replyId, { text: t })
          }
        }
      })
      if (this.request?.id !== id) return
      const final = result.refused ? 'I can’t help with that one.' : result.text.trim() || '…'
      await this.patchMessage(replyId, { text: final, status: 'done' })
      this.finishRequest(id, fromVoice)
      this.voice.speak(final)
      if (fromVoice) this.afterAction(surface)
    } catch (err) {
      if (this.request?.id !== id) return // cancelled or superseded: stale
      const message = describeError(err, provider)
      await this.patchMessage(replyId, { status: 'error', error: message })
      this.finishRequest(id, fromVoice)
      this.p.feedback('error', message, { retry: 'chat' })
    }
  }

  private finishRequest(id: string, fromVoice: boolean): void {
    if (this.request?.id !== id) return
    this.request = null
    this.p.runtime.requestId = null
    if (fromVoice) this.voice.thinking(false)
    this.p.changed()
  }

  /** Stop whatever is in flight (Stop button, a new message, or Esc). */
  cancelRequest(status: 'cancelled'): void {
    const r = this.request
    if (!r) return
    this.request = null
    r.abort.abort()
    this.p.runtime.requestId = null
    if (r.fromVoice) this.voice.thinking(false)
    const msg = this.p.state.chat.messages.find((m) => m.id === r.replyId)
    void this.patchMessage(r.replyId, { status, text: msg?.text || '' }).catch(() => {})
    this.p.changed()
  }

  /** Retry the last failed reply, without adding the question again. */
  private async retry(surface: Surface | null): Promise<void> {
    const msgs = this.p.state.chat.messages
    const failedIdx = msgs.map((m) => m.role === 'panda' && (m.status === 'error' || m.status === 'cancelled')).lastIndexOf(true)
    if (failedIdx < 0) throw new ActionError('Nothing to retry.')
    const question = [...msgs.slice(0, failedIdx)].reverse().find((m) => m.role === 'user')
    if (!question) throw new ActionError('Nothing to retry.')
    this.p.clearErrors('chat')
    await this.p.commit((s) => ({ ...s, chat: { ...s.chat, messages: s.chat.messages.filter((_, i) => i !== failedIdx) } }))
    void this.askClaude(question.text, surface, false).catch((err) => console.error('[panda] retry failed', err))
  }

  // ---------------------------------------------------------------- apps

  private requestLaunch(appId: string): void {
    const entry = this.p.state.settings.apps.find((x) => x.id === appId)
    if (!entry) throw new ActionError('That app shortcut no longer exists.')
    this.p.runtime.pendingLaunch = { appId: entry.id, name: entry.name, path: entry.path }
    this.p.changed()
  }

  private async confirmLaunch(): Promise<void> {
    const pending = this.p.runtime.pendingLaunch
    if (!pending) throw new ActionError('Nothing is waiting to launch.')
    this.p.runtime.pendingLaunch = null
    this.p.changed()
    // Only paths you added in Settings, and only after you confirmed.
    if (!existsSync(pending.path)) {
      this.p.feedback('error', `Couldn’t find ${pending.name} at ${pending.path}.`)
      return
    }
    const err = await shell.openPath(pending.path)
    if (err) this.p.feedback('error', `Couldn’t open ${pending.name}: ${err}`)
    else this.p.feedback('success', `Opening ${pending.name}`)
  }

  // ---------------------------------------------------------------- the game

  private playRps(you: Rps): void {
    const all: Rps[] = ['rock', 'paper', 'scissors']
    const panda = all[Math.floor(Math.random() * 3)]
    const beats: Record<Rps, Rps> = { rock: 'scissors', paper: 'rock', scissors: 'paper' }
    const result = you === panda ? 'draw' : beats[you] === panda ? 'win' : 'lose'
    this.p.runtime.rps = { open: true, last: { you, panda, result } }
    if (result === 'lose') this.p.pose('happy', 1600)
    else if (result === 'win') this.p.pose('curious', 1200)
    this.p.changed()
  }

  dispose(): void {
    if (this.timerHandle) clearTimeout(this.timerHandle)
    this.cancelRequest('cancelled')
    void app
  }
}
