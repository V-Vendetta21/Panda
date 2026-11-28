// An interactive stand-in for Panda Island, clearly marked as a demo. It mirrors the app's
// pill → panel → countdown flow with local state only; the countdown uses Layerwake's
// Progress Ring like the app does. Nothing here talks to a real Panda.
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { ProgressRing } from '../layerwake/progress-ring.tsx'
import headSrc from '../assets/panda-head.png'
import { Sym } from './Symbol.tsx'

type Mode = 'pill' | 'open'
const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function IslandDemo({ reduced }: { reduced: boolean }) {
  const [mode, setMode] = useState<Mode>('pill')
  const [timer, setTimer] = useState<{ total: number; endsAt: number; label: string } | null>(null)
  const [now, setNow] = useState(Date.now())
  const [reply, setReply] = useState<string | null>(null)

  useEffect(() => {
    if (!timer) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [timer])

  const left = timer ? timer.endsAt - now : 0
  const done = !!timer && left <= 0
  const pct = timer ? Math.min(100, ((timer.total - Math.max(0, left)) / timer.total) * 100) : 0

  const start = (minutes: number, label: string) => {
    const total = minutes * 60_000
    setTimer({ total, endsAt: Date.now() + total, label })
    setNow(Date.now())
    setReply(`Timer set for ${minutes === 1 ? '1 minute' : `${minutes} minutes`}.`)
    // Like the app: confirm, then fold back into the countdown.
    window.setTimeout(() => setMode('pill'), 1400)
  }
  const transition = reduced ? { duration: 0 } : { type: 'spring' as const, stiffness: 420, damping: 34 }

  return (
    <div className="island-demo" data-mode={mode}>
      <span className="demo-chip static">Interactive demo</span>
      {mode === 'pill' && !timer && <p className="demo-hint">Click the pill to open the Island.</p>}
      <motion.div layout={!reduced} transition={transition} className={`demo-island ${mode}`}>
        {mode === 'pill' ? (
          <motion.button layout="position" type="button" className="demo-pill" onClick={() => setMode('open')} aria-expanded={false} aria-label={timer ? `Countdown ${fmt(left)}. Open the demo Island` : 'Open the demo Island'}>
            <img src={headSrc} alt="" width={22} height={19} />
            {timer && !done ? (
              <>
                <ProgressRing value={pct} label="Demo timer progress" size={20} stroke={3} className="pill-ring">
                  {''}
                </ProgressRing>
                <span className="pill-time">{fmt(left)}</span>
              </>
            ) : done ? (
              <span className="pill-time">
                <Sym name="check" size={15} /> {timer!.label} done
              </span>
            ) : (
              <span>Panda</span>
            )}
          </motion.button>
        ) : (
          <motion.div layout="position" className="demo-panel" role="group" aria-label="Demo Panda Island">
            <div className="demo-panel-head">
              <img src={headSrc} alt="" width={24} height={21} />
              <strong>Panda</strong>
              <span className="mode-pill">Local</span>
              <button type="button" className="icon-btn" onClick={() => setMode('pill')} aria-label="Fold the demo Island">
                <Sym name="close" size={14} />
              </button>
            </div>
            <AnimatePresence initial={false}>
              {reply && (
                <motion.p className="demo-reply" initial={reduced ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <Sym name="chat" size={15} /> {reply}
                </motion.p>
              )}
            </AnimatePresence>
            {timer && !done ? (
              <div className="demo-timer">
                <ProgressRing value={pct} label="Demo timer progress" size={56} stroke={6}>
                  {''}
                </ProgressRing>
                <div>
                  <strong className="demo-time">{fmt(left)}</strong>
                  <span>{timer.label}</span>
                </div>
                <button type="button" className="btn small ghost" onClick={() => (setTimer(null), setReply('Timer cancelled.'))}>
                  Cancel
                </button>
              </div>
            ) : (
              <p className="muted">Try a timer. In the app you can also type or say it.</p>
            )}
            <div className="demo-actions">
              <button type="button" className="btn small" onClick={() => start(1, 'Tea')}>
                1 min tea
              </button>
              <button type="button" className="btn small" onClick={() => start(5, 'Break')}>
                5 min break
              </button>
              <button type="button" className="btn small" onClick={() => start(25, 'Focus')}>
                25 min focus
              </button>
            </div>
          </motion.div>
        )}
      </motion.div>
    </div>
  )
}
