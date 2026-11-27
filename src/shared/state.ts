// v2 state: defaults, migration from v1, validation of settings patches, and the pure
// pieces of timers, memory and the island's status line. No Electron, no I/O.

import { createNotebook, isObj, isStr, normaliseNotebook, num, type Ctx } from './notebook.ts'
import {
  DEFAULT_MODELS,
  DEFAULT_SHORTCUT,
  DEFAULT_TALK_SHORTCUT,
  LIMITS,
  PROVIDER_LABEL,
  type AppShortcut,
  type BuddyPlacement,
  type ChatMessage,
  type EffectiveMotion,
  type Feedback,
  type IslandSettings,
  type MemoryEntry,
  type MotionPreset,
  type PersistedState,
  type RemoteProvider,
  type Runtime,
  type Settings,
  type SettingsPatch,
  type TileId,
  type Timer
} from './types.ts'

export class ActionError extends Error {}

export const DEFAULT_ISLAND: IslandSettings = {
  visibility: 'always',
  placement: 'primary',
  displayId: null,
  topOffset: 8,
  size: 'compact',
  surface: 'cream',
  accent: '#557446',
  opacity: 0.96,
  tiles: [
    { id: 'chat', enabled: true },
    { id: 'timer', enabled: true },
    { id: 'actions', enabled: true },
    { id: 'games', enabled: true }
  ],
  autoCollapseMs: 2500,
  hideInFullscreen: true
}

export const DEFAULT_SETTINGS: Settings = {
  islandShortcut: DEFAULT_SHORTCUT,
  talkShortcut: DEFAULT_TALK_SHORTCUT,
  motion: 'system',
  quiet: false,
  openAtLogin: false,
  island: DEFAULT_ISLAND,
  character: { size: 'medium', clickThrough: false, hidden: false, hideInFullscreen: true, glance: true, sleepAfterMin: 5 },
  voice: { speakReplies: false },
  chat: { provider: 'local', models: { ...DEFAULT_MODELS }, customBaseUrl: '', includeMemory: false },
  games: { sound: true, volume: 0.7, slowPlayback: false, untimed: false },
  appearance: { scrollbar: 'paper' },
  apps: []
}

export function createInitialState(ctx: Ctx): PersistedState {
  return {
    version: 2,
    settings: structuredClone(DEFAULT_SETTINGS),
    buddy: null,
    chat: { messages: [], draft: '' },
    memory: [],
    timer: null,
    notebook: createNotebook(ctx)
  }
}

// ---------------------------------------------------------------- validation helpers

const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const HEX = /^#[0-9a-f]{6}$/i
const TILE_IDS: TileId[] = ['chat', 'timer', 'actions', 'games']
const MOTIONS: MotionPreset[] = ['system', 'full', 'subtle', 'reduced']

