import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addMemory,
  applySettingsPatch,
  createInitialState,
  DEFAULT_SETTINGS,
  effectiveMotion,
  findMemory,
  formatClock,
  hasActivity,
  looksSensitive,
  normaliseState,
  pauseTimer,
  pillStatus,
  resumeTimer,
  settleTimer,
  startTimer,
  timerRemaining,
  updateMemory
} from '../src/shared/state.ts'
import type { Feedback, Runtime } from '../src/shared/types.ts'
import { testCtx } from './helpers.ts'

const V1 = {
  version: 1,
  projects: [
    { id: 'p1', name: 'Alpha', createdAt: 1, nextStep: { text: 'write the test', setAt: 2 } },
    { id: 'p2', name: 'Beta', createdAt: 3, nextStep: null }
  ],
  notes: [{ id: 'n1', projectId: 'p1', text: 'retry logic', kind: 'text', createdAt: 4, updatedAt: 4 }],
  selectedProjectId: 'p2',
  settings: { shortcut: 'Control+Alt+P', motion: 'reduce', dismissOnBlur: true, openAtLogin: true },
  buddy: { x: 400, y: 300, hidden: true },
  draft: { text: 'half a thought', updatedAt: 9 }
}

test('v1 data migrates into the Notebook, keeping every record and choice', () => {
  const s = normaliseState(V1, testCtx()())
  assert.equal(s.version, 2)
  assert.equal(s.migratedFromV1, true)
  assert.deepEqual(s.notebook.projects.map((p) => p.name), ['Alpha', 'Beta'])
  assert.equal(s.notebook.projects[0].nextStep?.text, 'write the test')
  assert.equal(s.notebook.notes[0].text, 'retry logic')
  assert.equal(s.notebook.selectedProjectId, 'p2')
  assert.equal(s.notebook.draft.text, 'half a thought')
  assert.equal(s.settings.islandShortcut, 'Control+Alt+P')
  assert.equal(s.settings.motion, 'reduced')
  assert.equal(s.settings.openAtLogin, true)
  assert.equal(s.settings.character.hidden, true)
  assert.deepEqual(s.buddy, { x: 400, y: 300, perch: null })
})

test('migration is safe to repeat', () => {
  const once = normaliseState(V1, testCtx()())
  const twice = normaliseState(JSON.parse(JSON.stringify(once)), testCtx()())
  const thrice = normaliseState(JSON.parse(JSON.stringify(twice)), testCtx()())
  assert.deepEqual(twice, once)
  assert.deepEqual(thrice, once)
})

test('fresh state opens into the companion with an empty notebook', () => {
  const s = createInitialState(testCtx()())
  assert.equal(s.notebook.projects.length, 1)
  assert.equal(s.chat.messages.length, 0)
  assert.equal(s.timer, null)
  assert.equal(s.migratedFromV1, undefined)
})

test('settings patches merge, validate, and ignore junk', () => {
  let s = applySettingsPatch(DEFAULT_SETTINGS, { island: { surface: 'charcoal', opacity: 0.1, accent: 'red' } })
  assert.equal(s.island.surface, 'charcoal')
  assert.equal(s.island.opacity, 0.55, 'opacity clamped so text stays readable')
  assert.equal(s.island.accent, DEFAULT_SETTINGS.island.accent, 'invalid colour ignored')
  assert.equal(s.island.visibility, 'always', 'untouched fields kept')
  s = applySettingsPatch(s, { island: { tiles: [{ id: 'actions', enabled: false }, { id: 'chat', enabled: true }] } })
  assert.deepEqual(s.island.tiles, [
    { id: 'actions', enabled: false },
    { id: 'chat', enabled: true },
    { id: 'timer', enabled: true },
    { id: 'games', enabled: true }
  ])
  s = applySettingsPatch(s, { motion: 'wild' as never, chat: { models: { ...s.chat.models, openai: 'bad model!' } } })
  assert.equal(s.motion, 'system')
  assert.equal(s.chat.models.openai, DEFAULT_SETTINGS.chat.models.openai)
  s = applySettingsPatch(s, { island: { topOffset: 999 } })
  assert.equal(s.island.topOffset, 120)
  s = applySettingsPatch(s, { islandShortcut: 'rm -rf /' })
  assert.equal(s.islandShortcut, DEFAULT_SETTINGS.islandShortcut)
})

test('motion follows the system unless chosen', () => {
  assert.equal(effectiveMotion('system', true), 'reduced')
  assert.equal(effectiveMotion('system', false), 'full')
  assert.equal(effectiveMotion('subtle', true), 'subtle')
})

test('timers count from an end time, so sleep cannot drift them', () => {
  const ctx = { now: 1_000_000, newId: () => 't1' }
  let t = startTimer(20 * 60_000, 'focus', ctx)
  assert.equal(timerRemaining(t, ctx.now + 5 * 60_000), 15 * 60_000)
  // the machine sleeps for an hour: the timer is simply over
  assert.equal(timerRemaining(t, ctx.now + 60 * 60_000), 0)
  t = pauseTimer(t, ctx.now + 60_000)
  assert.equal(t.remainingMs, 19 * 60_000)
  assert.equal(timerRemaining(t, ctx.now + 10 * 60_000), 19 * 60_000, 'paused time does not tick')
  t = resumeTimer(t, ctx.now + 10 * 60_000)
  assert.equal(t.endsAt, ctx.now + 29 * 60_000)
  assert.throws(() => resumeTimer(t, 0), /no paused timer/)
})

