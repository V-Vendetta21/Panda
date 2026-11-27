// Where Panda can sit. Pure geometry over window rectangles in DIPs, so the same
// rules run on Windows and Linux and are unit-tested without a desktop.
//
// A "ledge" is the visible part of a window's top edge: the top edge minus any
// stretch covered by a window in front of it. The bottom of each work area is a
// floor ledge, so Panda always has somewhere safe to land.

import type { MascotSize } from './types.ts'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface DesktopWindow {
  id: string
  title: string
  bounds: Rect
  minimized: boolean
  maximized: boolean
}

export interface Ledge {
  y: number
  x1: number
  x2: number
  /** null for the floor (bottom of a work area). */
  windowId: string | null
  title: string
}

/** Character window size and where its seat sits, per mascot size. */
export interface CharacterMetrics {
  width: number
  height: number
  /** Distance from the window top to the seat line (where it sits on an edge). */
  seatY: number
  /** Half the seat width: the panda needs this much edge either side of its middle. */
  halfSeat: number
  scale: number
}

const SCALE: Record<MascotSize, number> = { small: 0.8, medium: 1, large: 1.25 }

export function characterMetrics(size: MascotSize): CharacterMetrics {
  const s = SCALE[size]
  // Base art: head ~104 wide on top, a small body, legs ~30px below the seat line.
  return {
    width: Math.round(132 * s),
    height: Math.round(172 * s),
    seatY: Math.round(132 * s),
    halfSeat: Math.round(26 * s),
    scale: s
  }
}

export const MIN_WINDOW = { width: 160, height: 80 }

const right = (r: Rect) => r.x + r.width
const bottom = (r: Rect) => r.y + r.height

function covers(area: Rect, r: Rect, slack = 2): boolean {
  return r.x <= area.x + slack && r.y <= area.y + slack && right(r) >= right(area) - slack && bottom(r) >= bottom(area) - slack
}

function areaAt(x: number, y: number, workAreas: Rect[]): Rect | undefined {
  return workAreas.find((a) => x >= a.x && x < right(a) && y >= a.y && y <= bottom(a))
}

/** Subtract [a,b] from a list of disjoint spans. */
function subtract(spans: [number, number][], a: number, b: number): [number, number][] {
  const out: [number, number][] = []
  for (const [s, e] of spans) {
    if (b <= s || a >= e) out.push([s, e])
    else {
      if (a > s) out.push([s, a])
      if (b < e) out.push([b, e])
    }
  }
  return out
}

/**
 * Visible top edges, front to back. `windows` must be in z-order, front first.
 * Windows that are minimized, maximized, tiny, or cover a whole work area are not
 * seats (but still hide what's behind them).
 */
export function computeLedges(windows: DesktopWindow[], workAreas: Rect[], minSpan = 48): Ledge[] {
  const ledges: Ledge[] = []
  windows.forEach((w, i) => {
    const b = w.bounds
    if (w.minimized || w.maximized) return
    if (b.width < MIN_WINDOW.width || b.height < MIN_WINDOW.height) return
    if (workAreas.some((a) => covers(a, b))) return
    const area = areaAt(b.x + b.width / 2, b.y, workAreas) ?? areaAt(Math.max(b.x, 0), b.y, workAreas)
    if (!area || b.y <= area.y) return // top edge off-screen or flush with the top: nowhere to sit
    let spans: [number, number][] = [[Math.max(b.x, area.x), Math.min(right(b), right(area))]]
    for (let j = 0; j < i; j++) {
      const f = windows[j]
      if (f.minimized) continue
      const fb = f.bounds
      if (fb.y <= b.y && bottom(fb) > b.y) spans = subtract(spans, fb.x, right(fb))
    }
    for (const [x1, x2] of spans) {
      if (x2 - x1 >= minSpan) ledges.push({ y: b.y, x1, x2, windowId: w.id, title: w.title })
    }
  })
  for (const a of workAreas) ledges.push({ y: bottom(a), x1: a.x, x2: right(a), windowId: null, title: 'desktop' })
  return ledges
}

export interface Landing {
  ledge: Ledge
  /** Where the seat's middle ends up, horizontally. */
  seatX: number
}

/**
 * Where a dropped panda lands: the first ledge at or below its seat (with a little
 * reach above, so a drop just over an edge still catches it) that is wide enough
 * and has room above it for the whole character. Falls through to the floor.
 */
