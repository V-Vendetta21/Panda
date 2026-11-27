// Validate actions arriving over IPC. Anything malformed is rejected before main acts on it.

import { isObj, isStr, parseNotebookAction } from './notebook.ts'
import { LIMITS, type Action, type Rps, type SettingsPatch } from './types.ts'

const id = (v: unknown) => isStr(v, 100) && v.length > 0

export function parseAction(raw: unknown): Action | null {
  if (!isObj(raw) || typeof raw.type !== 'string') return null
  switch (raw.type) {
    case 'timer.start': {
      const ms = raw.durationMs
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0 || ms > LIMITS.timerMaxMs) return null
      const label = raw.label === undefined ? undefined : isStr(raw.label, 80) ? raw.label : null
      if (label === null) return null
      return label === undefined ? { type: 'timer.start', durationMs: ms } : { type: 'timer.start', durationMs: ms, label }
    }
    case 'timer.pause':
    case 'timer.resume':
    case 'timer.cancel':
    case 'timer.dismiss':
    case 'chat.cancel':
    case 'chat.retry':
    case 'chat.clear':
    case 'app.confirm':
    case 'app.decline':
    case 'rps.close':
    case 'settings.resetIsland':
      return { type: raw.type }
    case 'memory.add':
      return isStr(raw.text, LIMITS.memoryChars * 2) ? { type: 'memory.add', text: raw.text } : null
    case 'memory.update':
      return id(raw.id) && isStr(raw.text, LIMITS.memoryChars * 2) ? { type: 'memory.update', id: raw.id as string, text: raw.text } : null
    case 'memory.forget':
      return id(raw.id) ? { type: 'memory.forget', id: raw.id as string } : null
    case 'chat.send': {
      if (!isStr(raw.text, LIMITS.chatChars)) return null
      const via = raw.via === 'voice' || raw.via === 'island' || raw.via === 'typed' ? raw.via : 'typed'
      return { type: 'chat.send', text: raw.text, via }
    }
    case 'chat.draft':
      return isStr(raw.text, LIMITS.chatChars) ? { type: 'chat.draft', text: raw.text } : null
    case 'app.request':
      return id(raw.appId) ? { type: 'app.request', appId: raw.appId as string } : null
    case 'rps.play':
      return (['rock', 'paper', 'scissors'] as Rps[]).includes(raw.choice as Rps) ? { type: 'rps.play', choice: raw.choice as Rps } : null
    case 'feedback.dismiss':
      return id(raw.id) ? { type: 'feedback.dismiss', id: raw.id as string } : null
    case 'settings.update':
      // Values are validated field by field when merged (state.applySettingsPatch).
      return isObj(raw.patch) ? { type: 'settings.update', patch: raw.patch as SettingsPatch } : null
    case 'notebook': {
      const a = parseNotebookAction(raw.action)
      return a ? { type: 'notebook', action: a } : null
    }
    default:
      return null
  }
}
