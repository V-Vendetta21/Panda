// The only bridge between the sandboxed UI renderers and the main process.
// A fixed set of functions; no ipcRenderer, Node or Electron objects leak through.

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
  onSnapshot: (cb) => subscribe(IPC.snapshot, cb),
  setShortcut: (which, acc) => ipcRenderer.invoke(IPC.setShortcut, which, acc),
  setShortcutRecording: (on) => ipcRenderer.send(IPC.shortcutRecording, on === true),
  claimComposer: (s) => ipcRenderer.send(IPC.claimComposer, s),
  voiceStart: (s, mode) => ipcRenderer.send(IPC.voiceStart, s, mode),
  voiceRelease: () => ipcRenderer.send(IPC.voiceRelease),
  voiceStop: () => ipcRenderer.send(IPC.voiceStop),
  voiceCancel: () => ipcRenderer.send(IPC.voiceCancel),
  stopSpeaking: () => ipcRenderer.send(IPC.stopSpeaking),
  onLevels: (cb) => subscribe(IPC.levels, cb),
  island: (cmd) => ipcRenderer.send(IPC.island, cmd),
  islandResize: (size) => ipcRenderer.send(IPC.islandResize, { width: size.width, height: size.height }),
  bubble: (cmd) => ipcRenderer.send(IPC.bubble, cmd),
  bubbleResize: (size) => ipcRenderer.send(IPC.bubbleResize, { width: size.width, height: size.height }),
  setInteractive: (v) => ipcRenderer.send(IPC.interactive, v === true),
  openApp: (section) => ipcRenderer.send(IPC.openApp, section),
  showBuddy: (show) => ipcRenderer.send(IPC.showBuddy, show === true),
  resetBuddy: () => ipcRenderer.send(IPC.resetBuddy),
  openExternal: (url) => ipcRenderer.invoke(IPC.openExternal, url),
  copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
  openDataFolder: () => ipcRenderer.send(IPC.openDataFolder),
  saveKey: (provider, key) => ipcRenderer.invoke(IPC.saveKey, provider, key),
  clearKey: (provider) => ipcRenderer.invoke(IPC.clearKey, provider),
  testProvider: (provider) => ipcRenderer.invoke(IPC.testClaude, provider),
  onFocusComposer: (cb) => subscribe(IPC.focusComposer, () => cb()),
  onAppSection: (cb) => subscribe(IPC.appSection, cb),
  buddyDrag: (phase, p) => ipcRenderer.send(IPC.buddyDrag, phase, { x: p.x, y: p.y }),
  buddyClick: () => ipcRenderer.send(IPC.buddyClick),
  buddyMenu: () => ipcRenderer.send(IPC.buddyMenu),
  buddyPat: () => ipcRenderer.send(IPC.buddyPat),
  surprise: () => ipcRenderer.send(IPC.surprise),
  onPointer: (cb) => subscribe(IPC.pointer, cb),
  onCue: (cb) => subscribe(IPC.cue, cb),
  reportSystemMotion: (reduced) => ipcRenderer.send('panda:system-motion', reduced === true)
}

contextBridge.exposeInMainWorld('panda', api)
