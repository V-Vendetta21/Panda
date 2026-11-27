// Optional open-ended chat through a provider you choose, with your own API key:
// Claude (Anthropic), OpenAI, Groq, or any OpenAI-compatible endpoint. Off by default;
// Panda's own rules handle timers, memory, notes and apps without any of them.
//
// Keys are encrypted with the OS credential store (DPAPI on Windows) via Electron's
// safeStorage, one file per provider, and never reach a renderer.

import Anthropic from '@anthropic-ai/sdk'
import { app, safeStorage } from 'electron'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import type { ChatMessage, MemoryEntry, RemoteProvider } from '../shared/types.ts'

const isE2E = process.env.PANDA_E2E === '1'
const keyFile = (p: RemoteProvider) => join(app.getPath('userData'), p === 'claude' ? 'claude-key.bin' : `key-${p}.bin`)

/** Where OpenAI-compatible providers live. Custom uses the URL from Settings. */
const BASE_URL: Record<Exclude<RemoteProvider, 'claude' | 'custom'>, string> = {
  openai: 'https://api.openai.com/v1',
  groq: 'https://api.groq.com/openai/v1'
}

export function secureStorageAvailable(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false
  // On Linux without a keyring Electron falls back to a fixed key: not secure enough for an API key.
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text') return isE2E
  return true
}

const KEY_SHAPE: Record<RemoteProvider, RegExp> = {
  claude: /^sk-ant-[A-Za-z0-9_-]{20,}$/,
  openai: /^sk-[A-Za-z0-9_-]{20,}$/,
  groq: /^gsk_[A-Za-z0-9]{20,}$/,
  custom: /^\S{8,}$/
}
const KEY_HINT: Record<RemoteProvider, string> = {
  claude: 'an Anthropic API key (it starts with sk-ant-)',
  openai: 'an OpenAI API key (it starts with sk-)',
  groq: 'a Groq API key (it starts with gsk_)',
  custom: 'an API key'
}

const cached: Partial<Record<RemoteProvider, string | null>> = {}

export async function saveKey(provider: RemoteProvider, key: string): Promise<{ ok: boolean; error?: string }> {
  const k = key.trim()
  if (!KEY_SHAPE[provider].test(k) && !(isE2E && k.startsWith('test-'))) {
    return { ok: false, error: `That doesn’t look like ${KEY_HINT[provider]}.` }
  }
  if (!secureStorageAvailable()) {
    if (isE2E) {
      // Test runs without an OS keyring: hold the key in memory only, never on disk.
      cached[provider] = k
      return { ok: true }
    }
    return { ok: false, error: 'This computer has no secure credential store available, so Panda won’t save the key.' }
  }
  await fsp.writeFile(keyFile(provider), safeStorage.encryptString(k))
  cached[provider] = k
  return { ok: true }
}

export async function clearKey(provider: RemoteProvider): Promise<void> {
  cached[provider] = null
  await fsp.rm(keyFile(provider), { force: true })
}

export async function loadKey(provider: RemoteProvider): Promise<string | null> {
  if (cached[provider] !== undefined) return cached[provider] ?? null
  try {
    cached[provider] = safeStorage.decryptString(await fsp.readFile(keyFile(provider)))
  } catch {
    cached[provider] = null
  }
  return cached[provider] ?? null
}

export async function keyStatus(): Promise<Record<RemoteProvider, boolean>> {
  return {
    claude: !!(await loadKey('claude')),
    openai: !!(await loadKey('openai')),
    groq: !!(await loadKey('groq')),
    custom: !!(await loadKey('custom'))
  }
}

export interface ProviderConfig {
  provider: RemoteProvider
  model: string
  customBaseUrl: string
}

function baseUrl(cfg: ProviderConfig): string {
  // Tests point every provider at a local stand-in.
  const override = process.env.PANDA_LLM_BASE_URL
  if (cfg.provider === 'custom') return cfg.customBaseUrl
  if (cfg.provider === 'claude') return process.env.PANDA_CLAUDE_BASE_URL || ''
  return override ? `${override}/v1` : BASE_URL[cfg.provider]
}

function anthropic(key: string): Anthropic {
  return new Anthropic({ apiKey: key, baseURL: process.env.PANDA_CLAUDE_BASE_URL || undefined, maxRetries: 1, timeout: 60_000 })
}

// ---------------------------------------------------------------- errors

export class ProviderError extends Error {
  status: number | null
  constructor(message: string, status: number | null = null) {
    super(message)
    this.status = status
  }
}

const NAMES: Record<RemoteProvider, string> = { claude: 'Claude', openai: 'OpenAI', groq: 'Groq', custom: 'The custom provider' }

export function describeError(err: unknown, provider: RemoteProvider = 'claude'): string {
  const who = NAMES[provider]
  const status =
    err instanceof Anthropic.APIError ? (err.status ?? null) : err instanceof ProviderError ? err.status : null
  if (err instanceof Anthropic.APIConnectionError || (err instanceof ProviderError && status === null && /reach/.test(err.message))) {
    return `Couldn’t reach ${who}. Check the connection.`
  }
  if (status === 401) return `${who} rejected the API key.`
  if (status === 403) return `This API key can’t use that model.`
  if (status === 404) return `That model isn’t available from ${who}.`
  if (status === 429) return `${who} is rate-limiting requests. Try again in a moment.`
  if (status !== null) return `${who} returned an error (${status}).`
  if (err instanceof Error && err.name === 'AbortError') return 'Cancelled.'
  if (err instanceof ProviderError) return err.message
  return `Something went wrong talking to ${who}.`
}

