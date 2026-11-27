// Adapted from Layerwake's WaveformEqualizer.
// Panda changes: bars follow real, bounded microphone levels (`levels`, 0..1) with
// attack/release smoothing instead of a generated signal. The generated signal is kept
// only behind `simulate`, used by the labelled Settings preview. `reduced` comes from
// Panda's motion setting rather than only the OS query.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { usePlayback } from './shared/use-playback.ts'
import './waveform-equalizer.css'

export interface WaveformEqualizerProps {
  /** Live levels, 0..1, one per band. Ignored when `simulate` is set. */
  levels?: number[]
  /** Settings preview only: a generated sample signal, clearly labelled by the caller. */
  simulate?: boolean
  bars?: number
  paused?: boolean
  reduced?: boolean
  label: string
  className?: string
}

export function WaveformEqualizer({ levels, simulate = false, bars = 16, paused = false, reduced = false, label, className = '' }: WaveformEqualizerProps) {
  const root = useRef<HTMLDivElement>(null)
  const playing = usePlayback(root, paused)
  const count = Math.max(1, Math.min(32, bars))
  const [shown, setShown] = useState(() => Array.from({ length: count }, () => 0.04))
  const target = useRef<number[]>(shown)

  // Real levels: resample whatever band count arrives to `count` bars.
  useEffect(() => {
    if (simulate || !levels?.length) return
    target.current = Array.from({ length: count }, (_, i) => {
      const v = levels[Math.floor((i / count) * levels.length)] ?? 0
      return Math.max(0.04, Math.min(1, v))
    })
    if (reduced) setShown(target.current)
  }, [levels, simulate, count, reduced])

  // Generated sample signal (preview only), as in the Layerwake demo.
  useEffect(() => {
    if (!simulate || !playing) return
    const start = performance.now()
    const tick = () => {
      const t = (performance.now() - start) / 1000
      target.current = Array.from({ length: count }, (_, i) => {
        const base = 0.45 + 0.25 * Math.sin(t * 2.1 + i * 0.5) + 0.15 * Math.sin(t * 5.3 + i * 1.7)
        return Math.max(0.04, Math.min(1, base + (Math.random() - 0.5) * 0.15))
      })
      if (reduced) setShown(target.current)
    }
    tick()
    const timer = window.setInterval(tick, reduced ? 1000 : 110)
    return () => window.clearInterval(timer)
  }, [simulate, playing, count, reduced])

  // Smoothing: rise quickly, fall slowly, so speech reads as speech. Stops when hidden.
  useEffect(() => {
    if (!playing || reduced) return
    let raf = 0
    const step = () => {
      setShown((prev) => prev.map((v, i) => {
        const t = target.current[i] ?? 0.04
        return v + (t - v) * (t > v ? 0.55 : 0.18)
      }))
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing, reduced])

  const average = shown.reduce((a, b) => a + b, 0) / shown.length
  const word = !playing ? 'Paused' : average > 0.55 ? 'Loud' : average > 0.22 ? 'Speaking' : 'Quiet'

  return (
    <div ref={root} className={`mg-eq ${className}`} data-playing={playing} data-reduced={reduced}>
      <div className="mg-eq__bars" aria-hidden="true">
        {shown.map((level, i) => (
          <span key={i} style={{ '--mg-level': level } as CSSProperties} />
        ))}
      </div>
      <p className="mg-eq__status" role="status" aria-label={`${label}: ${word}`}>
        {label}: <strong>{word}</strong>
      </p>
    </div>
  )
}
