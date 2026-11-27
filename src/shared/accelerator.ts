// Turn a key press into an Electron accelerator string, and back into a friendly label.

export interface KeyLike {
  key: string
  code: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}

const CODE_NAMES: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`'
}

function keyName(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code
  if (/^Numpad[0-9]$/.test(code)) return 'num' + code.slice(6)
  return CODE_NAMES[code] ?? null
}

export type RecordResult =
  | { kind: 'pending' } // only modifiers so far
  | { kind: 'cancel' }
  | { kind: 'invalid'; reason: string }
  | { kind: 'ok'; accelerator: string }

/** `isMac` decides whether the Cmd key maps to Command or Super. */
export function acceleratorFromKey(e: KeyLike, isMac: boolean): RecordResult {
  if (e.code === 'Escape' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) return { kind: 'cancel' }
  if (['Control', 'Shift', 'Alt', 'Meta', 'OS'].includes(e.key)) return { kind: 'pending' }
  const key = keyName(e.code)
  if (!key) return { kind: 'invalid', reason: 'That key can’t be used in a shortcut.' }
  const mods: string[] = []
  if (e.ctrlKey) mods.push('Control')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  if (e.metaKey) mods.push(isMac ? 'Command' : 'Super')
  const isFn = /^F\d+$/.test(key)
  const strong = mods.some((m) => m !== 'Shift')
  if (!strong && !isFn) return { kind: 'invalid', reason: 'Add Ctrl or Alt so the shortcut doesn’t clash with typing.' }
  return { kind: 'ok', accelerator: [...mods, key].join('+') }
}

export function displayAccelerator(acc: string, isMac: boolean): string {
  return acc
    .split('+')
    .map((p) => {
      if (p === 'Control' || p === 'CommandOrControl' || p === 'CmdOrCtrl') return isMac ? '⌃' : 'Ctrl'
      if (p === 'Command' || p === 'Cmd') return '⌘'
      if (p === 'Super') return 'Win'
      if (p === 'Alt') return isMac ? '⌥' : 'Alt'
      if (p === 'Shift') return isMac ? '⇧' : 'Shift'
      return p
    })
    .join(isMac ? '' : '+')
}
