// Speech-to-text on this computer: Whisper tiny.en (8-bit ONNX) through transformers.js
// on the WebAssembly runtime. The model and runtime ship with the app; remote model
// downloads are disabled, so audio never leaves the machine.

import { env, pipeline } from '@huggingface/transformers'

type Asr = (audio: Float32Array, opts?: Record<string, unknown>) => Promise<{ text: string } | { text: string }[]>

let asr: Promise<Asr> | null = null

self.onmessage = async (e: MessageEvent) => {
  const m = e.data as { type: string; base?: string; ort?: string; id?: number; audio?: Float32Array }
  if (m.type === 'load') {
    if (asr) return
    env.allowRemoteModels = false
    env.allowLocalModels = true
    env.localModelPath = m.base!
    env.useBrowserCache = false
    const wasm = env.backends.onnx.wasm!
    wasm.wasmPaths = m.ort!
    wasm.numThreads = 1
    asr = pipeline('automatic-speech-recognition', 'onnx-community/whisper-tiny.en', { dtype: 'q8', device: 'wasm' }) as unknown as Promise<Asr>
    try {
      await asr
      postMessage({ type: 'ready' })
    } catch (err) {
      asr = null
      postMessage({ type: 'load-error', message: err instanceof Error ? err.message : String(err) })
    }
    return
  }
  if (m.type === 'transcribe') {
    try {
      if (!asr) throw new Error('model not loaded')
      const run = await asr
      const out = await run(m.audio!, { chunk_length_s: 30 })
      const text = Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text
      postMessage({ type: 'result', id: m.id, text: cleanTranscript(text) })
    } catch (err) {
      postMessage({ type: 'error', id: m.id, message: err instanceof Error ? err.message : String(err) })
    }
  }
}

/** Whisper marks silence and noise with bracketed tags; those aren't words. */
function cleanTranscript(t: string): string {
  return t
    .replace(/\[(?:BLANK_AUDIO|MUSIC|NOISE|SILENCE|INAUDIBLE)\]|\((?:music|noise|silence|inaudible)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}
