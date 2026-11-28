// Panda's main process: owns the windows, tray, global shortcuts, geometry bridge and
// the one authoritative state. Renderers reach any of it only through the preload bridge.

import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  net,
  Notification,
  protocol,
  screen,
  session,
  shell,
  Tray,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
  type WebContents
} from 'electron'
import { join, normalize, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { displayAccelerator } from '../shared/accelerator.ts'
import { parseAction } from '../shared/actions.ts'
import { isSafeExternalUrl } from '../shared/notebook.ts'
import { isAcceleratorLike } from '../shared/state.ts'
import { IPC, LIMITS, type RemoteProvider, type ShortcutStatus, type Surface, type VoiceEvent } from '../shared/types.ts'
import { Panda, setReducedFromRenderer } from './app.ts'
import { BubbleController, markQuitting } from './bubble.ts'
import { BuddyController } from './buddy.ts'
import { Companion } from './companion.ts'
import { createGeometry } from './geometry/index.ts'
import { IslandController } from './island.ts'
import { clearKey, keyStatus, saveKey, secureStorageAvailable, testConnection } from './llm.ts'
import { Store } from './store.ts'
import { VoiceController } from './voice.ts'
import { createAppWindow, resourcesDir } from './windows.ts'
import { randomUUID } from 'node:crypto'

const isE2E = process.env.PANDA_E2E === '1'
if (process.env.PANDA_USER_DATA) app.setPath('userData', process.env.PANDA_USER_DATA)
const isMac = process.platform === 'darwin'

// Linux under Wayland: Electron runs as a native Wayland client there, and Wayland doesn't
// let apps place their own windows or keep them on top, so the Island couldn't sit at the top
// centre and Panda couldn't perch. When XWayland is available (DISPLAY is set), start again
// through it. The platform is chosen before this code runs, so it has to be a relaunch with
// the flag. An AppImage relaunches its own file (its mount disappears when this process
// exits). Without XWayland Panda carries on as a Wayland client.
const relaunchingForX11 =
  process.platform === 'linux' && !!process.env.WAYLAND_DISPLAY && !!process.env.DISPLAY && !process.argv.some((a) => a.startsWith('--ozone-platform')) && !process.env.PANDA_NATIVE_WAYLAND
if (relaunchingForX11) {
  if (process.env.PANDA_E2E) console.log("[panda] relaunching through XWayland")
  app.relaunch({ execPath: process.env.APPIMAGE || process.execPath, args: [...process.argv.slice(1), '--ozone-platform=x11'] })
  app.exit(0)
}
const APP_ID = 'app.panda.desktop'

// Models and the WASM runtime are served from the app's resources folder on this scheme.
protocol.registerSchemesAsPrivileged([
  { scheme: 'panda-asset', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
])

let panda: Panda
let buddy: BuddyController
let island: IslandController
let bubble: BubbleController
let voice: VoiceController
let companion: Companion
let appWin: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false

// ---------------------------------------------------------------- asset protocol

const MIME: Record<string, string> = {
  '.json': 'application/json',
  '.onnx': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.txt': 'text/plain'
}

function registerAssetProtocol(): void {
  const root = resourcesDir()
  const allowed = [join(root, 'models'), join(root, 'ort')]
  protocol.handle('panda-asset', async (req) => {
    const url = new URL(req.url)
    const rel = decodeURIComponent(`${url.hostname}${url.pathname}`)
    const file = normalize(resolve(root, rel))
    if (!allowed.some((dir) => file.startsWith(dir + sep))) return new Response('not found', { status: 404 })
    const res = await net.fetch(pathToFileURL(file).toString()).catch(() => null)
    if (!res || !res.ok) return new Response('not found', { status: 404 })
    const ext = file.slice(file.lastIndexOf('.'))
    return new Response(res.body, { headers: { 'content-type': MIME[ext] ?? 'application/octet-stream', 'access-control-allow-origin': '*' } })
  })
}

// ---------------------------------------------------------------- app window (settings & notebook)

function openApp(section = 'island'): void {
  if (!appWin || appWin.isDestroyed()) {
    appWin = createAppWindow()
    panda.windows.app = appWin
    appWin.webContents.once('did-finish-load', () => appWin?.webContents.send(IPC.appSection, section))
    appWin.once('ready-to-show', () => appWin?.show())
    appWin.on('closed', () => {
      appWin = null
      delete panda.windows.app
    })
  } else {
    appWin.webContents.send(IPC.appSection, section)
    if (appWin.isMinimized()) appWin.restore()
    appWin.show()
    appWin.focus()
  }
}

// ---------------------------------------------------------------- shortcuts

let lastTalkPress = 0
let recordingShortcut = false

function onIslandShortcut(): void {
  if (panda.state.settings.island.visibility === 'off') bubble.toggle()
  else island.toggle()
}

/**
 * The talk shortcut: press and hold to talk, release to send. Key auto-repeat fires
 * the callback repeatedly while held, so presses closer together than 250 ms are the
 * same hold. A quick tap starts a recording that the next press stops.
 */
function onTalkShortcut(): void {
  const now = Date.now()
  const repeat = now - lastTalkPress < 250
  lastTalkPress = now
  if (repeat) return
  const v = panda.runtime.voice
  if (v.phase === 'listening' || v.phase === 'starting') {
    voice.stop()
    return
  }
  const surface = talkSurface()
  voice.start(surface, 'hold')
}

/** Where a hotkey-started recording is shown: the island, or the bubble if the island is off. */
function talkSurface(): Surface {
  if (panda.state.settings.island.visibility !== 'off' && island.expand()) return 'island'
  bubble.open()
  return 'bubble'
}

function tryRegister(accelerator: string, fn: () => void): ShortcutStatus {
  const label = displayAccelerator(accelerator, isMac)
  try {
    if (globalShortcut.register(accelerator, fn)) return { accelerator, registered: true }
    return { accelerator, registered: false, problem: `${label} is already used by another app.` }
  } catch {
    return { accelerator, registered: false, problem: `${label} isn’t a shortcut Panda can use.` }
  }
}

function registerShortcuts(): void {
  globalShortcut.unregisterAll()
  if (recordingShortcut) return
  const s = panda.state.settings
  panda.runtime.shortcuts = {
    island: tryRegister(s.islandShortcut, onIslandShortcut),
    talk: s.talkShortcut === s.islandShortcut ? { accelerator: s.talkShortcut, registered: false, problem: 'Same as the island shortcut.' } : tryRegister(s.talkShortcut, onTalkShortcut)
  }
  rebuildTray()
  panda.changed()
}

async function setShortcut(which: 'island' | 'talk', accelerator: string): Promise<ShortcutStatus> {
  const key = which === 'island' ? 'islandShortcut' : 'talkShortcut'
  const other = which === 'island' ? panda.state.settings.talkShortcut : panda.state.settings.islandShortcut
  if (accelerator === other) return { accelerator, registered: false, problem: 'That’s already your other Panda shortcut.' }
  const previous = panda.state.settings[key]
  globalShortcut.unregister(previous)
  const attempt = tryRegister(accelerator, which === 'island' ? onIslandShortcut : onTalkShortcut)
  if (!attempt.registered) {
    registerShortcuts() // put the old one back
    return attempt
  }
  globalShortcut.unregister(accelerator)
  await panda.commit((st) => ({ ...st, settings: { ...st.settings, [key]: accelerator } }))
  registerShortcuts()
  return attempt
}

function warnShortcutProblems(): void {
  const bad = Object.values(panda.runtime.shortcuts).find((s) => !s.registered)
  if (!bad || !Notification.isSupported() || isE2E) return
  const n = new Notification({ title: 'Panda needs a different shortcut', body: `${bad.problem ?? ''} Click to choose another.`, silent: true })
  n.on('click', () => openApp('general'))
  n.show()
}

// ---------------------------------------------------------------- tray & menus

function menuTemplate(): MenuItemConstructorOptions[] {
  const s = panda.state.settings
  const sc = panda.runtime.shortcuts
  const items: MenuItemConstructorOptions[] = [
    { label: 'Open Panda Island', click: () => (s.island.visibility === 'off' ? bubble.open() : island.expand()), accelerator: sc.island.registered ? sc.island.accelerator : undefined, registerAccelerator: false },
    { label: 'Talk to Panda', click: () => voice.start(talkSurface(), 'toggle') },
    { label: 'Chat beside Panda', click: () => bubble.open() },
    buddy.stunting && buddy.stunting !== 'wake'
      ? { label: 'Stop the surprise', click: () => buddy.cancelStunt() }
      : { label: 'Surprise me', enabled: !s.character.hidden, click: () => (bubble.close(), buddy.surprise()) },
    { type: 'separator' },
    { label: s.character.hidden ? 'Show buddy' : 'Hide buddy', click: () => void setCharacter({ hidden: !s.character.hidden }) },
    { label: 'Click-through', type: 'checkbox', checked: s.character.clickThrough, click: () => void setCharacter({ clickThrough: !s.character.clickThrough }) },
    { label: 'Quiet mode', type: 'checkbox', checked: s.quiet, click: () => void companion.act({ type: 'settings.update', patch: { quiet: !s.quiet } }) },
    {
      label: 'Island',
      submenu: (['always', 'activity', 'off'] as const).map((v) => ({
        label: v === 'always' ? 'Always show' : v === 'activity' ? 'Show during activity' : 'Off',
        type: 'radio' as const,
        checked: s.island.visibility === v,
        click: () => void companion.act({ type: 'settings.update', patch: { island: { visibility: v } } })
      }))
    },
    { type: 'separator' },
    { label: 'Notebook…', click: () => openApp('notebook') },
    { label: 'Settings…', click: () => openApp('island') }
  ]
  for (const [name, st] of Object.entries(sc)) {
    if (!st.registered) items.push({ label: `${name === 'island' ? 'Island' : 'Talk'} shortcut unavailable – choose another…`, click: () => openApp('general') })
  }
  items.push({ type: 'separator' }, { label: 'Put buddy back in the corner', click: () => buddy.reset() }, { label: 'Quit', click: () => quit() })
  return items
}

async function setCharacter(patch: Partial<typeof panda.state.settings.character>): Promise<void> {
  await companion.act({ type: 'settings.update', patch: { character: patch } })
}

function rebuildTray(): void {
  if (!tray) return
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()))
  const sc = panda.runtime.shortcuts.island
  tray.setToolTip(`Panda${sc.registered ? ` (${displayAccelerator(sc.accelerator, isMac)})` : ''}`)
}

