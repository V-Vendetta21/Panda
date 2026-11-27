// The native geometry bridge: other apps' window rectangles, in DIPs, front to back.
// Windows uses user32/dwmapi; Linux uses Xlib; anything else gets a provider with no
// windows (Panda then lands on the desktop floor only). All calls are on demand: a full
// scan happens on drop and about once a second while perched; following a perched window
// queries just that one window.

import type { DesktopWindow, Rect } from '../../shared/perch.ts'

export interface GeometryProvider {
  readonly name: string
  /** Visible top-level windows of other apps, front first. */
  list(): DesktopWindow[]
  /** One window, or null if it is gone. */
  get(id: string): DesktopWindow | null
  /** Is the front-most app full-screen on any of these displays? */
  fullscreenOn(displays: Rect[]): boolean
  /** The window that has focus now (to hand focus back later), where the OS allows it. */
  foreground?(): string | null
  /** Give focus back to a window. Returns false if it couldn't. */
  activate?(id: string): boolean
}

export const noGeometry: GeometryProvider = {
  name: 'none (lands on the desktop only)',
  list: () => [],
  get: () => null,
  fullscreenOn: () => false
}

export async function createGeometry(): Promise<GeometryProvider> {
  try {
    if (process.platform === 'win32') return (await import('./win32.ts')).createWin32Geometry()
    if (process.platform === 'linux' && process.env.DISPLAY) return (await import('./x11.ts')).createX11Geometry()
  } catch (err) {
    console.error('[panda] window geometry unavailable, perching disabled:', err)
  }
  return noGeometry
}

/** A full-screen app covers a whole display and is the front-most window there. */
export function frontCoversDisplay(windows: DesktopWindow[], displays: Rect[]): boolean {
  for (const d of displays) {
    const front = windows.find((w) => !w.minimized && intersects(w.bounds, d))
    if (!front) continue
    const b = front.bounds
    if (b.x <= d.x + 1 && b.y <= d.y + 1 && b.x + b.width >= d.x + d.width - 1 && b.y + b.height >= d.y + d.height - 1) return true
  }
  return false
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}
