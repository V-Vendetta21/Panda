// Pure state transitions. No Electron, no I/O: main applies these and persists the result.

import {
  DEFAULT_SHORTCUT,
  LIMITS,
  type Action,
  type MotionPreference,
  type Note,
  type NoteKind,
  type PersistedState,
  type Project,
  type Settings
} from './types.ts'

export class DomainError extends Error {}

export interface Ctx {
  now: number
  newId: () => string
}

export const DEFAULT_SETTINGS: Settings = {
  shortcut: DEFAULT_SHORTCUT,
  motion: 'system',
  dismissOnBlur: true,
  openAtLogin: false
}

export function createInitialState(ctx: Ctx): PersistedState {
  const inbox: Project = { id: ctx.newId(), name: 'Inbox', createdAt: ctx.now, nextStep: null }
  return {
    version: 1,
    projects: [inbox],
    notes: [],
    selectedProjectId: inbox.id,
    settings: { ...DEFAULT_SETTINGS },
    buddy: null,
    draft: { text: '', updatedAt: 0 }
  }
}

// ---------- text helpers ----------

const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/gi

/** Trailing punctuation that is almost never part of a pasted URL. */
function trimUrl(u: string): string {
  let out = u.replace(/[.,;:!?]+$/, '')
  // drop an unbalanced closing paren, e.g. "(see https://x.y/z)"
  while (out.endsWith(')') && (out.match(/\(/g)?.length ?? 0) < (out.match(/\)/g)?.length ?? 0)) {
    out = out.slice(0, -1)
  }
  return out
}

export function findLinks(text: string): string[] {
  const seen = new Set<string>()
  for (const m of text.matchAll(URL_RE)) {
    const u = trimUrl(m[0])
    if (isSafeExternalUrl(u)) seen.add(u)
  }
  return [...seen]
}

/** Only ordinary web links leave the app, and only through the system browser. */
export function isSafeExternalUrl(raw: string): boolean {
  if (typeof raw !== 'string' || raw.length > LIMITS.urlChars) return false
  try {
    const u = new URL(raw)
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.length > 0 && !u.username && !u.password
  } catch {
    return false
  }
}

const CODE_HINTS = [
  /[{};]\s*$/m,
  /^\s*(const|let|var|function|def|class|import|from|return|if|for|while|public|private|fn|func|SELECT|INSERT|UPDATE)\b/m,
  /=>|::|->|\(\)|\[\]|<\/?\w+>|^\s*#include|^\s*\$ /m,
  /^( {2,}|\t)\S/m
]

export function classifyNote(text: string): NoteKind {
  const t = text.trim()
  if (/^https?:\/\/\S+$/i.test(t) && isSafeExternalUrl(trimUrl(t))) return 'link'
  const lines = t.split(/\r?\n/)
  if (lines.length >= 2) {
    const hits = CODE_HINTS.filter((re) => re.test(t)).length
    if (hits >= 2 || (hits === 1 && lines.length >= 3)) return 'code'
  }
  return 'text'
}

/** Normalise line endings only. Everything else, including indentation, is kept. */
export function normaliseNoteText(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

export function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, LIMITS.projectName)
}

// ---------- queries ----------

export function notesFor(state: PersistedState, projectId: string): Note[] {
  return state.notes.filter((n) => n.projectId === projectId).sort((a, b) => b.createdAt - a.createdAt)
}

export function recentNotes(state: PersistedState, projectId: string, count = 3): Note[] {
  return notesFor(state, projectId).slice(0, count)
}

export function searchNotes(notes: Note[], query: string): Note[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return notes
  return notes.filter((n) => {
    const hay = n.text.toLowerCase()
    return terms.every((t) => hay.includes(t))
  })
}

export function selectedProject(state: PersistedState): Project | undefined {
  return state.projects.find((p) => p.id === state.selectedProjectId) ?? state.projects[0]
}

// ---------- transitions ----------

function requireProject(state: PersistedState, id: string): Project {
  const p = state.projects.find((x) => x.id === id)
  if (!p) throw new DomainError('That project no longer exists.')
  return p
}

function requireNote(state: PersistedState, id: string): Note {
  const n = state.notes.find((x) => x.id === id)
  if (!n) throw new DomainError('That note no longer exists.')
  return n
}

function mapProject(state: PersistedState, id: string, fn: (p: Project) => Project): PersistedState {
  return { ...state, projects: state.projects.map((p) => (p.id === id ? fn(p) : p)) }
}

