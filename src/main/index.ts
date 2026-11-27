// Panda's main process: owns the windows, tray, global shortcut and persistence.
// Renderers reach any of this only through the narrow preload bridge.

import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  screen,
  session,
  shell,
  Tray,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions
} from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { displayAccelerator } from '../shared/accelerator.ts'
import { DomainError, isSafeExternalUrl, parseAction } from '../shared/domain.ts'
import { defaultBuddyPosition, placeOnVisibleDisplay, placePanel, type Rect } from '../shared/geometry.ts'
import {
  IPC,
  LIMITS,
  type ActionResult,
  type BuddyCue,
  type PanelShownEvent,
  type PanelView,
  type ShortcutStatus,
  type Snapshot
} from '../shared/types.ts'
import { Store } from './store.ts'
import { BUDDY_SIZE, PANEL_SIZE, createBuddyWindow, createPanelWindow, resourcesDir } from './windows.ts'

const isE2E = process.env.PANDA_E2E === '1'
if (process.env.PANDA_USER_DATA) app.setPath('userData', process.env.PANDA_USER_DATA)

const isMac = process.platform === 'darwin'
// Click-through with hover forwarding works on Windows and macOS. Linux can't forward
// mouse moves to an ignoring window, so there the whole (small) window stays clickable.
const canClickThrough = process.platform === 'win32' || isMac

let store: Store
let buddy: BrowserWindow
let panel: BrowserWindow
let tray: Tray | null = null
let shortcutStatus: ShortcutStatus = { accelerator: '', registered: false }
/** The shortcut Panda should hold. Updated before the settings write lands. */
let wantedShortcut = ''
let quitting = false
let panelShownAt = 0
/** When the panel last closed because it lost focus (e.g. you clicked the tray icon). */
let hiddenByBlurAt = 0
let dragOffset: { dx: number; dy: number } | null = null

// ---------------------------------------------------------------- helpers

function snapshot(): Snapshot {
  return { state: store.state, shortcut: shortcutStatus, platform: process.platform, dataFile: store.file }
}

function broadcast(): void {
  const s = snapshot()
  for (const w of [panel, buddy]) if (w && !w.isDestroyed()) w.webContents.send(IPC.snapshot, s)
}

function cue(c: BuddyCue): void {
  if (buddy && !buddy.isDestroyed()) buddy.webContents.send(IPC.buddyCue, c)
}

function workAreas(): Rect[] {
  return screen.getAllDisplays().map((d) => d.workArea)
}

function buddyHidden(): boolean {
  return store.state.buddy?.hidden === true
}

function persistBuddy(rect: { x: number; y: number }): void {
  void store
    .update((s) => ({ ...s, buddy: { x: rect.x, y: rect.y, hidden: s.buddy?.hidden ?? false } }))
    .catch((err) => console.error('[panda] could not save buddy position', err))
}

/** Keep the buddy on a visible display, e.g. after a monitor is unplugged. */
function ensureBuddyVisible(): void {
  if (!buddy || buddy.isDestroyed()) return
  const b = buddy.getBounds()
  const fixed = placeOnVisibleDisplay({ ...b, ...BUDDY_SIZE }, workAreas())
  if (fixed.x !== b.x || fixed.y !== b.y || b.width !== BUDDY_SIZE.width || b.height !== BUDDY_SIZE.height) {
    buddy.setBounds(fixed)
    persistBuddy(fixed)
  }
}

function initialBuddyRect(): Rect {
  const saved = store.state.buddy
  if (saved) return placeOnVisibleDisplay({ x: saved.x, y: saved.y, ...BUDDY_SIZE }, workAreas())
  return defaultBuddyPosition(BUDDY_SIZE, screen.getPrimaryDisplay().workArea)
}

// ---------------------------------------------------------------- panel

/** Where the panel should attach: the buddy, or the corner it would sit in when hidden. */
function panelAnchor(): Rect {
  if (!buddyHidden() && buddy.isVisible()) return buddy.getBounds()
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  return defaultBuddyPosition(BUDDY_SIZE, display.workArea)
}

function positionPanel(): void {
  const anchor = panelAnchor()
  const wa = screen.getDisplayMatching(anchor).workArea
  const p = placePanel(anchor, wa, PANEL_SIZE, { gap: 0, margin: 6, minWidth: 300, minHeight: 300 })
  panel.setBounds({ x: p.x, y: p.y, width: p.width, height: p.height })
}

function showPanel(view: PanelView = 'home', focusInput = true): void {
  positionPanel()
  panelShownAt = Date.now()
  panel.show()
  panel.focus()
  panel.webContents.focus()
  const evt: PanelShownEvent = { view, focusInput }
  panel.webContents.send(IPC.panelShown, evt)
  cue('perk')
}

