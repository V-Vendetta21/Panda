import { useEffect, useState } from 'react'
import type { Snapshot } from '../../../shared/types.ts'

export const api = window.panda

/** The latest snapshot from main (the single source of truth). */
export function useSnapshot(): Snapshot | null {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  useEffect(() => {
    let alive = true
    void api.getSnapshot().then((s) => alive && s && setSnap(s))
    const off = api.onSnapshot((s) => setSnap(s))
    return () => {
      alive = false
      off()
    }
  }, [])
  return snap
}

/** A clock that ticks every `ms` while `on` (used for countdowns). */
export function useNow(on: boolean, ms = 250): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [on, ms])
  return now
}
