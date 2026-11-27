import { useEffect, useRef, useState } from 'react'
import type { Note, Project } from '../../../shared/types.ts'
import { relativeTime } from '../common.ts'
import pandaSrc from '../assets/panda.png'
import type { Act } from './NotebookView.tsx'
import { NoteItem } from './NoteItem.tsx'
import { Sym } from '../symbols/Symbol.tsx'

interface Props {
  project: Project
  notes: Note[]
  act: Act
  onAllNotes: () => void
  onFocusCapture: () => void
}

export function BackToIt({ project, notes, act, onAllNotes, onFocusCapture }: Props) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const editRef = useRef<HTMLTextAreaElement>(null)
  const step = project.nextStep
  const recent = notes.slice(0, 3)
  const isNew = notes.length === 0 && !step

  useEffect(() => {
    setEditing(false)
    setError(null)
  }, [project.id])

  useEffect(() => {
    if (editing) requestAnimationFrame(() => editRef.current?.select())
  }, [editing])

  async function saveStep() {
    const res = await act({ type: 'setNextStep', projectId: project.id, text })
    if (res.ok) {
      setEditing(false)
      setError(null)
    } else setError(res.error)
  }

  async function complete() {
    const res = await act({ type: 'completeNextStep', projectId: project.id })
    if (!res.ok) setError(res.error)
  }

  return (
    <section className="back-to-it" aria-labelledby="bti-title">
      <h2 id="bti-title" className="section-title">
        Back to it
      </h2>

      {isNew ? (
        <div className="empty">
          <img src={pandaSrc} alt="" className="empty-panda" />
          <div>
            <p className="empty-title">Fresh project.</p>
            <p>
              Your first thought goes in the box above.{' '}
              <button className="linklike" onClick={onFocusCapture}>
                Start typing
              </button>
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className={`next-step${step ? ' has-step' : ''}`}>
            <div className="next-step-head">
              <span className="eyebrow">Next step</span>
              {step && !editing && <span className="when">set {relativeTime(step.setAt)}</span>}
            </div>
            {editing ? (
              <>
                <textarea
                  ref={editRef}
                  className="note-edit"
                  value={text}
                  aria-label="Next step"
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      setEditing(false)
                    } else if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      void saveStep()
                    }
                  }}
                />
                {error && <p className="field-error">{error}</p>}
                <div className="note-actions">
                  <button className="btn primary small" onClick={() => void saveStep()}>
                    Save
                  </button>
                  <button className="btn small" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                </div>
              </>
            ) : step ? (
              <>
                <p className="next-step-text">{step.text}</p>
                {error && <p className="field-error">{error}</p>}
                <div className="note-actions">
                  <button className="btn small done-btn" onClick={() => void complete()}>
                    <Sym name="win" size={14} /> Done
                  </button>
                  <button
                    className="btn small ghost"
                    onClick={() => {
                      setText(step.text)
                      setEditing(true)
                    }}
                  >
                    Edit
                  </button>
                </div>
              </>
            ) : (
              <p className="muted">
                No next step yet. Type one above and press <strong>Set next step</strong>, or{' '}
                <button
                  className="linklike"
                  onClick={() => {
                    setText('')
                    setEditing(true)
                  }}
                >
                  write it here
                </button>
                .
              </p>
            )}
          </div>

          {recent.length > 0 && (
            <>
              <h3 className="eyebrow recent-title">Recent notes</h3>
              <ul className="notes compact">
                {recent.map((n) => (
                  <NoteItem key={n.id} note={n} act={act} compact />
                ))}
              </ul>
            </>
          )}
          <button className="btn wide" onClick={onAllNotes}>
            All notes ({notes.length}) <Sym name="forward" size={14} />
          </button>
        </>
      )}
    </section>
  )
}
