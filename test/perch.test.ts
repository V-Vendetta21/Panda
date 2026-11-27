import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  characterMetrics,
  checkPerch,
  computeLedges,
  findLanding,
  islandBounds,
  windowForSeat,
  type DesktopWindow
} from '../src/shared/perch.ts'

const wa = [{ x: 0, y: 0, width: 1920, height: 1032 }]
const m = characterMetrics('medium')
const win = (id: string, x: number, y: number, w: number, h: number, extra: Partial<DesktopWindow> = {}): DesktopWindow => ({
  id,
  title: id,
  bounds: { x, y, width: w, height: h },
  minimized: false,
  maximized: false,
  ...extra
})

test('an editor window is a ledge; the floor is always there', () => {
  const ledges = computeLedges([win('editor', 300, 200, 1000, 700)], wa)
  assert.deepEqual(ledges[0], { y: 200, x1: 300, x2: 1300, windowId: 'editor', title: 'editor' })
  assert.equal(ledges.at(-1)?.windowId, null)
  assert.equal(ledges.at(-1)?.y, 1032)
})

test('a window in front covers part of the edge behind it', () => {
  const ledges = computeLedges([win('front', 500, 100, 300, 400), win('editor', 300, 200, 1000, 700)], wa)
  const editor = ledges.filter((l) => l.windowId === 'editor')
  assert.deepEqual(
    editor.map((l) => [l.x1, l.x2]),
    [
      [300, 500],
      [800, 1300]
    ]
  )
})

test('minimized, maximized, tiny and full-screen windows are not seats', () => {
  const ledges = computeLedges(
    [
      win('min', 100, 100, 800, 600, { minimized: true }),
      win('max', 0, 0, 1920, 1032, { maximized: true }),
      win('tiny', 100, 100, 100, 40),
      win('full', 0, 0, 1920, 1032)
    ],
    wa
  )
  assert.deepEqual(ledges.map((l) => l.windowId), [null])
})

test('dropping over an editor lands on its top edge with feet over the edge', () => {
  const ledges = computeLedges([win('editor', 300, 200, 1000, 700)], wa)
  const landing = findLanding({ x: 700, y: 120 }, ledges, wa, m)
  assert.equal(landing.ledge.windowId, 'editor')
  const r = windowForSeat(landing.seatX, landing.ledge.y, m)
  assert.equal(r.y + m.seatY, 200, 'seat line sits on the edge')
  assert.ok(r.y + r.height > 200, 'legs hang below the edge')
})

test('dropping below every window edge falls to the floor', () => {
  const ledges = computeLedges([win('editor', 300, 200, 1000, 700)], wa)
  const landing = findLanding({ x: 700, y: 950 }, ledges, wa, m)
  assert.equal(landing.ledge.windowId, null)
  assert.equal(landing.ledge.y, 1032)
})

test('a window too close to the top has no headroom', () => {
  const ledges = computeLedges([win('high', 300, 40, 1000, 700)], wa)
  assert.equal(findLanding({ x: 700, y: 10 }, ledges, wa, m).ledge.windowId, null)
})

test('a seat near the end of an edge is pulled in so the panda fits', () => {
  const ledges = computeLedges([win('editor', 300, 200, 1000, 700)], wa)
  const l = findLanding({ x: 302, y: 150 }, ledges, wa, m)
  assert.equal(l.seatX, 300 + m.halfSeat)
})

test('a perch follows the window and is lost when the window goes', () => {
  const perch = { windowId: 'editor', offsetX: 400 }
  const moved = checkPerch(perch, win('editor', 500, 260, 1000, 700), wa, m, { x: 700, y: 200 })
  assert.deepEqual(moved, { ok: true, seatX: 900, y: 260, moved: true })
  const narrower = checkPerch(perch, win('editor', 500, 260, 300, 700), wa, m, null)
  assert.ok(narrower.ok && narrower.seatX === 800 - m.halfSeat)
  assert.deepEqual(checkPerch(perch, null, wa, m, null), { ok: false, reason: 'closed' })
  assert.deepEqual(checkPerch(perch, win('editor', 0, 0, 10, 10, { minimized: true }), wa, m, null), {
    ok: false,
    reason: 'minimized'
  })
  assert.deepEqual(checkPerch(perch, win('editor', 0, 0, 1920, 1032, { maximized: true }), wa, m, null), {
    ok: false,
    reason: 'maximized'
  })
  assert.deepEqual(checkPerch(perch, win('editor', 2500, 200, 800, 600), wa, m, null), { ok: false, reason: 'offscreen' })
  const covered = checkPerch(perch, win('editor', 300, 200, 1000, 700), wa, m, null, [win('dialog', 600, 150, 300, 200)])
  assert.deepEqual(covered, { ok: false, reason: 'covered' })
})

test('second monitor to the left (negative coordinates)', () => {
  const areas = [...wa, { x: -1280, y: 0, width: 1280, height: 984 }]
  const ledges = computeLedges([win('left', -1000, 300, 800, 500)], areas)
  const l = findLanding({ x: -600, y: 250 }, ledges, areas, m)
  assert.equal(l.ledge.windowId, 'left')
})

test('island stays centred at the top of the chosen work area', () => {
  assert.deepEqual(islandBounds({ width: 200, height: 44 }, wa[0], 8), { x: 860, y: 8, width: 200, height: 44 })
  assert.deepEqual(islandBounds({ width: 400, height: 300 }, { x: -1280, y: 40, width: 1280, height: 984 }, 10), {
    x: -840,
    y: 50,
    width: 400,
    height: 300
  })
})
