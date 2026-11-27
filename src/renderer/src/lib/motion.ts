// One set of timing tokens for both motion libraries. Each element has one owner for
// its layout animation: Motion Primitives for the island shell, Layerwake CSS inside.
import { useEffect, useState } from 'react'
import type { Transition } from 'motion/react'
import type { EffectiveMotion, MotionPreset } from '../../../shared/types.ts'

const query = '(prefers-reduced-motion: reduce)'

export function useSystemReduced(): boolean {
  const [v, setV] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setV(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return v
}

export function useMotion(pref: MotionPreset | undefined): EffectiveMotion {
  const system = useSystemReduced()
  if (!pref || pref === 'system') return system ? 'reduced' : 'full'
  return pref
}

export const TRANSITIONS: Record<EffectiveMotion, Transition> = {
  full: { type: 'spring', bounce: 0.12, duration: 0.38 },
  subtle: { type: 'tween', ease: [0.2, 0.8, 0.2, 1], duration: 0.16 },
  reduced: { duration: 0 }
}
