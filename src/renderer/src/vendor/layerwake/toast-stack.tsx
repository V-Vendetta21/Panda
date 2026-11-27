// Adapted from Layerwake's ToastStack.
// Panda changes: toasts have a kind (success / error / info) and can be sticky (errors
// stay until dismissed or retried); lifetime is owned by the main process, so a toast
// leaves on its own only by being removed from the list. Optional action button.
import { useState, type CSSProperties } from 'react'
import './toast-stack.css'

export interface Toast {
  id: string
  message: string
  kind?: 'success' | 'error' | 'info'
  action?: { label: string; onClick: () => void }
}

export interface ToastStackProps {
  toasts: Toast[]
  onDismiss: (id: string) => void
  max?: number
  contained?: boolean
  className?: string
}

function ToastItem({ toast, depth, onDismiss }: { toast: Toast; depth: number; onDismiss: (id: string) => void }) {
  const [leaving, setLeaving] = useState(false)
  return (
    <li className="mg-toasts__slot" style={{ '--mg-depth': depth } as CSSProperties}>
      <div
        className="mg-toasts__toast"
        data-kind={toast.kind ?? 'info'}
        data-leaving={leaving}
        role={toast.kind === 'error' ? 'alert' : 'status'}
        onAnimationEnd={() => leaving && onDismiss(toast.id)}
      >
        <span>{toast.message}</span>
        {toast.action ? (
          <button type="button" className="mg-toasts__action" onClick={toast.action.onClick}>
            {toast.action.label}
          </button>
        ) : null}
        <button type="button" className="mg-toasts__close" aria-label={`Dismiss: ${toast.message}`} onClick={() => setLeaving(true)}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </li>
  )
}

export function ToastStack({ toasts, onDismiss, max = 3, contained = false, className = '' }: ToastStackProps) {
  const visible = toasts.slice(-max)
  return (
    <ol className={`mg-toasts ${className}`} data-contained={contained} aria-label="Notifications">
      {visible.map((toast, index) => (
        <ToastItem key={toast.id} toast={toast} depth={visible.length - 1 - index} onDismiss={onDismiss} />
      ))}
    </ol>
  )
}
