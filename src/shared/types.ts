import type { StuntPlan } from './stunts.ts'
// Data model and IPC contract shared by main, preload and every renderer.
// Main owns the single authoritative copy; renderers get snapshots and send actions.

// ---------------------------------------------------------------- notebook (v1 data, kept)

export type NoteKind = 'text' | 'link' | 'code' | 'done'

export interface Note {
  id: string
  projectId: string
  text: string
  kind: NoteKind
  createdAt: number
  updatedAt: number
}

export interface NextStep {
  text: string
  setAt: number
  fromNoteId?: string
}

export interface Project {
  id: string
  name: string
  createdAt: number
  nextStep: NextStep | null
}

export interface Notebook {
  projects: Project[]
  notes: Note[]
  selectedProjectId: string | null
  draft: { text: string; updatedAt: number }
}

// ---------------------------------------------------------------- settings

export type MotionPreset = 'system' | 'full' | 'subtle' | 'reduced'
export type EffectiveMotion = 'full' | 'subtle' | 'reduced'
export type MascotSize = 'small' | 'medium' | 'large'
export type IslandVisibility = 'always' | 'activity' | 'off'
export type IslandPlacementMode = 'primary' | 'follow' | 'display'
export type TileId = 'chat' | 'timer' | 'actions' | 'games'

export interface IslandSettings {
  visibility: IslandVisibility
  placement: IslandPlacementMode
  /** Chosen display when placement is "display". */
  displayId: number | null
  /** Gap from the top of the work area, in DIPs. */
  topOffset: number
  size: 'compact' | 'comfortable'
  surface: 'cream' | 'charcoal'
  accent: string
  /** Background opacity, 0.55–1. Text and indicators stay fully opaque. */
  opacity: number
  tiles: { id: TileId; enabled: boolean }[]
  /** How long a finished action stays visible before the island collapses, ms. */
  autoCollapseMs: number
  hideInFullscreen: boolean
}

export interface CharacterSettings {
  size: MascotSize
  clickThrough: boolean
  hidden: boolean
  hideInFullscreen: boolean
  /** Glance at the pointer now and then. */
  glance: boolean
  /** Minutes without interaction before Panda dozes off; 0 = never. */
  sleepAfterMin: number
}

export interface AppShortcut {
  id: string
  name: string
  /** Executable, .lnk, or document path. Launched only after you confirm. */
  path: string
}

/** Remote chat services Panda can use with your own API key. */
export type RemoteProvider = 'claude' | 'openai' | 'groq' | 'custom'
export type ChatProvider = 'local' | RemoteProvider
export type ScrollbarStyle = 'paper' | 'system' | 'bamboo'

export interface GameSettings {
  /** Game sound effects (their own toggle, under Panda's quiet mode and volume). */
  sound: boolean
  /** Master volume for Panda's sounds, 0..1. */
  volume: number
  /** Pawprint Pattern plays the trail back more slowly. */
  slowPlayback: boolean
  /** Ink Catch waits for you instead of timing drops. */
  untimed: boolean
}

export interface Settings {
  islandShortcut: string
  talkShortcut: string
  motion: MotionPreset
  quiet: boolean
  openAtLogin: boolean
  island: IslandSettings
  character: CharacterSettings
  voice: { speakReplies: boolean }
  chat: {
    provider: ChatProvider
    /** Model per remote provider. */
    models: Record<RemoteProvider, string>
    /** Base URL for the "custom" OpenAI-compatible provider. */
    customBaseUrl: string
    includeMemory: boolean
  }
  games: GameSettings
  appearance: { scrollbar: ScrollbarStyle }
  apps: AppShortcut[]
}

// ---------------------------------------------------------------- companion state

export interface Perch {
  /** Opaque window id from the geometry bridge (HWND / X window). */
  windowId: string
  title: string
  /** Seat position measured from the window's left edge, DIPs. */
  offsetX: number
}

export interface BuddyPlacement {
  /** Window position (top-left) when resting on the desktop, DIPs. */
  x: number
  y: number
  perch: Perch | null
}

