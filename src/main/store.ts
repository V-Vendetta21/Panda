// Local JSON persistence. One file, written atomically (temp file + rename), with
// writes serialised so they never interleave. In-memory state only advances after
// the disk write succeeds, so a failed save leaves both the file and the UI consistent.

import { promises as fsp } from 'node:fs'
import { dirname } from 'node:path'
import type { Ctx } from '../shared/notebook.ts'
import { createInitialState, normaliseState } from '../shared/state.ts'
import type { PersistedState } from '../shared/types.ts'

export interface StoreFs {
  readFile(path: string, enc: 'utf8'): Promise<string>
  writeFile(path: string, data: string, enc: 'utf8'): Promise<void>
  rename(from: string, to: string): Promise<void>
  mkdir(path: string, opts: { recursive: true }): Promise<unknown>
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class Store {
  private current!: PersistedState
  private queue: Promise<unknown> = Promise.resolve()
  readonly file: string
  private readonly fs: StoreFs
  private readonly ctx: () => Ctx

  constructor(file: string, ctx: () => Ctx, fs: StoreFs = fsp) {
    this.file = file
    this.fs = fs
    this.ctx = ctx
  }

  get state(): PersistedState {
    return this.current
  }

  /**
   * Load from disk. A missing file starts fresh; an unreadable one is set aside, not
   * overwritten. A v1 file is copied to panda-data.v1-backup.json (once) before the
   * migrated v2 state is written back.
   */
  async load(): Promise<{ recovered: boolean; migrated: boolean }> {
    let raw: string | null = null
    try {
      raw = await this.fs.readFile(this.file, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
    if (raw === null) {
      this.current = createInitialState(this.ctx())
      await this.write(this.current).catch(() => {})
      return { recovered: false, migrated: false }
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      parsed = undefined
    }
    if (parsed !== undefined) {
      this.current = normaliseState(parsed, this.ctx())
      const wasV1 = typeof parsed === 'object' && parsed !== null && (parsed as { version?: unknown }).version !== 2
      if (wasV1) {
        const backup = this.file.replace(/\.json$/, '') + '.v1-backup.json'
        let exists = true
        try {
          await this.fs.readFile(backup, 'utf8')
        } catch {
          exists = false
        }
        if (!exists) await this.fs.writeFile(backup, raw, 'utf8')
        await this.write(this.current)
      }
      return { recovered: false, migrated: wasV1 }
    }
    {
      const aside = `${this.file}.corrupt-${Date.now()}`
      await this.fs.rename(this.file, aside).catch(() => {})
      this.current = createInitialState(this.ctx())
      await this.write(this.current).catch(() => {})
      return { recovered: true, migrated: false }
    }
  }

  /**
   * Compute the next state and persist it. Throws (keeping the old state) if `fn`
   * throws or the write fails, so memory and disk never disagree.
   */
  update(fn: (s: PersistedState) => PersistedState): Promise<PersistedState> {
    return this.exclusive(async () => {
      const next = fn(this.current)
      await this.write(next)
      this.current = next
      return next
    })
  }

  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job)
    this.queue = run.catch(() => {})
    return run
  }

  private async write(state: PersistedState): Promise<void> {
    await this.fs.mkdir(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    await this.fs.writeFile(tmp, JSON.stringify(state, null, 1), 'utf8')
    // On Windows an antivirus or indexer can briefly lock the target; retry a few times.
    for (let attempt = 0; ; attempt++) {
      try {
        await this.fs.rename(tmp, this.file)
        return
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code
        if (attempt >= 4 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw err
        await sleep(40 * (attempt + 1))
      }
    }
  }
}
