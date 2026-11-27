// The speech bubble beside the character: the same conversation as the island, a
// composer, the timer, and the little game.

import { BrowserWindow, screen } from 'electron'
import { placePanel } from '../shared/geometry.ts'
import type { Panda } from './app.ts'
import type { BuddyController } from './buddy.ts'
import { createBubbleWindow } from './windows.ts'

const canForward = process.platform === 'win32' || process.platform === 'darwin'

export class BubbleController {
  win!: BrowserWindow
  private size = { width: 360, height: 420 }
  private openedAt = 0
  private interactive = false

  private p: Panda
  private buddy: BuddyController

  constructor(p: Panda, buddy: BuddyController) {
    this.p = p
    this.buddy = buddy
  }

  create(): void {
    this.win = createBubbleWindow()
    this.applyMouseMode()
    this.win.on('blur', () => {
      if (!this.p.runtime.bubbleOpen || Date.now() - this.openedAt < 300) return
      const v = this.p.runtime.voice
      if (v.phase !== 'idle' && v.surface === 'bubble') return
      if (this.p.runtime.pendingLaunch) return // a confirmation is waiting for you
      this.close()
    })
    this.win.on('close', (e) => {
      if (!quitting) {
        e.preventDefault()
        this.close()
      }
    })
  }

  private anchor() {
    if (this.buddy.win.isVisible()) return this.buddy.sceneRect()
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    return { x: wa.x + wa.width - 140, y: wa.y + wa.height - 180, width: 132, height: 172 }
  }

  reposition(): void {
    if (!this.p.runtime.bubbleOpen || this.win.isDestroyed()) return
    const a = this.anchor()
    const wa = screen.getDisplayMatching(a).workArea
    const r = placePanel(a, wa, this.size, { gap: 4, margin: 8, minWidth: 280, minHeight: 200 })
    this.win.setBounds({ x: r.x, y: r.y, width: r.width, height: r.height })
  }

  resize(size: { width: number; height: number }): void {
    this.size = { width: Math.max(280, Math.min(400, Math.round(size.width))), height: Math.max(140, Math.min(600, Math.round(size.height))) }
    this.reposition()
  }

  open(focusComposer = true): void {
    this.openedAt = Date.now()
    this.p.runtime.bubbleOpen = true
    this.p.runtime.composer = 'bubble'
    this.reposition()
    this.win.show()
    this.win.focus()
    this.win.webContents.focus()
    if (focusComposer) this.p.send('bubble', 'composer:focus')
    this.p.touch()
    this.p.changed()
  }

  close(): void {
    if (!this.p.runtime.bubbleOpen) return
    this.p.runtime.bubbleOpen = false
    if (this.p.runtime.composer === 'bubble') this.p.runtime.composer = null
    this.win.hide()
    this.p.changed()
  }

  toggle(): void {
    if (this.p.runtime.bubbleOpen) this.close()
    else this.open()
  }

  applyMouseMode(): void {
    if (canForward) this.win.setIgnoreMouseEvents(!this.interactive, { forward: true })
  }

  setInteractive(v: boolean): void {
    if (this.interactive === v) return
    this.interactive = v
    this.applyMouseMode()
  }
}

let quitting = false
export function markQuitting(): void {
  quitting = true
}
