// The character on the desktop: pick up, fall, land on a window edge or the desktop
// floor, follow a perched window, and notice when the perch goes away.

import { BrowserWindow, Menu, screen, type MenuItemConstructorOptions } from 'electron'
import { placeOnVisibleDisplay } from '../shared/geometry.ts'
import {
  characterMetrics,
  checkPerch,
  computeLedges,
  findLanding,
  inFrontOf,
  windowForSeat,
  type CharacterMetrics,
  type Ledge,
  type Rect
} from '../shared/perch.ts'
import type { BuddyPlacement, Perch } from '../shared/types.ts'
import type { Panda } from './app.ts'
import { createBuddyWindow } from './windows.ts'

const canForward = process.platform === 'win32' || process.platform === 'darwin'
const GRAVITY = 3200 // DIP/s², a short drop takes a quarter second

export class BuddyController {
  win!: BrowserWindow
  m: CharacterMetrics
  private drag: { dx: number; dy: number } | null = null
  private followTimer: NodeJS.Timeout | null = null
  private fallTimer: NodeJS.Timeout | null = null
  private glanceTimer: NodeJS.Timeout | null = null
  private lastSeat: { x: number; y: number } | null = null
  /** The current perch. Kept in memory so following never waits on a disk write. */
  private perch: Perch | null = null
  private lastMoveAt = 0
  private lastCoverCheck = 0
  private lastPointer = { dx: 0, dy: 0 }
  private interactive = false
  onMoved: () => void = () => {}
  menu: () => MenuItemConstructorOptions[] = () => []

  private p: Panda

  constructor(p: Panda) {
    this.p = p
    this.m = characterMetrics(p.state.settings.character.size)
  }

  create(): void {
    const rect = this.initialRect()
    this.win = createBuddyWindow(rect)
    this.applyMouseMode()
    this.win.once('ready-to-show', () => {
      this.refreshVisibility()
      if (this.perch) this.startFollow()
    })
    this.startGlance()
  }

  workAreas(): Rect[] {
    return screen.getAllDisplays().map((d) => d.workArea)
  }

  bounds(): Rect {
    return this.win.getBounds()
  }

  /** Bottom-right of the primary work area, sitting on the floor. */
  private restRect(area = screen.getPrimaryDisplay().workArea): Rect {
    return this.floorRect(area.x + area.width - this.m.width / 2 - 28, area.y + area.height)
  }

  /** On the desktop floor the whole character stays inside the work area. */
  private floorRect(seatX: number, floorY: number): Rect {
    return { x: Math.round(seatX - this.m.width / 2), y: Math.round(floorY - this.m.height), width: this.m.width, height: this.m.height }
  }

  /** The character rect for a seat, kept fully inside the ledge's work area horizontally. */
  private rectFor(ledge: Ledge, seatX: number): Rect {
    const r = ledge.windowId ? windowForSeat(seatX, ledge.y, this.m) : this.floorRect(seatX, ledge.y)
    const area = this.workAreas().find((a) => seatX >= a.x && seatX < a.x + a.width && ledge.y >= a.y && ledge.y <= a.y + a.height)
    if (area) r.x = Math.round(Math.min(Math.max(r.x, area.x), area.x + area.width - r.width))
    return r
  }

  private initialRect(): Rect {
    const saved = this.p.state.buddy
    if (saved?.perch) {
      const w = this.p.geometry.get(saved.perch.windowId)
      const check = checkPerch(saved.perch, w, this.workAreas(), this.m, null)
      if (check.ok) {
        this.p.perched = true
        this.perch = saved.perch
        this.lastSeat = { x: check.seatX, y: check.y }
        return windowForSeat(check.seatX, check.y, this.m)
      }
    }
    if (saved) return placeOnVisibleDisplay({ x: saved.x, y: saved.y, width: this.m.width, height: this.m.height }, this.workAreas())
    return this.restRect()
  }

  // ---------------------------------------------------------------- visibility & mouse

  shouldShow(): boolean {
    const c = this.p.state.settings.character
    return !c.hidden && !(c.hideInFullscreen && this.p.runtime.fullscreen)
  }

  refreshVisibility(): void {
    if (!this.win || this.win.isDestroyed()) return
    const show = this.shouldShow()
    if (show && !this.win.isVisible()) {
      this.win.showInactive()
      this.ensureOnScreen()
    } else if (!show && this.win.isVisible()) {
      this.win.hide()
    }
    if (this.p.runtime.buddyVisible !== show) {
      this.p.runtime.buddyVisible = show
      this.p.changed()
    }
  }