test('a timer completes exactly once', () => {
  const ctx = { now: 0, newId: () => 't' }
  const t = startTimer(60_000, '', ctx)
  assert.equal(settleTimer(t, 30_000), t, 'not yet')
  const done = settleTimer(t, 61_000)!
  assert.equal(done.state, 'done')
  assert.equal(done.completedAt, 60_000)
  assert.equal(settleTimer(done, 120_000), done, 'settling again changes nothing')
  assert.throws(() => startTimer(500, '', ctx), /at least one second/)
})

test('clock format', () => {
  assert.equal(formatClock(20 * 60_000), '20:00')
  assert.equal(formatClock(61_500), '1:02')
  assert.equal(formatClock(3_725_000), '1:02:05')
})

test('memory: add, dedupe, edit, find, and refuse secrets', () => {
  const ctx = testCtx()
  let { list } = addMemory([], 'The demo is on Friday', ctx())
  list = addMemory(list, 'the demo is on friday', ctx()).list
  assert.equal(list.length, 1)
  list = addMemory(list, 'I prefer tea over coffee', ctx()).list
  assert.equal(findMemory(list, 'that I prefer tea')?.text, 'I prefer tea over coffee')
  assert.equal(findMemory(list, 'nothing relevant here'), null)
  list = updateMemory(list, list[0].id, 'The demo moved to Monday', 5)
  assert.equal(list[0].text, 'The demo moved to Monday')
  assert.throws(() => addMemory(list, 'my password is hunter2', ctx()), /won’t store/)
  assert.equal(looksSensitive('card 4111 1111 1111 1111'), true)
  assert.equal(looksSensitive('I like 20 minute focus blocks'), false)
})

const rt = (over: Partial<Runtime['voice']> = {}, feedback: Feedback[] = []) => ({
  voice: { phase: 'idle', surface: null, mode: 'hold', engine: '', engineReady: true, error: null, lastTranscript: null, ...over } as Runtime['voice'],
  feedback
})
const fb = (kind: Feedback['kind'], text: string): Feedback => ({ id: text, kind, text, sticky: kind === 'error', at: 0 })

test('island status: voice > error > timer > feedback, and timers come back after voice', () => {
  const timer = startTimer(60_000, '', { now: 0, newId: () => 't' })
  assert.equal(pillStatus(rt({ phase: 'listening' }, [fb('error', 'x')]), timer).kind, 'voice')
  assert.equal(pillStatus(rt({}, [fb('error', 'Microphone unavailable')]), timer).kind, 'error')
  assert.equal(pillStatus(rt({}, [fb('success', 'Timer started')]), timer).kind, 'timer')
  assert.equal(pillStatus(rt({}, [fb('success', 'Saved')]), null).kind, 'feedback')
  assert.equal(pillStatus(rt(), null).kind, 'idle')
  // voice session ends: the timer is still there underneath
  assert.equal(pillStatus(rt({ phase: 'idle' }), timer).kind, 'timer')
})

test('activity mode shows the island only when something is happening', () => {
  const idle = { ...rt(), requestId: null, islandExpanded: false }
  assert.equal(hasActivity(idle, null), false)
  assert.equal(hasActivity({ ...idle, voice: rt({ phase: 'listening' }).voice }, null), true)
  assert.equal(hasActivity(idle, startTimer(60_000, '', { now: 0, newId: () => 't' })), true)
  assert.equal(hasActivity({ ...idle, islandExpanded: true }, null), true)
})

import { parseAction } from '../src/shared/actions.ts'

test('IPC actions are validated before main acts on them', () => {
  assert.deepEqual(parseAction({ type: 'timer.start', durationMs: 1_200_000 }), { type: 'timer.start', durationMs: 1_200_000 })
  assert.equal(parseAction({ type: 'timer.start', durationMs: -5 }), null)
  assert.equal(parseAction({ type: 'timer.start', durationMs: 1e12 }), null)
  assert.deepEqual(parseAction({ type: 'chat.send', text: 'hi', via: 'bogus' }), { type: 'chat.send', text: 'hi', via: 'typed' })
  assert.equal(parseAction({ type: 'chat.send', text: 'x'.repeat(5000) }), null)
  assert.equal(parseAction({ type: 'rps.play', choice: 'lizard' }), null)
  assert.deepEqual(parseAction({ type: 'notebook', action: { type: 'deleteNote', noteId: 'n', extra: 1 } }), {
    type: 'notebook',
    action: { type: 'deleteNote', noteId: 'n' }
  })
  assert.equal(parseAction({ type: 'shell.exec', cmd: 'calc' }), null)
})
