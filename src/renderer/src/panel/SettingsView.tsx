import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { acceleratorFromKey, displayAccelerator } from '../../../shared/accelerator.ts'
import { DEFAULT_SHORTCUT, type MotionPreference, type ShortcutStatus, type Snapshot } from '../../../shared/types.ts'
import type { Act } from './App.tsx'

const api = window.panda

interface Props {
  snap: Snapshot
  act: Act
  onBack: () => void
}

export function SettingsView({ snap, act, onBack }: Props) {
  const { settings } = snap.state
  const isMac = snap.platform === 'darwin'
  const [recording, setRecording] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const recordRef = useRef<HTMLButtonElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const status = snap.shortcut

  useEffect(() => {
    requestAnimationFrame(() => (status.registered ? backRef.current : recordRef.current)?.focus())
  }, [])

  useEffect(() => {
    if (!recording) return
    api.setShortcutRecording(true)
    return () => api.setShortcutRecording(false)
  }, [recording])

  async function apply(acc: string) {
    const res: ShortcutStatus = await api.setShortcut(acc)
    setMessage(
      res.registered
        ? { ok: true, text: `Shortcut set to ${displayAccelerator(res.accelerator, isMac)}.` }
        : { ok: false, text: res.problem ?? 'That shortcut didn’t work.' }
    )
  }

  function onRecordKey(e: KeyboardEvent) {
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

  const setMotion = (motion: MotionPreference) => void act({ type: 'updateSettings', patch: { motion } })
  const buddyHidden = snap.state.buddy?.hidden === true

  return (
    <section className="settings" aria-labelledby="settings-title">
      <div className="view-head">
        <button ref={backRef} className="btn small ghost" onClick={onBack}>
          ← Back
        </button>
        <h2 id="settings-title" className="section-title">
          Settings
        </h2>
      </div>

      <div className="settings-body">
        <fieldset className="group">
          <legend>Shortcut</legend>
          <div className="row">
            <span className="kbd-big">{displayAccelerator(status.accelerator || settings.shortcut, isMac)}</span>
            {status.registered ? (
              <span className="ok-pill">Working</span>
            ) : (
              <span className="warn-pill">Not active</span>
            )}
          </div>
          {!status.registered && status.problem && <p className="warn-box">{status.problem}</p>}
          <div className="row">
            <button
              ref={recordRef}
              className={`btn small${recording ? ' recording' : ''}`}
              onClick={() => {
                setRecording((r) => !r)
                setMessage(null)
              }}
              onKeyDown={onRecordKey}
              onBlur={() => setRecording(false)}
              aria-live="polite"
            >
              {recording ? 'Press the new keys… (Esc cancels)' : 'Change shortcut'}
            </button>
            {settings.shortcut !== DEFAULT_SHORTCUT && (
              <button className="btn small ghost" onClick={() => void apply(DEFAULT_SHORTCUT)}>
                Use {displayAccelerator(DEFAULT_SHORTCUT, isMac)}
              </button>
            )}
          </div>
          {message && (
            <p className={message.ok ? 'ok-text' : 'field-error'} role="status">
              {message.text}
            </p>
          )}
          <p className="muted small">The tray menu always opens Panda, even without a shortcut.</p>
        </fieldset>

        <fieldset className="group">
          <legend>Motion</legend>
          {(
            [
              ['system', 'Match my system setting'],
              ['reduce', 'Reduce motion'],
              ['full', 'Full motion']
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="radio">
              <input
                type="radio"
                name="motion"
                value={value}
                checked={settings.motion === value}
                onChange={() => setMotion(value)}
              />
              {label}
            </label>
          ))}
        </fieldset>

        <fieldset className="group">
          <legend>Buddy &amp; panel</legend>
          <label className="check">
            <input
              type="checkbox"
              checked={settings.dismissOnBlur}
              onChange={(e) => void act({ type: 'updateSettings', patch: { dismissOnBlur: e.target.checked } })}
            />
            Close the panel when I click somewhere else
          </label>
          {(snap.platform === 'win32' || isMac) && (
            <label className="check">
              <input
                type="checkbox"
                checked={settings.openAtLogin}
                onChange={(e) => void act({ type: 'updateSettings', patch: { openAtLogin: e.target.checked } })}
              />
              Start Panda when I sign in
            </label>
          )}
          <div className="row">
            <button className="btn small" onClick={() => api.showBuddy(buddyHidden)}>
              {buddyHidden ? 'Show buddy' : 'Hide buddy'}
            </button>
            <button className="btn small ghost" onClick={() => api.resetBuddyPosition()}>
              Put buddy back in the corner
            </button>
          </div>
        </fieldset>

        <fieldset className="group">
          <legend>Your data</legend>
          <p className="muted small">
            Everything stays on this computer, in one file:
            <br />
            <code className="path">{snap.dataFile}</code>
          </p>
          <button className="btn small ghost" onClick={() => api.openDataFolder()}>
            Show data file
          </button>
        </fieldset>
      </div>
    </section>
  )
}
