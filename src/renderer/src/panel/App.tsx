import { useCallback, useEffect, useRef, useState } from 'react'
import { displayAccelerator } from '../../../shared/accelerator.ts'
import { notesFor, selectedProject } from '../../../shared/domain.ts'
import type { Action, ActionResult, PanelView, Snapshot } from '../../../shared/types.ts'
import { useReducedMotion } from '../common.ts'
import { BackToIt } from './BackToIt.tsx'
import { Capture } from './Capture.tsx'
import { NotesView } from './NotesView.tsx'
import { ProjectBar } from './ProjectBar.tsx'
import { SettingsView } from './SettingsView.tsx'

const api = window.panda

export type Act = (action: Action) => Promise<ActionResult>

export function App() {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [view, setView] = useState<PanelView>('home')
  const [draft, setDraft] = useState('')
  // Bumped each time the panel is shown or hidden so children can reset transient UI.
  const [shownTick, setShownTick] = useState(0)
  const [hiddenTick, setHiddenTick] = useState(0)
  const [entering, setEntering] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const draftLoaded = useRef(false)
  const reduced = useReducedMotion(snap?.state.settings.motion)

  useEffect(() => {
    void api.getSnapshot().then((s) => {
      if (!s) return
      setSnap(s)
      if (!draftLoaded.current) {
        draftLoaded.current = true
        setDraft(s.state.draft.text)
      }
    })
    const offSnap = api.onSnapshot(setSnap)
    const offShown = api.onPanelShown((e) => {
      setView(e.view)
      setShownTick((t) => t + 1)
      setEntering(true)
      if (e.focusInput && e.view === 'home') {
        requestAnimationFrame(() => {
          const el = inputRef.current
          if (!el) return
          el.focus()
          // put the caret at the end of any kept draft
          el.setSelectionRange(el.value.length, el.value.length)
        })
      }
    })
    const offHidden = api.onPanelHidden(() => setHiddenTick((t) => t + 1))
    return () => {
      offSnap()
      offShown()
      offHidden()
    }
  }, [])

  // Persist the draft shortly after typing stops, so it survives even a crash.
  useEffect(() => {
    if (!draftLoaded.current) return
    const t = setTimeout(() => void api.act({ type: 'saveDraft', text: draft }), 350)
    return () => clearTimeout(t)
  }, [draft])

  // Esc closes the panel unless something inside handled it first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        api.hidePanel()
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setView('notes')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const act: Act = useCallback(async (action) => {
    let res: ActionResult
    try {
      res = await api.act(action)
    } catch {
      res = { ok: false, error: 'Panda couldn’t reach its storage. Your text is still here.' }
    }
    if (res.ok) setSnap(res.snapshot)
    return res
  }, [])

  const focusCapture = useCallback(() => {
    setView('home')
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [])

  if (!snap) return <div className="card loading" />

  const { state } = snap
  const project = selectedProject(state)!
  const notes = notesFor(state, project.id)
  const isMac = snap.platform === 'darwin'

  return (
    <div
      className={`card${entering && !reduced ? ' entering' : ''}`}
      onAnimationEnd={() => setEntering(false)}
      data-reduced={reduced || undefined}
    >
      {!snap.shortcut.registered && view !== 'settings' && (
        <div className="banner" role="alert">
          <span>
            {snap.shortcut.problem ??
              `${displayAccelerator(snap.shortcut.accelerator, isMac)} couldn’t be registered.`}
          </span>
          <button className="btn small" onClick={() => setView('settings')}>
            Choose another
          </button>
        </div>
      )}

      {view === 'settings' ? (
        <SettingsView snap={snap} act={act} onBack={() => setView('home')} />
      ) : (
        <>
          <ProjectBar
            state={state}
            project={project}
            act={act}
            resetTick={hiddenTick}
            onSettings={() => setView('settings')}
            onProjectChanged={focusCapture}
          />
          {view === 'home' ? (
            <>
              <Capture
                ref={inputRef}
                project={project}
                draft={draft}
                setDraft={setDraft}
                act={act}
                hasNextStep={!!project.nextStep}
                isMac={isMac}
                resetTick={shownTick}
              />
              <BackToIt
                project={project}
                notes={notes}
                act={act}
                onAllNotes={() => setView('notes')}
                onFocusCapture={focusCapture}
              />
            </>
          ) : (
            <NotesView project={project} notes={notes} act={act} onBack={focusCapture} resetTick={hiddenTick} />
          )}
        </>
      )}
    </div>
  )
}
