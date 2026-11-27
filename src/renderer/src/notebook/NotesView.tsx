import { useEffect, useMemo, useRef, useState } from 'react'
import { searchNotes } from '../../../shared/notebook.ts'
import type { Note, Project } from '../../../shared/types.ts'
import type { Act } from './NotebookView.tsx'
import { NoteItem } from './NoteItem.tsx'
import { Sym } from '../symbols/Symbol.tsx'

interface Props {
  project: Project
  notes: Note[]
  act: Act
  onBack: () => void
  resetTick: number
}

export function NotesView({ project, notes, act, onBack, resetTick }: Props) {
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const shown = useMemo(() => searchNotes(notes, query), [notes, query])

  useEffect(() => {
    requestAnimationFrame(() => searchRef.current?.focus())
  }, [project.id])
  useEffect(() => setQuery(''), [resetTick, project.id])

  return (
    <section className="notes-view" aria-labelledby="notes-title">
      <div className="view-head">
        <button className="btn small ghost" onClick={onBack}>
          <Sym name="back" size={14} /> Back to it
        </button>
        <h2 id="notes-title" className="section-title">
          All notes
        </h2>
      </div>
      <div className="search">
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.preventDefault()
              setQuery('')
            }
          }}
          placeholder={`Search ${project.name}`}
          aria-label={`Search notes in ${project.name}`}
        />
        <span className="count" aria-live="polite">
          {query ? `${shown.length} of ${notes.length}` : `${notes.length} note${notes.length === 1 ? '' : 's'}`}
        </span>
      </div>
      {notes.length === 0 ? (
        <p className="muted pad">
          Nothing saved in {project.name} yet.{' '}
          <button className="linklike" onClick={onBack}>
            Drop your first thought
          </button>
        </p>
      ) : shown.length === 0 ? (
        <p className="muted pad">No notes match “{query}”.</p>
      ) : (
        <ul className="notes">
          {shown.map((n) => (
            <NoteItem key={n.id} note={n} act={act} />
          ))}
        </ul>
      )}
    </section>
  )
}