function hidePanel(): void {
  if (!panel.isVisible()) return
  panel.hide()
  panel.webContents.send(IPC.panelHidden)
  cue('tuck')
  // Hiding the active window lets Windows hand focus back to the app you were in
  // (the buddy is non-activating, so it's skipped). On macOS, deactivate the app.
  if (isMac && !BrowserWindow.getAllWindows().some((w) => w.isVisible() && w.isFocusable() && w !== panel)) {
    app.hide()
    if (!buddyHidden()) buddy.showInactive()
  }
}

function togglePanel(): void {
  if (panel.isVisible() && panel.isFocused()) hidePanel()
  // Clicking the tray icon blurs the panel (closing it) just before the click arrives;
  // that click meant "close", so don't reopen.
  else if (!panel.isVisible() && Date.now() - hiddenByBlurAt < 300) return
  else showPanel('home', true)
}

// ---------------------------------------------------------------- buddy visibility

async function setBuddyHidden(hidden: boolean): Promise<void> {
  try {
    await store.update((s) => {
      const b = buddy.getBounds()
      return { ...s, buddy: { x: s.buddy?.x ?? b.x, y: s.buddy?.y ?? b.y, hidden } }
    })
  } catch (err) {
    console.error('[panda] could not save buddy visibility', err)
  }
  if (hidden) buddy.hide()
  else {
    ensureBuddyVisible()
    buddy.showInactive()
    cue('settle')
  }
  if (panel.isVisible()) positionPanel()
  rebuildTrayMenu()
  broadcast()
}

function resetBuddyPosition(): void {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const rect = defaultBuddyPosition(BUDDY_SIZE, display.workArea)
  buddy.setBounds(rect)
  persistBuddy(rect)
  if (buddyHidden()) void setBuddyHidden(false)
  else cue('settle')
  if (panel.isVisible()) positionPanel()
}

// ---------------------------------------------------------------- shortcut

function onShortcut(): void {
  togglePanel()
}

function tryRegister(accelerator: string): ShortcutStatus {
  const label = displayAccelerator(accelerator, isMac)
  try {
    if (globalShortcut.register(accelerator, onShortcut)) return { accelerator, registered: true }
    return {
      accelerator,
      registered: false,
      problem: `${label} is already used by another app. Pick a different shortcut.`
    }
  } catch {
    return { accelerator, registered: false, problem: `${label} isn’t a shortcut Panda can use.` }
  }
}

async function changeShortcut(accelerator: string): Promise<ShortcutStatus> {
  const previous = wantedShortcut
  if (accelerator === previous && shortcutStatus.registered) return shortcutStatus
  globalShortcut.unregisterAll()
  const attempt = tryRegister(accelerator)
  if (!attempt.registered) {
    // Put the old one back so you aren't left without a shortcut.
    shortcutStatus = tryRegister(previous)
    rebuildTrayMenu()
    broadcast()
    return attempt
  }
  shortcutStatus = attempt
  wantedShortcut = accelerator
  try {
    await store.update((s) => ({ ...s, settings: { ...s.settings, shortcut: accelerator } }))
  } catch {
    return { ...attempt, problem: 'The shortcut works now, but Panda couldn’t save it for next time.' }
  }
  rebuildTrayMenu()
  broadcast()
  return attempt
}

function warnShortcutProblem(): void {
  if (shortcutStatus.registered || !Notification.isSupported()) return
  const n = new Notification({
    title: 'Panda needs a different shortcut',
    body: `${shortcutStatus.problem ?? 'The shortcut could not be registered.'} Click here to choose one.`,
    silent: true
  })
  n.on('click', () => showPanel('settings', false))
  n.show()
}

// ---------------------------------------------------------------- tray & menus

function menuTemplate(): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = [
    { label: 'Open Panda', click: () => showPanel('home', true) },
    { label: buddyHidden() ? 'Show buddy' : 'Hide buddy', click: () => void setBuddyHidden(!buddyHidden()) },
    { label: 'Settings', click: () => showPanel('settings', false) }
  ]
  if (!shortcutStatus.registered) {
    items.push({ label: 'Shortcut unavailable – choose another…', click: () => showPanel('settings', false) })
  }
  items.push({ type: 'separator' }, { label: 'Quit', click: () => quit() })
  return items
}

function rebuildTrayMenu(): void {
  if (!tray) return
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()))
  const label = shortcutStatus.registered ? ` (${displayAccelerator(shortcutStatus.accelerator, isMac)})` : ''
  tray.setToolTip(`Panda${label}`)
}

function createTray(): void {
  const file = process.platform === 'win32' ? 'tray.ico' : 'tray.png'
  const image = nativeImage.createFromPath(join(resourcesDir(), file))
  if (isMac) image.setTemplateImage(false)
  tray = new Tray(image)
  tray.on('click', () => togglePanel())
  rebuildTrayMenu()
}

