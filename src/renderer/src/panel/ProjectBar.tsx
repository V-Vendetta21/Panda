import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { PersistedState, Project } from '../../../shared/types.ts'
import type { Act } from './App.tsx'

type Mode = 'closed' | 'list' | 'new' | 'rename'

interface Props {
  state: PersistedState
  project: Project
  act: Act
  resetTick: number
  onSettings: () => void
  onProjectChanged: () => void
}

export function ProjectBar({ state, project, act, resetTick, onSettings, onProjectChanged }: Props) {
  const [mode, setMode] = useState<Mode>('closed')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => setMode('closed'), [resetTick])

  useEffect(() => {
    if (mode === 'list') {
      const i = Math.max(0, state.projects.findIndex((p) => p.id === project.id))
      setActive(i)
      requestAnimationFrame(() => listRef.current?.querySelectorAll<HTMLElement>('[role=option]')[i]?.focus())
    }
    if (mode === 'new' || mode === 'rename') requestAnimationFrame(() => inputRef.current?.select())
  }, [mode])

  // Close the list when focus leaves it.
  useEffect(() => {
    if (mode !== 'list') return
    const onDown = (e: MouseEvent) => {
      if (!listRef.current?.contains(e.target as Node) && e.target !== triggerRef.current) setMode('closed')
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [mode])

  const close = (refocus = true) => {
    setMode('closed')
    setError(null)
    if (refocus) requestAnimationFrame(() => triggerRef.current?.focus())
  }

  async function choose(p: Project) {
    setMode('closed')
    if (p.id !== project.id) await act({ type: 'selectProject', projectId: p.id })
    onProjectChanged()
  }

  async function submitName() {
    const res =
      mode === 'new'
        ? await act({ type: 'createProject', name })
        : await act({ type: 'renameProject', projectId: project.id, name })
    if (!res.ok) {
      setError(res.error)
      return
    }
    const created = mode === 'new'
    setMode('closed')
    setError(null)
    if (created) onProjectChanged()
    else requestAnimationFrame(() => triggerRef.current?.focus())
  }

  function onListKey(e: KeyboardEvent) {
    const items = listRef.current?.querySelectorAll<HTMLElement>('[role=option], .menu-action')
    if (!items) return
    const n = items.length
    let next = active
    if (e.key === 'ArrowDown') next = (active + 1) % n
    else if (e.key === 'ArrowUp') next = (active - 1 + n) % n
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = n - 1
    else if (e.key === 'Escape') {
      e.preventDefault()
      close()
      return
    } else if (e.key === 'Tab') {
      setMode('closed')
      return
    } else return
    e.preventDefault()
    setActive(next)
    items[next]?.focus()
  }

  if (mode === 'new' || mode === 'rename') {
    return (
      <form
        className="project-bar editing"
        onSubmit={(e) => {
          e.preventDefault()
          void submitName()
        }}
      >
        <label className="eyebrow" htmlFor="project-name">
          {mode === 'new' ? 'New project' : 'Rename project'}
        </label>
        <div className="row">
          <input
            id="project-name"
            ref={inputRef}
            value={name}
            maxLength={80}
            onChange={(e) => {
              setName(e.target.value)
              setError(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                close()
              }
            }}
            placeholder="Project name"
            aria-invalid={!!error}
            aria-describedby={error ? 'project-name-error' : undefined}
          />
          <button type="submit" className="btn primary small">
            {mode === 'new' ? 'Create' : 'Save'}
          </button>
          <button type="button" className="btn small" onClick={() => close()}>
            Cancel
          </button>
        </div>
        {error && (
          <p id="project-name-error" className="field-error" role="alert">
            {error}
          </p>
        )}
      </form>
    )
  }

  return (
    <div className="project-bar">
      <div className="project-picker">
        <span className="eyebrow" id="project-label">
          Project
        </span>
        <button
          ref={triggerRef}
          className="project-trigger"
          aria-haspopup="listbox"
          aria-expanded={mode === 'list'}
          aria-labelledby="project-label project-current"
          onClick={() => setMode(mode === 'list' ? 'closed' : 'list')}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setMode('list')
            }
          }}
        >
          <span id="project-current" className="project-name">
            {project.name}
          </span>
          <span className="chev" aria-hidden>
            ▾
          </span>
        </button>
        {mode === 'list' && (
          <div className="menu" ref={listRef} onKeyDown={onListKey}>
            <div role="listbox" aria-label="Projects" className="menu-list">
              {state.projects.map((p, i) => (
                <button
                  key={p.id}
                  role="option"
                  aria-selected={p.id === project.id}
                  tabIndex={i === active ? 0 : -1}
                  className="menu-item"
                  onClick={() => void choose(p)}
                >
                  <span className="tick" aria-hidden>
                    {p.id === project.id ? '●' : ''}
                  </span>
                  {p.name}
                </button>
              ))}
            </div>
            <div className="menu-sep" />
            <button
              className="menu-item menu-action"
              tabIndex={-1}
              onClick={() => {
                setName('')
                setMode('new')
              }}
            >
              + New project
            </button>
            <button
              className="menu-item menu-action"
              tabIndex={-1}
              onClick={() => {
                setName(project.name)
                setMode('rename')
              }}
            >
              Rename “{project.name}”
            </button>
          </div>
        )}
      </div>
      <div className="bar-icons">
        <button className="icon-btn" onClick={onSettings} aria-label="Settings" title="Settings">
          <svg viewBox="0 0 20 20" aria-hidden>
            <path d="M10 6.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4Zm7 4.3v-2.2l-2-.4a5.6 5.6 0 0 0-.6-1.4l1.1-1.7-1.6-1.6-1.7 1.1a5.6 5.6 0 0 0-1.4-.6L10.4 2H8.6l-.4 2.3c-.5.1-1 .3-1.4.6L5.1 3.8 3.5 5.4l1.1 1.7c-.3.4-.5.9-.6 1.4l-2 .4v2.2l2 .4c.1.5.3 1 .6 1.4l-1.1 1.7 1.6 1.6 1.7-1.1c.4.3.9.5 1.4.6l.4 2.3h1.8l.4-2.3c.5-.1 1-.3 1.4-.6l1.7 1.1 1.6-1.6-1.1-1.7c.3-.4.5-.9.6-1.4l2-.4Z" />
          </svg>
        </button>
        <button className="icon-btn" onClick={() => window.panda.hidePanel()} aria-label="Close (Esc)" title="Close (Esc)">
          <svg viewBox="0 0 20 20" aria-hidden>
            <path d="M5 5l10 10M15 5L5 15" />
          </svg>
        </button>
      </div>
    </div>
  )
}
