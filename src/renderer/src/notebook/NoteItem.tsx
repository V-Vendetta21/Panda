import { useEffect, useRef, useState } from 'react'
import { findLinks } from '../../../shared/notebook.ts'
import type { Note } from '../../../shared/types.ts'
import { hostOf, relativeTime } from '../common.ts'
import type { Act } from './NotebookView.tsx'
import { Sym } from '../symbols/Symbol.tsx'

const api = window.panda

interface Props {
  note: Note
  act: Act
  compact?: boolean
  onPromoted?: () => void
}

const KIND_LABEL: Record<Note['kind'], string> = { text: 'note', link: 'link', code: 'code', done: 'done' }

export function NoteItem({ note, act, compact = false, onPromoted }: Props) {
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [text, setText] = useState(note.text)
  const [flash, setFlash] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const editRef = useRef<HTMLTextAreaElement>(null)
  const links = findLinks(note.text)

  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(null), 1600)
    return () => clearTimeout(t)
  }, [flash])

  useEffect(() => {
    if (editing) requestAnimationFrame(() => editRef.current?.focus())
  }, [editing])

  async function copy() {
    setFlash((await api.copyText(note.text)) ? 'Copied' : 'Couldn’t copy')
  }

  async function saveEdit() {
    const res = await act({ type: 'updateNote', noteId: note.id, text })
    if (res.ok) {
      setEditing(false)
      setError(null)
    } else setError(res.error)
  }

  async function promote() {
    const res = await act({ type: 'promoteNote', noteId: note.id })
    if (res.ok) {
      setFlash('Now your next step')
      onPromoted?.()
    } else setError(res.error)
  }

  async function remove() {
    const res = await act({ type: 'deleteNote', noteId: note.id })
    if (!res.ok) setError(res.error)
  }

  if (editing) {
    return (
      <li className="note editing">
        <textarea
          ref={editRef}
          className="note-edit"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Edit note"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              setEditing(false)
              setText(note.text)
            } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              void saveEdit()
            }
          }}
        />
        {error && <p className="field-error">{error}</p>}
        <div className="note-actions">
          <button className="btn primary small" onClick={() => void saveEdit()}>
            Save
          </button>
          <button
            className="btn small"
            onClick={() => {
              setEditing(false)
              setText(note.text)
              setError(null)
            }}
          >
            Cancel
          </button>
        </div>
      </li>
    )
  }

  const body =
    note.kind === 'code' ? (
      <pre className={`note-text code${compact ? ' clamp' : ''}`}>{note.text}</pre>
    ) : (
      <p className={`note-text${compact ? ' clamp' : ''}${note.kind === 'done' ? ' done' : ''}`}>
        {note.kind === 'done' && <span className="done-mark"><Sym name="win" size={14} /> Done: </span>}
        {note.text}
      </p>
    )

  return (
    <li className={`note kind-${note.kind}`}>
      {body}
      <div className="note-meta">
        <span className={`badge ${note.kind}`}>{KIND_LABEL[note.kind]}</span>
        <time dateTime={new Date(note.createdAt).toISOString()} title={new Date(note.createdAt).toLocaleString()}>
          {relativeTime(note.createdAt)}
          {note.updatedAt > note.createdAt + 1000 ? ' · edited' : ''}
        </time>
        {flash && (
          <span className="flash" role="status">
            {flash}
          </span>
        )}
      </div>
      {error && <p className="field-error">{error}</p>}
      {confirmDelete ? (
        <div className="note-actions confirm" role="group" aria-label="Confirm delete">
          <span>Delete this note?</span>
          <button className="btn danger small" onClick={() => void remove()} autoFocus>
            Delete
          </button>
          <button className="btn small" onClick={() => setConfirmDelete(false)}>
            Keep
          </button>
        </div>
      ) : (
        <div className="note-actions">
          {links.slice(0, compact ? 1 : 4).map((u) => (
            <button
              key={u}
              className="btn small link"
              onClick={() => void api.openExternal(u)}
              title={`Open ${u} in your browser`}
            >
              Open {hostOf(u)} <Sym name="external" size={13} />
            </button>
          ))}
          <button className="btn small ghost" onClick={() => void copy()} aria-label="Copy as plain text">
            Copy
          </button>
          {note.kind !== 'done' && (
            <button className="btn small ghost" onClick={() => void promote()}>
              Make next step
            </button>
          )}
          {!compact && (
            <>
              <button
                className="btn small ghost"
                onClick={() => {
                  setText(note.text)
                  setEditing(true)
                }}
              >
                Edit
              </button>
              <button className="btn small ghost" onClick={() => setConfirmDelete(true)}>
                Delete
              </button>
            </>
          )}
        </div>
      )}
    </li>
  )
}
