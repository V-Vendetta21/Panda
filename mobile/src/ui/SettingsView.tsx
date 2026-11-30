// Settings on a phone: sound, motion, games, the Island's look, permissions, memory and
// privacy. Everything is stored on this device. Platform extras that aren't verified on real
// devices yet (the Android floating Panda, the iPhone Live Activity) are listed as pending.

import { useEffect, useState } from 'react'
import type { MotionPreset, SettingsPatch, Snapshot } from '../../../src/shared/types.ts'
import { Sym } from '../../../src/renderer/src/symbols/Symbol.tsx'
import { api } from '../../../src/renderer/src/lib/use-panda.ts'
import { appVersion } from '../bridge.ts'
import { askNotifyPermission, notifyPermission, type NotifyPermission } from '../core/notify.ts'
import { askVoicePermission, voiceAvailability, type VoiceAvailability } from '../core/voice.ts'

const MOTION: { id: MotionPreset; label: string }[] = [
  { id: 'system', label: 'Follow system' },
  { id: 'full', label: 'Full' },
  { id: 'subtle', label: 'Subtle' },
  { id: 'reduced', label: 'Reduced' }
]

const NOTIFY_TEXT: Record<NotifyPermission, string> = {
  granted: 'On. A finished timer notifies you while Panda is in the background or closed.',
  prompt: 'Not asked yet. Panda asks when you start your first timer.',
  denied: 'Off. Timers still count down and finish in Panda; turn notifications on in system settings to hear about them while away.'
}
const VOICE_TEXT: Record<VoiceAvailability, string> = {
  ready: 'Ready. Panda only listens while you hold Talk.',
  'needs-permission': 'Panda asks for the microphone and speech recognition the first time you hold Talk.',
  denied: 'Off. Allow the microphone and speech recognition for Panda in system settings, or type instead.',
  unavailable: 'Speech recognition isn’t available here. Typing does everything voice does.'
}

export function SettingsView({ snap, platform }: { snap: Snapshot; platform: string }) {
  const s = snap.state.settings
  const set = (patch: SettingsPatch) => void api.act({ type: 'settings.update', patch })
  const [notify, setNotify] = useState<NotifyPermission>('prompt')
  const [voice, setVoice] = useState<VoiceAvailability>('needs-permission')
  const [version, setVersion] = useState('')
  const refresh = () => {
    void notifyPermission().then(setNotify)
    void voiceAvailability().then(setVoice)
  }
  useEffect(() => {
    refresh()
    void appVersion().then(setVersion)
    const on = () => document.visibilityState === 'visible' && refresh()
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])

  return (
    <div className="m-settings">
      <section className="card set-group" aria-labelledby="set-sound">
        <h2 id="set-sound"><Sym name={s.games.sound && !s.quiet ? 'soundOn' : 'muted'} size={18} /> Sound</h2>
        <label className="row-toggle">
          <span>Game and Panda sounds</span>
          <input type="checkbox" role="switch" checked={s.games.sound} onChange={(e) => set({ games: { sound: e.target.checked } })} />
        </label>
        <label className="row-toggle">
          <span>Quiet mode <small>mutes everything</small></span>
          <input type="checkbox" role="switch" checked={s.quiet} onChange={(e) => set({ quiet: e.target.checked })} />
        </label>
        <label className="row-range">
          <span>Volume</span>
          <input type="range" min={0} max={1} step={0.05} value={s.games.volume} onChange={(e) => set({ games: { volume: Number(e.target.value) } })} aria-valuetext={`${Math.round(s.games.volume * 100)} percent`} />
        </label>
      </section>

      <section className="card set-group" aria-labelledby="set-games">
        <h2 id="set-games"><Sym name="games" size={18} /> Games</h2>
        <label className="row-toggle">
          <span>Untimed Ink Catch <small>drops wait for you</small></span>
          <input type="checkbox" role="switch" checked={s.games.untimed} onChange={(e) => set({ games: { untimed: e.target.checked } })} />
        </label>
        <label className="row-toggle">
          <span>Slower Pawprint playback</span>
          <input type="checkbox" role="switch" checked={s.games.slowPlayback} onChange={(e) => set({ games: { slowPlayback: e.target.checked } })} />
        </label>
      </section>

      <section className="card set-group" aria-labelledby="set-look">
        <h2 id="set-look"><Sym name="brush" size={18} /> Look and motion</h2>
        <fieldset className="seg">
          <legend>Motion</legend>
          {MOTION.map((m) => (
            <label key={m.id} className="seg-opt">
              <input type="radio" name="motion" checked={s.motion === m.id} onChange={() => set({ motion: m.id })} />
              <span>{m.label}</span>
            </label>
          ))}
        </fieldset>
        <fieldset className="seg">
          <legend>Surface</legend>
          {(['cream', 'charcoal'] as const).map((v) => (
            <label key={v} className="seg-opt">
              <input type="radio" name="surface" checked={s.island.surface === v} onChange={() => set({ island: { surface: v } })} />
              <span>{v === 'cream' ? 'Cream' : 'Charcoal'}</span>
            </label>
          ))}
        </fieldset>
      </section>

      <section className="card set-group" aria-labelledby="set-perm">
        <h2 id="set-perm"><Sym name="listening" size={18} /> Notifications and voice</h2>
        <div className="perm">
          <div>
            <strong>Timer notifications</strong>
            <p>{NOTIFY_TEXT[notify]}</p>
          </div>
          {notify === 'prompt' && <button className="btn small" onClick={() => void askNotifyPermission().then(setNotify)}>Allow</button>}
        </div>
        <div className="perm">
          <div>
            <strong>Talk to Panda</strong>
            <p>{VOICE_TEXT[voice]}</p>
          </div>
          {voice === 'needs-permission' && <button className="btn small" onClick={() => void askVoicePermission().then(refresh)}>Allow</button>}
        </div>
      </section>

      <section className="card set-group" aria-labelledby="set-memory">
        <h2 id="set-memory"><Sym name="heart" size={18} /> Memory</h2>
        {snap.state.memory.length ? (
          <ul className="memory-list">
            {snap.state.memory.map((m) => (
              <li key={m.id}>
                <span>{m.text}</span>
                <button className="btn small ghost" onClick={() => void api.act({ type: 'memory.forget', id: m.id })} aria-label={`Forget: ${m.text}`}>
                  Forget
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nothing yet. Say or type “remember that …” and Panda keeps it here.</p>
        )}
        <button className="btn small ghost" onClick={() => void api.act({ type: 'chat.clear' })} disabled={!snap.state.chat.messages.length}>
          Clear chat history
        </button>
      </section>

      <section className="card set-group" aria-labelledby="set-device">
        <h2 id="set-device"><Sym name="paw" size={18} /> On this device</h2>
        <p>Chat, timers, notes, memory and settings stay on this {platform === 'ios' ? 'iPhone or iPad' : platform === 'android' ? 'Android device' : 'device'}. Panda has no account and sends nothing anywhere. Games and every built-in action work offline.</p>
        <p className="muted">Open-ended questions to a chat provider are a desktop feature for now.</p>
        <ul className="pending-list">
          {platform !== 'ios' && <li><strong>Floating Panda (Android)</strong> <span className="badge">In development</span></li>}
          {platform !== 'android' && <li><strong>Timer Live Activity (iPhone)</strong> <span className="badge">In development</span></li>}
        </ul>
        <p className="muted small">Panda {version}</p>
      </section>
    </div>
  )
}