export function applyAction(
  state: PersistedState,
  action: Action,
  ctx: Ctx
): { state: PersistedState; createdId?: string } {
  switch (action.type) {
    case 'createProject': {
      const name = cleanName(action.name)
      if (!name) throw new DomainError('Give the project a name.')
      if (state.projects.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
        throw new DomainError(`There is already a project called “${name}”.`)
      }
      const project: Project = { id: ctx.newId(), name, createdAt: ctx.now, nextStep: null }
      return {
        state: { ...state, projects: [...state.projects, project], selectedProjectId: project.id },
        createdId: project.id
      }
    }
    case 'renameProject': {
      requireProject(state, action.projectId)
      const name = cleanName(action.name)
      if (!name) throw new DomainError('Give the project a name.')
      if (state.projects.some((p) => p.id !== action.projectId && p.name.toLowerCase() === name.toLowerCase())) {
        throw new DomainError(`There is already a project called “${name}”.`)
      }
      return { state: mapProject(state, action.projectId, (p) => ({ ...p, name })) }
    }
    case 'selectProject': {
      requireProject(state, action.projectId)
      return { state: { ...state, selectedProjectId: action.projectId } }
    }
    case 'addNote': {
      requireProject(state, action.projectId)
      const text = normaliseNoteText(action.text)
      if (!text.trim()) throw new DomainError('Type or paste something first.')
      const note: Note = {
        id: ctx.newId(),
        projectId: action.projectId,
        text,
        kind: classifyNote(text),
        createdAt: ctx.now,
        updatedAt: ctx.now
      }
      return { state: { ...state, notes: [...state.notes, note] }, createdId: note.id }
    }
    case 'updateNote': {
      const existing = requireNote(state, action.noteId)
      const text = normaliseNoteText(action.text)
      if (!text.trim()) throw new DomainError('A note can’t be empty. Delete it instead.')
      const kind = existing.kind === 'done' ? 'done' : classifyNote(text)
      return {
        state: {
          ...state,
          notes: state.notes.map((n) => (n.id === action.noteId ? { ...n, text, kind, updatedAt: ctx.now } : n))
        }
      }
    }
    case 'deleteNote': {
      requireNote(state, action.noteId)
      return { state: { ...state, notes: state.notes.filter((n) => n.id !== action.noteId) } }
    }
    case 'setNextStep': {
      requireProject(state, action.projectId)
      const text = normaliseNoteText(action.text).trim()
      if (!text) throw new DomainError('Type the next step first.')
      if (text.length > LIMITS.nextStepChars) throw new DomainError('Keep the next step under 2,000 characters.')
      return {
        state: mapProject(state, action.projectId, (p) => ({ ...p, nextStep: { text, setAt: ctx.now } }))
      }
    }
    case 'promoteNote': {
      const note = requireNote(state, action.noteId)
      const text = note.text.trim().slice(0, LIMITS.nextStepChars)
      return {
        state: mapProject(state, note.projectId, (p) => ({
          ...p,
          nextStep: { text, setAt: ctx.now, fromNoteId: note.id }
        }))
      }
    }
    case 'completeNextStep': {
      const project = requireProject(state, action.projectId)
      if (!project.nextStep) throw new DomainError('There is no next step to complete.')
      // Keep a record of what got done, in the project's notes.
      const done: Note = {
        id: ctx.newId(),
        projectId: project.id,
        text: project.nextStep.text,
        kind: 'done',
        createdAt: ctx.now,
        updatedAt: ctx.now
      }
      const next = mapProject(state, project.id, (p) => ({ ...p, nextStep: null }))
      return { state: { ...next, notes: [...next.notes, done] }, createdId: done.id }
    }
    case 'updateSettings': {
      return { state: { ...state, settings: { ...state.settings, ...action.patch } } }
    }
    case 'saveDraft': {
      return { state: { ...state, draft: { text: normaliseNoteText(action.text), updatedAt: ctx.now } } }
    }
  }
}

// ---------- validation of untrusted input (IPC, disk) ----------

const isStr = (v: unknown, max = Infinity): v is string => typeof v === 'string' && v.length <= max
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const MOTIONS: MotionPreference[] = ['system', 'reduce', 'full']

