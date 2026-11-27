// The hidden voice window: microphone capture, live levels, on-device Whisper
// transcription (in a worker), spoken replies and the timer chime. It has no UI.

import type { VoiceCommand, VoiceWorkerApi } from '../../../shared/types.ts'

declare global {
  interface Window {
    pandaVoice: VoiceWorkerApi
  }
}

const bridge = window.pandaVoice
const BANDS = 16
const MIN_SECONDS = 0.35

let worker: Worker | null = null
let ready = false
let stream: MediaStream | null = null
let ctx: AudioContext | null = null
let processor: ScriptProcessorNode | null = null
let analyser: AnalyserNode | null = null
let levelsTimer: number | null = null
let chunks: Float32Array[] = []
let capturing = false
let announced = false
let jobId = 0
let wanted = 0 // the job whose result we still want (cancel bumps it)

function ensureWorker(): void {
  if (worker) return
  worker = new Worker(new URL('./stt.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data as { type: string; id?: number; text?: string; message?: string }
    if (m.type === 'ready') {
      ready = true
      bridge.report({ type: 'engine', ready: true, name: 'Whisper tiny.en (on this computer)' })
    } else if (m.type === 'load-error') {
      bridge.report({ type: 'engine', ready: false, name: 'Whisper tiny.en (on this computer)', error: `Speech model unavailable: ${m.message}` })
    } else if (m.type === 'result' && m.id === wanted) {
      bridge.report({ type: 'transcript', text: (m.text ?? '').trim() })
    } else if (m.type === 'error' && m.id === wanted) {
      bridge.report({ type: 'error', message: 'Couldn’t transcribe that. Try again, or type it.' })
    }
  }
  worker.postMessage({ type: 'load', base: bridge.modelBase(), ort: 'panda-asset://ort/' })
}

async function start(): Promise<void> {
  ensureWorker()
  chunks = []
  announced = false
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    })
  } catch (err) {
    const name = (err as DOMException).name
    bridge.report({
      type: 'error',
      message: name === 'NotAllowedError' ? 'Microphone access is blocked. Check Windows privacy settings.' : 'Microphone unavailable.'
    })
    return
  }
  ctx = new AudioContext({ sampleRate: 16000 })
  const source = ctx.createMediaStreamSource(stream)
  analyser = ctx.createAnalyser()
  analyser.fftSize = 512
  analyser.smoothingTimeConstant = 0.55
  processor = ctx.createScriptProcessor(2048, 1, 1)
  processor.onaudioprocess = (e) => {
    if (!capturing) return
    chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)))
    // Only now is audio really flowing: that's when "Listening" may appear.
    if (!announced) {
      announced = true
      bridge.report({ type: 'capturing' })
    }
  }
  source.connect(analyser)
  source.connect(processor)
  processor.connect(ctx.destination)
  capturing = true
  const bins = new Uint8Array(analyser.frequencyBinCount)
  levelsTimer = window.setInterval(() => {
    if (!analyser || !announced) return
    analyser.getByteFrequencyData(bins)
    // Speech lives below ~4 kHz: bins 2..128 at 16 kHz / 512-point FFT.
    const per = Math.floor(126 / BANDS)
    const levels: number[] = []
    for (let b = 0; b < BANDS; b++) {
      let sum = 0
      for (let i = 0; i < per; i++) sum += bins[2 + b * per + i]
      levels.push(Math.min(1, Math.pow(sum / per / 255, 0.8) * 1.4))
    }
    bridge.levels(levels)
  }, 50)
}

function teardown(): void {
  capturing = false
  if (levelsTimer !== null) clearInterval(levelsTimer)
  levelsTimer = null
  processor?.disconnect()
  stream?.getTracks().forEach((t) => t.stop())
  void ctx?.close()
  processor = null
  analyser = null
  stream = null
  ctx = null
}

function stop(): void {
  const recorded = chunks
  teardown()
  chunks = []
  const length = recorded.reduce((n, c) => n + c.length, 0)
  if (length < MIN_SECONDS * 16000) {
    bridge.report({ type: 'transcript', text: '' })
    return
  }
  const audio = new Float32Array(length)
  let o = 0
  for (const c of recorded) {
    audio.set(c, o)
    o += c.length
  }
  bridge.report({ type: 'transcribing' })
  const id = ++jobId
  wanted = id
  if (!ready) {
    // The model is still loading; the worker queues the job.
    ensureWorker()
  }
  worker!.postMessage({ type: 'transcribe', id, audio }, [audio.buffer])
}

function cancel(): void {
  teardown()
  chunks = []
  wanted = -1 // ignore any result still on its way
}

function speak(text: string): void {
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.rate = 1.03
  u.onstart = () => bridge.report({ type: 'speaking', on: true })
  u.onend = u.onerror = () => bridge.report({ type: 'speaking', on: false })
  speechSynthesis.speak(u)
}

function chime(): void {
  const a = new AudioContext()
  const tone = (freq: number, at: number) => {
    const o = a.createOscillator()
    const g = a.createGain()
    o.frequency.value = freq
    g.gain.setValueAtTime(0.0001, a.currentTime + at)
    g.gain.exponentialRampToValueAtTime(0.18, a.currentTime + at + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + at + 0.35)
    o.connect(g).connect(a.destination)
    o.start(a.currentTime + at)
    o.stop(a.currentTime + at + 0.4)
  }
  tone(784, 0)
  tone(1047, 0.18)
  setTimeout(() => void a.close(), 1000)
}

bridge.onCommand((cmd: VoiceCommand) => {
  switch (cmd.type) {
    case 'warm':
      ensureWorker()
      return
    case 'start':
      void start()
      return
    case 'stop':
      stop()
      return
    case 'cancel':
      cancel()
      return
    case 'speak':
      speak(cmd.text)
      return
    case 'stopSpeaking':
      speechSynthesis.cancel()
      bridge.report({ type: 'speaking', on: false })
      return
    case 'chime':
      if (!cmd.quiet) chime()
      return
  }
})
