// BrowserWindow factories. Every renderer is sandboxed and context-isolated and sees
// only the preload bridge.

import { app, BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'
import { join } from 'node:path'

const here = import.meta.dirname

export type Page = 'buddy' | 'bubble' | 'island' | 'app' | 'voice'

export function resourcesDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'resources') : join(app.getAppPath(), 'resources')
}

function prefs(page: Page): BrowserWindowConstructorOptions['webPreferences'] {
  return {
    preload: join(here, `../preload/${page === 'voice' ? 'voice' : 'index'}.cjs`),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    webSecurity: true,
    // Linux has no OS spell checker, so Chromium would download a dictionary from Google on
    // first run. Panda makes no network requests you didn't ask for: no spell check there.
    spellcheck: process.platform !== 'linux' && (page === 'bubble' || page === 'island' || page === 'app'),
    backgroundThrottling: false
  }
}

function load(win: BrowserWindow, page: Page): void {
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devUrl) void win.loadURL(`${devUrl}/${page}.html`)
  else void win.loadFile(join(here, '../renderer', `${page}.html`))
}

const overlay: BrowserWindowConstructorOptions = {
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

const icon = () => join(resourcesDir(), 'icon.png')

/** The character: tight, transparent, and never takes focus from the app you're in. */
export function createBuddyWindow(bounds: { x: number; y: number; width: number; height: number }): BrowserWindow {
  const win = new BrowserWindow({ ...overlay, ...bounds, focusable: false, icon: icon(), webPreferences: prefs('buddy') })
  win.setAlwaysOnTop(true, 'floating')
  load(win, 'buddy')
  return win
}

/** The speech bubble beside the character. Focusable: it holds a composer. */
export function createBubbleWindow(): BrowserWindow {
  const win = new BrowserWindow({ ...overlay, width: 360, height: 420, focusable: true, icon: icon(), webPreferences: prefs('bubble') })
  win.setAlwaysOnTop(true, 'floating')
  load(win, 'bubble')
  return win
}

/**
 * Panda Island. Starts non-focusable so the idle pill never activates; becomes
 * focusable only while expanded on purpose.
 */
export function createIslandWindow(): BrowserWindow {
  // Linux/X11: a window created non-focusable keeps its "no input" hint even after
  // setFocusable(true), so the window manager never gives it the keyboard and typing in the
  // open Island goes nowhere. There it stays focusable and is only ever shown inactive.
  const focusable = process.platform === 'linux'
  const win = new BrowserWindow({ ...overlay, width: 220, height: 60, focusable, icon: icon(), webPreferences: prefs('island') })
  // Above ordinary windows (and normal "always on top" ones), like a status overlay.
  win.setAlwaysOnTop(true, 'pop-up-menu')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  load(win, 'island')
  return win
}

/** Settings and the Notebook: an ordinary window with a taskbar entry. */
export function createAppWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 960,
    height: 700,
    minWidth: 720,
    minHeight: 520,
    show: false,
    title: 'Panda',
    backgroundColor: '#fbf6f0',
    icon: icon(),
    autoHideMenuBar: true,
    webPreferences: prefs('app')
  })
  win.removeMenu()
  load(win, 'app')
  return win
}

/** Never shown: owns the microphone, on-device speech-to-text and spoken replies. */
export function createVoiceWindow(): BrowserWindow {
  const win = new BrowserWindow({ show: false, width: 200, height: 200, skipTaskbar: true, focusable: false, webPreferences: prefs('voice') })
  load(win, 'voice')
  return win
}
