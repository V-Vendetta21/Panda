import { useEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react'
import type { Project } from '../../../shared/types.ts'
import type { Act } from './NotebookView.tsx'
import { Sym } from '../symbols/Symbol.tsx'

type Status = { kind: 'saved'; text: string } | { kind: 'error'; text: string; retry: () => void } | { kind: 'hint'; text: string }

interface Props {
  ref: Ref<HTMLTextAreaElement>
  project: Project
  draft: string
  setDraft: (t: string) => void
  act: Act
  hasNextStep: boolean
  isMac: boolean
  resetTick: number
}

export function Capture({ ref, project, draft, setDraft, act, hasNextStep, isMac, resetTick }: Props) {
  const [status, setStatus] = useState<Status | null>(null)
  const [busy, setBusy] = useState(false)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const mod = isMac ? '⌘' : 'Ctrl'

  // A fresh summon shouldn't show a stale "Saved" line (errors stay until resolved).
  useEffect(() => {
    setStatus((s) => (s?.kind === 'error' ? s : null))
  }, [resetTick, project.id])

  useEffect(() => {
    if (status?.kind !== 'saved') return
    const t = setTimeout(() => setStatus(null), 2600)
    return () => clearTimeout(t)
  }, [status])

  async function save(kind: 'note' | 'step') {
    const text = draftRef.current
    if (!text.trim()) {
      setStatus({ kind: 'hint', text: kind === 'note' ? 'Type or paste something first.' : 'Type the next step first.' })
      return
    }
    setBusy(true)
    const res = await act(
      kind === 'note'
        ? { type: 'addNote', projectId: project.id, text }
        : { type: 'setNextStep', projectId: project.id, text }
    )
    setBusy(false)
    if (res.ok) {
      // Only clear if nothing new was typed while saving.
      if (draftRef.current === text) setDraft('')
      setStatus({ kind: 'saved', text: kind === 'note' ? `Saved to ${project.name}` : 'Next step set' })
    } else {
      setStatus({ kind: 'error', text: res.error, retry: () => void save(kind) })
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      void save(e.shiftKey ? 'step' : 'note')
    }
  }

  return (
    <section className="capture" aria-label="Drop a thought">
      <textarea
        ref={ref}
        className="capture-input"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          if (status?.kind === 'hint') setStatus(null)
        }}
        onKeyDown={onKeyDown}
        placeholder="Drop a thought, a link, or a code snippet…"
        aria-label={`Note for ${project.name}`}
        aria-describedby="capture-keys"
        spellCheck
        rows={3}
      />
      <div className="capture-actions">
        <button className="btn primary" onClick={() => void save('note')} disabled={busy}>
          Save note
        </button>
        <button
          className="btn"
          onClick={() => void save('step')}
          disabled={busy}
          title={hasNextStep ? 'Replaces the current next step' : undefined}
        >
          Set next step
        </button>
        <span id="capture-keys" className="keys">
          <kbd>{mod}</kbd>+<kbd>Enter</kbd> saves
        </span>
      </div>
      <div className="status-line" role="status" aria-live="polite">
        {status?.kind === 'saved' && <span className="saved"><Sym name="win" size={14} /> {status.text}</span>}
        {status?.kind === 'hint' && <span className="hint">{status.text}</span>}
        {status?.kind === 'error' && (
          <span className="error">
            {status.text}{' '}
            <button className="btn small" onClick={status.retry} disabled={busy}>
              Retry
            </button>
          </span>
        )}
      </div>
    </section>
  )
}
