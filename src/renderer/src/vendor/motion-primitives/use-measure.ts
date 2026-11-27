// Small replacement for react-use-measure: the element's height via ResizeObserver.
import { useCallback, useState } from 'react'

export function useMeasure<T extends Element>(): [(el: T | null) => void, { height: number; width: number }] {
  const [bounds, setBounds] = useState({ height: 0, width: 0 })
  const ref = useCallback((el: T | null) => {
    if (!el) return
    const update = () => {
      const r = el.getBoundingClientRect()
      setBounds((b) => (b.height === r.height && b.width === r.width ? b : { height: r.height, width: r.width }))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
  }, [])
  return [ref, bounds]
}
