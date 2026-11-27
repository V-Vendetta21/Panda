import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { acceleratorFromKey, displayAccelerator } from '../../../shared/accelerator.ts'
import { DEFAULT_SHORTCUT, DEFAULT_TALK_SHORTCUT, type ShortcutStatus } from '../../../shared/types.ts'
import { api } from '../lib/use-panda.ts'

/** Record a global shortcut; shows plainly when another app already owns it. */
export function ShortcutField({ which, label, status, isMac }: { which: 'island' | 'talk'; label: string; status: ShortcutStatus; isMac: boolean }) {
  const [recording, setRecording] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const fallback = which === 'island' ? DEFAULT_SHORTCUT : DEFAULT_TALK_SHORTCUT

  useEffect(() => {
    if (!recording) return
    api.setShortcutRecording(true)
    return () => api.setShortcutRecording(false)
  }, [recording])

  const apply = async (acc: string) => {
    const res = await api.setShortcut(which, acc)
    setMessage(res.registered ? { ok: true, text: `Set to ${displayAccelerator(res.accelerator, isMac)}.` } : { ok: false, text: res.problem ?? 'That shortcut didn’t work.' })
  }

  const onKey = (e: KeyboardEvent) => {
    if (!recording) return
    e.preventDefault()
    e.stopPropagation()
    const r = acceleratorFromKey(e, isMac)
    if (r.kind === 'pending') return
    if (r.kind === 'cancel') {
      setRecording(false)
      setMessage(null)
      return
    }
    if (r.kind === 'invalid') {
      setMessage({ ok: false, text: r.reason })
      return
    }
    setRecording(false)
    void apply(r.accelerator)
  }

  return (
    <div className="shortcut-field">
      <div className="row">
        <span className="label">{label}</span>
        <kbd className="kbd-big">{displayAccelerator(status.accelerator || fallback, isMac)}</kbd>
        {status.registered ? <span className="ok-pill">Working</span> : <span className="warn-pill">Not active</span>}
        <button
          ref={btn}
          className={`btn small ${recording ? 'recording' : ''}`}
          onClick={() => {
            setRecording((v) => !v)
            setMessage(null)
          }}
          onKeyDown={onKey}
          onBlur={() => setRecording(false)}
        >
          {recording ? 'Press the new keys… (Esc cancels)' : 'Change'}
        </button>
        {status.accelerator !== fallback && (
          <button className="btn small ghost" onClick={() => void apply(fallback)}>
            Use {displayAccelerator(fallback, isMac)}
          </button>
        )}
      </div>
      {!status.registered && status.problem && <p className="warn-box">{status.problem} The tray menu still opens Panda.</p>}
      {message && (
        <p className={message.ok ? 'ok-text' : 'field-error'} role="status">
          {message.text}
        </p>
      )}
    </div>
  )
}