function createTray(): void {
  const image = nativeImage.createFromPath(join(resourcesDir(), process.platform === 'win32' ? 'tray.ico' : 'tray.png'))
  tray = new Tray(image)
  tray.on('click', () => (panda.state.settings.island.visibility === 'off' ? bubble.toggle() : island.toggle()))
  rebuildTray()
}

let quitWatchdog: NodeJS.Timeout | null = null
const backgroundTimers: NodeJS.Timeout[] = []
let stopDisplayDebounce = () => {}
let timersStopped = false

/**
 * Stop every main-process timer before any window goes away. They read their windows
 * (the character's 200 ms glance check calls win.isVisible()), and one firing between a
 * window closing and the process exiting threw "Object has been destroyed". Electron then
 * showed an uncaught-exception dialog that kept Panda alive: Quit seemed to do nothing,
 * about 1 time in 6 in the Linux desktop check.
 */
function stopTimers(): void {
  if (timersStopped) return
  timersStopped = true
  backgroundTimers.forEach(clearInterval)
  stopDisplayDebounce()
  buddy?.dispose()
  island?.dispose()
  companion?.dispose()
}

/**
 * Safety net: if Panda is somehow still running 3 s after Quit, close what's left and exit.
 * Saves are atomic (temp file + rename), so nothing is lost.
 */
