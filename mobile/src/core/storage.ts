// Device storage adapter: Panda's whole state as one JSON document in Capacitor Preferences
// (UserDefaults on iOS, SharedPreferences on Android, localStorage on the web). Everything
// stays on the device; the shared normaliser repairs or migrates whatever it finds.
import { Preferences } from '@capacitor/preferences'
import { normaliseState } from '../../../src/shared/state.ts'
import type { PersistedState } from '../../../src/shared/types.ts'
import type { Ctx } from '../../../src/shared/notebook.ts'

const KEY = 'panda-state-v2'

export async function loadState(ctx: Ctx): Promise<PersistedState> {
  try {
    const { value } = await Preferences.get({ key: KEY })
    return normaliseState(value ? JSON.parse(value) : null, ctx)
  } catch {
    return normaliseState(null, ctx)
  }
}

/** Writes are serialised so an older snapshot never lands after a newer one. */
let queue: Promise<unknown> = Promise.resolve()
export function saveState(state: PersistedState): Promise<void> {
  const text = JSON.stringify(state)
  const next = queue.then(() => Preferences.set({ key: KEY, value: text }))
  queue = next.catch(() => {})
  return next
}

/** The UI's own resumable bits (open tab, paused game rounds), for when Android or iOS stops
 *  Panda in the background and it relaunches fresh. */
const UI_KEY = 'panda-ui-v1'
export async function loadUi(): Promise<{ tab?: string; games?: string } | null> {
  try {
    const { value } = await Preferences.get({ key: UI_KEY })
    return value ? JSON.parse(value) : null
  } catch {
    return null
  }
}
export async function saveUi(ui: { tab: string; games: string }): Promise<void> {
  try {
    await Preferences.set({ key: UI_KEY, value: JSON.stringify(ui) })
  } catch {
    /* best effort */
  }
}
