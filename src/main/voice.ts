// Voice sessions. The hidden voice window owns the microphone, on-device Whisper and
// speech output; this controller owns the session state every surface shows.
//
// A session starts only from an explicit press (Hold to talk, or the talk shortcut).
// "listening" is shown only after the voice window reports audio actually flowing.

import { systemPreferences, type BrowserWindow } from 'electron'
import type { Surface, VoiceEvent } from '../shared/types.ts'
import type { Panda } from './app.ts'
import { createVoiceWindow } from './windows.ts'

const TAP_MS = 350 // released faster than this: treat the press as a tap (toggle mode)
const MAX_MS = 60_000

export class VoiceController {
  win!: BrowserWindow
  private startedAt = 0
  private startTimeout: NodeJS.Timeout | null = null
  private maxTimer: NodeJS.Timeout | null = null
  private speaking = false
  onTranscript: (text: string, surface: Surface) => void = () => {}
  /** Is there a visible surface that can show the recording indicator? */
  canShow: (surface: Surface) => boolean = () => true

  private p: Panda

  constructor(p: Panda) {
    this.p = p
  }

  create(): void {
    this.win = createVoiceWindow()
    this.p.windows.voice = this.win
    this.win.webContents.once('did-finish-load', () => this.command({ type: 'warm' }))
  }

  private command(cmd: unknown): void {
    if (!this.win.isDestroyed()) this.win.webContents.send('voice:command', cmd)
  }

  get active(): boolean {
    const ph = this.p.runtime.voice.phase
    return ph === 'starting' || ph === 'listening' || ph === 'transcribing'
  }

  start(surface: Surface, mode: 'hold' | 'toggle'): void {
    const v = this.p.runtime.voice
    if (v.phase === 'listening' || v.phase === 'starting') {
      // A second press ends a tap-started recording.
      if (v.mode === 'toggle') this.stop()
      return
    }
    if (v.phase === 'transcribing') return
    if (!this.canShow(surface)) {
      this.p.feedback('error', 'Open the island or the bubble to talk.', { retry: 'voice' })
      return
    }
    // macOS asks for microphone access once, from the app itself (not the hidden window).
    if (process.platform === 'darwin') {
      const status = systemPreferences.getMediaAccessStatus('microphone')
      if (status === 'not-determined') {
        void systemPreferences.askForMediaAccess('microphone').then((ok) => {
          if (ok) this.p.feedback('info', 'Microphone allowed. Press the talk shortcut again.')
          else this.p.feedback('error', 'Microphone access was declined. Allow Panda in System Settings, Privacy & Security, Microphone.', { retry: 'voice' })
        })
        return
      }
      if (status !== 'granted') {
        this.p.feedback('error', 'Panda can’t use the microphone. Allow it in System Settings, Privacy & Security, Microphone.', { retry: 'voice' })
        return
      }
    }
    this.stopSpeaking()
    this.p.clearErrors('voice')
    this.p.runtime.voice = { ...v, phase: 'starting', surface, mode, error: null }
    this.startedAt = Date.now()
    this.command({ type: 'start' })
    this.startTimeout = setTimeout(() => this.fail('Microphone didn’t start.'), 6000)
    this.maxTimer = setTimeout(() => this.stop(), MAX_MS)
    this.p.touch()
    this.p.changed()
  }

  /** The talk key or Hold-to-talk button was released. */
  release(): void {
    const v = this.p.runtime.voice
    if (v.phase !== 'starting' && v.phase !== 'listening') return
    if (v.mode !== 'hold') return
    if (Date.now() - this.startedAt < TAP_MS) {
      // Too quick to be a hold: keep listening until the next press or Stop.
      this.p.runtime.voice = { ...v, mode: 'toggle' }
      this.p.changed()
      return
    }
    this.stop()
  }

