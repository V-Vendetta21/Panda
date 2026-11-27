import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Store } from '../src/main/store.ts'
import { testCtx } from './helpers.ts'

const tmp = () => mkdtempSync(join(tmpdir(), 'panda-store-'))

test('starts fresh, persists actions, and reloads them', async () => {
  const dir = tmp()
  const file = join(dir, 'panda-data.json')
  const a = new Store(file, testCtx())
  await a.load()
  const pid = a.state.projects[0].id
  await a.dispatch({ type: 'addNote', projectId: pid, text: 'line 1\n  line 2' })
  await a.dispatch({ type: 'setNextStep', projectId: pid, text: 'ship it' })
  const b = new Store(file, testCtx())
  await b.load()
  assert.equal(b.state.notes[0].text, 'line 1\n  line 2')
  assert.equal(b.state.projects[0].nextStep?.text, 'ship it')
  rmSync(dir, { recursive: true })
})

test('a failed write keeps the previous state and file intact', async () => {
  const dir = tmp()
  const file = join(dir, 'panda-data.json')
  const s = new Store(file, testCtx())
  await s.load()
  const pid = s.state.projects[0].id
  await s.dispatch({ type: 'addNote', projectId: pid, text: 'safe' })
  const before = readFileSync(file, 'utf8')
  // Make the temp file path unwritable by putting a directory there.
  mkdirSync(`${file}.tmp`)
  await assert.rejects(s.dispatch({ type: 'addNote', projectId: pid, text: 'lost?' }))
  assert.equal(s.state.notes.length, 1, 'in-memory state did not advance')
  assert.equal(readFileSync(file, 'utf8'), before, 'file untouched')
  rmSync(`${file}.tmp`, { recursive: true })
  await s.dispatch({ type: 'addNote', projectId: pid, text: 'retry works' })
  assert.equal(s.state.notes.length, 2)
  rmSync(dir, { recursive: true })
})

test('domain errors do not write', async () => {
  const dir = tmp()
  const s = new Store(join(dir, 'd.json'), testCtx())
  await s.load()
  await assert.rejects(s.dispatch({ type: 'addNote', projectId: 'nope', text: 'x' }), /no longer exists/)
  rmSync(dir, { recursive: true })
})

test('writes are serialised, so rapid saves all land in order', async () => {
  const dir = tmp()
  const file = join(dir, 'd.json')
  const s = new Store(file, testCtx())
  await s.load()
  const pid = s.state.projects[0].id
  await Promise.all(Array.from({ length: 20 }, (_, i) => s.dispatch({ type: 'addNote', projectId: pid, text: `n${i}` })))
  const onDisk = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(onDisk.notes.length, 20)
  assert.deepEqual(onDisk.notes.map((n: { text: string }) => n.text), Array.from({ length: 20 }, (_, i) => `n${i}`))
  rmSync(dir, { recursive: true })
})

test('a corrupt file is set aside, never overwritten', async () => {
  const dir = tmp()
  const file = join(dir, 'panda-data.json')
  writeFileSync(file, '{"projects": [ broken')
  const s = new Store(file, testCtx())
  const { recovered } = await s.load()
  assert.equal(recovered, true)
  const aside = readdirSync(dir).find((f) => f.includes('.corrupt-'))
  assert.ok(aside, 'original kept')
  assert.equal(readFileSync(join(dir, aside!), 'utf8'), '{"projects": [ broken')
  assert.equal(s.state.projects[0].name, 'Inbox')
  rmSync(dir, { recursive: true })
})

test('retries a briefly locked target (Windows AV/indexer)', async () => {
  const dir = tmp()
  const file = join(dir, 'd.json')
  const fs = await import('node:fs/promises')
  let failures = 2
  const flaky = {
    readFile: fs.readFile,
    writeFile: fs.writeFile,
    mkdir: fs.mkdir,
    rename: async (a: string, b: string) => {
      if (failures-- > 0) throw Object.assign(new Error('locked'), { code: 'EPERM' })
      return fs.rename(a, b)
    }
  }
  const s = new Store(file, testCtx(), flaky as never)
  await s.load() // initial write absorbs the failures
  failures = 2
  await s.dispatch({ type: 'saveDraft', text: 'half a thought' })
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).draft.text, 'half a thought')
  rmSync(dir, { recursive: true })
})