function quit(): void {
  quitting = true
  app.quit()
}

// ---------------------------------------------------------------- IPC

function fromPanel(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return !!panel && e.sender === panel.webContents
}
function fromBuddy(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return !!buddy && e.sender === buddy.webContents
}
function fromOurs(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return fromPanel(e) || fromBuddy(e)
}

const SAVE_CUES = new Set(['addNote', 'setNextStep', 'promoteNote', 'completeNextStep'])

function registerIpc(): void {
  ipcMain.handle(IPC.getSnapshot, (e) => (fromOurs(e) ? snapshot() : null))

  ipcMain.handle(IPC.act, async (e, raw: unknown): Promise<ActionResult> => {
    if (!fromPanel(e)) return { ok: false, error: 'Not allowed.' }
    const action = parseAction(raw)
    if (!action) return { ok: false, error: 'Panda didn’t understand that request.' }
    try {
      const { createdId } = await store.dispatch(action)
      if (action.type === 'updateSettings' && action.patch.openAtLogin !== undefined && !isE2E) {
        if (process.platform === 'win32' || isMac) app.setLoginItemSettings({ openAtLogin: action.patch.openAtLogin })
      }
      if (SAVE_CUES.has(action.type)) cue('nod')
      if (action.type !== 'saveDraft') broadcast()
      return { ok: true, snapshot: snapshot(), createdId }
    } catch (err) {
      if (err instanceof DomainError) return { ok: false, error: err.message }
      console.error('[panda] save failed', err)
      return { ok: false, error: 'Panda couldn’t write to disk, so nothing was saved. Your text is still here.' }
    }
  })

  ipcMain.handle(IPC.setShortcut, async (e, acc: unknown) => {
    if (!fromPanel(e) || typeof acc !== 'string' || acc.length === 0 || acc.length > 100) {
      return { accelerator: String(acc), registered: false, problem: 'That shortcut isn’t valid.' }
    }
    return changeShortcut(acc)
  })

  ipcMain.on(IPC.shortcutRecording, (e, on: unknown) => {
    if (!fromPanel(e)) return
    // While recording, release the shortcut so its keys reach the recorder.
    if (on === true) {
      globalShortcut.unregisterAll()
    } else if (!globalShortcut.isRegistered(wantedShortcut)) {
      shortcutStatus = tryRegister(wantedShortcut)
      rebuildTrayMenu()
      broadcast()
    }
  })

  ipcMain.on(IPC.hidePanel, (e) => fromPanel(e) && hidePanel())

  ipcMain.handle(IPC.openExternal, async (e, url: unknown) => {
    if (!fromPanel(e) || typeof url !== 'string' || !isSafeExternalUrl(url)) return false
    await shell.openExternal(url)
    return true
  })

  ipcMain.handle(IPC.copyText, (e, text: unknown) => {
    if (!fromPanel(e) || typeof text !== 'string' || text.length > LIMITS.noteChars) return false
    clipboard.writeText(text)
    return true
  })

  ipcMain.on(IPC.showBuddy, (e, show: unknown) => fromPanel(e) && void setBuddyHidden(show !== true))
  ipcMain.on(IPC.resetBuddy, (e) => fromPanel(e) && resetBuddyPosition())
  ipcMain.on(IPC.openDataFolder, (e) => fromPanel(e) && shell.showItemInFolder(store.file))

  // --- buddy
  ipcMain.on(IPC.buddyClick, (e) => fromBuddy(e) && togglePanel())
  ipcMain.on(IPC.buddyMenu, (e) => {
    if (!fromBuddy(e)) return
    Menu.buildFromTemplate(menuTemplate()).popup({ window: buddy })
  })
  ipcMain.on(IPC.buddyInteractive, (e, interactive: unknown) => {
    if (!fromBuddy(e) || !canClickThrough) return
    if (interactive === true) buddy.setIgnoreMouseEvents(false)
    else buddy.setIgnoreMouseEvents(true, { forward: true })
  })
  ipcMain.on(IPC.buddyDrag, (e, phase: unknown, point: unknown) => {
    if (!fromBuddy(e)) return
    const p = point as { x?: unknown; y?: unknown } | null
    const cursor =
      p && typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y)
        ? { x: Math.round(p.x), y: Math.round(p.y) }
        : screen.getCursorScreenPoint()
    if (phase === 'start') {
      const b = buddy.getBounds()
      dragOffset = { dx: cursor.x - b.x, dy: cursor.y - b.y }
      if (panel.isVisible()) hidePanel()
    } else if (phase === 'move' && dragOffset) {
      // setBounds (not setPosition) so the size can't drift across mixed-DPI monitors.
      buddy.setBounds({ x: cursor.x - dragOffset.dx, y: cursor.y - dragOffset.dy, ...BUDDY_SIZE })
    } else if (phase === 'end' && dragOffset) {
      // Land exactly under the cursor (the last move may have been throttled away).
      const dropped = { x: cursor.x - dragOffset.dx, y: cursor.y - dragOffset.dy, ...BUDDY_SIZE }
      dragOffset = null
      const fixed = placeOnVisibleDisplay(dropped, workAreas())
      buddy.setBounds(fixed)
      persistBuddy(fixed)
    }
  })
}

