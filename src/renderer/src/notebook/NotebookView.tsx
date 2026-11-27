// The Notebook: projects, notes and next steps from the original "Back to it" panel.
// Existing data is preserved and edited through the same validated notebook actions.

import { useCallback, useRef, useState } from 'react'
import { notesFor, selectedProject } from '../../../shared/notebook.ts'
import type { ActionResult, NotebookAction, Snapshot } from '../../../shared/types.ts'
import { api } from '../lib/use-panda.ts'
import { BackToIt } from './BackToIt.tsx'
import { Capture } from './Capture.tsx'
import { NotesView } from './NotesView.tsx'
import { ProjectBar } from './ProjectBar.tsx'
import './notebook.css'

export type Act = (action: NotebookAction) => Promise<ActionResult>

export function NotebookView({ snap, reduced }: { snap: Snapshot; reduced: boolean }) {
  const [view, setView] = useState<'home' | 'notes'>('home')
  const [draft, setDraft] = useState(snap.state.notebook.draft.text)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const act: Act = useCallback(async (action) => {
    try {
      return await api.act({ type: 'notebook', action })
    } catch {
      return { ok: false, error: 'Panda couldn’t reach its storage. Your text is still here.' }
    }
  }, [])
  const setAndSave = (t: string) => {
    setDraft(t)
    void act({ type: 'saveDraft', text: t })
  }
  const focusCapture = useCallback(() => {
    setView('home')
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [])
  const nb = snap.state.notebook
  const project = selectedProject(nb)!
  const notes = notesFor(nb, project.id)
  return (
    <div className="nb-card card" data-reduced={reduced || undefined}>
      {snap.state.migratedFromV1 && (
        <p className="nb-migrated">Your projects, notes and next steps from the earlier Panda are all here.</p>
      )}
      <ProjectBar state={nb} project={project} act={act} resetTick={0} onProjectChanged={focusCapture} />
      {view === 'home' ? (
        <>
          <Capture ref={inputRef} project={project} draft={draft} setDraft={setAndSave} act={act} hasNextStep={!!project.nextStep} isMac={snap.runtime.platform === 'darwin'} resetTick={0} />
          <BackToIt project={project} notes={notes} act={act} onAllNotes={() => setView('notes')} onFocusCapture={focusCapture} />
        </>
      ) : (
        <NotesView project={project} notes={notes} act={act} onBack={focusCapture} resetTick={0} />
      )}
    </div>
  )
}
