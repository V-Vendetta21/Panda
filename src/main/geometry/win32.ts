// Win32 window geometry through koffi (a prebuilt N-API FFI; no native build step).
// Bounds come from DWM's extended frame bounds, which exclude the invisible resize
// borders, and are converted from physical pixels to DIPs with Electron's own
// per-monitor conversion, so mixed-DPI setups use one consistent unit.

import koffi from 'koffi'
import { screen } from 'electron'
import type { DesktopWindow, Rect } from '../../shared/perch.ts'
import { frontCoversDisplay, type GeometryProvider } from './index.ts'

const GWL_STYLE = -16
const GWL_EXSTYLE = -20
const WS_EX_TOOLWINDOW = 0x00000080
const WS_EX_APPWINDOW = 0x00040000
const WS_EX_TRANSPARENT = 0x00000020
const WS_EX_NOACTIVATE = 0x08000000
const WS_CHILD = 0x40000000
const DWMWA_EXTENDED_FRAME_BOUNDS = 9
const DWMWA_CLOAKED = 14
const QUNS_BUSY = 2
const QUNS_RUNNING_D3D_FULL_SCREEN = 3
const QUNS_PRESENTATION_MODE = 4

/** Shell surfaces that are never seats: desktop, taskbars, Start/search flyouts. */
const SHELL_CLASSES = new Set([
  'Progman',
  'WorkerW',
  'Shell_TrayWnd',
  'Shell_SecondaryTrayWnd',
  'Windows.UI.Core.CoreWindow',
  'XamlExplorerHostIslandWindow',
  'TopLevelWindowForOverflowXamlIsland',
  'NotifyIconOverflowWindow',
  'tooltips_class32',
  'Xaml_WindowedPopupClass'
])

export function createWin32Geometry(): GeometryProvider {
  const user32 = koffi.load('user32.dll')
  const dwmapi = koffi.load('dwmapi.dll')
  const shell32 = koffi.load('shell32.dll')

  const RECT = koffi.struct('PANDA_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' })
  // Named types referenced from the prototype strings below.
  koffi.proto('bool __stdcall PandaEnumProc(intptr_t hwnd, intptr_t lparam)')

  const EnumWindows = user32.func('bool __stdcall EnumWindows(PandaEnumProc *cb, intptr_t lparam)')
  const IsWindow = user32.func('bool __stdcall IsWindow(intptr_t hwnd)')
  const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(intptr_t hwnd)')
  const IsIconic = user32.func('bool __stdcall IsIconic(intptr_t hwnd)')
  const IsZoomed = user32.func('bool __stdcall IsZoomed(intptr_t hwnd)')
  const GetWindowLongPtrW = user32.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t hwnd, int index)')
  const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(intptr_t hwnd, _Out_ uint8_t *buf, int max)')
  const GetClassNameW = user32.func('int __stdcall GetClassNameW(intptr_t hwnd, _Out_ uint8_t *buf, int max)')
  const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32_t *pid)')
  const GetWindowRect = user32.func('bool __stdcall GetWindowRect(intptr_t hwnd, _Out_ PANDA_RECT *rect)')
  const DwmRect = dwmapi.func('long __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t attr, _Out_ PANDA_RECT *out, uint32_t size)')
  const DwmUint = dwmapi.func('long __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t attr, _Out_ uint32_t *out, uint32_t size)')
  const QueryNotificationState = shell32.func('long __stdcall SHQueryUserNotificationState(_Out_ int *state)')
  const GetForegroundWindow = user32.func('intptr_t __stdcall GetForegroundWindow()')
  const SetForegroundWindow = user32.func('bool __stdcall SetForegroundWindow(intptr_t hwnd)')

  const rectSize = koffi.sizeof(RECT)
  const textBuf = Buffer.alloc(512)

  const text = (fn: typeof GetWindowTextW, h: number): string => {
    const n = fn(h, textBuf, 256) as number
    return n > 0 ? textBuf.toString('utf16le', 0, n * 2) : ''
  }

  const bounds = (h: number): Rect | null => {
    const r = { left: 0, top: 0, right: 0, bottom: 0 }
    const hr = DwmRect(h, DWMWA_EXTENDED_FRAME_BOUNDS, r, rectSize) as number
    if (hr !== 0 && !GetWindowRect(h, r)) return null
    const px = { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top }
    if (px.width <= 0 || px.height <= 0) return null
    // Physical pixels → DIPs using the scale of the monitor the window is on.
    return screen.screenToDipRect(null, px)
  }

  const cloaked = (h: number): boolean => {
    const out = [0]
    return (DwmUint(h, DWMWA_CLOAKED, out, 4) as number) === 0 && out[0] !== 0
  }

  /** Is this an ordinary app window someone could see and Panda could sit on? */
  const describe = (h: number, requireVisible = true): DesktopWindow | null => {
    if (!IsWindow(h)) return null
    if (requireVisible && !IsWindowVisible(h)) return null
    const pid = [0]
    GetWindowThreadProcessId(h, pid)
    if (pid[0] === process.pid) return null // Panda's own windows
    const style = Number(GetWindowLongPtrW(h, GWL_STYLE))
    const ex = Number(GetWindowLongPtrW(h, GWL_EXSTYLE))
    if (style & WS_CHILD) return null
    if (ex & WS_EX_TRANSPARENT) return null // click-through overlays
    if (ex & WS_EX_TOOLWINDOW && !(ex & WS_EX_APPWINDOW)) return null
    if (ex & WS_EX_NOACTIVATE && !(ex & WS_EX_APPWINDOW)) return null
    if (SHELL_CLASSES.has(text(GetClassNameW, h))) return null
    if (cloaked(h)) return null // on another virtual desktop, or a suspended UWP frame
    const b = bounds(h)
    if (!b) return null
    return { id: String(h), title: text(GetWindowTextW, h), bounds: b, minimized: !!IsIconic(h), maximized: !!IsZoomed(h) }
  }

  return {
    name: 'Windows (user32 + DWM)',
    list() {
      const out: DesktopWindow[] = []
      // EnumWindows walks top-level windows in z-order, front first.
      EnumWindows((h: number) => {
        const w = describe(h)
        if (w) out.push(w)
        return true
      }, 0)
      return out
    },
    get(id) {
      const h = Number(id)
      if (!Number.isSafeInteger(h) || h === 0) return null
      if (!IsWindow(h)) return null
      // A minimized or hidden window is still "there"; report it so the perch can end cleanly.
      if (!IsWindowVisible(h)) return { id, title: '', bounds: { x: 0, y: 0, width: 0, height: 0 }, minimized: true, maximized: false }
      return describe(h, false)
    },
    foreground() {
      const h = Number(GetForegroundWindow())
      if (!h) return null
      const pid = [0]
      GetWindowThreadProcessId(h, pid)
      return pid[0] === process.pid ? null : String(h)
    },
    activate(id) {
      const h = Number(id)
      if (!Number.isSafeInteger(h) || !h || !IsWindow(h)) return false
      // Allowed: Panda is the foreground process at this moment (you just used it).
      return !!SetForegroundWindow(h)
    },
    fullscreenOn(displays) {
      const state = [0]
      if ((QueryNotificationState(state) as number) === 0) {
        if (state[0] === QUNS_RUNNING_D3D_FULL_SCREEN || state[0] === QUNS_PRESENTATION_MODE || state[0] === QUNS_BUSY) return true
      }
      return frontCoversDisplay(this.list().slice(0, 3), displays)
    }
  }
}