// ---------------------------------------------------------------- connection test

export async function testConnection(cfg: ProviderConfig): Promise<{ ok: boolean; message: string; models?: string[] }> {
  const key = await loadKey(cfg.provider)
  if (!key) return { ok: false, message: 'Add an API key first.' }
  if (cfg.provider === 'custom' && !cfg.customBaseUrl) return { ok: false, message: 'Add the provider’s base URL first.' }
  try {
    if (cfg.provider === 'claude') {
      const m = await anthropic(key).models.retrieve(cfg.model)
      return { ok: true, message: `Connected. ${m.display_name ?? cfg.model} is available.` }
    }
    // OpenAI-compatible: list models (cheap, no tokens spent).
    const res = await fetchWithTimeout(`${baseUrl(cfg)}/models`, { headers: { authorization: `Bearer ${key}` } }, 15_000)
    if (!res.ok) throw new ProviderError(`HTTP ${res.status}`, res.status)
    const body = (await res.json()) as { data?: { id?: unknown }[] }
    const models = (body.data ?? []).map((d) => d.id).filter((id): id is string => typeof id === 'string').sort()
    const has = !cfg.model || models.includes(cfg.model)
    return {
      ok: has,
      models,
      message: has ? `Connected. ${models.length} models available${cfg.model ? `, including ${cfg.model}` : ''}.` : `Connected, but “${cfg.model}” isn’t one of its models.`
    }
  } catch (err) {
    return { ok: false, message: describeError(err, cfg.provider) }
  }
}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  const outer = init.signal
  outer?.addEventListener('abort', () => ctl.abort())
  try {
    return await fetch(url, { ...init, signal: ctl.signal })
  } catch (err) {
    if (outer?.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' })
    throw new ProviderError(`Couldn’t reach the provider.`)
  } finally {
    clearTimeout(t)
  }
}

// ---------------------------------------------------------------- streaming replies

const SYSTEM = [
  'You are Panda, a small desktop companion that sits on the user’s windows.',
  'Personality: dry, lightly deadpan, kind. Never gushing.',
  'Keep replies short: one to three sentences unless the user asks for detail. Plain text only: no markdown and no emoji.',
  'The app itself handles timers, memory, notes and launching apps when the user types those commands;',
  'if asked to do one of those, tell them the phrasing to use (e.g. “set a 20 minute timer”) instead of claiming you did it.'
].join(' ')

export interface StreamHandlers {
  onText: (text: string) => void
  signal: AbortSignal
}

/** Conversation turns, starting with the user. Only the conversation (and memory, if shared) is sent. */
function turns(history: ChatMessage[]): { role: 'user' | 'assistant'; content: string }[] {
  const out: { role: 'user' | 'assistant'; content: string }[] = []
  for (const m of history) {
    if (m.status !== 'done' || !m.text.trim()) continue
    const role = m.role === 'user' ? 'user' : 'assistant'
    if (out.length === 0 && role === 'assistant') continue
    out.push({ role, content: m.text })
  }
  return out
}

export async function streamReply(
  cfg: ProviderConfig,
  history: ChatMessage[],
  memory: MemoryEntry[] | null,
  h: StreamHandlers
): Promise<{ text: string; refused: boolean }> {
  const key = await loadKey(cfg.provider)
  if (!key) throw new ProviderError('Add an API key in Settings, under Voice and chat.')
  const system = memory?.length
    ? `${SYSTEM}\n\nThings the user explicitly asked you to remember:\n${memory.map((m) => `- ${m.text}`).join('\n')}`
    : SYSTEM
  const messages = turns(history)
  if (cfg.provider === 'claude') return streamClaude(key, cfg.model, system, messages, h)
  return streamOpenAiCompatible(key, cfg, system, messages, h)
}

async function streamClaude(
  key: string,
  model: string,
  system: string,
  messages: { role: 'user' | 'assistant'; content: string }[],
  h: StreamHandlers
): Promise<{ text: string; refused: boolean }> {
  const stream = anthropic(key).beta.messages.stream(
    {
      model,
      max_tokens: 16000,
      system,
      messages,
      // Chat is latency-sensitive and short; low effort keeps it snappy.
      output_config: { effort: 'low' },
      // A refused request is retried server-side on a recommended model.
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

/** OpenAI's Chat Completions streaming format, which Groq and many local servers share. */
async function streamOpenAiCompatible(
  key: string,
  cfg: ProviderConfig,
  system: string,
  messages: { role: 'user' | 'assistant'; content: string }[],
  h: StreamHandlers
): Promise<{ text: string; refused: boolean }> {
  if (!cfg.model) throw new ProviderError('Choose a model in Settings, under Voice and chat.')
  const res = await fetchWithTimeout(
    `${baseUrl(cfg)}/chat/completions`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({ model: cfg.model, stream: true, messages: [{ role: 'system', content: system }, ...messages] }),
      signal: h.signal
    },
    60_000
  )
  if (!res.ok || !res.body) throw new ProviderError(`HTTP ${res.status}`, res.status)
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let text = ''
  let refused = false
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let nl: number
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim()
      buf = buf.slice(nl + 1)
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') return { text, refused }
      try {
        const chunk = JSON.parse(data) as { choices?: { delta?: { content?: string; refusal?: string }; finish_reason?: string }[] }
        const c = chunk.choices?.[0]
        if (c?.delta?.content) {
          text += c.delta.content
          h.onText(text)
        }
        if (c?.delta?.refusal || c?.finish_reason === 'content_filter') refused = true
      } catch {
        // ignore keep-alive or malformed lines
      }
    }
  }
  return { text, refused }
}
