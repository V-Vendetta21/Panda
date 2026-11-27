// Adapted from Layerwake's ChatTypingRelay.
// Panda changes: messages carry a status, a per-message `extra` slot (Retry on errors),
// and `typing` reflects a real in-flight request. Scroll follows streaming text.
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import './chat-typing-relay.css'

export interface RelayMessage {
  id: string
  from: string
  text: string
  mine?: boolean
  status?: 'done' | 'streaming' | 'error' | 'cancelled'
  extra?: ReactNode
}

export interface ChatTypingRelayProps {
  messages: RelayMessage[]
  typing: string | null
  label: string
  className?: string
}

export function ChatTypingRelay({ messages, typing, label, className = '' }: ChatTypingRelayProps) {
  const list = useRef<HTMLOListElement>(null)
  const last = messages[messages.length - 1]
  useLayoutEffect(() => {
    const el = list.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length, typing, last?.text])

  return (
    <div className={`mg-chat ${className}`}>
      <ol ref={list} className="mg-chat__list" aria-label={label} tabIndex={0}>
        {messages.map((m) => (
          <li key={m.id} className="mg-chat__msg" data-mine={Boolean(m.mine)} data-status={m.status ?? 'done'}>
            <span className="mg-chat__from">{m.from}</span>
            <span className="mg-chat__bubble">{m.text || (m.status === 'cancelled' ? 'Stopped.' : '')}</span>
            {m.extra}
          </li>
        ))}
        {typing ? (
          <li className="mg-chat__msg mg-chat__msg--typing" aria-label={`${typing} is thinking`}>
            <span className="mg-chat__from">{typing}</span>
            <span className="mg-chat__bubble" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </li>
        ) : null}
      </ol>
      <p className="mg-chat__sr" aria-live="polite">
        {typing ? `${typing} is thinking` : last && last.status !== 'streaming' ? `${last.from}: ${last.text}` : ''}
      </p>
    </div>
  )
}
