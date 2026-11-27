// BrowserWindow factories. Both windows run sandboxed, isolated renderers that only
// see the preload bridge.

import { app, BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'
import { join } from 'node:path'

const here = import.meta.dirname

/** The buddy window is a little larger than the sprite so the hop/nod has room. */
export const BUDDY_SIZE = { width: 116, height: 108 } as const
/** Panel window size includes a small transparent margin for the paper shadow. */
export const PANEL_SIZE = { width: 412, height: 584 } as const

export function resourcesDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'resources') : join(app.getAppPath(), 'resources')
}

function secureWebPreferences(): BrowserWindowConstructorOptions['webPreferences'] {
  return {
    preload: join(here, '../preload/index.cjs'),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    webSecurity: true,
    spellcheck: true,
    backgroundThrottling: false
  }
}

function load(win: BrowserWindow, page: 'buddy' | 'panel'): void {
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devUrl) void win.loadURL(`${devUrl}/${page}.html`)
  else void win.loadFile(join(here, '../renderer', `${page}.html`))
}

const transparentChrome: BrowserWindowConstructorOptions = {
  frame: false,
  transparent: true,
  backgroundColor: '#00000000',
  hasShadow: false,
  resizable: false,
  minimizable: false,
  maximizable: false,
  fullscreenable: false,
  skipTaskbar: true,
  alwaysOnTop: true,
  show: false,
  title: 'Panda'
}

export function createBuddyWindow(bounds: { x: number; y: number }): BrowserWindow {
  const win = new BrowserWindow({
    ...transparentChrome,
    ...BUDDY_SIZE,
    x: bounds.x,
    y: bounds.y,
    // Clicking the buddy must not pull focus away from the app you're working in.
    focusable: false,
    icon: join(resourcesDir(), 'icon.png'),
    webPreferences: { ...secureWebPreferences(), spellcheck: false }
  })
  win.setAlwaysOnTop(true, 'floating')
  load(win, 'buddy')
  return win
}

export function createPanelWindow(): BrowserWindow {
  const win = new BrowserWindow({
    ...transparentChrome,
    ...PANEL_SIZE,
    focusable: true,
    icon: join(resourcesDir(), 'icon.png'),
    webPreferences: secureWebPreferences()
  })
  win.setAlwaysOnTop(true, 'floating')
  load(win, 'panel')
  return win
}
