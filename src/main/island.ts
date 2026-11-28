// Panda Island: a transparent overlay centred at the top of a chosen display. Its native
// window is sized to the visible pill or panel (reported by the renderer), so the title
// bars and menus around it stay clickable. It never activates itself while idle.

import { BrowserWindow, screen, type Display } from 'electron'
import { islandBounds, type Rect } from '../shared/perch.ts'
import { hasActivity } from '../shared/state.ts'
import type { Panda } from './app.ts'
import { createIslandWindow } from './windows.ts'

const canForward = process.platform === 'win32' || process.platform === 'darwin'
const EXPANDED_GUESS = { width: 460, height: 420 }

export class IslandController {
  win!: BrowserWindow
  private size = { width: 220, height: 60 }
  private interactive = false
  private previousForeground: string | null = null
  private collapseTimer: NodeJS.Timeout | null = null
  private followTimer: NodeJS.Timeout | null = null
  private followDisplay: number | null = null
  private expandedAt = 0
  onExpandBlocked: () => void = () => {}

  private p: Panda

  constructor(p: Panda) {
    this.p = p
  }

  create(): void {
    this.win = createIslandWindow()
    this.applyMouseMode()
    this.win.once('ready-to-show', () => this.refresh())
    this.win.on('blur', () => {
      // Clicking elsewhere puts the panel away, unless you're mid-recording from it.
      const v = this.p.runtime.voice
      if (!this.p.runtime.islandExpanded || Date.now() - this.expandedAt < 300) return
      if (v.phase !== 'idle' && v.surface === 'island') return
      this.collapse(false)
    })
    this.startFollowLoop()
  }

  // ---------------------------------------------------------------- placement

  /** The display the island lives on, with fallbacks when a chosen one disappears. */
  display(): Display {
    const s = this.p.state.settings.island
    const all = screen.getAllDisplays()
    if (s.placement === 'display' && s.displayId !== null) {
      const d = all.find((x) => x.id === s.displayId)
      if (d) return d
    }
    if (s.placement === 'follow') {
      const d = all.find((x) => x.id === this.followDisplay)
      if (d) return d
      return screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    }
    return screen.getPrimaryDisplay()
  }

  /** The renderer reports the exact size of what it draws (plus its shadow margin). */
  resize(size: { width: number; height: number }): void {
    const w = Math.max(60, Math.min(640, Math.round(size.width)))
    const h = Math.max(30, Math.min(720, Math.round(size.height)))
    // While expanding, never shrink below what the morph needs; the renderer reports the final size after.
    this.size = { width: w, height: h }
    this.layout()
  }

  layout(): void {
    if (!this.win || this.win.isDestroyed()) return
    const target: Rect = islandBounds(this.size, this.display().workArea, this.p.state.settings.island.topOffset)
    const cur = this.win.getBounds()
    if (cur.x !== target.x || cur.y !== target.y || cur.width !== target.width || cur.height !== target.height) {
      this.win.setBounds(target)
    }
  }

  /** "Follow my active display": check which display the pointer is on, once a second. */
  private startFollowLoop(): void {
    this.followTimer = setInterval(() => {
      if (this.win.isDestroyed() || this.p.state.settings.island.placement !== 'follow') return
      const id = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id
      if (id !== this.followDisplay && !this.p.runtime.islandExpanded) {
        this.followDisplay = id
        this.layout()
      }
    }, 1000)
  }

  // ---------------------------------------------------------------- visibility

  shouldShow(): boolean {
    const s = this.p.state.settings.island
    const r = this.p.runtime
    if (s.visibility === 'off') return false
    if (r.islandExpanded) return true // summoned on purpose: always shown
    if (s.hideInFullscreen && r.fullscreen) return r.voice.phase !== 'idle' && r.voice.surface === 'island'
    if (s.visibility === 'always') return true
    return hasActivity(r, this.p.state.timer)
  }

  refresh(): void {
    if (!this.win || this.win.isDestroyed()) return
    const show = this.shouldShow()
    if (show) {
      this.layout()
      if (!this.win.isVisible()) this.win.showInactive()
    } else if (this.win.isVisible()) {
      this.win.hide()
    }
    if (this.p.runtime.islandVisible !== show) {
      this.p.runtime.islandVisible = show
      this.p.changed()
    }
  }

  // ---------------------------------------------------------------- expand / collapse

  /**
   * Open the controls on purpose (hotkey, click, tray). Becomes focusable only now,
   * remembers which app had focus, and puts the caret in the composer.
   * Returns false when the island is turned off (callers then use the bubble).
   */
  expand(focusComposer = true): boolean {
    if (this.p.state.settings.island.visibility === 'off') {
      this.onExpandBlocked()
      return false
    }
    this.cancelAutoCollapse()
    if (!this.p.runtime.islandExpanded) {
      this.previousForeground = this.p.geometry.foreground?.() ?? null
      this.p.runtime.islandExpanded = true
      this.expandedAt = Date.now()
      // Size for the morph before it starts; the renderer reports the real size after.
      this.size = { width: Math.max(this.size.width, EXPANDED_GUESS.width), height: Math.max(this.size.height, EXPANDED_GUESS.height) }
    }
    this.p.runtime.composer = 'island'
    this.refresh()
    this.layout()
    if (process.platform !== 'linux') this.win.setFocusable(true)
    this.win.show()
    this.win.focus()
    this.win.webContents.focus()
    if (focusComposer) this.p.send('island', 'composer:focus')
    this.applyMouseMode()
    this.p.touch()
    this.p.changed()
    return true
  }

  /** Put the panel away. With `returnFocus`, hand focus back to the app you were in. */
  collapse(returnFocus = true): void {
    this.cancelAutoCollapse()
    if (!this.p.runtime.islandExpanded) return
    const hadFocus = this.win.isFocused()
    this.p.runtime.islandExpanded = false
    if (this.p.runtime.composer === 'island') this.p.runtime.composer = null
    if (process.platform !== 'linux') this.win.setFocusable(false)
    if (returnFocus && hadFocus) {
      const prev = this.previousForeground
      if (!(prev && this.p.geometry.activate?.(prev))) this.win.blur()
    }
    this.previousForeground = null
    this.refresh()
    this.p.changed()
  }

  toggle(): void {
    if (this.p.runtime.islandExpanded && this.win.isFocused()) this.collapse()
    else this.expand()
  }

  /** After an action finishes, fold back into the pill if you aren't in the middle of something. */
  scheduleAutoCollapse(): void {
    this.cancelAutoCollapse()
    this.collapseTimer = setTimeout(() => {
      const s = this.p.state
      const r = this.p.runtime
      if (!r.islandExpanded || r.voice.phase !== 'idle' || r.requestId || r.pendingLaunch || r.rps.open || s.chat.draft.trim()) return
      this.collapse()
    }, this.p.state.settings.island.autoCollapseMs)
  }

  cancelAutoCollapse(): void {
    if (this.collapseTimer) clearTimeout(this.collapseTimer)
    this.collapseTimer = null
  }

  // ---------------------------------------------------------------- mouse

  applyMouseMode(): void {
    if (!this.win) return
    if (canForward) this.win.setIgnoreMouseEvents(!this.interactive, { forward: true })
    else this.win.setIgnoreMouseEvents(false)
  }

  setInteractive(v: boolean): void {
    if (this.interactive === v) return
    this.interactive = v
    this.applyMouseMode()
  }

  dispose(): void {
    this.cancelAutoCollapse()
    if (this.followTimer) clearInterval(this.followTimer)
  }
}
