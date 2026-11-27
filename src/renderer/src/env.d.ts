import type { PandaApi } from '../../shared/types.ts'

declare global {
  interface Window {
    panda: PandaApi
  }
}

export {}