  /** Click-through ignores the mouse entirely; otherwise only transparent pixels pass clicks on. */
  applyMouseMode(): void {
    if (!this.win) return
    if (this.p.state.settings.character.clickThrough) this.win.setIgnoreMouseEvents(true)
    else if (canForward) this.win.setIgnoreMouseEvents(!this.interactive, { forward: true })
    else this.win.setIgnoreMouseEvents(false)
  }

  setInteractive(v: boolean): void {
    this.interactive = v
    this.applyMouseMode()
  }

  applySize(): void {
    const old = this.m
    this.m = characterMetrics(this.p.state.settings.character.size)
    if (!this.win) return
    const b = this.bounds()
    const seatX = b.x + old.width / 2
    const next = this.p.perched ? windowForSeat(seatX, b.y + old.seatY, this.m) : this.floorRect(seatX, b.y + old.height)
    this.win.setBounds(next)
    this.onMoved()
  }

  // ---------------------------------------------------------------- drag & fall

  dragStart(pt: { x: number; y: number }): void {
    this.stopFollow()
    this.stopFall()
    const b = this.bounds()
    this.drag = { dx: pt.x - b.x, dy: pt.y - b.y }
    this.perch = null
    this.p.dragging = true
    this.p.perched = false
    this.p.touch()
    this.p.changed()
  }

  dragMove(pt: { x: number; y: number }): void {
    if (!this.drag) return
    // setBounds, not setPosition, so the size can't drift across mixed-DPI monitors.
    this.win.setBounds({ x: Math.round(pt.x - this.drag.dx), y: Math.round(pt.y - this.drag.dy), width: this.m.width, height: this.m.height })
    this.onMoved()
  }

  dragEnd(pt: { x: number; y: number }): void {
    if (!this.drag) return
    const from = { x: Math.round(pt.x - this.drag.dx), y: Math.round(pt.y - this.drag.dy), width: this.m.width, height: this.m.height }
    this.drag = null
    this.p.dragging = false
    this.land(from)
  }

  /** Find where the panda ends up from `from` and drop it there. */
  land(from: Rect, exclude?: string): void {
    const windows = this.p.geometry.list().filter((w) => w.id !== exclude)
    const areas = this.workAreas()
    const ledges = computeLedges(windows, areas)
    const seat = { x: from.x + this.m.width / 2, y: from.y + this.m.seatY }
    const landing = findLanding(seat, ledges, areas, this.m)
    const target = this.rectFor(landing.ledge, landing.seatX)
    const perch = landing.ledge.windowId
      ? {
          windowId: landing.ledge.windowId,
          title: landing.ledge.title,
          offsetX: landing.seatX - (windows.find((w) => w.id === landing.ledge.windowId)?.bounds.x ?? landing.seatX)
        }
      : null
    const seatX = target.x + this.m.width / 2
    if (perch) perch.offsetX = seatX - (windows.find((w) => w.id === perch.windowId)?.bounds.x ?? seatX)
    this.fallTo(from, target, () => {
      this.perch = perch
      this.p.perched = perch !== null
      this.lastSeat = perch ? { x: seatX, y: landing.ledge.y } : null
      void this.save({ x: target.x, y: target.y, perch })
      if (this.p.motion() !== 'reduced') this.p.pose('landing', 280)
      if (perch) this.startFollow()
    })
  }

  private fallTo(from: Rect, to: Rect, done: () => void): void {
    this.stopFall()
    const dy = to.y - from.y
    if (this.p.motion() === 'reduced' || Math.abs(dy) < 6) {
      this.win.setBounds(to)
      this.onMoved()
      done()
      this.p.changed()
      return
    }
    this.p.falling = dy > 0
    this.p.changed()
    const duration = dy > 0 ? Math.min(0.9, Math.sqrt((2 * dy) / GRAVITY)) : 0.18
    const start = Date.now()
    this.fallTimer = setInterval(() => {
      const t = Math.min(1, (Date.now() - start) / 1000 / duration)
      const ease = dy > 0 ? t * t : 1 - (1 - t) * (1 - t) // gravity down, ease-out for a hop up
      const x = Math.round(from.x + (to.x - from.x) * t)
      const y = Math.round(from.y + dy * ease)
      if (!this.win.isDestroyed()) this.win.setBounds({ x, y, width: this.m.width, height: this.m.height })
      this.onMoved()
      if (t >= 1) {
        this.stopFall()
        this.p.falling = false
        done()
        this.p.changed()
      }
    }, 16)
  }