// ---------------------------------------------------------------- hardening

function harden(): void {
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  app.on('web-contents-created', (_e, wc) => {
    wc.on('will-navigate', (ev) => ev.preventDefault())
    wc.on('will-attach-webview', (ev) => ev.preventDefault())
    // Links never open inside Panda. Ordinary web links go to the system browser,
    // and only when you clicked them (the renderer routes clicks through openExternal).
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  })
}

// ---------------------------------------------------------------- startup

const APP_ID = 'app.panda.desktop'

/**
 * Windows shows toast notifications only for apps whose Start-menu shortcut carries the
 * app's AppUserModelID. Stamp it onto the installer's shortcut if it's missing.
 */
function ensureStartMenuAppId(): void {
  if (process.platform !== 'win32' || !app.isPackaged) return
  const lnk = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Panda.lnk')
  try {
    const current = shell.readShortcutLink(lnk)
    if (current.appUserModelId !== APP_ID) {
      shell.writeShortcutLink(lnk, 'update', { ...current, target: process.execPath, appUserModelId: APP_ID })
    }
  } catch {
    // No shortcut (portable run, or removed by the user): nothing to do.
  }
}

async function start(): Promise<void> {
  harden()
  ensureStartMenuAppId()
  store = new Store(join(app.getPath('userData'), 'panda-data.json'), () => ({ now: Date.now(), newId: randomUUID }))
  const { recovered } = await store.load()
  registerIpc()

  const rect = initialBuddyRect()
  buddy = createBuddyWindow(rect)
  if (canClickThrough) buddy.setIgnoreMouseEvents(true, { forward: true })
  buddy.once('ready-to-show', () => {
    if (!buddyHidden()) {
      buddy.showInactive()
      cue('settle')
    }
  })

  panel = createPanelWindow()
  panel.on('blur', () => {
    // A short grace period stops the panel from vanishing during its own activation.
    if (store.state.settings.dismissOnBlur && panel.isVisible() && Date.now() - panelShownAt > 300) {
      hiddenByBlurAt = Date.now()
      hidePanel()
    }
  })
  panel.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      hidePanel()
    }
  })

  let debounce: NodeJS.Timeout | undefined
  const onDisplays = () => {
    clearTimeout(debounce)
    debounce = setTimeout(() => {
      ensureBuddyVisible()
      if (panel.isVisible()) positionPanel()
    }, 250)
  }
  screen.on('display-added', onDisplays)
  screen.on('display-removed', onDisplays)
  screen.on('display-metrics-changed', onDisplays)

  wantedShortcut = store.state.settings.shortcut
  shortcutStatus = tryRegister(wantedShortcut)
  createTray()
  if (!shortcutStatus.registered) panel.webContents.once('did-finish-load', warnShortcutProblem)
  if (recovered) console.warn('[panda] data file was unreadable; it was set aside and a fresh one started')

  if (isE2E) {
    ;(globalThis as Record<string, unknown>).__panda = {
      showPanel,
      hidePanel,
      onShortcut,
      setBuddyHidden,
      resetBuddyPosition,
      ensureBuddyVisible,
      menuLabels: () => menuTemplate().map((i) => i.label ?? '---'),
      clickMenu: (label: string) => menuTemplate().find((i) => i.label === label)?.click?.(undefined as never, undefined, undefined as never),
      state: () => store.state,
      shortcut: () => shortcutStatus,
      buddyBounds: () => buddy.getBounds(),
      buddyVisible: () => buddy.isVisible(),
      panelBounds: () => panel.getBounds(),
      panelVisible: () => panel.isVisible(),
      workAreas,
      setBuddyBounds: (r: Rect) => buddy.setBounds(r),
      quit
    }
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  if (process.platform === 'win32') app.setAppUserModelId(APP_ID)
  app.on('second-instance', () => showPanel('home', true))
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('will-quit', () => globalShortcut.unregisterAll())
  // Panda lives in the tray; closing windows never quits it.
  app.on('window-all-closed', () => {})
  if (isMac) app.dock?.hide()
  void app.whenReady().then(start)
}
