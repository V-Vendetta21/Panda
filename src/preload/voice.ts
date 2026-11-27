// Bridge for the hidden voice window only: receive commands, report events and levels.

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type VoiceCommand, type VoiceWorkerApi } from '../shared/types.ts'

const api: VoiceWorkerApi = {
  onCommand: (cb) => {
    const l = (_e: IpcRendererEvent, cmd: VoiceCommand) => cb(cmd)
    ipcRenderer.on(IPC.voiceCommand, l)
    return () => ipcRenderer.removeListener(IPC.voiceCommand, l)
  },
  report: (event) => ipcRenderer.send(IPC.voiceEvent, event),
  levels: (levels) => ipcRenderer.send(IPC.voiceLevelsIn, Array.from(levels).slice(0, 32)),
  modelBase: () => 'panda-asset://models/'
}

contextBridge.exposeInMainWorld('pandaVoice', api)
