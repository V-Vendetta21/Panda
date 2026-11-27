import { useEffect, useRef, useState } from 'react'
import type { BuddyCue, MotionPreference } from '../../../shared/types.ts'
import { useReducedMotion } from '../common.ts'
import pandaSrc from '../assets/panda.png'
import baseSrc from '../assets/panda-base.png'
import pupilsSrc from '../assets/panda-pupils.png'
import rig from '../assets/rig.json'

const api = window.panda
const ALPHA_HIT = 60 // how opaque a pixel must be to count as "panda"
const DRAG_THRESHOLD = 4

// Pivot the blink on the bottom edge of the pupils (heavy lids come down).
const pupilOrigin = `50% ${(rig.pupils.bottom * 100).toFixed(2)}%`

/**
 * The desktop buddy. Three nested layers so each motion is independent and
 * interruptible: .pose (settle / perk / tuck), .nod, and the face (blink).
 */
export function Buddy() {
  const [motion, setMotion] = useState<MotionPreference>('system')
  const reduced = useReducedMotion(motion)
  const reducedRef = useRef(reduced)
  reducedRef.current = reduced

  const poseRef = useRef<HTMLDivElement>(null)
  const nodRef = useRef<HTMLDivElement>(null)
  const spriteRef = useRef<HTMLImageElement>(null)
  const pupilsRef = useRef<HTMLImageElement>(null)
  const faceRef = useRef<HTMLDivElement>(null)
  const poseAnim = useRef<Animation | null>(null)
  const nodAnim = useRef<Animation | null>(null)

  useEffect(() => {
    void api.getSnapshot().then((s) => s && setMotion(s.state.settings.motion))
    return api.onSnapshot((s) => setMotion(s.state.settings.motion))
  }, [])

  // ---- cues from main
  useEffect(() => {
    const run = (cue: BuddyCue) => {
      const pose = poseRef.current
      const nod = nodRef.current
      if (!pose || !nod) return
      const r = reducedRef.current
      const animatePose = (frames: Keyframe[], opts: KeyframeAnimationOptions) => {
        poseAnim.current?.cancel()
        poseAnim.current = pose.animate(frames, { fill: 'forwards', ...opts })
      }
      switch (cue) {
        case 'settle':
          if (r) animatePose([{ opacity: 0 }, { opacity: 1 }], { duration: 120 })
          else
            animatePose(
              [
                { opacity: 0, transform: 'translateY(22px) scale(0.92)' },
                { opacity: 1, transform: 'translateY(-3px) scale(1.01)', offset: 0.65 },
                { opacity: 1, transform: 'translateY(0) scale(1)' }
              ],
              { duration: 520, easing: 'cubic-bezier(.2,.8,.3,1)' }
            )
          break
        case 'perk':
          if (r) return
          animatePose(
            [
              { transform: getComputedStyle(pose).transform === 'none' ? 'none' : getComputedStyle(pose).transform },
              { transform: 'translateY(-9px) scale(1.05)', offset: 0.6 },
              { transform: 'translateY(-6px) scale(1.04)' }
            ],
            { duration: 220, easing: 'cubic-bezier(.3,.7,.4,1)' }
          )
          break
        case 'tuck':
          if (r) {
            poseAnim.current?.cancel()
            return
          }
          animatePose(
            [{ transform: getComputedStyle(pose).transform === 'none' ? 'none' : getComputedStyle(pose).transform }, { transform: 'none' }],
            { duration: 200, easing: 'ease-out' }
          )
          break
        case 'nod':
          if (r) return
          nodAnim.current?.cancel()
          nodAnim.current = nod.animate(
            [
              { transform: 'none' },
              { transform: 'translateY(4px) rotate(-2deg) scaleY(0.96)', offset: 0.4 },
              { transform: 'none' }
            ],
            { duration: 300, easing: 'ease-in-out' }
          )
          break
      }
    }
    return api.onBuddyCue(run)
  }, [])

  // ---- occasional blink
  useEffect(() => {
    if (reduced) return
    let timer: number
    let anim: Animation | null = null
    const blinkOnce = (then?: () => void) => {
      const face = faceRef.current
      const pupils = pupilsRef.current
      if (!face || !pupils) return
      face.classList.add('blinking')
      anim = pupils.animate(
        [{ transform: 'scaleY(1)' }, { transform: 'scaleY(0.12)', offset: 0.45 }, { transform: 'scaleY(1)' }],
        { duration: 170, easing: 'ease-in-out' }
      )
      anim.onfinish = anim.oncancel = () => {
        face.classList.remove('blinking')
        then?.()
      }
    }
    const schedule = () => {
      timer = window.setTimeout(() => {
        // Now and then, a lazy double blink.
        if (Math.random() < 0.2) blinkOnce(() => window.setTimeout(() => blinkOnce(schedule), 120))
        else blinkOnce(schedule)
      }, 3500 + Math.random() * 5000)
    }
    schedule()
    return () => {
      clearTimeout(timer)
      anim?.cancel()
    }
  }, [reduced])

  // ---- tight hit area: only opaque panda pixels catch the mouse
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
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(img, 0, 0)
      alpha = ctx.getImageData(0, 0, w, h).data
    }

    let interactive = false
    let dragging = false
    let down: { x: number; y: number; id: number } | null = null
    let last = { x: 0, y: 0 }
    let raf = 0

    const setInteractive = (v: boolean) => {
      if (v === interactive) return
      interactive = v
      document.body.classList.toggle('hot', v)
      api.buddySetInteractive(v)
    }
    const overPanda = (clientX: number, clientY: number) => {
      const el = spriteRef.current
      if (!el || !alpha) return false
      const r = el.getBoundingClientRect()
      const fx = (clientX - r.left) / r.width
      const fy = (clientY - r.top) / r.height
      if (fx < 0 || fy < 0 || fx >= 1 || fy >= 1) return false
      const i = (Math.floor(fy * h) * w + Math.floor(fx * w)) * 4 + 3
      return alpha[i] > ALPHA_HIT
    }

    const onMove = (e: PointerEvent) => {
      last = { x: e.screenX, y: e.screenY }
      if (down && !dragging && Math.hypot(e.screenX - down.x, e.screenY - down.y) > DRAG_THRESHOLD) {
        dragging = true
        document.body.classList.add('dragging')
        // Offset is measured from where the button went down, so the panda doesn't jump.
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
      if (!down) setInteractive(overPanda(e.clientX, e.clientY))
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
      } else {
        api.buddyClick()
      }
      dragging = false
      down = null
      document.body.classList.remove('dragging')
      setInteractive(overPanda(e.clientX, e.clientY))
    }
    const onLeave = () => {
      if (!down) setInteractive(false)
    }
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

  return (
    <div className="stage" aria-label="Panda" role="img">
      <div className="pose" ref={poseRef}>
        <div className="nod" ref={nodRef}>
          <div className="face" ref={faceRef}>
            <img className="sprite" ref={spriteRef} src={pandaSrc} alt="" draggable={false} />
            <img className="layer base" src={baseSrc} alt="" draggable={false} />
            <img
              className="layer pupils"
              ref={pupilsRef}
              src={pupilsSrc}
              alt=""
              draggable={false}
              style={{ transformOrigin: pupilOrigin }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