  private stopFall(): void {
    if (this.fallTimer) clearInterval(this.fallTimer)
    this.fallTimer = null
    this.p.falling = false
  }

  private async save(placement: BuddyPlacement): Promise<void> {
    try {
      await this.p.commit((s) => ({ ...s, buddy: placement }))
    } catch (err) {
      console.error('[panda] could not save position', err)
    }
  }

  // ---------------------------------------------------------------- follow a perched window

  startFollow(): void {
    this.stopFollow()
    this.lastMoveAt = Date.now()
    const tick = () => {
      this.followTimer = null
      const perch = this.perch
      if (!perch || this.drag || this.fallTimer || this.win.isDestroyed()) return
      const now = Date.now()
      let front
      if (now - this.lastCoverCheck > 1000) {
        this.lastCoverCheck = now
        front = inFrontOf(this.p.geometry.list(), perch.windowId)
      }
      const check = checkPerch(perch, this.p.geometry.get(perch.windowId), this.workAreas(), this.m, this.lastSeat, front)
      if (!check.ok) {
        this.lostPerch(perch.windowId, check.reason)
        return
      }
      if (check.moved) {
        this.lastSeat = { x: check.seatX, y: check.y }
        this.lastMoveAt = now
        this.win.setBounds(windowForSeat(check.seatX, check.y, this.m))
        this.onMoved()
      }
      // Quick while the window is moving, relaxed once it settles.
      this.followTimer = setTimeout(tick, now - this.lastMoveAt < 1500 ? 33 : 250)
    }
    tick()
  }

  stopFollow(): void {
    if (this.followTimer) clearTimeout(this.followTimer)
    this.followTimer = null
  }

  private lostPerch(windowId: string, reason: string): void {
    this.stopFollow()
    this.perch = null
    this.p.perched = false
    this.lastSeat = null
    if (reason === 'closed' || reason === 'minimized') this.p.pose('curious', 900)
    // Fall from where it sat to whatever is underneath (never the window that just left).
    this.land(this.bounds(), windowId)
  }

  /** After a display change: keep a perch if it still works, otherwise land somewhere visible. */
  ensureOnScreen(): void {
    if (this.drag || this.fallTimer) return
    if (this.perch) {
      this.startFollow()
      return
    }
    const b = this.bounds()
    const fixed = placeOnVisibleDisplay(b, this.workAreas())
    if (fixed.x !== b.x || fixed.y !== b.y) this.land(fixed)
  }

  reset(): void {
    this.stopFollow()
    this.stopFall()
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const rect = this.restRect(display.workArea)
    this.perch = null
    this.p.perched = false
    this.win.setBounds(rect)
    this.onMoved()
    void this.save({ x: rect.x, y: rect.y, perch: null })
  }

  /** For tests and the tray: put the panda somewhere and let it land. */
  dropAt(rect: Rect): void {
    this.stopFollow()
    this.land({ ...rect, width: this.m.width, height: this.m.height })
  }

  // ---------------------------------------------------------------- glance & menu

  private startGlance(): void {
    this.glanceTimer = setInterval(() => {
      if (!this.win.isVisible() || !this.p.state.settings.character.glance || this.p.motion() === 'reduced') return
      const c = screen.getCursorScreenPoint()
      const b = this.bounds()
      const hx = b.x + b.width / 2
      const hy = b.y + b.height * 0.32
      const dist = Math.hypot(c.x - hx, c.y - hy)
      const k = dist < 1 ? 0 : Math.min(1, dist / 260) / dist
      const next = { dx: Math.round((c.x - hx) * k * 20) / 20, dy: Math.round((c.y - hy) * k * 20) / 20 }
      if (next.dx !== this.lastPointer.dx || next.dy !== this.lastPointer.dy) {
        this.lastPointer = next
        this.p.send('buddy', 'buddy:pointer', next)
      }
    }, 200)
  }

  popupMenu(): void {
    Menu.buildFromTemplate(this.menu()).popup({ window: this.win })
  }

  dispose(): void {
    this.stopFollow()
    this.stopFall()
    if (this.glanceTimer) clearInterval(this.glanceTimer)
  }
}
