import { useEffect } from 'react'
import { api } from './use-panda.ts'

/**
 * Transparent overlay windows: only elements marked `data-hit` catch the mouse; clicks
 * anywhere else fall through to the app underneath (Windows and macOS forward mouse
 * moves to us even while we ignore clicks, which is how this can switch back).
 */
export function useHitArea(): void {
  useEffect(() => {
    let on = false
    let pressed = false
    const set = (v: boolean) => {
      if (v === on) return
      on = v
      api.setInteractive(v)
    }
    const check = (x: number, y: number) => {
      const el = document.elementFromPoint(x, y)
      set(!!el?.closest('[data-hit]'))
    }
    const move = (e: MouseEvent) => !pressed && check(e.clientX, e.clientY)
    const down = () => (pressed = true)
    const up = (e: MouseEvent) => {
      pressed = false
      check(e.clientX, e.clientY)
    }
    const leave = () => !pressed && set(false)
    window.addEventListener('mousemove', move)
    window.addEventListener('mousedown', down)
    window.addEventListener('mouseup', up)
    document.addEventListener('mouseleave', leave)
    return () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mousedown', down)
      window.removeEventListener('mouseup', up)
      document.removeEventListener('mouseleave', leave)
    }
  }, [])
}

/** Report the rendered size of `el` (plus a shadow margin) to main. */
export function reportSize(el: HTMLElement | null, send: (s: { width: number; height: number }) => void, margin = 16): () => void {
  if (!el) return () => {}
  let last = ''
  const update = () => {
    const r = el.getBoundingClientRect()
    const size = { width: Math.ceil(r.width + margin * 2), height: Math.ceil(r.height + margin * 2) }
    const key = `${size.width}x${size.height}`
    if (key !== last) {
      last = key
      send(size)
    }
  }
  update()
  const ro = new ResizeObserver(update)
  ro.observe(el)
  return () => ro.disconnect()
}
