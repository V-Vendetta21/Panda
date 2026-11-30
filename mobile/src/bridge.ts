// window.panda for the phone and tablet app. Panda's desktop renderer components (the Island,
// chat, timer, games, Notebook) only ever talk to window.panda, so giving them the same API
// backed by the on-device companion lets them run here unchanged. Must be imported before any
// of those components (src/renderer/src/lib/use-panda.ts reads window.panda at import time).

import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import type { PandaApi, Snapshot } from '../../src/shared/types.ts'
import { MobilePanda } from './core/companion.ts'

export const panda = new MobilePanda(Capacitor.getPlatform())
const ready = panda.load()

const noop = () => {}
const off = () => () => {}

const api: PandaApi = {
  getSnapshot: async () => {
    await ready
    return panda.snapshot()
  },
  act: async (a) => {
    await ready
    return panda.act(a, a.type === 'chat.send' && a.via === 'island' ? 'island' : null)
  },
  onSnapshot: (cb: (s: Snapshot) => void) => panda.subscribe(cb),
  setShortcut: async () => ({ accelerator: '', registered: false }),
  setShortcutRecording: noop,
  claimComposer: (surface) => panda.claimComposer(surface),
  voiceStart: (surface, mode) => void panda.voiceStart(surface, mode),
  voiceRelease: () => void panda.voiceRelease(),
  voiceStop: () => void panda.voiceStop(),
  voiceCancel: () => void panda.voiceCancel(),
  stopSpeaking: noop,
  onLevels: off,
  island: (cmd) => panda.island(cmd),
  islandResize: noop,
  bubble: noop,
  bubbleResize: noop,
  setInteractive: noop,
  openApp: (section) => panda.onNavigate(section === 'games' || section === 'notebook' || section === 'settings' ? section : 'home'),
  showBuddy: noop,
  resetBuddy: noop,
  openExternal: async (url) => {
    if (!/^https:\/\//.test(url)) return false
    window.open(url, '_blank', 'noopener')
    return true
  },
  copyText: async (text) => {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      return false
    }
  },
  openDataFolder: noop,
  saveKey: async () => ({ ok: false, error: 'Chat providers aren’t part of the mobile app yet.' }),
  clearKey: async () => {},
  testProvider: async () => ({ ok: false, message: 'Chat providers aren’t part of the mobile app yet.' }),
  onFocusComposer: off,
  onAppSection: off,
  buddyDrag: noop,
  buddyClick: noop,
  buddyMenu: noop,
  buddyPat: noop,
  surprise: noop,
  onPointer: off,
  onCue: off,
  reportSystemMotion: noop
}

window.panda = api

export async function appVersion(): Promise<string> {
  if (!Capacitor.isNativePlatform()) return 'web preview'
  try {
    const i = await App.getInfo()
    return `${i.version} (${i.build})`
  } catch {
    return 'unknown'
  }
}
