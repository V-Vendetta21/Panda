// Optional open-ended chat through Claude. Off by default; Panda's own rules handle
// timers, memory, notes and apps without it. The API key is encrypted with the OS
// credential store (DPAPI on Windows) via Electron's safeStorage and never reaches a renderer.

import Anthropic from '@anthropic-ai/sdk'
import { app, safeStorage } from 'electron'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import type { ChatMessage, MemoryEntry } from '../shared/types.ts'

const keyFile = () => join(app.getPath('userData'), 'claude-key.bin')
const isE2E = process.env.PANDA_E2E === '1'

export function secureStorageAvailable(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false
  // On Linux without a keyring Electron falls back to a fixed key: not secure enough for an API key.
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text') return isE2E
  return true
}

export async function saveKey(key: string): Promise<{ ok: boolean; error?: string }> {
  const k = key.trim()
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(k) && !(isE2E && k.startsWith('test-'))) {
    return { ok: false, error: 'That doesn’t look like an Anthropic API key (it starts with sk-ant-).' }
  }
  if (!secureStorageAvailable()) {
    if (isE2E) {
      // Test runs without an OS keyring: hold the key in memory only, never on disk.
      cachedKey = k
      return { ok: true }
    }
    return { ok: false, error: 'This computer has no secure credential store available, so Panda won’t save the key.' }
  }
  await fsp.writeFile(keyFile(), safeStorage.encryptString(k))
  cachedKey = k
  return { ok: true }
}

export async function clearKey(): Promise<void> {
  cachedKey = null
  await fsp.rm(keyFile(), { force: true })
}

let cachedKey: string | null | undefined

export async function loadKey(): Promise<string | null> {
  if (cachedKey !== undefined) return cachedKey
  try {
    const buf = await fsp.readFile(keyFile())
    cachedKey = safeStorage.decryptString(buf)
  } catch {
    cachedKey = null
  }
  return cachedKey
}

function client(key: string): Anthropic {
  return new Anthropic({
    apiKey: key,
    // Tests point this at a local stand-in; normal use goes to api.anthropic.com.
    baseURL: process.env.PANDA_CLAUDE_BASE_URL || undefined,
    maxRetries: 1,
    timeout: 60_000
  })
}

export async function testConnection(model: string): Promise<{ ok: boolean; message: string }> {
  const key = await loadKey()
  if (!key) return { ok: false, message: 'Add an API key first.' }
  try {
    const m = await client(key).models.retrieve(model)
    return { ok: true, message: `Connected. ${m.display_name ?? model} is available.` }
  } catch (err) {
    return { ok: false, message: describeError(err) }
  }
}

export function describeError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return 'Claude rejected the API key.'
  if (err instanceof Anthropic.PermissionDeniedError) return 'This API key can’t use that model.'
  if (err instanceof Anthropic.NotFoundError) return 'That model isn’t available to this key.'
  if (err instanceof Anthropic.RateLimitError) return 'Claude is rate-limiting requests. Try again in a moment.'
  if (err instanceof Anthropic.APIConnectionError) return 'Couldn’t reach Claude. Check the connection.'
  if (err instanceof Anthropic.APIError) return `Claude returned an error (${err.status ?? 'unknown'}).`
  if (err instanceof Error && err.name === 'AbortError') return 'Cancelled.'
  return 'Something went wrong talking to Claude.'
}

const SYSTEM = [
  'You are Panda, a small desktop companion that sits on the user’s windows.',
  'Personality: dry, lightly deadpan, kind. Never gushing.',
  'Keep replies short: one to three sentences unless the user asks for detail. Plain text, no markdown headings.',
  'The app itself handles timers, memory, notes and launching apps when the user types those commands;',
  'if asked to do one of those, tell them the phrasing to use (e.g. “set a 20 minute timer”) instead of claiming you did it.'
].join(' ')

export interface StreamHandlers {
  onText: (text: string) => void
  signal: AbortSignal
}

/**
 * Stream a reply. Only the conversation (and memory, if the user included it) is sent.
 * Uses server-side fallbacks so a refused request is retried on a recommended model.
 */
export async function streamReply(
  model: string,
  history: ChatMessage[],
  memory: MemoryEntry[] | null,
  h: StreamHandlers
): Promise<{ text: string; refused: boolean }> {
  const key = await loadKey()
  if (!key) throw new Error('no-key')
  const messages: Anthropic.Beta.BetaMessageParam[] = []
  for (const m of history) {
    if (m.status !== 'done' || !m.text.trim()) continue
    const role = m.role === 'user' ? 'user' : 'assistant'
    if (messages.length === 0 && role === 'assistant') continue // must start with the user
    messages.push({ role, content: m.text })
  }
  const system = memory?.length
    ? `${SYSTEM}\n\nThings the user explicitly asked you to remember:\n${memory.map((m) => `- ${m.text}`).join('\n')}`
    : SYSTEM
  const stream = client(key).beta.messages.stream(
    {
      model,
      max_tokens: 16000,
      system,
      messages,
      // Chat is latency-sensitive and short; low effort keeps it snappy.
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default'
    },
    { signal: h.signal }
  )
  let text = ''
  for await (const event of stream) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      text += event.delta.text
      h.onText(text)
    }
  }
  const final = await stream.finalMessage()
  return { text, refused: final.stop_reason === 'refusal' }
}
