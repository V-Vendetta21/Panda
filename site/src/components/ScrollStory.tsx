// "See Panda": a scroll-linked sequence. As the section scrolls past, Panda drops onto the
// window and settles, the Island waits, opens for a timer, and folds back into the countdown.
// Everything reads one value, the section's scroll progress from Motion (Lenis scrolls the
// page natively, so this stays in step with smooth scrolling). Lazy-loaded.
import { motion, useMotionValueEvent, useScroll, useTransform, type MotionValue } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { DesktopPreview } from './DesktopPreview.tsx'
import type { PandaPose } from './PandaCharacter.tsx'
import { STORY_STEPS } from './story-steps.ts'

export default function ScrollStory() {
  const section = useRef<HTMLDivElement>(null)
  const { scrollYProgress: p } = useScroll({ target: section, offset: ['start start', 'end end'] })
  const [step, setStep] = useState(0)
  const [pose, setPose] = useState<PandaPose>('falling')

  useMotionValueEvent(p, 'change', (v) => {
    setStep(v < 0.26 ? 0 : v < 0.44 ? 1 : v < 0.72 ? 2 : 3)
    setPose(v < 0.15 ? 'falling' : v < 0.22 ? 'landing' : 'perched')
  })

  // Panda: falls from above the screen, lands with a squash, settles.
  const pandaY = useTransform(p, [0, 0.15, 0.18, 0.22], [-460, 0, 6, 0])
  const squashY = useTransform(p, [0.14, 0.16, 0.19, 0.23], [1.06, 1, 0.84, 1])
  const squashX = useTransform(p, [0.14, 0.16, 0.19, 0.23], [0.96, 1, 1.12, 1])
  // Island: the pill glows, morphs open into the conversation, then folds into the countdown.
  const glow = useTransform(p, [0.26, 0.33, 0.4, 0.46], [0, 1, 1, 0])
  const pillOpacity = useTransform(p, [0.44, 0.5], [1, 0])
  const openScaleX = useTransform(p, [0.44, 0.56, 0.7, 0.8], [226 / 342, 1, 1, 246 / 342])
  const openScaleY = useTransform(p, [0.44, 0.56, 0.7, 0.8], [62 / 452, 1, 1, 62 / 452])
  const openOpacity = useTransform(p, [0.44, 0.5, 0.74, 0.8], [0, 1, 1, 0])
  const countOpacity = useTransform(p, [0.76, 0.82], [0, 1])

  const island = (
    <div className="story-island">
      <motion.span className="island-glow" style={{ opacity: glow }} />
      <motion.img style={{ opacity: pillOpacity }} src="./shots/island-pill.png" width={226} height={62} alt="" />
      <motion.img className="open" style={{ opacity: openOpacity, scaleX: openScaleX, scaleY: openScaleY }} src="./shots/island-timer-chat.png" width={342} height={452} alt="" />
      <motion.img style={{ opacity: countOpacity }} src="./shots/island-countdown.png" width={246} height={62} alt="" />
    </div>
  )

  return (
    <div className="story" ref={section}>
      <div className="story-sticky">
        <ol className="story-steps" aria-label="How Panda works">
          {STORY_STEPS.map((s, i) => (
            <li key={s.title} data-active={i === step || undefined} aria-current={i === step ? 'step' : undefined}>
              <span className="step-num">{i + 1}</span>
              <div>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="story-stage">
          <DesktopPreview pose={pose} island={island} label="Demo: real Island screenshots, stand-in window" />
          <MotionPanda y={pandaY} sx={squashX} sy={squashY} />
        </div>
      </div>
    </div>
  )
}

/** Drives the perched Panda inside the preview through CSS variables (no re-render per frame). */
function MotionPanda({ y, sx, sy }: { y: MotionValue<number>; sx: MotionValue<number>; sy: MotionValue<number> }) {
  const set = (k: string, v: number) => document.querySelector<HTMLElement>('.story .desktop-panda')?.style.setProperty(k, String(v))
  useEffect(() => {
    set('--drop', y.get())
    set('--sx', sx.get())
    set('--sy', sy.get())
  }, [])
  useMotionValueEvent(y, 'change', (v) => set('--drop', v))
  useMotionValueEvent(sx, 'change', (v) => set('--sx', v))
  useMotionValueEvent(sy, 'change', (v) => set('--sy', v))
  return null
}
