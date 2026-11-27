import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clampInto, defaultBuddyPosition, placeOnVisibleDisplay, placePanel, type Rect } from '../src/shared/geometry.ts'

const inside = (r: Rect, a: Rect) =>
  r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height

// 1920x1080 primary with a 48px bottom taskbar; a 1280x1024 second display to the left.
const primary = { x: 0, y: 0, width: 1920, height: 1032 }
const left = { x: -1280, y: 0, width: 1280, height: 984 }
const buddySize = { width: 116, height: 108 }
const panel = { width: 412, height: 584 }

test('default buddy sits bottom-right above the taskbar', () => {
  const b = defaultBuddyPosition(buddySize, primary)
  assert.ok(inside(b, primary))
  assert.equal(b.y + b.height, 1032 - 12)
  assert.equal(b.x + b.width, 1920 - 12)
})

test('panel opens to the left of a right-edge buddy, bottoms aligned, on screen', () => {
  const b = defaultBuddyPosition(buddySize, primary)
  const p = placePanel(b, primary, panel)
  assert.equal(p.side, 'left')
  assert.ok(inside(p, primary))
  assert.ok(p.x + p.width <= b.x)
  assert.equal(p.y + p.height, b.y + b.height)
})

test('panel opens to the right of a left-edge buddy', () => {
  const b = { x: 10, y: 600, ...buddySize }
  const p = placePanel(b, primary, panel)
  assert.equal(p.side, 'right')
  assert.ok(p.x >= b.x + b.width)
  assert.ok(inside(p, primary))
})

test('buddy near the top: panel is pushed down to stay visible', () => {
  const b = { x: 1700, y: 20, ...buddySize }
  const p = placePanel(b, primary, panel)
  assert.ok(inside(p, primary))
  assert.ok(p.y >= primary.y)
})

test('panel works on a display left of the primary (negative coordinates)', () => {
  const b = defaultBuddyPosition(buddySize, left)
  const p = placePanel(b, left, panel)
  assert.ok(inside(p, left), JSON.stringify(p))
})

test('small or scaled screen: panel shrinks instead of spilling off', () => {
  // 1366x768 at 150% scaling = 911x512 DIPs minus taskbar
  const wa = { x: 0, y: 0, width: 911, height: 480 }
  const b = defaultBuddyPosition(buddySize, wa)
  const p = placePanel(b, wa, panel)
  assert.ok(inside(p, wa), JSON.stringify(p))
  assert.ok(p.height <= wa.height)
})

test('very narrow work area: panel goes above the buddy', () => {
  const wa = { x: 0, y: 0, width: 420, height: 900 }
  const b = defaultBuddyPosition(buddySize, wa)
  const p = placePanel(b, wa, panel, { minWidth: 300 })
  assert.equal(p.side, 'above')
  assert.ok(inside(p, wa), JSON.stringify(p))
})

test('a buddy stranded on an unplugged monitor comes back', () => {
  const stranded = { x: -900, y: 500, ...buddySize } // was on the left display
  const back = placeOnVisibleDisplay(stranded, [primary])
  assert.ok(inside(back, primary))
  // still on the left display if it exists
  assert.deepEqual(placeOnVisibleDisplay(stranded, [primary, left]), stranded)
  // half off the edge gets pulled in
  const half = placeOnVisibleDisplay({ x: 1880, y: 1000, ...buddySize }, [primary])
  assert.ok(inside(half, primary))
  // far away (resolution dropped) goes to the nearest display
  assert.ok(inside(placeOnVisibleDisplay({ x: 5000, y: 3000, ...buddySize }, [left, primary]), primary))
})

test('clampInto keeps size and margin', () => {
  const r = clampInto({ x: -50, y: 2000, width: 100, height: 100 }, primary, 8)
  assert.deepEqual(r, { x: 8, y: 1032 - 100 - 8, width: 100, height: 100 })
})