/** Accelerators are validated for shape here; main does the real registration. */
export function isAcceleratorLike(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= 60 && /^[A-Za-z0-9+\-=[\]\\;',./`]+$/.test(v)
}

function normaliseIsland(raw: unknown, base: IslandSettings): IslandSettings {
  const r = isObj(raw) ? raw : {}
  let tiles = base.tiles
  if (Array.isArray(r.tiles)) {
    const seen = new Set<TileId>()
    const next: IslandSettings['tiles'] = []
    for (const t of r.tiles) {
      if (!isObj(t) || !TILE_IDS.includes(t.id as TileId) || seen.has(t.id as TileId)) continue
      seen.add(t.id as TileId)
      next.push({ id: t.id as TileId, enabled: bool(t.enabled, true) })
    }
    // Keep every tile present exactly once, so the settings list can always show all three.
    for (const id of TILE_IDS) if (!seen.has(id)) next.push({ id, enabled: true })
    tiles = next
  }
  return {
    visibility: oneOf(r.visibility, ['always', 'activity', 'off'] as const, base.visibility),
    placement: oneOf(r.placement, ['primary', 'follow', 'display'] as const, base.placement),
    displayId: typeof r.displayId === 'number' && Number.isFinite(r.displayId) ? r.displayId : r.displayId === null ? null : base.displayId,
    topOffset: typeof r.topOffset === 'number' && Number.isFinite(r.topOffset) ? Math.round(clamp(r.topOffset, 0, 120)) : base.topOffset,
    size: oneOf(r.size, ['compact', 'comfortable'] as const, base.size),
    surface: oneOf(r.surface, ['cream', 'charcoal'] as const, base.surface),
    accent: typeof r.accent === 'string' && HEX.test(r.accent) ? r.accent.toLowerCase() : base.accent,
    opacity: typeof r.opacity === 'number' && Number.isFinite(r.opacity) ? Math.round(clamp(r.opacity, 0.55, 1) * 100) / 100 : base.opacity,
    tiles,
    autoCollapseMs:
      typeof r.autoCollapseMs === 'number' && Number.isFinite(r.autoCollapseMs)
        ? Math.round(clamp(r.autoCollapseMs, 1000, 15000))
        : base.autoCollapseMs,
    hideInFullscreen: bool(r.hideInFullscreen, base.hideInFullscreen)
  }
}

function normaliseApps(raw: unknown, base: AppShortcut[]): AppShortcut[] {
  if (!Array.isArray(raw)) return base
  const out: AppShortcut[] = []
  const ids = new Set<string>()
  for (const a of raw.slice(0, 20)) {
    if (!isObj(a) || !isStr(a.id, 60) || !a.id || ids.has(a.id)) continue
    if (!isStr(a.name, 60) || !a.name.trim() || !isStr(a.path, 400) || !a.path.trim()) continue
    ids.add(a.id)
    out.push({ id: a.id, name: a.name.trim(), path: a.path.trim() })
  }
  return out
}

const MODEL_ID = /^[A-Za-z0-9._:/\-]{1,100}$/
const PROVIDERS: RemoteProvider[] = ['claude', 'openai', 'groq', 'custom']

function normaliseModels(ch: Record<string, unknown>, base: Record<RemoteProvider, string>): Record<RemoteProvider, string> {
  const out = { ...base }
  const m = isObj(ch.models) ? ch.models : {}
  for (const p of PROVIDERS) if (isStr(m[p], 100) && (m[p] === '' || MODEL_ID.test(m[p] as string))) out[p] = m[p] as string
  // v2.0 stored a single Claude model.
  if (isStr(ch.model, 100) && MODEL_ID.test(ch.model) && !isObj(ch.models)) out.claude = ch.model
  return out
}

/** https anywhere, or plain http only to this computer (local model servers). */
export function isBaseUrl(v: string): boolean {
  try {
    const u = new URL(v)
    if (u.username || u.password) return false
    if (u.protocol === 'https:') return true
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  } catch {
    return false
  }
}

/** Merge `raw` over `base`, keeping only valid values. Used for disk data and IPC patches. */
export function normaliseSettings(raw: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const r = isObj(raw) ? raw : {}
  const c = isObj(r.character) ? r.character : {}
  const v = isObj(r.voice) ? r.voice : {}
  const ch = isObj(r.chat) ? r.chat : {}
  const g = isObj(r.games) ? r.games : {}
  const ap = isObj(r.appearance) ? r.appearance : {}
  return {
    islandShortcut: isAcceleratorLike(r.islandShortcut) ? r.islandShortcut : base.islandShortcut,
    talkShortcut: isAcceleratorLike(r.talkShortcut) ? r.talkShortcut : base.talkShortcut,
    motion: oneOf(r.motion, MOTIONS, base.motion),
    quiet: bool(r.quiet, base.quiet),
    openAtLogin: bool(r.openAtLogin, base.openAtLogin),
    island: normaliseIsland(r.island, base.island),
    character: {
      size: oneOf(c.size, ['small', 'medium', 'large'] as const, base.character.size),
      clickThrough: bool(c.clickThrough, base.character.clickThrough),
      hidden: bool(c.hidden, base.character.hidden),
      hideInFullscreen: bool(c.hideInFullscreen, base.character.hideInFullscreen),
      glance: bool(c.glance, base.character.glance),
      sleepAfterMin: [0, 2, 5, 10, 30].includes(c.sleepAfterMin as number) ? (c.sleepAfterMin as number) : base.character.sleepAfterMin
    },
    voice: { speakReplies: bool(v.speakReplies, base.voice.speakReplies) },
    chat: {
      provider: oneOf(ch.provider, ['local', 'claude', 'openai', 'groq', 'custom'] as const, base.chat.provider),
      models: normaliseModels(ch, base.chat.models),
      customBaseUrl: isStr(ch.customBaseUrl, 300) && (ch.customBaseUrl === '' || isBaseUrl(ch.customBaseUrl)) ? ch.customBaseUrl.replace(/\/+$/, '') : base.chat.customBaseUrl,
      includeMemory: bool(ch.includeMemory, base.chat.includeMemory)
    },
    games: {
      sound: bool(g.sound, base.games.sound),
      volume: typeof g.volume === 'number' && Number.isFinite(g.volume) ? Math.round(clamp(g.volume, 0, 1) * 100) / 100 : base.games.volume,
      slowPlayback: bool(g.slowPlayback, base.games.slowPlayback),
      untimed: bool(g.untimed, base.games.untimed)
    },
    appearance: { scrollbar: oneOf(ap.scrollbar, ['paper', 'system', 'bamboo'] as const, base.appearance.scrollbar) },
    apps: normaliseApps(r.apps, base.apps)
  }
}

/** Apply a settings patch from a renderer. Nested objects merge; invalid values are ignored. */
export function applySettingsPatch(settings: Settings, patch: SettingsPatch): Settings {
  if (!isObj(patch)) return settings
  const merged: Record<string, unknown> = { ...settings }
  for (const [k, v] of Object.entries(patch)) {
    const cur = (settings as unknown as Record<string, unknown>)[k]
    merged[k] = isObj(cur) && isObj(v) && !Array.isArray(cur) ? { ...cur, ...v } : v
  }
  return normaliseSettings(merged, settings)
}

// ---------------------------------------------------------------- load & migrate

function normaliseMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return []
  const out: ChatMessage[] = []
  for (const m of raw.slice(-LIMITS.chatHistory)) {
    if (!isObj(m) || !isStr(m.id, 100) || !isStr(m.text, LIMITS.chatChars * 4)) continue
    if (m.role !== 'user' && m.role !== 'panda') continue
    // A reply that was streaming when Panda closed can't finish now.
    const status = m.status === 'streaming' ? 'cancelled' : oneOf(m.status, ['done', 'error', 'cancelled'] as const, 'done')
    const msg: ChatMessage = { id: m.id, role: m.role, text: m.text, at: num(m.at, 0), status }
    if (m.via === 'typed' || m.via === 'voice' || m.via === 'island') msg.via = m.via
    if (['local', 'claude', 'openai', 'groq', 'custom'].includes(m.by as string)) msg.by = m.by as ChatMessage['by']
    if (isStr(m.error, 400)) msg.error = m.error
    out.push(msg)
  }
  return out
}

