// The desktop character: the supplied panda head on a small original chibi body.
// Poses come from main (one source of truth, so voice poses always match the real
// recording/speaking state); blinking, glancing, nods and pats are local flourishes.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { characterMetrics } from '../../../shared/perch.ts'
import type { PoseName } from '../../../shared/types.ts'
import { useMotion, useSystemReduced } from '../lib/motion.ts'
import { api, useSnapshot } from '../lib/use-panda.ts'
import pandaSrc from '../assets/panda.png'
import baseSrc from '../assets/panda-base.png'
import pupilsSrc from '../assets/panda-pupils.png'
import rig from '../assets/rig.json'
import { Sym } from '../symbols/Symbol.tsx'
import { locate, NORMAL_STAGE, pathAngle, type Stage, type StuntPlan } from '../../../shared/stunts.ts'
import { sounds, type Cue } from '../games/sound.ts'
import { BackProps, FrontProps, MidProps } from './stunt-props.tsx'

/** Sounds on each stunt phase: [cue, delay ms, gain]. Bundled files only; game sound settings apply. */
const PHASE_SOUNDS: Record<string, [Cue, number, number][]> = {
  'backflip:crouch': [['tile-flip', 0, 0.5]],
  'backflip:leap': [['paper-open', 0, 0.8]],
  'backflip:land': [['stamp-2', 0, 0.8]],
  'backflip:tada': [['clear', 80, 0.7]],
  'bamboo:hopdown': [['paper-open', 0, 0.5]],
  'bamboo:grow': [['tile-flip', 0, 0.6], ['bamboo-tap', 500, 0.4]],
  'bamboo:tug': [['bamboo-tap', 150, 0.5], ['bamboo-tap', 680, 0.55], ['bamboo-tap', 1200, 0.6]],
  'bamboo:snap': [['stamp-4', 0, 0.8], ['stamp-1', 260, 0.6]],
  'bamboo:munch': [['bamboo-tap', 300, 0.45], ['bamboo-tap', 1400, 0.45], ['bamboo-tap', 2500, 0.45], ['bamboo-tap', 3600, 0.45]],
  'bamboo:content': [['panda-nod', 200, 0.7]],
  'rocket:board': [['paper-open', 150, 0.6], ['stamp-2', 700, 0.6]],
  'rocket:countdown': [['stamp-3', 0, 0.6], ['stamp-3', 630, 0.6], ['stamp-4', 1260, 0.7]],
  'rocket:launch': [['ink-catch', 0, 0.8], ['paper-open', 120, 0.9]],
  'rocket:sputter': [['miss', 0, 0.7], ['miss', 450, 0.5]],
  'rocket:eject': [['stamp-1', 0, 0.8], ['paper-open', 120, 0.6]],
  'rocket:land': [['stamp-2', 0, 0.8]],
  'rocket:dizzy': [['panda-nod', 300, 0.6]],
  'roll:hopdown': [['paper-open', 0, 0.5]],
  'roll:tuck': [['tile-flip', 0, 0.6]],
  'roll:bonk': [['miss', 0, 0.9], ['stamp-1', 60, 0.6]],
  'roll:bounce': [['stamp-2', 480, 0.5]],
  'roll:dizzy': [['panda-nod', 400, 0.5]],
  'juggle:spot': [['paper-open', 0, 0.7]],
  'juggle:juggle': [0, 450, 900, 1350, 1800, 2250, 2700, 3150, 3600, 4050].map((d) => ['bamboo-tap', d, 0.3] as [Cue, number, number]),
  'juggle:toss': [['paper-open', 0, 0.6]],
  'juggle:bonk': [['miss', 0, 0.8], ['bamboo-tap', 90, 0.6]],
  'juggle:bow': [['clear', 200, 0.7]],
  'wake:startle': [['stamp-4', 0, 0.9]],
  'wake:land': [['stamp-2', 0, 0.8]],
  'wake:look': [['panda-nod', 500, 0.6]]
}