function armQuitWatchdog(): void {
  if (quitWatchdog) return
  quitWatchdog = setTimeout(() => {
    console.warn(`[panda] quit stalled with ${BrowserWindow.getAllWindows().length} window(s) still open; forcing exit`)
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.destroy()
    globalShortcut.unregisterAll()
    app.exit(0)
  }, 3000)
}

function quit(): void {
  quitting = true
  markQuitting()
  stopTimers()
  armQuitWatchdog()
  app.quit()
}

// ---------------------------------------------------------------- settings side effects

function applySettings(prev: typeof panda.state.settings): void {
  const s = panda.state.settings
  if (s.character.size !== prev.character.size) buddy.applySize()
  if (s.character.clickThrough !== prev.character.clickThrough) buddy.applyMouseMode()
  if (s.character.hidden !== prev.character.hidden || s.character.hideInFullscreen !== prev.character.hideInFullscreen) buddy.refreshVisibility()
  if (s.openAtLogin !== prev.openAtLogin && !isE2E && (process.platform === 'win32' || isMac)) app.setLoginItemSettings({ openAtLogin: s.openAtLogin })
  if (JSON.stringify(s.island) !== JSON.stringify(prev.island)) {
    island.layout()
    island.refresh()
  }
  // If every surface that could show a live recording is gone, end the capture.
  endOrphanedCapture()
  rebuildTray()
}