export function findLanding(
  seat: { x: number; y: number },
  ledges: Ledge[],
  workAreas: Rect[],
  m: Pick<CharacterMetrics, 'seatY' | 'halfSeat'>,
  reachAbove = 28
): Landing {
  let best: Landing | null = null
  for (const l of ledges) {
    if (l.x2 - l.x1 < m.halfSeat * 2) continue
    if (seat.x < l.x1 || seat.x > l.x2) continue
    if (l.y < seat.y - reachAbove) continue
    const area = areaAt(seat.x, Math.min(l.y, l.y - 1), workAreas) ?? areaAt(seat.x, l.y, workAreas)
    if (area && l.y - m.seatY < area.y) continue // no headroom
    if (!best || l.y < best.ledge.y || (l.y === best.ledge.y && l.windowId && !best.ledge.windowId)) {
      best = { ledge: l, seatX: clampSeat(seat.x, l, m.halfSeat) }
    }
  }
  if (best) return best
  // Off every ledge (dropped between monitors, or off-screen): nearest floor.
  const floors = ledges.filter((l) => l.windowId === null)
  let floor = floors[0]
  let dist = Infinity
  for (const f of floors) {
    const cx = Math.min(Math.max(seat.x, f.x1), f.x2)
    const d = Math.hypot(cx - seat.x, f.y - seat.y)
    if (d < dist) {
      dist = d
      floor = f
    }
  }
  return { ledge: floor, seatX: clampSeat(seat.x, floor, m.halfSeat) }
}

function clampSeat(x: number, l: Ledge, half: number): number {
  return Math.round(Math.min(Math.max(x, l.x1 + half), l.x2 - half))
}

/** Character window rectangle for a seat position. */
export function windowForSeat(seatX: number, ledgeY: number, m: CharacterMetrics): Rect {
  return { x: Math.round(seatX - m.width / 2), y: Math.round(ledgeY - m.seatY), width: m.width, height: m.height }
}

export type PerchCheck =
  | { ok: true; seatX: number; y: number; moved: boolean }
  | { ok: false; reason: 'closed' | 'minimized' | 'maximized' | 'offscreen' | 'covered' | 'narrow' }

/**
 * Is a perch still good, and where should the panda sit now? Called when the
 * perched window moves or resizes (cheap: one window), and with the full window
 * list now and then to notice the edge being covered.
 */
export function checkPerch(
  perch: { windowId: string; offsetX: number },
  win: DesktopWindow | null,
  workAreas: Rect[],
  m: Pick<CharacterMetrics, 'halfSeat' | 'seatY'>,
  last: { x: number; y: number } | null,
  frontWindows?: DesktopWindow[]
): PerchCheck {
  if (!win) return { ok: false, reason: 'closed' }
  if (win.minimized) return { ok: false, reason: 'minimized' }
  if (win.maximized) return { ok: false, reason: 'maximized' }
  const b = win.bounds
  if (b.width < m.halfSeat * 2) return { ok: false, reason: 'narrow' }
  const seatX = Math.round(Math.min(Math.max(b.x + perch.offsetX, b.x + m.halfSeat), right(b) - m.halfSeat))
  const area = areaAt(seatX, b.y, workAreas)
  if (!area || b.y - m.seatY < area.y - m.seatY / 2) return { ok: false, reason: 'offscreen' }
  if (frontWindows) {
    for (const f of frontWindows) {
      if (f.id === win.id || f.minimized) continue
      const fb = f.bounds
      if (fb.y <= b.y && bottom(fb) > b.y && fb.x <= seatX && right(fb) >= seatX) return { ok: false, reason: 'covered' }
    }
  }
  const moved = !last || last.x !== seatX || last.y !== b.y
  return { ok: true, seatX, y: b.y, moved }
}

/** Windows in front of `id`, given a front-to-back list. */
export function inFrontOf(windows: DesktopWindow[], id: string): DesktopWindow[] {
  const i = windows.findIndex((w) => w.id === id)
  return i <= 0 ? [] : windows.slice(0, i)
}

// ---------------------------------------------------------------- island placement

/** Centre the island horizontally near the top of a work area, clamped inside it. */
export function islandBounds(size: { width: number; height: number }, workArea: Rect, topOffset: number): Rect {
  const width = Math.min(size.width, workArea.width)
  const height = Math.min(size.height, workArea.height)
  const x = Math.round(workArea.x + (workArea.width - width) / 2)
  const y = Math.round(workArea.y + Math.min(Math.max(0, topOffset), Math.max(0, workArea.height - height)))
  return { x, y, width, height }
}