  stop(): void {
    const v = this.p.runtime.voice
    if (v.phase !== 'starting' && v.phase !== 'listening') return
    this.clearTimers()
    if (v.phase === 'starting') {
      // Never actually captured: nothing to transcribe.
      this.command({ type: 'cancel' })
      this.idle()
      return
    }
    this.p.runtime.voice = { ...v, phase: 'transcribing' }
    this.command({ type: 'stop' })
    this.p.changed()
  }

  cancel(): void {
    const v = this.p.runtime.voice
    if (v.phase === 'idle') return
    this.clearTimers()
    if (v.phase === 'starting' || v.phase === 'listening' || v.phase === 'transcribing') this.command({ type: 'cancel' })
    if (v.phase === 'speaking') this.stopSpeaking()
    this.idle()
  }

  /** The chat pipeline is working on what was said. */
  thinking(on: boolean): void {
    const v = this.p.runtime.voice
    if (on && v.phase === 'idle' && v.surface) this.p.runtime.voice = { ...v, phase: 'thinking' }
    else if (!on && v.phase === 'thinking') this.p.runtime.voice = { ...v, phase: 'idle', surface: this.speaking ? v.surface : null }
    this.p.changed()
  }

  speak(text: string): void {
    const s = this.p.state.settings
    if (!s.voice.speakReplies || s.quiet || !text.trim()) return
    this.command({ type: 'speak', text: text.slice(0, 600) })
  }

  stopSpeaking(): void {
    this.command({ type: 'stopSpeaking' })
    if (this.p.runtime.voice.phase === 'speaking') this.idle()
  }

  handle(e: VoiceEvent): void {
    const v = this.p.runtime.voice
    switch (e.type) {
      case 'engine':
        this.p.runtime.voice = { ...v, engineReady: e.ready, engine: e.name, error: e.error ?? null }
        this.p.changed()
        return
      case 'capturing':
        if (this.startTimeout) clearTimeout(this.startTimeout)
        this.startTimeout = null
        if (v.phase === 'starting') {
          this.p.runtime.voice = { ...v, phase: 'listening' }
          this.p.changed()
        }
        return
      case 'transcribing':
        return
      case 'transcript': {
        const surface = v.surface ?? 'island'
        const text = e.text.trim()
        this.p.runtime.voice = { ...v, phase: 'idle', lastTranscript: text || null, surface: text ? surface : null }
        this.p.changed()
        if (!text) {
          this.p.feedback('info', 'Didn’t catch that. Try again?')
          this.idle()
          return
        }
        this.onTranscript(text, surface)
        return
      }
      case 'error':
        this.fail(e.message)
        return
      case 'speaking':
        this.speaking = e.on
        if (e.on) this.p.runtime.voice = { ...v, phase: 'speaking', surface: v.surface ?? 'island' }
        else if (v.phase === 'speaking') this.p.runtime.voice = { ...v, phase: 'idle', surface: null }
        this.p.changed()
        return
    }
  }

  private fail(message: string): void {
    this.clearTimers()
    this.command({ type: 'cancel' })
    this.idle()
    this.p.feedback('error', message, { retry: 'voice' })
  }

  private idle(): void {
    this.p.runtime.voice = { ...this.p.runtime.voice, phase: 'idle', surface: null, mode: 'hold' }
    this.p.changed()
  }

  private clearTimers(): void {
    if (this.startTimeout) clearTimeout(this.startTimeout)
    if (this.maxTimer) clearTimeout(this.maxTimer)
    this.startTimeout = this.maxTimer = null
  }

  /** Levels from the microphone go straight to the surfaces showing them (not through state). */
  relayLevels(levels: number[]): void {
    const v = this.p.runtime.voice
    if (v.phase !== 'listening') return
    for (const target of ['island', 'bubble'] as const) {
      const w = this.p.windows[target]
      if (w && !w.isDestroyed() && w.isVisible()) w.webContents.send('voice:levels', levels)
    }
  }
}