function endOrphanedCapture(): void {
  const v = panda.runtime.voice
  if (v.phase !== 'starting' && v.phase !== 'listening') return
  const shown = (v.surface === 'island' && panda.runtime.islandVisible) || (v.surface === 'bubble' && panda.runtime.bubbleOpen)
  if (!shown) {
    voice.cancel()
    panda.feedback('info', 'Recording stopped: its indicator was hidden.')
  }
}

// ---------------------------------------------------------------- IPC

function senderIs(e: IpcMainEvent | IpcMainInvokeEvent, ...names: (keyof Panda['windows'])[]): boolean {
  return names.some((n) => panda.windows[n] && e.sender === panda.windows[n]!.webContents)
}
const ui = ['buddy', 'bubble', 'island', 'app'] as const
function surfaceOf(wc: WebContents): Surface | null {
  if (panda.windows.island?.webContents === wc) return 'island'
  if (panda.windows.bubble?.webContents === wc) return 'bubble'
  return null
}

function registerIpc(): void {
  ipcMain.handle(IPC.getSnapshot, (e) => (senderIs(e, ...ui) ? panda.snapshot() : null))
  ipcMain.handle(IPC.act, async (e, raw: unknown) => {
    if (!senderIs(e, 'bubble', 'island', 'app')) return { ok: false, error: 'Not allowed.' }
    const action = parseAction(raw)
    if (!action) return { ok: false, error: 'Panda didn’t understand that request.' }
    return companion.act(action, surfaceOf(e.sender))
  })
  ipcMain.handle(IPC.setShortcut, async (e, which: unknown, acc: unknown) => {
    if (!senderIs(e, 'app') || (which !== 'island' && which !== 'talk') || !isAcceleratorLike(acc)) {
      return { accelerator: String(acc), registered: false, problem: 'That shortcut isn’t valid.' }
    }
    return setShortcut(which, acc)
  })
  ipcMain.on(IPC.shortcutRecording, (e, on: unknown) => {
    if (!senderIs(e, 'app')) return
    recordingShortcut = on === true
    registerShortcuts()
  })
  ipcMain.on(IPC.claimComposer, (e, s: unknown) => {
    if (!senderIs(e, 'bubble', 'island') || (s !== 'island' && s !== 'bubble')) return
    panda.runtime.composer = s
    panda.changed()
  })
  // voice (from the bubble or island)
  ipcMain.on(IPC.voiceStart, (e, s: unknown, mode: unknown) => {
    if (!senderIs(e, 'bubble', 'island') || (s !== 'island' && s !== 'bubble')) return
    voice.start(s, mode === 'toggle' ? 'toggle' : 'hold')
  })
  ipcMain.on(IPC.voiceRelease, (e) => senderIs(e, 'bubble', 'island') && voice.release())
  ipcMain.on(IPC.voiceStop, (e) => senderIs(e, 'bubble', 'island') && voice.stop())
  ipcMain.on(IPC.voiceCancel, (e) => senderIs(e, 'bubble', 'island') && voice.cancel())
  ipcMain.on(IPC.stopSpeaking, (e) => senderIs(e, 'bubble', 'island') && voice.stopSpeaking())
  // voice (from the hidden voice window only)
  ipcMain.on(IPC.voiceEvent, (e, ev: unknown) => {
    if (!senderIs(e, 'voice') || !ev || typeof ev !== 'object') return
    const event = ev as VoiceEvent
    if (event.type === 'transcript' && (typeof event.text !== 'string' || event.text.length > LIMITS.chatChars)) return
    voice.handle(event)
  })
  ipcMain.on(IPC.voiceLevelsIn, (e, levels: unknown) => {
    if (!senderIs(e, 'voice') || !Array.isArray(levels) || levels.length > 32) return
    voice.relayLevels(levels.map((n) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0)))
  })
  // windows
  ipcMain.on(IPC.island, (e, cmd: unknown) => {
    if (!senderIs(e, 'island', 'bubble', 'app')) return
    if (cmd === 'expand') island.expand()
    else if (cmd === 'games') island.expand(false) // the Games button: no caret in the composer
    else if (cmd === 'collapse') island.collapse()
    else if (cmd === 'toggle') island.toggle()
  })
  ipcMain.on(IPC.islandResize, (e, size: unknown) => {
    if (!senderIs(e, 'island') || !isSize(size)) return
    island.resize(size)
  })
  ipcMain.on(IPC.bubble, (e, cmd: unknown) => {
    if (!senderIs(e, 'bubble', 'island', 'buddy')) return
    if (cmd === 'open') bubble.open()
    else if (cmd === 'close') bubble.close()
    else if (cmd === 'toggle') bubble.toggle()
  })
  ipcMain.on(IPC.bubbleResize, (e, size: unknown) => senderIs(e, 'bubble') && isSize(size) && bubble.resize(size))
  ipcMain.on(IPC.interactive, (e, v: unknown) => {
    const on = v === true
    if (senderIs(e, 'buddy')) buddy.setInteractive(on)
    else if (senderIs(e, 'island')) island.setInteractive(on)
    else if (senderIs(e, 'bubble')) bubble.setInteractive(on)
  })
  ipcMain.on(IPC.openApp, (e, section: unknown) => {
    if (!senderIs(e, ...ui)) return
    openApp(typeof section === 'string' && /^[a-z]{1,20}$/.test(section) ? section : 'island')
  })
  ipcMain.on(IPC.showBuddy, (e, show: unknown) => senderIs(e, 'app', 'bubble', 'island') && void setCharacter({ hidden: show !== true }))
  ipcMain.on(IPC.resetBuddy, (e) => senderIs(e, 'app', 'bubble') && buddy.reset())
  ipcMain.handle(IPC.openExternal, async (e, url: unknown) => {
    if (!senderIs(e, 'app', 'bubble', 'island') || typeof url !== 'string' || !isSafeExternalUrl(url)) return false
    await shell.openExternal(url)
    return true
  })
  ipcMain.handle(IPC.copyText, (e, text: unknown) => {
    if (!senderIs(e, 'app', 'bubble', 'island') || typeof text !== 'string' || text.length > LIMITS.noteChars) return false
    clipboard.writeText(text)
    return true
  })
  ipcMain.on(IPC.openDataFolder, (e) => senderIs(e, 'app') && shell.showItemInFolder(panda.runtime.dataFile))
  const isProvider = (v: unknown): v is RemoteProvider => v === 'claude' || v === 'openai' || v === 'groq' || v === 'custom'
  ipcMain.handle(IPC.saveKey, async (e, provider: unknown, key: unknown) => {
    if (!senderIs(e, 'app') || !isProvider(provider) || typeof key !== 'string' || key.length > 400) return { ok: false, error: 'Not allowed.' }
    const r = await saveKey(provider, key)
    panda.runtime.keys = await keyStatus()
    panda.changed()
    return r
  })
  ipcMain.handle(IPC.clearKey, async (e, provider: unknown) => {
    if (!senderIs(e, 'app') || !isProvider(provider)) return
    await clearKey(provider)
    panda.runtime.keys = await keyStatus()
    panda.changed()
  })
  ipcMain.handle(IPC.testClaude, async (e, provider: unknown) => {
    if (!senderIs(e, 'app') || !isProvider(provider)) return { ok: false, message: 'Not allowed.' }
    const c = panda.state.settings.chat
    return testConnection({ provider, model: c.models[provider], customBaseUrl: c.customBaseUrl })
  })
  // buddy
  ipcMain.on(IPC.buddyDrag, (e, phase: unknown, pt: unknown) => {
    if (!senderIs(e, 'buddy')) return
    const p = pt as { x?: unknown; y?: unknown } | null
    const point = p && typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: Math.round(p.x), y: Math.round(p.y) } : screen.getCursorScreenPoint()
    if (phase === 'start') {
      bubble.close()
      buddy.dragStart(point)
    } else if (phase === 'move') buddy.dragMove(point)
    else if (phase === 'end') buddy.dragEnd(point)
  })
  ipcMain.on(IPC.buddyClick, (e) => {
    if (!senderIs(e, 'buddy')) return
    // Mid-stunt a click is a poke: Panda giggles and carries on.
    if (buddy.stunting) {
      if (buddy.stunting !== 'wake') panda.send('buddy', IPC.cue, 'giggle')
      return
    }
    // Asleep: a click wakes Panda with a start (the stunt goes first, so the renderer
    // plays the dramatic wake rather than the gentle one).
    if (panda.runtime.pose === 'sleeping') {
      buddy.startStunt('wake')
      return
    }
    panda.touch()
    bubble.toggle()
  })
  ipcMain.on(IPC.buddyMenu, (e) => senderIs(e, 'buddy') && buddy.popupMenu())
  ipcMain.on(IPC.surprise, (e) => senderIs(e, 'app') && buddy.surprise())
  ipcMain.on(IPC.buddyPat, (e) => {
    if (!senderIs(e, 'buddy')) return
    // A pat while asleep: a sleepy smile, and Panda keeps dozing.
    if (panda.runtime.pose === 'sleeping') return panda.send('buddy', IPC.cue, 'sleepPat')
    if (buddy.stunting) return panda.send('buddy', IPC.cue, 'giggle')
    panda.touch()
    panda.pose('happy', 1600)
    panda.send('buddy', IPC.cue, 'pat')
  })
  ipcMain.on('panda:system-motion', (e, reduced: unknown) => {
    if (!senderIs(e, 'buddy')) return
    setReducedFromRenderer(reduced === true)
    panda.changed()
  })
}