/** Returns a well-formed Action, or null if the renderer sent something unexpected. */
export function parseAction(raw: unknown): Action | null {
  if (!isObj(raw) || typeof raw.type !== 'string') return null
  const id = (k: string) => isStr(raw[k], 200) && (raw[k] as string).length > 0
  switch (raw.type) {
    case 'createProject':
      return isStr(raw.name, 500) ? { type: raw.type, name: raw.name } : null
    case 'renameProject':
      return id('projectId') && isStr(raw.name, 500)
        ? { type: raw.type, projectId: raw.projectId as string, name: raw.name }
        : null
    case 'selectProject':
    case 'completeNextStep':
      return id('projectId') ? { type: raw.type, projectId: raw.projectId as string } : null
    case 'addNote':
    case 'setNextStep':
      return id('projectId') && isStr(raw.text, LIMITS.noteChars)
        ? { type: raw.type, projectId: raw.projectId as string, text: raw.text }
        : null
    case 'updateNote':
      return id('noteId') && isStr(raw.text, LIMITS.noteChars)
        ? { type: raw.type, noteId: raw.noteId as string, text: raw.text }
        : null
    case 'deleteNote':
    case 'promoteNote':
      return id('noteId') ? { type: raw.type, noteId: raw.noteId as string } : null
    case 'saveDraft':
      return isStr(raw.text, LIMITS.noteChars) ? { type: raw.type, text: raw.text } : null
    case 'updateSettings': {
      if (!isObj(raw.patch)) return null
      const patch: Extract<Action, { type: 'updateSettings' }>['patch'] = {}
      const p = raw.patch
      if ('motion' in p) {
        if (!MOTIONS.includes(p.motion as MotionPreference)) return null
        patch.motion = p.motion as MotionPreference
      }
      if ('dismissOnBlur' in p) {
        if (typeof p.dismissOnBlur !== 'boolean') return null
        patch.dismissOnBlur = p.dismissOnBlur
      }
      if ('openAtLogin' in p) {
        if (typeof p.openAtLogin !== 'boolean') return null
        patch.openAtLogin = p.openAtLogin
      }
      return { type: 'updateSettings', patch }
    }
    default:
      return null
  }
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const KINDS: NoteKind[] = ['text', 'link', 'code', 'done']

/**
 * Repair whatever came off disk into a valid state. Unknown fields are dropped,
 * broken records are skipped, and a usable project always exists.
 */
export function normaliseState(raw: unknown, ctx: Ctx): PersistedState {
  if (!isObj(raw)) return createInitialState(ctx)
  const projects: Project[] = []
  const seen = new Set<string>()
  for (const p of Array.isArray(raw.projects) ? raw.projects : []) {
    if (!isObj(p) || !isStr(p.id, 200) || !p.id || seen.has(p.id) || !isStr(p.name)) continue
    const name = cleanName(p.name) || 'Untitled'
    let nextStep: Project['nextStep'] = null
    if (isObj(p.nextStep) && isStr(p.nextStep.text) && p.nextStep.text.trim()) {
      nextStep = { text: p.nextStep.text, setAt: num(p.nextStep.setAt, ctx.now) }
      if (isStr(p.nextStep.fromNoteId, 200)) nextStep.fromNoteId = p.nextStep.fromNoteId
    }
    projects.push({ id: p.id, name, createdAt: num(p.createdAt, ctx.now), nextStep })
    seen.add(p.id)
  }
  if (projects.length === 0) return { ...createInitialState(ctx), ...pickSettingsAndBuddy(raw) }

  const notes: Note[] = []
  const noteIds = new Set<string>()
  for (const n of Array.isArray(raw.notes) ? raw.notes : []) {
    if (!isObj(n) || !isStr(n.id, 200) || !n.id || noteIds.has(n.id)) continue
    if (!isStr(n.projectId) || !seen.has(n.projectId) || !isStr(n.text)) continue
    const kind = KINDS.includes(n.kind as NoteKind) ? (n.kind as NoteKind) : classifyNote(n.text)
    const createdAt = num(n.createdAt, ctx.now)
    notes.push({ id: n.id, projectId: n.projectId, text: n.text, kind, createdAt, updatedAt: num(n.updatedAt, createdAt) })
    noteIds.add(n.id)
  }

  const selected = isStr(raw.selectedProjectId) && seen.has(raw.selectedProjectId) ? raw.selectedProjectId : projects[0].id
  const draft =
    isObj(raw.draft) && isStr(raw.draft.text)
      ? { text: raw.draft.text, updatedAt: num(raw.draft.updatedAt, 0) }
      : { text: '', updatedAt: 0 }
  return { version: 1, projects, notes, selectedProjectId: selected, draft, ...pickSettingsAndBuddy(raw) }
}

function pickSettingsAndBuddy(raw: Record<string, unknown>): Pick<PersistedState, 'settings' | 'buddy'> {
  const s = isObj(raw.settings) ? raw.settings : {}
  const settings: Settings = {
    shortcut: isStr(s.shortcut, 100) && s.shortcut ? s.shortcut : DEFAULT_SETTINGS.shortcut,
    motion: MOTIONS.includes(s.motion as MotionPreference) ? (s.motion as MotionPreference) : DEFAULT_SETTINGS.motion,
    dismissOnBlur: typeof s.dismissOnBlur === 'boolean' ? s.dismissOnBlur : DEFAULT_SETTINGS.dismissOnBlur,
    openAtLogin: typeof s.openAtLogin === 'boolean' ? s.openAtLogin : DEFAULT_SETTINGS.openAtLogin
  }
  const b = raw.buddy
  const buddy =
    isObj(b) && typeof b.x === 'number' && typeof b.y === 'number' && Number.isFinite(b.x) && Number.isFinite(b.y)
      ? { x: Math.round(b.x), y: Math.round(b.y), hidden: b.hidden === true }
      : null
  return { settings, buddy }
}
