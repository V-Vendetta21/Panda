// The desktop character: the supplied panda head on a small original chibi body.
// Poses come from main (one source of truth, so voice poses always match the real
// recording/speaking state); blinking, glancing, nods and pats are local flourishes.

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { characterMetrics } from '../../../shared/perch.ts'
import type { PoseName } from '../../../shared/types.ts'
import { useMotion, useSystemReduced } from '../lib/motion.ts'
import { api, useSnapshot } from '../lib/use-panda.ts'
import pandaSrc from '../assets/panda.png'
import baseSrc from '../assets/panda-base.png'
import pupilsSrc from '../assets/panda-pupils.png'
import rig from '../assets/rig.json'
import { Sym } from '../symbols/Symbol.tsx'

const ALPHA_HIT = 60
const DRAG_THRESHOLD = 5
const pupilOrigin = `50% ${(rig.pupils.bottom * 100).toFixed(2)}%`

// Scene coordinates (medium size): 132 × 172, seat line at y = 132.
const HEAD = { x: 14, y: 4, w: 104, h: Math.round((104 * rig.height) / rig.width) }

export function Buddy() {
  const snap = useSnapshot()
  const motion = useMotion(snap?.state.settings.motion)
  const systemReduced = useSystemReduced()
  const reduced = motion === 'reduced'
  const pose: PoseName = snap?.runtime.pose ?? 'idle'
  const size = snap?.state.settings.character.size ?? 'medium'
  const scale = characterMetrics(size).scale
  const [glance, setGlance] = useState({ dx: 0, dy: 0 })
  const [blink, setBlink] = useState(false)
  const headRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<HTMLDivElement>(null)
  const spriteRef = useRef<HTMLImageElement>(null)

  useEffect(() => api.reportSystemMotion(systemReduced), [systemReduced])
  useEffect(() => api.onPointer((p) => setGlance(p)), [])

  // Nod on success, squish on a pat: short, interruptible, skipped in Reduced.
  useEffect(
    () =>
      api.onCue((cue) => {
        const head = headRef.current
        if (!head || reduced) return
        head.getAnimations().forEach((a) => a.id === 'cue' && a.cancel())
        const frames =
          cue === 'nod'
            ? [{ transform: 'none' }, { transform: 'translateY(4px) rotate(-3deg)' }, { transform: 'none' }]
            : [{ transform: 'none' }, { transform: 'scale(1.06, 0.9)' }, { transform: 'scale(0.98, 1.03)' }, { transform: 'none' }]
        const anim = head.animate(frames, { duration: cue === 'nod' ? 320 : 420, easing: 'ease-in-out' })
        anim.id = 'cue'
      }),
    [reduced]
  )

  // Occasional blink (sometimes a lazy double). Off in Reduced and while asleep.
  useEffect(() => {
    if (reduced || pose === 'sleeping') return
    let t: number
    const once = (then: () => void) => {
      setBlink(true)
      t = window.setTimeout(() => {
        setBlink(false)
        then()
      }, 150)
    }
    const schedule = () => {
      t = window.setTimeout(() => {
        if (Math.random() < 0.2) once(() => (t = window.setTimeout(() => once(schedule), 140)))
        else once(schedule)
      }, 3200 + Math.random() * 5200)
    }
    schedule()
    return () => clearTimeout(t)
  }, [reduced, pose])

  // Pointer: tight hit area (opaque panda pixels or the body shapes), drag, click, pat.
  useEffect(() => {
    const img = new Image()
    img.src = pandaSrc
    let alpha: Uint8ClampedArray | null = null
    let w = 0
    let h = 0
    img.onload = () => {
      w = img.naturalWidth
      h = img.naturalHeight
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.drawImage(img, 0, 0)
      alpha = g.getImageData(0, 0, w, h).data
    }
    let interactive = false
    let down: { x: number; y: number; id: number } | null = null
    let dragging = false
    let last = { x: 0, y: 0 }
    let raf = 0
    const pat = { lastX: 0, dir: 0, flips: 0, since: 0, cooldown: 0 }

    const overHead = (x: number, y: number) => {
      const el = spriteRef.current
      if (!el || !alpha) return false
      const r = el.getBoundingClientRect()
      const fx = (x - r.left) / r.width
      const fy = (y - r.top) / r.height
      if (fx < 0 || fy < 0 || fx >= 1 || fy >= 1) return false
      return alpha[(Math.floor(fy * h) * w + Math.floor(fx * w)) * 4 + 3] > ALPHA_HIT
    }
    const overPanda = (x: number, y: number) => {
      if (overHead(x, y)) return true
      const el = document.elementFromPoint(x, y)
      return !!el?.closest('[data-hit]')
    }
    const setInteractive = (v: boolean) => {
      if (v === interactive) return
      interactive = v
      document.body.classList.toggle('hot', v)
      api.setInteractive(v)
    }
    const detectPat = (e: PointerEvent) => {
      // Stroking back and forth across the top of the head, without pressing.
      if (down || !overHead(e.clientX, e.clientY)) return
      const r = spriteRef.current!.getBoundingClientRect()
      if (e.clientY > r.top + r.height * 0.45) return
      const now = performance.now()
      const dx = e.clientX - pat.lastX
      pat.lastX = e.clientX
      if (Math.abs(dx) < 2) return
      const dir = Math.sign(dx)
      if (now - pat.since > 1200) {
        pat.flips = 0
        pat.since = now
      }
      if (pat.dir && dir !== pat.dir) pat.flips++
      pat.dir = dir
      if (pat.flips >= 4 && now > pat.cooldown) {
        pat.flips = 0
        pat.cooldown = now + 2500
        api.buddyPat()
      }
    }
    const onMove = (e: PointerEvent) => {
      last = { x: e.screenX, y: e.screenY }
      if (down && !dragging && Math.hypot(e.screenX - down.x, e.screenY - down.y) > DRAG_THRESHOLD) {
        dragging = true
        document.body.classList.add('dragging')
        api.buddyDrag('start', { x: down.x, y: down.y })
      }
      if (dragging) {
        if (!raf)
          raf = requestAnimationFrame(() => {
            raf = 0
            api.buddyDrag('move', last)
          })
        return
      }
      if (!down) {
        setInteractive(overPanda(e.clientX, e.clientY))
        detectPat(e)
      }
    }
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || !overPanda(e.clientX, e.clientY)) return
      down = { x: e.screenX, y: e.screenY, id: e.pointerId }
      document.body.setPointerCapture(e.pointerId)
    }
    const onUp = (e: PointerEvent) => {
      if (!down || e.pointerId !== down.id) return
      document.body.releasePointerCapture(e.pointerId)
      if (dragging) {
        cancelAnimationFrame(raf)
        raf = 0
        api.buddyDrag('end', { x: e.screenX, y: e.screenY })
      } else api.buddyClick()
      dragging = false
      down = null
      document.body.classList.remove('dragging')
      setInteractive(overPanda(e.clientX, e.clientY))
    }
    const onLeave = () => !down && setInteractive(false)
    const onMenu = (e: MouseEvent) => {
      e.preventDefault()
      if (overPanda(e.clientX, e.clientY)) api.buddyMenu()
    }
    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('pointerup', onUp)
    document.addEventListener('pointercancel', onUp)
    document.addEventListener('mouseleave', onLeave)
    document.addEventListener('contextmenu', onMenu)
    return () => {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('pointerup', onUp)
      document.removeEventListener('pointercancel', onUp)
      document.removeEventListener('mouseleave', onLeave)
      document.removeEventListener('contextmenu', onMenu)
    }
  }, [])

  const eyesClosed = blink || pose === 'sleeping'
  const look = reduced || pose === 'sleeping' ? { dx: 0, dy: 0 } : pose === 'thinking' ? { dx: 0.3, dy: -0.8 } : glance
  const style = { '--s': scale, '--gx': look.dx, '--gy': look.dy } as CSSProperties

  return (
    <div className="stage" data-pose={pose} data-motion={motion} style={style} role="img" aria-label={`Panda, ${pose}`}>
      <div className="scene" ref={sceneRef}>
        <div className="shadow" />
        <svg className="body" viewBox="0 0 132 172" width="132" height="172" aria-hidden="true">
          {/* legs: dangle from the seat line (y = 132) */}
          <g className="leg leg-l" data-hit>
            <path d="M44 122 C42 140 42 152 46 160 C50 167 62 166 63 158 C64 148 62 134 60 122 Z" />
            <ellipse className="pad" cx="53" cy="160" rx="6" ry="3.5" />
          </g>
          <g className="leg leg-r" data-hit>
            <path d="M72 122 C70 134 68 148 69 158 C70 166 82 167 86 160 C90 152 90 140 88 122 Z" />
            <ellipse className="pad" cx="79" cy="160" rx="6" ry="3.5" />
          </g>
          {/* torso: cream belly, marker outline */}
          <path className="torso" data-hit d="M38 96 C30 108 31 128 44 134 C56 139 76 139 88 134 C101 128 102 108 94 96 Z" />
          <path className="belly" d="M52 106 C48 116 50 126 58 129 C63 131 69 131 74 129 C82 126 84 116 80 106 Z" />
          {/* arms: rounded paws */}
          <g className="arm arm-l" data-hit>
            <path d="M42 98 C30 102 26 116 30 124 C34 131 44 128 46 120 C48 112 48 104 42 98 Z" />
          </g>
          <g className="arm arm-r" data-hit>
            <path d="M90 98 C96 104 84 112 86 120 C88 128 98 131 102 124 C106 116 102 102 90 98 Z" />
          </g>
        </svg>
        <div className="head" ref={headRef} style={{ left: HEAD.x, top: HEAD.y, width: HEAD.w, height: HEAD.h }}>
          <div className={`face ${eyesClosed ? 'eyes-closed' : ''}`}>
            <img className="sprite" ref={spriteRef} src={pandaSrc} alt="" draggable={false} />
            <img className="layer base" src={baseSrc} alt="" draggable={false} />
            <img className="layer pupils" src={pupilsSrc} alt="" draggable={false} style={{ transformOrigin: pupilOrigin }} />
          </div>
        </div>
        <div className="fx" aria-hidden="true">
          <span className="zzz">z<span>z</span><span>z</span></span>
          <span className="dots"><Sym name="thinking" size={16} /></span>
          <span className="waves"><Sym name="listening" size={18} /></span>
          <span className="talk-marks"><Sym name="note" size={16} /></span>
          <span className="hearts"><Sym name="win" size={18} /></span>
          <span className="sweat"><Sym name="drop" size={12} /></span>
          <span className="whoosh">| |</span>
        </div>
      </div>
    </div>
  )
}