function normaliseMemory(raw: unknown): MemoryEntry[] {
  if (!Array.isArray(raw)) return []
  const out: MemoryEntry[] = []
  const ids = new Set<string>()
  for (const m of raw.slice(0, LIMITS.memoryEntries)) {
    if (!isObj(m) || !isStr(m.id, 100) || ids.has(m.id) || !isStr(m.text, LIMITS.memoryChars) || !m.text.trim()) continue
    ids.add(m.id)
    const createdAt = num(m.createdAt, 0)
    out.push({ id: m.id, text: m.text, createdAt, updatedAt: num(m.updatedAt, createdAt) })
  }
  return out
}

function normaliseTimer(raw: unknown): Timer | null {
  if (!isObj(raw) || !isStr(raw.id, 100)) return null
  const state = oneOf(raw.state, ['running', 'paused', 'done'] as const, 'done')
  const durationMs = num(raw.durationMs, 0)
  if (durationMs <= 0 || durationMs > LIMITS.timerMaxMs) return null
  return {
    id: raw.id,
    label: isStr(raw.label, 80) ? raw.label : '',
    durationMs,
    state,
    endsAt: state === 'running' ? num(raw.endsAt, 0) : null,
    remainingMs: clamp(num(raw.remainingMs, 0), 0, durationMs),
    startedAt: num(raw.startedAt, 0),
    completedAt: raw.completedAt == null ? null : num(raw.completedAt, 0),
    notified: bool(raw.notified, false)
  }
}

function normaliseBuddy(raw: unknown): BuddyPlacement | null {
  if (!isObj(raw) || typeof raw.x !== 'number' || typeof raw.y !== 'number' || !Number.isFinite(raw.x) || !Number.isFinite(raw.y)) {
    return null
  }
  let perch: BuddyPlacement['perch'] = null
  if (isObj(raw.perch) && isStr(raw.perch.windowId, 40) && raw.perch.windowId) {
    perch = {
      windowId: raw.perch.windowId,
      title: isStr(raw.perch.title, 200) ? raw.perch.title : '',
      offsetX: num(raw.perch.offsetX, 0)
    }
  }
  return { x: Math.round(raw.x), y: Math.round(raw.y), perch }
}

/**
 * Turn whatever is on disk into v2 state. v1 files (projects and notes at the top level)
 * become the Notebook; v2 files pass through validation. Running it on its own output
 * returns the same state, so migration is safe to repeat.
 */
