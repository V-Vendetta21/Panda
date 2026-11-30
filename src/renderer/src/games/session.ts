// Game sessions live outside the island panel, so a round survives the panel closing:
// it's paused (timers cleared, clock stopped) and offered back with Resume.

import { useSyncExternalStore } from 'react'

export type GameId = 'bluff' | 'paw' | 'ink'

export interface Session<T> {
  game: GameId
  state: T
  paused: boolean
  /** Game clock, ms, advanced only while running. */
  clock: number
  startedAt: number
}

type Store = { active: GameId | null; sessions: Partial<Record<GameId, Session<unknown>>> }

let store: Store = { active: null, sessions: {} }
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export const games = {
  get: () => store,
  subscribe(l: () => void) {
    listeners.add(l)
    return () => listeners.delete(l)
  },
  open(game: GameId | null) {
    store = { ...store, active: game }
    emit()
  },
  start<T>(game: GameId, state: T) {
    store = { active: game, sessions: { ...store.sessions, [game]: { game, state, paused: false, clock: 0, startedAt: Date.now() } } }
    emit()
  },
  update<T>(game: GameId, fn: (s: Session<T>) => Session<T>) {
    const cur = store.sessions[game] as Session<T> | undefined
    if (!cur) return
    store = { ...store, sessions: { ...store.sessions, [game]: fn(cur) } }
    emit()
  },
  pauseAll() {
    let changed = false
    const sessions = { ...store.sessions }
    for (const [k, s] of Object.entries(sessions)) {
      if (s && !s.paused) {
        sessions[k as GameId] = { ...s, paused: true }
        changed = true
      }
    }
    if (changed) {
      store = { ...store, sessions }
      emit()
    }
  },
  /** A plain-data copy (game states are JSON), for apps that can be stopped in the background. */
  save(): string {
    return JSON.stringify(store)
  },
  /** Bring back saved rounds, every one paused so it's offered with Resume. */
  restore(json: string | null) {
    if (!json) return
    try {
      const saved = JSON.parse(json) as Store
      const sessions: Store['sessions'] = {}
      for (const [k, v] of Object.entries(saved.sessions ?? {})) if (v && ['bluff', 'paw', 'ink'].includes(k)) sessions[k as GameId] = { ...v, paused: true }
      store = { active: saved.active && sessions[saved.active] ? saved.active : null, sessions }
      emit()
    } catch {
      /* unreadable: start fresh */
    }
  },
  quit(game: GameId) {
    const sessions = { ...store.sessions }
    delete sessions[game]
    store = { active: null, sessions }
    emit()
  }
}

export function useGames(): Store {
  return useSyncExternalStore(games.subscribe, games.get)
}

export function useSession<T>(game: GameId): Session<T> | undefined {
  return useGames().sessions[game] as Session<T> | undefined
}

// For the end-to-end tests: read a round's state (never used by the app itself).
;(window as unknown as { __pandaGames?: typeof games }).__pandaGames = games