function isSize(v: unknown): v is { width: number; height: number } {
  const s = v as { width?: unknown; height?: unknown } | null
  return !!s && typeof s.width === 'number' && typeof s.height === 'number' && Number.isFinite(s.width) && Number.isFinite(s.height)
}

// ---------------------------------------------------------------- hardening

function harden(): void {
  // Deny every permission except the microphone, and only for the hidden voice window.
  const allowMic = (wc: WebContents | null, permission: string, details?: { mediaTypes?: string[] }) =>
    !!wc && wc === panda.windows.voice?.webContents && permission === 'media' && (details?.mediaTypes ?? ['audio']).every((t) => t === 'audio')
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) =>
    cb(allowMic(wc, permission, details as { mediaTypes?: string[] }))
  )
  session.defaultSession.setPermissionCheckHandler((wc, permission) => !!wc && wc === panda.windows.voice?.webContents && permission === 'media')
  app.on('web-contents-created', (_e, wc) => {
    wc.on('will-navigate', (ev) => ev.preventDefault())
    wc.on('will-attach-webview', (ev) => ev.preventDefault())
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  })
}

// ---------------------------------------------------------------- startup

/** Windows shows toasts only for apps whose Start-menu shortcut carries the app's id. */
function ensureStartMenuAppId(): void {
  if (process.platform !== 'win32' || !app.isPackaged) return
  const lnk = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Panda.lnk')
  try {
    const current = shell.readShortcutLink(lnk)
    if (current.appUserModelId !== APP_ID) shell.writeShortcutLink(lnk, 'update', { ...current, target: process.execPath, appUserModelId: APP_ID })
  } catch {
    // no shortcut (portable run): nothing to do
  }
}