export function normaliseState(raw: unknown, ctx: Ctx): PersistedState {
  if (!isObj(raw)) return createInitialState(ctx)
  const isV1 = raw.version === 1 || (raw.version === undefined && Array.isArray(raw.projects))
  if (isV1) {
    const s = isObj(raw.settings) ? raw.settings : {}
    const settings = normaliseSettings({
      islandShortcut: s.shortcut,
      motion: s.motion === 'reduce' ? 'reduced' : s.motion === 'full' ? 'full' : 'system',
      openAtLogin: s.openAtLogin
    })
    const b = isObj(raw.buddy) ? raw.buddy : null
    if (b && b.hidden === true) settings.character.hidden = true
    return {
      version: 2,
      settings,
      buddy: b ? normaliseBuddy({ x: b.x, y: b.y }) : null,
      chat: { messages: [], draft: '' },
      memory: [],
      timer: null,
      notebook: normaliseNotebook(raw, ctx),
      migratedFromV1: true
    }
  }
  const state: PersistedState = {
    version: 2,
    settings: normaliseSettings(raw.settings),
    buddy: normaliseBuddy(raw.buddy),
    chat: {
      messages: normaliseMessages(isObj(raw.chat) ? raw.chat.messages : null),
      draft: isObj(raw.chat) && isStr(raw.chat.draft, LIMITS.chatChars) ? raw.chat.draft : ''
    },
    memory: normaliseMemory(raw.memory),
    timer: normaliseTimer(raw.timer),
    notebook: normaliseNotebook(raw.notebook, ctx)
  }
  if (raw.migratedFromV1 === true) state.migratedFromV1 = true
  return state
}

// ---------------------------------------------------------------- motion

export function effectiveMotion(pref: MotionPreset, systemReduced: boolean): EffectiveMotion {
  if (pref === 'system') return systemReduced ? 'reduced' : 'full'
  return pref
}

// ---------------------------------------------------------------- timers

export function timerRemaining(t: Timer, now: number): number {
  if (t.state === 'done') return 0
  if (t.state === 'paused') return t.remainingMs
  return Math.max(0, (t.endsAt ?? now) - now)
}

export function startTimer(durationMs: number, label: string, ctx: Ctx): Timer {
  if (!Number.isFinite(durationMs) || durationMs < 1000) throw new ActionError('A timer needs at least one second.')
  if (durationMs > LIMITS.timerMaxMs) throw new ActionError('Timers can run for up to 24 hours.')
  const ms = Math.round(durationMs)
  return {
    id: ctx.newId(),
    label: label.slice(0, 80),
    durationMs: ms,
    state: 'running',
    endsAt: ctx.now + ms,
    remainingMs: ms,
    startedAt: ctx.now,
    completedAt: null,
    notified: false
  }
}

export function pauseTimer(t: Timer | null, now: number): Timer {
  if (!t || t.state !== 'running') throw new ActionError('There’s no running timer to pause.')
  return { ...t, state: 'paused', remainingMs: timerRemaining(t, now), endsAt: null }
}

export function resumeTimer(t: Timer | null, now: number): Timer {
  if (!t || t.state !== 'paused') throw new ActionError('There’s no paused timer to resume.')
  return { ...t, state: 'running', endsAt: now + t.remainingMs }
}

/**
 * Settle a running timer whose end has passed: it becomes done exactly once.
 * Returns the same object when nothing changes.
 */
export function settleTimer(t: Timer | null, now: number): Timer | null {
  if (!t || t.state !== 'running' || (t.endsAt ?? Infinity) > now) return t
  return { ...t, state: 'done', remainingMs: 0, endsAt: null, completedAt: t.endsAt }
}

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const parts: string[] = []
  if (h) parts.push(`${h} hour${h === 1 ? '' : 's'}`)
  if (m) parts.push(`${m} minute${m === 1 ? '' : 's'}`)
  if (s && !h) parts.push(`${s} second${s === 1 ? '' : 's'}`)
  return parts.join(' ') || '0 seconds'
}

