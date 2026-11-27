// The other Settings pages: Character, Voice & chat, Memory, Quick actions, General.

import { useState } from 'react'
import { DEFAULT_MODELS, PROVIDER_LABEL, type AppShortcut, type ChatProvider, type RemoteProvider, type SettingsPatch, type Snapshot } from '../../../shared/types.ts'
import { useSystemReduced } from '../lib/motion.ts'
import { api } from '../lib/use-panda.ts'
import { MotionChooser } from './IslandSettings.tsx'
import { ShortcutField } from './ShortcutField.tsx'

const update = (patch: SettingsPatch) => void api.act({ type: 'settings.update', patch })

export function CharacterSettings({ snap }: { snap: Snapshot }) {
  const c = snap.state.settings.character
  const perch = snap.state.buddy?.perch
  const set = (patch: Partial<typeof c>) => update({ character: patch })
  return (
    <div className="settings-page">
      <h1>Panda</h1>
      <p className="lede">
        Drag Panda onto any window and it sits on the top edge, feet over the side. It follows the window, and hops off if the window closes, minimizes or gets covered.
      </p>
      <fieldset className="group">
        <legend>Where Panda is</legend>
        <p>{perch ? <>Sitting on <strong>{perch.title || 'a window'}</strong>.</> : 'On the desktop.'}</p>
        <p className="muted small">Window edges come from: {snap.runtime.geometry}.</p>
        <div className="row">
          <button className="btn small" onClick={() => api.showBuddy(c.hidden)}>{c.hidden ? 'Show Panda' : 'Hide Panda'}</button>
          <button className="btn small ghost" onClick={() => api.resetBuddy()}>Put Panda back in the corner</button>
        </div>
      </fieldset>
      <fieldset className="group">
        <legend>Size</legend>
        <div className="seg" role="radiogroup" aria-label="Mascot size">
          {(['small', 'medium', 'large'] as const).map((v) => (
            <button key={v} role="radio" aria-checked={c.size === v} className={c.size === v ? 'on' : ''} onClick={() => set({ size: v })}>
              {v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="group">
        <legend>Behavior</legend>
        <label className="check">
          <input type="checkbox" checked={c.clickThrough} onChange={(e) => set({ clickThrough: e.target.checked })} />
          Click-through: Panda ignores the mouse completely (use the tray or shortcuts to reach it)
        </label>
        <label className="check">
          <input type="checkbox" checked={c.glance} onChange={(e) => set({ glance: e.target.checked })} />
          Glance at the pointer now and then
        </label>
        <label className="check">
          <input type="checkbox" checked={c.hideInFullscreen} onChange={(e) => set({ hideInFullscreen: e.target.checked })} />
          Hide Panda while a full-screen app is in front
        </label>
        <p className="muted small">Pat Panda by stroking the top of its head with the pointer. Say “rock paper scissors” for a game.</p>
      </fieldset>
      <fieldset className="group">
        <legend>Naps and surprises</legend>
        <div className="row">
          <span className="label">Fall asleep after</span>
          <div className="seg" role="radiogroup" aria-label="Fall asleep after">
            {([2, 5, 10, 30, 0] as const).map((v) => (
              <button key={v} role="radio" aria-checked={c.sleepAfterMin === v} className={c.sleepAfterMin === v ? 'on' : ''} onClick={() => set({ sleepAfterMin: v })}>
                {v === 0 ? 'Never' : `${v} min`}
              </button>
            ))}
          </div>
        </div>
        <p className="muted small">
          Left alone, Panda yawns, stretches and dozes off. Click it to wake it up (it won’t be happy about it); pat it while it sleeps for a sleepy smile.
        </p>
        <div className="row">
          <button className="btn small" disabled={c.hidden} onClick={() => api.surprise()}>
            Surprise me
          </button>
          <span className="muted small">Also in Panda’s right-click menu. A click on Panda mid-surprise makes it giggle; dragging it stops the surprise.</span>
        </div>
      </fieldset>
    </div>
  )
}

export function VoiceChatSettings({ snap }: { snap: Snapshot }) {
  const s = snap.state.settings
  const r = snap.runtime
  return (
    <div className="settings-page">
      <h1>Voice &amp; chat</h1>
      <fieldset className="group">
        <legend>Talking</legend>
        <ShortcutField which="talk" label="Hold to talk" status={r.shortcuts.talk} isMac={r.platform === 'darwin'} />
        <p className="muted small">Hold the shortcut (or the Hold to talk button) while you speak; let go to send. A quick tap starts recording until you press it again.</p>
        <p>
          Speech-to-text: <strong>{r.voice.engine}</strong>.{' '}
          {r.voice.engineReady ? <span className="ok-pill">Ready</span> : r.voice.error ? <span className="warn-pill">{r.voice.error}</span> : <span className="muted">Loading…</span>}
        </p>
        <p className="muted small">Audio is transcribed on this computer and never sent anywhere. Only the resulting text enters the chat.</p>
        <label className="check">
          <input type="checkbox" checked={s.voice.speakReplies} onChange={(e) => update({ voice: { speakReplies: e.target.checked } })} />
          Speak Panda’s replies aloud (uses this computer’s voices)
        </label>
      </fieldset>
      <fieldset className="group">
        <legend>Chat</legend>
        <ProviderSettings snap={snap} />
        <div className="row">
          <button className="btn small ghost" onClick={() => void api.act({ type: 'chat.clear' })} disabled={!snap.state.chat.messages.length}>
            Clear chat history
          </button>
          <span className="muted small">{snap.state.chat.messages.length} messages kept. Memory is separate.</span>
        </div>
      </fieldset>
    </div>
  )
}

export function MemorySettings({ snap }: { snap: Snapshot }) {
  const list = snap.state.memory
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const run = async (a: Parameters<typeof api.act>[0]) => {
    const r = await api.act(a)
    setError(r.ok ? null : r.error)
    return r.ok
  }
  return (
    <div className="settings-page">
      <h1>Memory</h1>
      <p className="lede">Panda remembers only what you ask it to (“remember that …”). Everything is stored on this computer. Chat history is separate.</p>
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await run({ type: 'memory.add', text: draft })) setDraft('')
        }}
      >
        <input className="textfield grow" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add something to remember" aria-label="New memory" />
        <button className="btn small primary" disabled={!draft.trim()}>Remember</button>
      </form>
      {error && <p className="field-error" role="alert">{error}</p>}
      {list.length === 0 ? (
        <p className="muted">Nothing yet.</p>
      ) : (
        <ul className="memory-list">
          {list.map((m) => (
            <li key={m.id}>
              {editing === m.id ? (
                <form
                  className="row"
                  onSubmit={async (e) => {
                    e.preventDefault()
                    if (await run({ type: 'memory.update', id: m.id, text })) setEditing(null)
                  }}
                >
                  <input className="textfield grow" value={text} onChange={(e) => setText(e.target.value)} aria-label="Edit memory" autoFocus />
                  <button className="btn small primary">Save</button>
                  <button type="button" className="btn small ghost" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (
                <>
                  <span className="grow">{m.text}</span>
                  <button className="btn small ghost" onClick={() => { setEditing(m.id); setText(m.text) }}>Edit</button>
                  <button className="btn small ghost" onClick={() => void run({ type: 'memory.forget', id: m.id })} aria-label={`Forget: ${m.text}`}>Forget</button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function AppsSettings({ snap }: { snap: Snapshot }) {
  const apps = snap.state.settings.apps
  const [name, setName] = useState('')
  const [path, setPath] = useState('')
  const save = (next: AppShortcut[]) => update({ apps: next })
  return (
    <div className="settings-page">
      <h1>Quick actions</h1>
      <p className="lede">Apps Panda may open when you ask (“open VS Code”) or tap a tile. Panda always asks you to confirm before launching anything, and only opens paths on this list.</p>
      <form
        className="app-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim() || !path.trim()) return
          save([...apps, { id: `app-${Date.now().toString(36)}`, name: name.trim(), path: path.trim() }])
          setName('')
          setPath('')
        }}
      >
        <input className="textfield" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. VS Code" aria-label="App name" />
        <input className="textfield grow" value={path} onChange={(e) => setPath(e.target.value)} placeholder="C:\\Users\\you\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe" aria-label="App path" spellCheck={false} />
        <button className="btn small primary" disabled={!name.trim() || !path.trim()}>Add</button>
      </form>
      {apps.length === 0 ? (
        <p className="muted">No apps yet.</p>
      ) : (
        <ul className="memory-list">
          {apps.map((a) => (
            <li key={a.id}>
              <span className="grow">
                <strong>{a.name}</strong> <span className="muted small path">{a.path}</span>
              </span>
              <button className="btn small ghost" onClick={() => save(apps.filter((x) => x.id !== a.id))} aria-label={`Remove ${a.name}`}>Remove</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function GeneralSettings({ snap }: { snap: Snapshot }) {
  const s = snap.state.settings
  const systemReduced = useSystemReduced()
  return (
    <div className="settings-page">
      <h1>General</h1>
      <fieldset className="group">
        <legend>Shortcuts</legend>
        <ShortcutField which="island" label="Open the island" status={snap.runtime.shortcuts.island} isMac={snap.runtime.platform === 'darwin'} />
        <ShortcutField which="talk" label="Hold to talk" status={snap.runtime.shortcuts.talk} isMac={snap.runtime.platform === 'darwin'} />
      </fieldset>
      <fieldset className="group">
        <legend>Motion</legend>
        <MotionChooser value={s.motion} systemReduced={systemReduced} />
      </fieldset>
      <fieldset className="group">
        <legend>Quiet &amp; startup</legend>
        <label className="check">
          <input type="checkbox" checked={s.quiet} onChange={(e) => update({ quiet: e.target.checked })} />
          Quiet mode: no sounds, no spoken replies, no system notifications
        </label>
        {(snap.runtime.platform === 'win32' || snap.runtime.platform === 'darwin') && (
          <label className="check">
            <input type="checkbox" checked={s.openAtLogin} onChange={(e) => update({ openAtLogin: e.target.checked })} />
            Start Panda when I sign in
          </label>
        )}
      </fieldset>
      <fieldset className="group">
        <legend>Your data</legend>
        <p className="muted small">
          Everything stays on this computer, in one file:
          <br />
          <code className="path">{snap.runtime.dataFile}</code>
        </p>
        <button className="btn small ghost" onClick={() => api.openDataFolder()}>Show data file</button>
      </fieldset>
    </div>
  )
}

const PROVIDERS: ChatProvider[] = ['local', 'claude', 'openai', 'groq', 'custom']
const KEY_HINT: Record<RemoteProvider, { placeholder: string; where: string; company: string }> = {
  claude: { placeholder: 'sk-ant-…', where: 'console.anthropic.com', company: 'Anthropic' },
  openai: { placeholder: 'sk-…', where: 'platform.openai.com', company: 'OpenAI' },
  groq: { placeholder: 'gsk_…', where: 'console.groq.com', company: 'Groq' },
  custom: { placeholder: 'API key', where: 'your provider', company: 'the server at the base URL' }
}

/** Pick who answers open-ended questions, and keep one API key per provider. */
function ProviderSettings({ snap }: { snap: Snapshot }) {
  const s = snap.state.settings
  const r = snap.runtime
  const p = s.chat.provider
  const [key, setKey] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [testing, setTesting] = useState(false)
  const [models, setModels] = useState<Partial<Record<RemoteProvider, string[]>>>({})
  const [baseUrl, setBaseUrl] = useState(s.chat.customBaseUrl)
  const choose = (v: ChatProvider) => {
    setKey('')
    setMsg(null)
    update({ chat: { provider: v } })
  }
  return (
    <>
      <div className="seg wrap" role="radiogroup" aria-label="Chat provider">
        {PROVIDERS.map((v) => (
          <button key={v} role="radio" aria-checked={p === v} className={p === v ? 'on' : ''} onClick={() => choose(v)}>
            {v === 'local' ? 'Local only' : PROVIDER_LABEL[v]}
            {v !== 'local' && r.keys[v] && <span className="key-dot" aria-label="key saved" />}
          </button>
        ))}
      </div>
      <p className="muted small">
        Timers, memory, notes, apps and the games always run on this computer.{' '}
        {p === 'local'
          ? 'In Local only mode nothing leaves this computer and no account is needed.'
          : `Other questions go to ${KEY_HINT[p].company} along with this conversation, and your memory only if you tick “share memory” in the composer. Without a saved key Panda stays local.`}
      </p>
      {p !== 'local' && (
        <>
          {p === 'custom' && (
            <label className="field">
              Base URL (OpenAI-compatible, for example a local server or another provider)
              <input
                className="textfield"
                value={baseUrl}
                placeholder="https://api.example.com/v1"
                spellCheck={false}
                onChange={(e) => setBaseUrl(e.target.value)}
                onBlur={() => update({ chat: { customBaseUrl: baseUrl.trim() } })}
                aria-invalid={!!baseUrl && !/^https?:\/\/[^\s]+$/.test(baseUrl.trim())}
              />
            </label>
          )}
          <div className="row">
            <span className="label">{PROVIDER_LABEL[p]} API key</span>
            {r.keys[p] ? (
              <>
                <span className="ok-pill">Saved securely</span>
                <button
                  className="btn small ghost"
                  onClick={async () => {
                    await api.clearKey(p)
                    setMsg({ ok: true, text: 'Key removed.' })
                  }}
                >
                  Remove key
                </button>
              </>
            ) : (
              <form
                className="row"
                onSubmit={async (e) => {
                  e.preventDefault()
                  if (!key) return
                  const res = await api.saveKey(p, key)
                  setKey('')
                  setMsg(res.ok ? { ok: true, text: 'Key saved with your system’s credential protection.' } : { ok: false, text: res.error ?? 'Couldn’t save the key.' })
                }}
              >
                <input
                  type="password"
                  className="textfield"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder={KEY_HINT[p].placeholder}
                  aria-label={`${PROVIDER_LABEL[p]} API key`}
                  autoComplete="off"
                />
                <button className="btn small primary" disabled={!key}>
                  Save
                </button>
              </form>
            )}
          </div>
          <p className="muted small">Get a key at {KEY_HINT[p].where}. Each provider keeps its own key; switching providers never deletes one.</p>
          {!r.secureStorage && <p className="warn-box">This system has no secure credential store, so Panda won’t save an API key here.</p>}
          <label className="field">
            Model
            <input
              className="textfield"
              list={`models-${p}`}
              value={s.chat.models[p]}
              placeholder={DEFAULT_MODELS[p] || 'model name'}
              onChange={(e) => update({ chat: { models: { ...s.chat.models, [p]: e.target.value.trim() } } })}
              spellCheck={false}
            />
            <datalist id={`models-${p}`}>
              {(models[p] ?? []).map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
          <div className="row">
            <button
              className="btn small"
              disabled={!r.keys[p] || testing}
              onClick={async () => {
                setTesting(true)
                const res = await api.testProvider(p)
                setTesting(false)
                if (res.models?.length) setModels((m) => ({ ...m, [p]: res.models }))
                setMsg({ ok: res.ok, text: res.message })
              }}
            >
              {testing ? 'Testing…' : 'Test connection'}
            </button>
          </div>
        </>
      )}
      {msg && (
        <p className={msg.ok ? 'ok-text' : 'field-error'} role="status">
          {msg.text}
        </p>
      )}
    </>
  )
}