export type ChatRole = 'user' | 'panda'
export type ChatStatus = 'done' | 'streaming' | 'error' | 'cancelled'

export interface ChatMessage {
  id: string
  role: ChatRole
  text: string
  at: number
  status: ChatStatus
  /** How the user message arrived. */
  via?: 'typed' | 'voice' | 'island'
  /** Which brain answered: local rules or the Claude provider. */
  by?: ChatProvider
  error?: string
}

export interface MemoryEntry {
  id: string
  text: string
  createdAt: number
  updatedAt: number
}

export type TimerState = 'running' | 'paused' | 'done'

export interface Timer {
  id: string
  label: string
  durationMs: number
  state: TimerState
  /** Wall-clock end while running. Countdowns derive from this, so sleep can't drift them. */
  endsAt: number | null
  /** Remaining time while paused. */
  remainingMs: number
  startedAt: number
  completedAt: number | null
  /** The completion event has been delivered (it is never delivered twice). */
  notified: boolean
}

export interface PersistedState {
  version: 2
  settings: Settings
  buddy: BuddyPlacement | null
  chat: { messages: ChatMessage[]; draft: string }
  memory: MemoryEntry[]
  timer: Timer | null
  notebook: Notebook
  /** True once v1 data (projects/notes) was brought over. */
  migratedFromV1?: boolean
}

// ---------------------------------------------------------------- runtime (not persisted)

export type VoicePhase = 'idle' | 'starting' | 'listening' | 'transcribing' | 'thinking' | 'speaking'
export type Surface = 'island' | 'bubble'

export interface VoiceRuntime {
  phase: VoicePhase
  /** Surface that started the session (it shows the indicator). */
  surface: Surface | null
  /** 'hold' stops on release; 'toggle' stops on the next press or Stop. */
  mode: 'hold' | 'toggle'
  /** Where speech-to-text runs, shown in the UI. */
  engine: string
  engineReady: boolean
  error: string | null
  lastTranscript: string | null
}

export interface Feedback {
  id: string
  kind: 'success' | 'error' | 'info'
  text: string
  /** Errors stay until dismissed or retried. */
  sticky: boolean
  at: number
  /** Optional retry hook name the UI can offer. */
  retry?: 'chat' | 'voice'
}

export type PoseName =
  | 'idle'
  | 'curious'
  | 'pickedUp'
  | 'falling'
  | 'landing'
  | 'perched'
  | 'sleeping'
  | 'listening'
  | 'thinking'
  | 'talking'
  | 'happy'

export interface ShortcutStatus {
  accelerator: string
  registered: boolean
  problem?: string
}

export interface DisplayInfo {
  id: number
  label: string
  primary: boolean
  workArea: { x: number; y: number; width: number; height: number }
  scaleFactor: number
}

export interface PendingLaunch {
  appId: string
  name: string
  path: string
}

export interface Runtime {
  voice: VoiceRuntime
  /** In-flight chat request id, if any. */
  requestId: string | null
  /** Which surface currently owns the composer (only one at a time). */
  composer: Surface | null
  islandExpanded: boolean
  islandVisible: boolean
  bubbleOpen: boolean
  buddyVisible: boolean
  /** A running "Surprise me" stunt or the dramatic wake-up (see shared/stunts.ts). */
  stunt: StuntPlan | null
  feedback: Feedback[]
  pose: PoseName
  shortcuts: { island: ShortcutStatus; talk: ShortcutStatus }
  displays: DisplayInfo[]
  fullscreen: boolean
  /** Which remote providers have a saved key. */
  keys: Record<RemoteProvider, boolean>
  secureStorage: boolean
  geometry: string
  pendingLaunch: PendingLaunch | null
  rps: { open: boolean; last: { you: Rps; panda: Rps; result: 'win' | 'lose' | 'draw' } | null }
  platform: string
  dataFile: string
}

export type Rps = 'rock' | 'paper' | 'scissors'