async function start(): Promise<void> {
  ensureStartMenuAppId()
  registerAssetProtocol()
  const geometry = await createGeometry()
  const store = new Store(join(app.getPath('userData'), 'panda-data.json'), () => ({ now: Date.now(), newId: randomUUID }))
  const { recovered, migrated } = await store.load()
  panda = new Panda(store, geometry, store.file)
  harden()
  panda.runtime.secureStorage = secureStorageAvailable()
  panda.runtime.keys = await keyStatus()

  buddy = new BuddyController(panda)
  island = new IslandController(panda)
  bubble = new BubbleController(panda, buddy)
  voice = new VoiceController(panda)
  companion = new Companion(panda, island, voice)

  registerIpc()
  buddy.create()
  panda.windows.buddy = buddy.win
  bubble.create()
  panda.windows.bubble = bubble.win
  island.create()
  panda.windows.island = island.win
  voice.create()

  buddy.onMoved = () => bubble.reposition()
  buddy.menu = () => menuTemplate()
  island.onExpandBlocked = () => bubble.open()
  voice.canShow = (s) => (s === 'island' ? panda.state.settings.island.visibility !== 'off' : true)
  voice.onTranscript = (text, surface) => {
    // The transcript enters the same pipeline as typing.
    void companion.act({ type: 'chat.send', text, via: 'voice' }, surface)
  }
  companion.onSettingsChanged = applySettings
  companion.start()

  // Re-evaluate visibility whenever state changes (activity mode, fullscreen, expanded…).
  panda.onChange(() => {
    island.refresh()
    endOrphanedCapture()
  })

  let debounce: NodeJS.Timeout | undefined
  const onDisplays = () => {
    clearTimeout(debounce)
    debounce = setTimeout(() => {
      panda.refreshDisplays()
      buddy.ensureOnScreen()
      island.layout()
      bubble.reposition()
      panda.changed()
    }, 250)
  }
  screen.on('display-added', onDisplays)
  screen.on('display-removed', onDisplays)
  screen.on('display-metrics-changed', onDisplays)
  stopDisplayDebounce = () => clearTimeout(debounce)

  // Full-screen apps: checked every 2 s (one shell query on Windows), applied per surface.
  backgroundTimers.push(setInterval(() => {
    const full = geometry.fullscreenOn(screen.getAllDisplays().map((d) => d.bounds))
    if (full !== panda.runtime.fullscreen) {
      panda.runtime.fullscreen = full
      buddy.refreshVisibility()
      island.refresh()
      panda.changed()
    }
  }, 2000))
  backgroundTimers.push(setInterval(() => panda.tickPose(), 5_000))

  registerShortcuts()
  createTray()
  island.win.webContents.once('did-finish-load', warnShortcutProblems)
  if (recovered) panda.feedback('error', 'Panda’s data file was unreadable. It was kept aside and a fresh one started.')
  if (migrated) panda.feedback('success', 'Your notes and next steps moved to the Notebook.', { dwellMs: 8000 })

  if (isE2E) exposeTestHooks()
}