/** "19:42" or "1:02:05" */
export function formatClock(ms: number): string {
  const total = Math.ceil(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const two = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`
}

// ---------------------------------------------------------------- memory

export function addMemory(list: MemoryEntry[], text: string, ctx: Ctx): { list: MemoryEntry[]; entry: MemoryEntry } {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) throw new ActionError('There’s nothing to remember.')
  if (clean.length > LIMITS.memoryChars) throw new ActionError('Keep a memory under 500 characters.')
  if (looksSensitive(clean)) {
    throw new ActionError('That looks like a password, card or account number. Panda won’t store it.')
  }
  const dup = list.find((m) => m.text.toLowerCase() === clean.toLowerCase())
  if (dup) return { list, entry: dup }
  if (list.length >= LIMITS.memoryEntries) throw new ActionError('Memory is full. Forget something first.')
  const entry: MemoryEntry = { id: ctx.newId(), text: clean, createdAt: ctx.now, updatedAt: ctx.now }
  return { list: [...list, entry], entry }
}

export function updateMemory(list: MemoryEntry[], id: string, text: string, now: number): MemoryEntry[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!list.some((m) => m.id === id)) throw new ActionError('That memory no longer exists.')
  if (!clean) throw new ActionError('A memory can’t be empty. Forget it instead.')
  if (clean.length > LIMITS.memoryChars) throw new ActionError('Keep a memory under 500 characters.')
  if (looksSensitive(clean)) throw new ActionError('That looks like a password, card or account number. Panda won’t store it.')
  return list.map((m) => (m.id === id ? { ...m, text: clean, updatedAt: now } : m))
}

/** Best match for "forget X": the entry sharing the most words with X. */
export function findMemory(list: MemoryEntry[], query: string): MemoryEntry | null {
  const words = query.toLowerCase().match(/[a-z0-9']+/g) ?? []
  const useful = words.filter((w) => w.length > 2 && !STOP.has(w))
  if (useful.length === 0) return null
  let best: MemoryEntry | null = null
  let score = 0
  for (const m of list) {
    const hay = m.text.toLowerCase()
    const s = useful.filter((w) => hay.includes(w)).length
    if (s > score) {
      best = m
      score = s
    }
  }
  return score >= Math.min(2, useful.length) ? best : null
}

const STOP = new Set(['the', 'that', 'this', 'and', 'about', 'what', 'you', 'your', 'from', 'with', 'for', 'are', 'was'])

/** A light guard against storing obvious secrets. */
export function looksSensitive(text: string): boolean {
  if (/\b(password|passcode|pin code|api key|secret key|ssn|social security)\b/i.test(text)) return true
  if (/\b(?:\d[ -]?){13,19}\b/.test(text)) return true // card-like digit runs
  if (/\bsk-[a-z0-9-]{16,}/i.test(text)) return true // API-key-like tokens
  return false
}

// ---------------------------------------------------------------- island status line

export type PillStatus =
  | { kind: 'voice'; phase: Runtime['voice']['phase'] }
  | { kind: 'error'; feedback: Feedback }
  | { kind: 'timer'; timer: Timer }
  | { kind: 'feedback'; feedback: Feedback }
  | { kind: 'idle' }

/**
 * What the collapsed island shows when several things happen at once:
 * an active voice session first, then an unresolved error, then a timer, then
 * routine feedback. Lower-priority status reappears once a voice session ends,
 * because it is derived from state rather than replaced.
 */
/** Which chat provider answers open-ended questions right now (Local when no key is saved). */
export function activeProvider(settings: Pick<Settings, 'chat'>, runtime: Pick<Runtime, 'keys'>): { label: string; remote: boolean } {
  const p = settings.chat.provider
  const remote = p !== 'local' && !!runtime.keys?.[p]
  return { label: remote ? PROVIDER_LABEL[p] : PROVIDER_LABEL.local, remote }
}

export function pillStatus(runtime: Pick<Runtime, 'voice' | 'feedback'>, timer: Timer | null): PillStatus {
  if (runtime.voice.phase !== 'idle') return { kind: 'voice', phase: runtime.voice.phase }
  const err = [...runtime.feedback].reverse().find((f) => f.kind === 'error')
  if (err) return { kind: 'error', feedback: err }
  if (timer && timer.state !== 'done') return { kind: 'timer', timer }
  const latest = runtime.feedback[runtime.feedback.length - 1]
  if (latest) return { kind: 'feedback', feedback: latest }
  if (timer && timer.state === 'done') return { kind: 'timer', timer }
  return { kind: 'idle' }
}

/** Whether "Show during activity" mode should currently show the island. */
export function hasActivity(runtime: Pick<Runtime, 'voice' | 'feedback' | 'requestId' | 'islandExpanded'>, timer: Timer | null): boolean {
  return (
    runtime.islandExpanded ||
    runtime.voice.phase !== 'idle' ||
    runtime.requestId !== null ||
    runtime.feedback.length > 0 ||
    (timer !== null && timer.state !== 'done')
  )
}
