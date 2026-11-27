// X11 window geometry through koffi + libX11. Top-level windows are the root's
// children (window-manager frames when one is running), stacked bottom to top.

import koffi from 'koffi'
import { screen } from 'electron'
import type { DesktopWindow } from '../../shared/perch.ts'
import { frontCoversDisplay, type GeometryProvider } from './index.ts'

const IsViewable = 2
const InputOnly = 2
const XA_CARDINAL = 6

export function createX11Geometry(): GeometryProvider {
  const x = koffi.load('libX11.so.6')
  koffi.struct('PANDA_XWindowAttributes', {
    x: 'int',
    y: 'int',
    width: 'int',
    height: 'int',
    border_width: 'int',
    depth: 'int',
    visual: 'void *',
    root: 'unsigned long',
    class: 'int',
    bit_gravity: 'int',
    win_gravity: 'int',
    backing_store: 'int',
    backing_planes: 'unsigned long',
    backing_pixel: 'unsigned long',
    save_under: 'int',
    colormap: 'unsigned long',
    map_installed: 'int',
    map_state: 'int',
    all_event_masks: 'long',
    your_event_mask: 'long',
    do_not_propagate_mask: 'long',
    override_redirect: 'int',
    screen: 'void *'
  })
  const ErrorHandler = koffi.proto('int PandaXErrorHandler(void *dpy, void *event)')
  const XOpenDisplay = x.func('void *XOpenDisplay(const char *name)')
  const XSetErrorHandler = x.func('void *XSetErrorHandler(PandaXErrorHandler *handler)')
  const XDefaultRootWindow = x.func('unsigned long XDefaultRootWindow(void *dpy)')
  const XQueryTree = x.func(
    'int XQueryTree(void *dpy, unsigned long w, _Out_ unsigned long *root, _Out_ unsigned long *parent, _Out_ void **children, _Out_ unsigned int *n)'
  )
  const XGetWindowAttributes = x.func('int XGetWindowAttributes(void *dpy, unsigned long w, _Out_ PANDA_XWindowAttributes *attr)')
  const XFetchName = x.func('int XFetchName(void *dpy, unsigned long w, _Out_ void **name)')
  const XInternAtom = x.func('unsigned long XInternAtom(void *dpy, const char *name, int onlyIfExists)')
  const XGetWindowProperty = x.func(
    'int XGetWindowProperty(void *dpy, unsigned long w, unsigned long prop, long offset, long length, int del, unsigned long type, _Out_ unsigned long *actualType, _Out_ int *actualFormat, _Out_ unsigned long *nitems, _Out_ unsigned long *bytesAfter, _Out_ void **data)'
  )
  const XFree = x.func('int XFree(void *data)')
  const XSync = x.func('int XSync(void *dpy, int discard)')

  const dpy = XOpenDisplay(null)
  if (!dpy) throw new Error('cannot open X display')
  // Xlib's default error handler exits the process; a window vanishing mid-query is normal here.
  XSetErrorHandler(koffi.register(() => 0, koffi.pointer(ErrorHandler)))
  const root = XDefaultRootWindow(dpy) as number
  const PID = XInternAtom(dpy, '_NET_WM_PID', 0) as number

  const children = (w: number): number[] => {
    const r = [0]
    const p = [0]
    const kids: unknown[] = [null]
    const n = [0]
    if (!XQueryTree(dpy, w, r, p, kids, n) || !kids[0] || n[0] === 0) return []
    const list = koffi.decode(kids[0], koffi.array('unsigned long', n[0])) as number[]
    XFree(kids[0])
    return list.map(Number)
  }

  const pidOf = (w: number): number | null => {
    const type = [0]
    const format = [0]
    const items = [0]
    const after = [0]
    const data: unknown[] = [null]
    if (XGetWindowProperty(dpy, w, PID, 0, 1, 0, XA_CARDINAL, type, format, items, after, data) !== 0) return null
    if (!data[0]) return null
    const v = items[0] > 0 ? Number((koffi.decode(data[0], 'unsigned long') as number) & 0xffffffff) : null
    XFree(data[0])
    return v
  }

  const nameOf = (w: number): string => {
    const out: unknown[] = [null]
    if (!XFetchName(dpy, w, out) || !out[0]) return ''
    const s = koffi.decode(out[0], 'char', -1) as string
    XFree(out[0])
    return s
  }

  /** Our own windows carry our pid on the window or (under a WM) on its client child. */
  const ours = (w: number, kids?: number[]): boolean => {
    if (pidOf(w) === process.pid) return true
    for (const k of kids ?? children(w).slice(0, 4)) if (pidOf(k) === process.pid) return true
    return false
  }

  const scale = () => screen.getPrimaryDisplay().scaleFactor || 1

  const describe = (w: number, requireViewable: boolean): DesktopWindow | null => {
    const a = {} as Record<string, number>
    if (!XGetWindowAttributes(dpy, w, a)) return null
    if (a.class === InputOnly || a.override_redirect) return null
    const viewable = a.map_state === IsViewable
    if (requireViewable && !viewable) return null
    if (a.width < 2 || a.height < 2) return null
    const kids = children(w).slice(0, 4)
    if (ours(w, kids)) return null
    const s = scale()
    let title = nameOf(w)
    if (!title) for (const k of kids) if ((title = nameOf(k))) break
    return {
      id: String(w),
      title,
      bounds: { x: a.x / s, y: a.y / s, width: a.width / s, height: a.height / s },
      minimized: !viewable,
      maximized: false
    }
  }

  return {
    name: 'X11 (Xlib)',
    list() {
      XSync(dpy, 0)
      const out: DesktopWindow[] = []
      // XQueryTree returns bottom-to-top; Panda wants front first.
      for (const w of children(root).reverse()) {
        const d = describe(w, true)
        if (d) out.push(d)
      }
      return out
    },
    get(id) {
      const w = Number(id)
      if (!Number.isSafeInteger(w) || w === 0) return null
      XSync(dpy, 0)
      return describe(w, false)
    },
    fullscreenOn(displays) {
      return frontCoversDisplay(this.list().slice(0, 3), displays)
    }
  }
}