function exposeTestHooks(): void {
  ;(globalThis as Record<string, unknown>).__panda = {
    state: () => panda.state,
    runtime: () => panda.runtime,
    act: (a: never) => companion.act(a),
    buddyBounds: () => buddy.win.getBounds(),
    sceneBounds: () => buddy.sceneRect(),
    surprise: (name?: string) => buddy.surprise(name as never),
    startStunt: (name: string) => buddy.startStunt(name as never),
    cancelStunt: () => buddy.cancelStunt(),
    idleFor: (ms: number) => panda.idleFor(ms),
    buddyVisible: () => buddy.win.isVisible(),
    buddyIgnoring: () => buddy.win.isFocusable(),
    islandBounds: () => island.win.getBounds(),
    islandVisible: () => island.win.isVisible(),
    islandFocusable: () => island.win.isFocusable(),
    islandFocused: () => island.win.isFocused(),
    bubbleBounds: () => bubble.win.getBounds(),
    bubbleVisible: () => bubble.win.isVisible(),
    expandIsland: () => island.expand(),
    collapseIsland: () => island.collapse(),
    openBubble: () => bubble.open(),
    closeBubble: () => bubble.close(),
    dropBuddy: (r: { x: number; y: number }) => buddy.dropAt({ ...r, width: 0, height: 0 }),
    resetBuddy: () => buddy.reset(),
    talk: () => onTalkShortcut(),
    voiceStart: (s: Surface, m: 'hold' | 'toggle') => voice.start(s, m),
    voiceRelease: () => voice.release(),
    voiceStop: () => voice.stop(),
    geometryName: () => panda.geometry.name,
    listWindows: () => panda.geometry.list(),
    workAreas: () => screen.getAllDisplays().map((d) => d.workArea),
    menuLabels: () => menuTemplate().map((i) => i.label ?? '---'),
    clickMenu: (label: string) => menuTemplate().find((i) => i.label === label)?.click?.(undefined as never, undefined, undefined as never),
    shortcuts: () => panda.runtime.shortcuts,
    openApp: (s: string) => openApp(s),
    setFullscreen: (v: boolean) => {
      panda.runtime.fullscreen = v
      buddy.refreshVisibility()
      island.refresh()
      panda.changed()
    },
    quit
  }
}

if (relaunchingForX11) {
  if (process.env.PANDA_E2E) console.log("[panda] relaunching through XWayland")
  // exiting: the relaunched process does the work
} else if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  if (process.platform === 'win32') app.setAppUserModelId(APP_ID)
  app.on('second-instance', () => (panda?.state.settings.island.visibility === 'off' ? bubble?.open() : island?.expand()))
  app.on('before-quit', () => {
    quitting = true
    markQuitting()
    stopTimers()
    armQuitWatchdog()
  })
  app.on('will-quit', () => globalShortcut.unregisterAll())
  app.on('window-all-closed', () => {})
  if (isMac) app.dock?.hide()
  // Linux has no OS spell checker, so Chromium would fetch a dictionary from Google as soon
  // as a session exists. Panda makes no network requests you didn't ask for: turn it off
  // the moment each session is created (see also webPreferences.spellcheck in windows.ts).
  if (process.platform === 'linux')
    app.on('session-created', (s) => {
      s.setSpellCheckerEnabled(false)
      s.setSpellCheckerLanguages([])
      if (process.env.PANDA_E2E) console.log('[panda] spellcheck off for a new session')
    })
  void app.whenReady().then(start)
}
void quitting
