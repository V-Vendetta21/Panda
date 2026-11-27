// Adapted from Motion Primitives' AnimatedGroup (MIT, see LICENSE.md).
// Panda change: presets trimmed to those Panda uses; `as`/`asChild` kept.
import { motion, type Variants } from 'motion/react'
import React, { type ReactNode } from 'react'

export type PresetType = 'fade' | 'slide' | 'scale' | 'blur-slide'

export type AnimatedGroupProps = {
  children: ReactNode
  className?: string
  variants?: { container?: Variants; item?: Variants }
  preset?: PresetType
  as?: React.ElementType
  asChild?: React.ElementType
}

const defaultContainerVariants: Variants = { visible: { transition: { staggerChildren: 0.05 } } }
const defaultItemVariants: Variants = { hidden: { opacity: 0 }, visible: { opacity: 1 } }

const presetVariants: Record<PresetType, Variants> = {
  fade: {},
  slide: { hidden: { y: 12 }, visible: { y: 0 } },
  scale: { hidden: { scale: 0.9 }, visible: { scale: 1 } },
  'blur-slide': { hidden: { filter: 'blur(4px)', y: 12 }, visible: { filter: 'blur(0px)', y: 0 } }
}

const addDefaultVariants = (variants: Variants): Variants => ({
  hidden: { ...(defaultItemVariants.hidden as object), ...(variants.hidden as object) },
  visible: { ...(defaultItemVariants.visible as object), ...(variants.visible as object) }
})

export function AnimatedGroup({ children, className, variants, preset, as = 'div', asChild = 'div' }: AnimatedGroupProps) {
  const containerVariants = variants?.container ?? addDefaultVariants(defaultContainerVariants)
  const itemVariants = variants?.item ?? addDefaultVariants(preset ? presetVariants[preset] : {})
  const MotionComponent = React.useMemo(() => motion.create(as as never), [as]) as React.ElementType
  const MotionChild = React.useMemo(() => motion.create(asChild as never), [asChild]) as React.ElementType
  return (
    <MotionComponent initial="hidden" animate="visible" variants={containerVariants} className={className}>
      {React.Children.map(children, (child, index) => (
        <MotionChild key={index} variants={itemVariants}>
          {child}
        </MotionChild>
      ))}
    </MotionComponent>
  )
}
