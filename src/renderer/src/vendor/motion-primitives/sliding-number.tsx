// Adapted from Motion Primitives' SlidingNumber (MIT, see LICENSE.md).
// Panda changes: plain class names; local useMeasure; each digit keeps a stable 1ch
// width (tabular figures) so the countdown never jitters. The caller renders static
// text instead in Reduced motion.
import { useEffect, useId } from 'react'
import { motion, motionValue, useSpring, useTransform, type MotionValue } from 'motion/react'
import { useMeasure } from './use-measure.ts'

const TRANSITION = { type: 'spring' as const, stiffness: 280, damping: 18, mass: 0.3 }

function Digit({ value, place }: { value: number; place: number }) {
  const valueRoundedToPlace = Math.floor(value / place) % 10
  const initial = motionValue(valueRoundedToPlace)
  const animatedValue = useSpring(initial, TRANSITION)
  useEffect(() => {
    animatedValue.set(valueRoundedToPlace)
  }, [animatedValue, valueRoundedToPlace])
  return (
    <span className="mp-sn-digit">
      <span className="mp-sn-sizer">0</span>
      {Array.from({ length: 10 }, (_, i) => (
        <NumberSlot key={i} mv={animatedValue} number={i} />
      ))}
    </span>
  )
}

function NumberSlot({ mv, number }: { mv: MotionValue<number>; number: number }) {
  const uniqueId = useId()
  const [ref, bounds] = useMeasure<HTMLSpanElement>()
  const y = useTransform(mv, (latest) => {
    if (!bounds.height) return 0
    const placeValue = latest % 10
    const offset = (10 + number - placeValue) % 10
    let memo = offset * bounds.height
    if (offset > 5) memo -= 10 * bounds.height
    return memo
  })
  if (!bounds.height) {
    return (
      <span ref={ref} className="mp-sn-measure">
        {number}
      </span>
    )
  }
  return (
    <motion.span style={{ y }} layoutId={`${uniqueId}-${number}`} className="mp-sn-number" transition={TRANSITION} ref={ref}>
      {number}
    </motion.span>
  )
}

export function SlidingNumber({ value, padStart = false }: { value: number; padStart?: boolean }) {
  const integerValue = Math.floor(Math.abs(value))
  const padded = padStart && integerValue < 10 ? `0${integerValue}` : String(integerValue)
  const digits = padded.split('')
  const places = digits.map((_, i) => Math.pow(10, digits.length - i - 1))
  return (
    <span className="mp-sn" aria-hidden="true">
      {digits.map((_, index) => (
        <Digit key={`pos-${places[index]}`} value={integerValue} place={places[index]} />
      ))}
    </span>
  )
}