type Doze = 'in' | 'out' | null
type Fx = { kind: 'giggle' | 'sleepPat'; key: number } | null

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
  const worldRef = useRef<HTMLDivElement>(null)
  const spinRef = useRef<HTMLDivElement>(null)
  const stunt: StuntPlan | null = snap?.runtime.stunt ?? null
  const [phase, setPhase] = useState<{ name: string; phase: string; ms: number; key: number } | null>(null)
  const [doze, setDoze] = useState<Doze>(null)
  const [fx, setFx] = useState<Fx>(null)
  const prevPose = useRef<PoseName>(pose)

  useEffect(() => {
    if (snap) sounds.configure(snap.state.settings)
  }, [snap?.state.settings])

  // The stage: while a stunt runs, main grows the window around Panda. The scene keeps its
  // screen position by sitting at the stage offset, applied as soon as the window really
  // has the stage's size (on the resize itself, before that frame paints).
  useLayoutEffect(() => {
    const apply = () => {
      const w = worldRef.current
      if (!w) return
      const st: Stage = stunt && Math.abs(window.innerWidth - Math.round(stunt.stage.w * scale)) <= 2 ? stunt.stage : NORMAL_STAGE
      w.style.setProperty('--ox', String(st.ox))
      w.style.setProperty('--oy', String(st.oy))
      w.style.setProperty('--sw', String(st.w))
      w.style.setProperty('--sh', String(st.h))
    }
    apply()
    window.addEventListener('resize', apply)
    return () => window.removeEventListener('resize', apply)
  }, [stunt, scale])

  // The stunt's own clock: phases from the shared plan, plus per-frame rotation (rocket
  // heading, the roll) that CSS can't know. Sounds fire on phase starts.
  useEffect(() => {
    if (!stunt) {
      setPhase(null)
      spinRef.current?.style.setProperty('--rot', '0')
      return
    }
    let raf = 0
    let last = -1
    let rot = 0
    let rollFrom: number | null = null
    let timers: number[] = []
    const s = scale
    const frame = () => {
      const now = Date.now()
      const at = locate(stunt, Math.max(now, stunt.startedAt))
      if (at.index !== last) {
        last = at.index
        timers.forEach(clearTimeout)
        timers = []
        setPhase({ name: stunt.name, phase: at.step.phase, ms: at.step.ms, key: now })
        for (const [cue, delay, gain] of PHASE_SOUNDS[`${stunt.name}:${at.step.phase}`] ?? []) timers.push(window.setTimeout(() => sounds.play(cue, gain), delay))
      }
      let target = 0
      const ph = at.step.phase
      if (!reduced && stunt.name === 'rocket') {
        if (ph === 'fly' || ph === 'sputter') target = pathAngle(at.step.path, at.t) + 90
        if (ph === 'sputter') target += Math.sin(now / 55) * 10
        if (ph === 'dive') target = rot + 18
        // the shortest way round, then ease towards it
        let d = ((target - rot + 540) % 360) - 180
        if (ph === 'dive') d = 18
        rot += ph === 'dive' ? d : d * 0.18
      } else if (!reduced && stunt.name === 'roll') {
        if (ph === 'roll' || ph === 'bounce' || ph === 'bonk') {
          if (rollFrom === null) rollFrom = at.pos.x
          rot = (((at.pos.x - rollFrom) / (48 * s)) * 180) / Math.PI
        } else if (ph === 'unroll') {
          const settle = Math.round(rot / 360) * 360
          rot += (settle - rot) * 0.2
        }
      } else rot = 0
      spinRef.current?.style.setProperty('--rot', rot.toFixed(2))
      if (!at.done) raf = requestAnimationFrame(frame)
    }
    frame()
    return () => {
      cancelAnimationFrame(raf)
      timers.forEach(clearTimeout)
    }
  }, [stunt?.startedAt, reduced, scale])

  // Falling asleep plays a yawn, a stretch and a few nods first; waking without a click
  // (the island, a timer…) gets a gentle stretch. A click is the dramatic wake (a stunt).
  useEffect(() => {
    const was = prevPose.current
    prevPose.current = pose
    if (reduced || was === pose) return
    let t = 0
    if (pose === 'sleeping') {
      setDoze('in')
      t = window.setTimeout(() => setDoze(null), 2800)
    } else if (was === 'sleeping' && stunt?.name !== 'wake') {
      setDoze('out')
      t = window.setTimeout(() => setDoze(null), 1100)
    } else setDoze(null)
    return () => clearTimeout(t)
  }, [pose])

  useEffect(() => api.reportSystemMotion(systemReduced), [systemReduced])
  useEffect(() => api.onPointer((p) => setGlance(p)), [])

  // Nod on success, squish on a pat: short, interruptible, skipped in Reduced.
  useEffect(
    () =>
      api.onCue((cue) => {
        if (cue === 'giggle' || cue === 'sleepPat') {
          setFx({ kind: cue, key: Date.now() })
          window.setTimeout(() => setFx((f) => (f && Date.now() - f.key >= 1500 ? null : f)), 1600)
          if (cue === 'giggle') sounds.play('panda-nod', 0.5)
        }
        const head = headRef.current
        if (!head || reduced || cue === 'sleepPat') return
        head.getAnimations().forEach((a) => a.id === 'cue' && a.cancel())
        const frames =
          cue === 'giggle'
            ? [{ transform: 'none' }, { transform: 'rotate(-6deg) scale(1.04)' }, { transform: 'rotate(5deg)' }, { transform: 'rotate(-3deg)' }, { transform: 'none' }]
            : cue === 'nod'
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

  const ph = phase?.phase ?? null
  const name = stunt ? stunt.name : null
  // Eyes close for sleep, the yawn, the happy munch and the bow; they snap open on a wake.
  const eyesClosed =
    blink ||
    (pose === 'sleeping' && doze !== 'in') ||
    (doze === 'in') ||
    (name === 'bamboo' && (ph === 'munch' || ph === 'content')) ||
    (name === 'juggle' && ph === 'bow') ||
    (name === 'backflip' && ph === 'tada')
  const asleep = pose === 'sleeping' && !stunt
  const look = reduced || asleep ? { dx: 0, dy: 0 } : pose === 'thinking' || (name === 'juggle' && ph === 'toss') ? { dx: 0.3, dy: -0.9 } : glance
  const style = { '--s': scale, '--gx': look.dx, '--gy': look.dy, '--ms': `${phase?.ms ?? 0}ms`, '--dir': stunt?.dir ?? 1 } as CSSProperties

  return (
    <div
      className="stage"
      data-pose={pose}
      data-motion={motion}
      data-stunt={name ?? undefined}
      data-phase={ph ?? undefined}
      data-doze={doze ?? undefined}
      data-fx={fx?.kind}
      style={style}
      role="img"
      aria-label={stunt ? `Panda: ${name} (${ph})` : `Panda, ${pose}`}
    >
      <div className="world" ref={worldRef}>
        <div className="actor">
          <div className="mover">
            <div className="spin" ref={spinRef}>
              <div className="scene" ref={sceneRef}>
                <div className="shadow" />
                <BackProps stunt={name} />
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
                  <g className="trunk">
                    <path className="torso" data-hit d="M38 96 C30 108 31 128 44 134 C56 139 76 139 88 134 C101 128 102 108 94 96 Z" />
                    <path className="belly" d="M52 106 C48 116 50 126 58 129 C63 131 69 131 74 129 C82 126 84 116 80 106 Z" />
                  </g>
                  {/* arms: rounded paws */}
                  <g className="arm arm-l" data-hit>
                    <path d="M42 98 C30 102 26 116 30 124 C34 131 44 128 46 120 C48 112 48 104 42 98 Z" />
                  </g>
                  <g className="arm arm-r" data-hit>
                    <path d="M90 98 C96 104 84 112 86 120 C88 128 98 131 102 124 C106 116 102 102 90 98 Z" />
                  </g>
                </svg>
                <MidProps stunt={name} />
                <div className="head" ref={headRef} style={{ left: HEAD.x, top: HEAD.y, width: HEAD.w, height: HEAD.h }}>
                  <div className={`face ${eyesClosed ? 'eyes-closed' : ''}`}>
                    <img className="sprite" ref={spriteRef} src={pandaSrc} alt="" draggable={false} />
                    <img className="layer base" src={baseSrc} alt="" draggable={false} />
                    <img className="layer pupils" src={pupilsSrc} alt="" draggable={false} style={{ transformOrigin: pupilOrigin }} />
                  </div>
                </div>
                <FrontProps stunt={name} />
                <div className="fx" aria-hidden="true">
                  <span className="dots"><Sym name="thinking" size={16} /></span>
                  <span className="waves"><Sym name="listening" size={18} /></span>
                  <span className="talk-marks"><Sym name="note" size={16} /></span>
                  <span className="hearts"><Sym name="win" size={18} /></span>
                  <span className="sweat"><Sym name="drop" size={12} /></span>
                  <span className="whoosh">| |</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
