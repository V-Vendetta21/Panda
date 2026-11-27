// Adapted from Motion Primitives' MorphingPopover (MIT, see LICENSE.md).
// Panda changes for a native desktop overlay:
//  - Always controlled: `open` comes from main's state (the island window owns it).
//  - No click-outside handler: the native window's blur event dismisses instead, so
//    clicks in other apps are never swallowed.
//  - Escape is handled by the caller (it may first close a menu or cancel a recording).
//  - On open, focus moves into the content (the caller's `initialFocus` element).
//  - Plain class names instead of Tailwind.
import { createContext, useContext, useEffect, useId, useRef, type ComponentProps, type ReactNode, type RefObject } from 'react'
import { AnimatePresence, MotionConfig, motion, type Transition, type Variants } from 'motion/react'

const TRANSITION: Transition = { type: 'spring', bounce: 0.1, duration: 0.4 }

type Ctx = { isOpen: boolean; uniqueId: string; variants?: Variants; onExitComplete?: () => void }
const MorphingPopoverContext = createContext<Ctx | null>(null)

export type MorphingPopoverProps = {
  children: ReactNode
  open: boolean
  transition?: Transition
  variants?: Variants
  className?: string
  /** Called when the content has finished morphing back into the trigger. */
  onExitComplete?: () => void
} & ComponentProps<'div'>

export function MorphingPopover({ children, open, transition = TRANSITION, variants, className, onExitComplete, ...props }: MorphingPopoverProps) {
  const uniqueId = useId()
  return (
    <MorphingPopoverContext.Provider value={{ isOpen: open, uniqueId, variants, onExitComplete }}>
      <MotionConfig transition={transition}>
        <div className={`mp-popover ${className ?? ''}`} {...props}>
          {children}
        </div>
      </MotionConfig>
    </MorphingPopoverContext.Provider>
  )
}

export type MorphingPopoverTriggerProps = { children: ReactNode; className?: string } & ComponentProps<typeof motion.button>

export function MorphingPopoverTrigger({ children, className, ...props }: MorphingPopoverTriggerProps) {
  const ctx = useContext(MorphingPopoverContext)
  if (!ctx) throw new Error('MorphingPopoverTrigger must be used within MorphingPopover')
  return (
    <motion.div key={ctx.uniqueId} layoutId={`popover-trigger-${ctx.uniqueId}`} className="mp-popover__trigger-wrap" data-hidden={ctx.isOpen || undefined}>
      <motion.button
        {...props}
        layoutId={`popover-label-${ctx.uniqueId}`}
        className={className}
        aria-expanded={ctx.isOpen}
        aria-controls={`popover-content-${ctx.uniqueId}`}
      >
        {children}
      </motion.button>
    </motion.div>
  )
}

export type MorphingPopoverContentProps = {
  children: ReactNode
  className?: string
  initialFocus?: RefObject<HTMLElement | null>
} & ComponentProps<typeof motion.div>

export function MorphingPopoverContent({ children, className, initialFocus, ...props }: MorphingPopoverContentProps) {
  const ctx = useContext(MorphingPopoverContext)
  if (!ctx) throw new Error('MorphingPopoverContent must be used within MorphingPopover')
  const ref = useRef<HTMLDivElement>(null)

  // Panda change: focus once per opening. The caller may swap `initialFocus` while open
  // (the island's tabs), and that must not pull focus away from what you're using.
  const focusRef = useRef(initialFocus)
  focusRef.current = initialFocus
  useEffect(() => {
    if (!ctx.isOpen) return
    const target = focusRef.current?.current ?? ref.current?.querySelector<HTMLElement>('textarea, input, [role=tab][aria-selected=true], button')
    requestAnimationFrame(() => target?.focus())
  }, [ctx.isOpen])

  return (
    <AnimatePresence onExitComplete={ctx.onExitComplete}>
      {ctx.isOpen && (
        <motion.div
          {...props}
          ref={ref}
          layoutId={`popover-trigger-${ctx.uniqueId}`}
          key={ctx.uniqueId}
          id={`popover-content-${ctx.uniqueId}`}
          role="dialog"
          aria-modal="false"
          className={`mp-popover__content ${className ?? ''}`}
          initial="initial"
          animate="animate"
          exit="exit"
          variants={ctx.variants}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
