// Adapted from Motion Primitives' AnimatedBackground (MIT, see LICENSE.md).
// Panda changes: controlled `value` (keyboard selection lives in the caller, so tab
// state never depends on the animation); plain class names instead of Tailwind.
import { AnimatePresence, motion, type Transition } from 'motion/react'
import { Children, cloneElement, useId, type ReactElement } from 'react'

export type AnimatedBackgroundProps = {
  children: ReactElement<{ 'data-id': string; className?: string; children?: React.ReactNode }>[]
  value: string | null
  onValueChange?: (id: string) => void
  className?: string
  transition?: Transition
}

export function AnimatedBackground({ children, value, onValueChange, className, transition }: AnimatedBackgroundProps) {
  const uniqueId = useId()
  return Children.map(children, (child, index) => {
    const id = child.props['data-id']
    return cloneElement(
      child,
      {
        key: index,
        className: `mp-ab-item ${child.props.className ?? ''}`,
        'data-checked': value === id ? 'true' : 'false',
        onClick: () => onValueChange?.(id)
      } as never,
      <>
        <AnimatePresence initial={false}>
          {value === id && (
            <motion.div
              layoutId={`background-${uniqueId}`}
              className={`mp-ab-bg ${className ?? ''}`}
              transition={transition}
              initial={{ opacity: 1 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            />
          )}
        </AnimatePresence>
        <span className="mp-ab-content">{child.props.children}</span>
      </>
    )
  })
}