export interface Snapshot {
  state: PersistedState
  runtime: Runtime
}

// ---------------------------------------------------------------- actions

/** Notebook actions (the v1 panel's), unchanged. */
export type NotebookAction =
  | { type: 'createProject'; name: string }
  | { type: 'renameProject'; projectId: string; name: string }
  | { type: 'selectProject'; projectId: string }
  | { type: 'addNote'; projectId: string; text: string }
  | { type: 'updateNote'; noteId: string; text: string }
  | { type: 'deleteNote'; noteId: string }
  | { type: 'setNextStep'; projectId: string; text: string }
  | { type: 'promoteNote'; noteId: string }
  | { type: 'completeNextStep'; projectId: string }
  | { type: 'saveDraft'; text: string }

export type SettingsPatch = {
  [K in keyof Settings]?: Settings[K] extends object ? Partial<Settings[K]> | Settings[K] : Settings[K]
}

/** Every user-facing command goes through here, from typing, voice or a button. */
export type Action =
  | { type: 'timer.start'; durationMs: number; label?: string }
  | { type: 'timer.pause' }
  | { type: 'timer.resume' }
  | { type: 'timer.cancel' }
  | { type: 'timer.dismiss' }
  | { type: 'memory.add'; text: string }
  | { type: 'memory.update'; id: string; text: string }
  | { type: 'memory.forget'; id: string }
  | { type: 'chat.send'; text: string; via?: 'typed' | 'voice' | 'island' }
  | { type: 'chat.cancel' }
  | { type: 'chat.retry' }
  | { type: 'chat.clear' }
  | { type: 'chat.draft'; text: string }
  | { type: 'app.request'; appId: string }
  | { type: 'app.confirm' }
  | { type: 'app.decline' }
  | { type: 'rps.play'; choice: Rps }
  | { type: 'rps.close' }
  | { type: 'feedback.dismiss'; id: string }
  | { type: 'settings.update'; patch: SettingsPatch }
  | { type: 'settings.resetIsland' }
  | { type: 'notebook'; action: NotebookAction }

export type ActionResult = { ok: true; snapshot: Snapshot; createdId?: string } | { ok: false; error: string }

// ---------------------------------------------------------------- IPC

export type BuddyDragPhase = 'start' | 'move' | 'end'

export interface PandaApi {
  getSnapshot(): Promise<Snapshot>
  act(action: Action): Promise<ActionResult>
  onSnapshot(cb: (s: Snapshot) => void): () => void
  setShortcut(which: 'island' | 'talk', accelerator: string): Promise<ShortcutStatus>
  setShortcutRecording(recording: boolean): void
  /** Composer ownership: a surface asks to hold the one active composer. */
  claimComposer(surface: Surface): void
  // voice
  voiceStart(surface: Surface, mode: 'hold' | 'toggle'): void
  voiceRelease(): void
  voiceStop(): void
  voiceCancel(): void
  stopSpeaking(): void
  onLevels(cb: (levels: number[]) => void): () => void
  // windows
  island(cmd: 'expand' | 'collapse' | 'toggle' | 'games'): void
  islandResize(size: { width: number; height: number }): void
  bubble(cmd: 'open' | 'close' | 'toggle'): void
  bubbleResize(size: { width: number; height: number }): void
  setInteractive(interactive: boolean): void
  openApp(section?: string): void
  showBuddy(show: boolean): void
  resetBuddy(): void
  openExternal(url: string): Promise<boolean>
  copyText(text: string): Promise<boolean>
  openDataFolder(): void
  saveKey(provider: RemoteProvider, key: string): Promise<{ ok: boolean; error?: string }>
  clearKey(provider: RemoteProvider): Promise<void>
  testProvider(provider: RemoteProvider): Promise<{ ok: boolean; message: string; models?: string[] }>
  onFocusComposer(cb: () => void): () => void
  onAppSection(cb: (section: string) => void): () => void
  // buddy
  buddyDrag(phase: BuddyDragPhase, point: { x: number; y: number }): void
  buddyClick(): void
  buddyMenu(): void
  buddyPat(): void
  /** Panda does one of its surprises. */
  surprise(): void
  onPointer(cb: (p: { dx: number; dy: number }) => void): () => void
  onCue(cb: (cue: BuddyCue) => void): () => void
  reportSystemMotion(reduced: boolean): void
}

