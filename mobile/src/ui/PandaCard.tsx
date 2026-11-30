// The Home card: the Stickified Panda lounging on a sheet of paper. Tap and it nods, stroke
// its head and it leans into the pat, drag it and it dangles from your finger, then drops
// back onto the paper when you let go. Reduced Motion keeps the reactions as still poses.

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { sounds } from '../../../src/renderer/src/games/sound.ts'
import headSrc from '../assets/panda-head.png'
import type { EffectiveMotion } from '../../../src/shared/types.ts'

export type Reaction = 'lounge' | 'nod' | 'pat' | 'held' | 'drop' | 'happy' | 'listening'

const LINES: Record<Reaction, string> = {
  lounge: 'Panda is lounging on the paper.',
  nod: 'Panda nods at you.',
  pat: 'Panda leans into the pat.',
  held: 'Panda dangles from your finger.',
  drop: 'Panda flops back onto the paper.',
  happy: 'Panda throws its arms up.',
  listening: 'Panda is listening.'
}

export function PandaCard({ motion, cue, listening }: { motion: EffectiveMotion; cue: { kind: 'nod' | 'happy'; at: number } | null; listening: boolean }) {
  const [reaction, setReaction] = useState<Reaction>('lounge')
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const gesture = useRef<{ id: number; x: number; y: number; lastX: number; moved: number; strokes: number; lastDir: number; dragging: boolean; at: number } | null>(null)
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reduced = motion === 'reduced'

  const react = (r: Reaction, ms = 1200) => {
    setReaction(r)
    if (settle.current) clearTimeout(settle.current)
    settle.current = setTimeout(() => setReaction('lounge'), ms)
  }
  useEffect(() => () => void (settle.current && clearTimeout(settle.current)), [])
  useEffect(() => {
    if (cue) react(cue.kind, cue.kind === 'happy' ? 2200 : 900)
  }, [cue])

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* a pointer that already ended */
    }
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, moved: 0, strokes: 0, lastDir: 0, dragging: false, at: Date.now() }
  }
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const g = gesture.current
    if (!g || g.id !== e.pointerId) return
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    g.moved = Math.max(g.moved, Math.hypot(dx, dy))
    // A downward pull past the threshold picks Panda up; side-to-side strokes are pats.
    if (!g.dragging && dy > 28 && Math.abs(dy) > Math.abs(dx)) {
      g.dragging = true
      setReaction('held')
      if (settle.current) clearTimeout(settle.current)
    }
    if (g.dragging) {
      const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v))
      setOffset({ x: clamp(dx, 90), y: clamp(dy, 120) })
      return
    }
    // Direction from the pointer's own positions (WebKit leaves movementX at 0 on pointer events).
    const step = e.clientX - g.lastX
    if (Math.abs(step) < 3) return
    g.lastX = e.clientX
    const dir = Math.sign(step)
    if (dir !== g.lastDir && Math.abs(dx) > 6) {
      g.lastDir = dir
      g.strokes++
      if (g.strokes >= 2 && reaction !== 'pat') {
        react('pat', 1400)
        sounds.play('panda-nod')
      }
    }
  }
  const up = (e: PointerEvent<HTMLButtonElement>) => {
    const g = gesture.current
    gesture.current = null
    if (!g || g.id !== e.pointerId) return
    if (g.dragging) {
      setOffset({ x: 0, y: 0 })
      react('drop', 700)
      sounds.play('paper-open')
      return
    }
    if (g.strokes >= 2) return react('pat', 900)
    if (g.moved < 10) {
      react('nod', 800)
      sounds.play('panda-nod')
    }
  }
  const cancel = () => {
    gesture.current = null
    setOffset({ x: 0, y: 0 })
    setReaction('lounge')
  }

  const shown: Reaction = listening && reaction === 'lounge' ? 'listening' : reaction
  return (
    <div className="panda-card card" data-reduced={reduced || undefined}>
      <div className="paper-sheet" aria-hidden="true" />
      <button
        className="panda-touch"
        data-reaction={shown}
        style={{ transform: `translate(${offset.x}px, ${offset.y}px) rotate(${offset.x / 9}deg)` }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            react('nod', 800)
          }
        }}
        aria-label="Panda. Tap to say hi, stroke to pat, pull down to pick it up."
      >
        <svg className="panda-body" viewBox="0 0 132 172" width="132" height="172" aria-hidden="true">
          <g className="leg leg-l">
            <path d="M44 122 C42 140 42 152 46 160 C50 167 62 166 63 158 C64 148 62 134 60 122 Z" />
            <ellipse className="pad" cx="53" cy="160" rx="6" ry="3.5" />
          </g>
          <g className="leg leg-r">
            <path d="M72 122 C70 134 68 148 69 158 C70 166 82 167 86 160 C90 152 90 140 88 122 Z" />
            <ellipse className="pad" cx="79" cy="160" rx="6" ry="3.5" />
          </g>
          <path className="torso" d="M38 96 C30 108 31 128 44 134 C56 139 76 139 88 134 C101 128 102 108 94 96 Z" />
          <path className="belly" d="M52 106 C48 116 50 126 58 129 C63 131 69 131 74 129 C82 126 84 116 80 106 Z" />
          <g className="arm arm-l">
            <path d="M42 98 C30 102 26 116 30 124 C34 131 44 128 46 120 C48 112 48 104 42 98 Z" />
          </g>
          <g className="arm arm-r">
            <path d="M90 98 C96 104 84 112 86 120 C88 128 98 131 102 124 C106 116 102 102 90 98 Z" />
          </g>
        </svg>
        <img className="panda-head" src={headSrc} alt="" width={104} height={90} draggable={false} />
      </button>
      <p className="panda-line" aria-live="polite">{LINES[shown]}</p>
    </div>
  )
}
