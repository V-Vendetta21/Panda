// The only bridge between the sandboxed renderers and the main process.
// It exposes a fixed set of functions; no ipcRenderer, Node or Electron objects leak through.

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type PandaApi } from '../shared/types.ts'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: PandaApi = {
  getSnapshot: () => ipcRenderer.invoke(IPC.getSnapshot),
  act: (action) => ipcRenderer.invoke(IPC.act, action),
  setShortcut: (acc) => ipcRenderer.invoke(IPC.setShortcut, acc),
  setShortcutRecording: (on) => ipcRenderer.send(IPC.shortcutRecording, on === true),
  hidePanel: () => ipcRenderer.send(IPC.hidePanel),
  openExternal: (url) => ipcRenderer.invoke(IPC.openExternal, url),
  copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
  showBuddy: (show) => ipcRenderer.send(IPC.showBuddy, show),
  resetBuddyPosition: () => ipcRenderer.send(IPC.resetBuddy),
  openDataFolder: () => ipcRenderer.send(IPC.openDataFolder),
  onSnapshot: (cb) => subscribe(IPC.snapshot, cb),
  onPanelShown: (cb) => subscribe(IPC.panelShown, cb),
  onPanelHidden: (cb) => subscribe(IPC.panelHidden, () => cb()),
  buddyClick: () => ipcRenderer.send(IPC.buddyClick),
  buddyMenu: () => ipcRenderer.send(IPC.buddyMenu),
  buddyDrag: (phase, point) => ipcRenderer.send(IPC.buddyDrag, phase, { x: point.x, y: point.y }),
  buddySetInteractive: (interactive) => ipcRenderer.send(IPC.buddyInteractive, interactive),
  onBuddyCue: (cb) => subscribe(IPC.buddyCue, cb)
}

contextBridge.exposeInMainWorld('panda', api)