/** nod/pat/blink: small reactions; giggle: poked mid-stunt; sleepPat: patted while asleep. */
export type BuddyCue = 'nod' | 'pat' | 'blink' | 'giggle' | 'sleepPat'

/** Only the hidden voice window uses this. */
export interface VoiceWorkerApi {
  onCommand(cb: (cmd: VoiceCommand) => void): () => void
  report(event: VoiceEvent): void
  levels(levels: number[]): void
  modelBase(): string
}

export type VoiceCommand =
  | { type: 'start' }
  | { type: 'stop' }
  | { type: 'cancel' }
  | { type: 'speak'; text: string }
  | { type: 'stopSpeaking' }
  | { type: 'warm' }
  | { type: 'chime'; quiet: boolean }

export type VoiceEvent =
  | { type: 'capturing' }
  | { type: 'transcribing' }
  | { type: 'transcript'; text: string }
  | { type: 'error'; message: string }
  | { type: 'speaking'; on: boolean }
  | { type: 'engine'; ready: boolean; name: string; error?: string }

export const IPC = {
  getSnapshot: 'panda:get-snapshot',
  act: 'panda:act',
  snapshot: 'panda:snapshot',
  setShortcut: 'panda:set-shortcut',
  shortcutRecording: 'panda:shortcut-recording',
  claimComposer: 'panda:claim-composer',
  voiceStart: 'voice:start',
  voiceRelease: 'voice:release',
  voiceStop: 'voice:stop',
  voiceCancel: 'voice:cancel',
  stopSpeaking: 'voice:stop-speaking',
  levels: 'voice:levels',
  voiceCommand: 'voice:command',
  voiceEvent: 'voice:event',
  voiceLevelsIn: 'voice:levels-in',
  island: 'island:cmd',
  islandResize: 'island:resize',
  bubble: 'bubble:cmd',
  bubbleResize: 'bubble:resize',
  interactive: 'win:interactive',
  openApp: 'app:open',
  appSection: 'app:section',
  showBuddy: 'buddy:show',
  resetBuddy: 'buddy:reset',
  openExternal: 'panda:open-external',
  copyText: 'panda:copy-text',
  openDataFolder: 'panda:open-data-folder',
  saveKey: 'claude:save-key',
  clearKey: 'claude:clear-key',
  testClaude: 'claude:test',
  focusComposer: 'composer:focus',
  buddyDrag: 'buddy:drag',
  buddyClick: 'buddy:click',
  buddyMenu: 'buddy:menu',
  buddyPat: 'buddy:pat',
  surprise: 'buddy:surprise',
  pointer: 'buddy:pointer',
  cue: 'buddy:cue'
} as const

export const LIMITS = {
  noteChars: 100_000,
  projectName: 80,
  nextStepChars: 2_000,
  urlChars: 4_000,
  chatChars: 4_000,
  memoryChars: 500,
  memoryEntries: 200,
  chatHistory: 200,
  timerMaxMs: 24 * 60 * 60 * 1000
} as const

export const DEFAULT_SHORTCUT = 'Control+Shift+Space'
export const DEFAULT_TALK_SHORTCUT = 'Control+Alt+Space'
export const DEFAULT_MODEL = 'claude-opus-5-5'
export const DEFAULT_MODELS: Record<RemoteProvider, string> = {
  claude: DEFAULT_MODEL,
  openai: 'gpt-5.5',
  groq: 'llama-3.3-70b-versatile',
  custom: ''
}
export const PROVIDER_LABEL: Record<ChatProvider, string> = {
  local: 'Local',
  claude: 'Claude',
  openai: 'OpenAI',
  groq: 'Groq',
  custom: 'Custom'
}
