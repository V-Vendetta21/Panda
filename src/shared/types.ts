// Data model and the IPC contract shared by main, preload and renderer.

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
  /** The note this step was promoted from, if any. */
  fromNoteId?: string
}

export interface Project {
  id: string
  name: string
  createdAt: number
  nextStep: NextStep | null
}

export type MotionPreference = 'system' | 'reduce' | 'full'

export interface Settings {
  /** Electron accelerator, e.g. "Control+Shift+Space". */
  shortcut: string
  motion: MotionPreference
  /** Hide the panel when it loses focus. Esc always closes it. */
  dismissOnBlur: boolean
  openAtLogin: boolean
}

export interface BuddyPlacement {
  x: number
  y: number
  hidden: boolean
}

export interface Draft {
  text: string
  updatedAt: number
}

export interface PersistedState {
  version: 1
  projects: Project[]
  notes: Note[]
  selectedProjectId: string | null
  settings: Settings
  buddy: BuddyPlacement | null
  draft: Draft
}

export interface ShortcutStatus {
  accelerator: string
  registered: boolean
  /** Why registration failed, in plain words. */
  problem?: string
}

/** What the renderer sees: persisted state plus runtime facts. */
export interface Snapshot {
  state: PersistedState
  shortcut: ShortcutStatus
  platform: string
  dataFile: string
}

export type Action =
  | { type: 'createProject'; name: string }
  | { type: 'renameProject'; projectId: string; name: string }
  | { type: 'selectProject'; projectId: string }
  | { type: 'addNote'; projectId: string; text: string }
  | { type: 'updateNote'; noteId: string; text: string }
  | { type: 'deleteNote'; noteId: string }
  | { type: 'setNextStep'; projectId: string; text: string }
  | { type: 'promoteNote'; noteId: string }
  | { type: 'completeNextStep'; projectId: string }
  | { type: 'updateSettings'; patch: Partial<Pick<Settings, 'motion' | 'dismissOnBlur' | 'openAtLogin'>> }
  | { type: 'saveDraft'; text: string }

export type ActionResult = { ok: true; snapshot: Snapshot; createdId?: string } | { ok: false; error: string }

export type PanelView = 'home' | 'notes' | 'settings'

/** Sent to the panel each time it is shown. */
export interface PanelShownEvent {
  view: PanelView
  /** True when summoned by keyboard/click; focus goes to the note box. */
  focusInput: boolean
}

export type BuddyCue = 'settle' | 'perk' | 'nod' | 'tuck'

export type BuddyDragPhase = 'start' | 'move' | 'end'

/** The narrow API the preload exposes on window.panda. */
export interface PandaApi {
  getSnapshot(): Promise<Snapshot>
  act(action: Action): Promise<ActionResult>
  setShortcut(accelerator: string): Promise<ShortcutStatus>
  /** Pause the global shortcut while the settings recorder listens for keys. */
  setShortcutRecording(recording: boolean): void
  hidePanel(): void
  openExternal(url: string): Promise<boolean>
  copyText(text: string): Promise<boolean>
  showBuddy(show: boolean): void
  resetBuddyPosition(): void
  openDataFolder(): void
  onSnapshot(cb: (s: Snapshot) => void): () => void
  onPanelShown(cb: (e: PanelShownEvent) => void): () => void
  onPanelHidden(cb: () => void): () => void
  // buddy window only
  buddyClick(): void
  buddyMenu(): void
  /** `point` is the pointer's screen position (DIP) from the pointer event. */
  buddyDrag(phase: BuddyDragPhase, point: { x: number; y: number }): void
  buddySetInteractive(interactive: boolean): void
  onBuddyCue(cb: (cue: BuddyCue) => void): () => void
}

export const IPC = {
  getSnapshot: 'panda:get-snapshot',
  act: 'panda:act',
  setShortcut: 'panda:set-shortcut',
  shortcutRecording: 'panda:shortcut-recording',
  hidePanel: 'panda:hide-panel',
  openExternal: 'panda:open-external',
  copyText: 'panda:copy-text',
  showBuddy: 'panda:show-buddy',
  resetBuddy: 'panda:reset-buddy',
  openDataFolder: 'panda:open-data-folder',
  snapshot: 'panda:snapshot',
  panelShown: 'panda:panel-shown',
  panelHidden: 'panda:panel-hidden',
  buddyClick: 'buddy:click',
  buddyMenu: 'buddy:menu',
  buddyDrag: 'buddy:drag',
  buddyInteractive: 'buddy:interactive',
  buddyCue: 'buddy:cue'
} as const

export const LIMITS = {
  noteChars: 100_000,
  projectName: 80,
  nextStepChars: 2_000,
  urlChars: 4_000
} as const

export const DEFAULT_SHORTCUT = 'Control+Shift+Space'
