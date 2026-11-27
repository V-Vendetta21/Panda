// Window placement maths, kept pure so it can be tested without displays.

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export const EDGE_MARGIN = 12

export function intersectionArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

/** Move (never resize) a rect so it lies fully inside `area`, keeping `margin` where it fits. */
export function clampInto(rect: Rect, area: Rect, margin = 0): Rect {
  const m = Math.min(margin, Math.max(0, (area.width - rect.width) / 2), Math.max(0, (area.height - rect.height) / 2))
  const x = Math.min(Math.max(rect.x, area.x + m), area.x + area.width - rect.width - m)
  const y = Math.min(Math.max(rect.y, area.y + m), area.y + area.height - rect.height - m)
  return { ...rect, x: Math.round(Math.max(x, area.x)), y: Math.round(Math.max(y, area.y)) }
}

/** Where the buddy sits by default: bottom-right of the work area, above the taskbar. */
export function defaultBuddyPosition(size: { width: number; height: number }, workArea: Rect): Rect {
  return {
    x: workArea.x + workArea.width - size.width - EDGE_MARGIN,
    y: workArea.y + workArea.height - size.height - EDGE_MARGIN,
    ...size
  }
}

/**
 * Pick the work area a rect belongs to and pull the rect into it. A rect that is
 * mostly off every display (monitor unplugged, resolution changed) is brought onto
 * the nearest one, so the buddy is never stranded.
 */
export function placeOnVisibleDisplay(rect: Rect, workAreas: Rect[]): Rect {
  if (workAreas.length === 0) return rect
  let best = workAreas[0]
  let bestArea = -1
  for (const wa of workAreas) {
    const a = intersectionArea(rect, wa)
    if (a > bestArea) {
      best = wa
      bestArea = a
    }
  }
  if (bestArea <= 0) {
    // Nothing overlaps: choose the work area whose centre is closest.
    const cx = rect.x + rect.width / 2
    const cy = rect.y + rect.height / 2
    let bestDist = Infinity
    for (const wa of workAreas) {
      const d = Math.hypot(wa.x + wa.width / 2 - cx, wa.y + wa.height / 2 - cy)
      if (d < bestDist) {
        best = wa
        bestDist = d
      }
    }
  }
  return clampInto(rect, best, 0)
}

export interface PanelPlacement extends Rect {
  side: 'left' | 'right' | 'above' | 'below'
}

/**
 * Place the panel next to the buddy, inside the buddy's work area. Prefers the side
 * facing the middle of the screen, aligns bottoms (the buddy usually sits low), and
 * shrinks the panel on small screens rather than letting it spill off.
 */
export function placePanel(
  anchor: Rect,
  workArea: Rect,
  preferred: { width: number; height: number },
  opts: { gap?: number; margin?: number; minWidth?: number; minHeight?: number } = {}
): PanelPlacement {
  const gap = opts.gap ?? 6
  const margin = opts.margin ?? 8
  const width = Math.max(Math.min(preferred.width, workArea.width - margin * 2), Math.min(opts.minWidth ?? 280, workArea.width))
  const height = Math.max(Math.min(preferred.height, workArea.height - margin * 2), Math.min(opts.minHeight ?? 260, workArea.height))

  const spaceLeft = anchor.x - workArea.x - margin
  const spaceRight = workArea.x + workArea.width - (anchor.x + anchor.width) - margin
  const anchorCx = anchor.x + anchor.width / 2
  const preferLeft = anchorCx > workArea.x + workArea.width / 2

  let side: PanelPlacement['side']
  let x: number
  let y: number
  const fitsLeft = spaceLeft >= width + gap
  const fitsRight = spaceRight >= width + gap

  if ((preferLeft && fitsLeft) || (!fitsRight && fitsLeft)) {
    side = 'left'
    x = anchor.x - gap - width
  } else if (fitsRight) {
    side = 'right'
    x = anchor.x + anchor.width + gap
  } else {
    // Not enough room beside the buddy (narrow screen): go above or below it.
    const spaceAbove = anchor.y - workArea.y - margin
    const spaceBelow = workArea.y + workArea.height - (anchor.y + anchor.height) - margin
    side = spaceAbove >= spaceBelow ? 'above' : 'below'
    x = anchorCx - width / 2
    y = side === 'above' ? anchor.y - gap - height : anchor.y + anchor.height + gap
    return { side, ...clampInto({ x, y, width, height }, workArea, margin) }
  }
  y = anchor.y + anchor.height - height
  return { side, ...clampInto({ x, y, width, height }, workArea, margin) }
}
