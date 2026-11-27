import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  applyAction,
  classifyNote,
  createInitialState,
  DomainError,
  findLinks,
  isSafeExternalUrl,
  normaliseState,
  notesFor,
  parseAction,
  recentNotes,
  searchNotes
} from '../src/shared/domain.ts'
import type { Action, PersistedState } from '../src/shared/types.ts'
import { testCtx } from './helpers.ts'

function run(state: PersistedState, actions: Action[], ctx = testCtx()) {
  let s = state
  for (const a of actions) s = applyAction(s, a, ctx()).state
  return s
}

test('first run has an Inbox project selected', () => {
  const s = createInitialState(testCtx()())
  assert.equal(s.projects.length, 1)
  assert.equal(s.projects[0].name, 'Inbox')
  assert.equal(s.selectedProjectId, s.projects[0].id)
})

test('notes stay with the project they were saved to', () => {
  const ctx = testCtx()
  let s = createInitialState(ctx())
  const a = applyAction(s, { type: 'createProject', name: 'Alpha' }, ctx())
  s = a.state
  const b = applyAction(s, { type: 'createProject', name: 'Beta' }, ctx())
  s = b.state
  assert.equal(s.selectedProjectId, b.createdId, 'creating a project selects it')
  s = run(s, [
    { type: 'addNote', projectId: a.createdId!, text: 'alpha one' },
    { type: 'addNote', projectId: b.createdId!, text: 'beta one' },
    { type: 'addNote', projectId: a.createdId!, text: 'alpha two' },
    { type: 'selectProject', projectId: a.createdId! }
  ], ctx)
  assert.deepEqual(notesFor(s, a.createdId!).map((n) => n.text), ['alpha two', 'alpha one'])
  assert.deepEqual(notesFor(s, b.createdId!).map((n) => n.text), ['beta one'])
  assert.equal(s.selectedProjectId, a.createdId)
})

test('pasted code keeps its exact text, indentation and line breaks', () => {
  const ctx = testCtx()
  let s = createInitialState(ctx())
  const code = 'function retry(fn) {\r\n\tfor (let i = 0; i < 3; i++) {\r\n    try { return fn() } catch {}\r\n  }\r\n}\n'
  const r = applyAction(s, { type: 'addNote', projectId: s.projects[0].id, text: code }, ctx())
  s = r.state
  const note = s.notes.find((n) => n.id === r.createdId)!
  assert.equal(note.text, code.replace(/\r\n/g, '\n'))
  assert.equal(note.kind, 'code')
})

test('empty notes are refused with a plain message', () => {
  const ctx = testCtx()
  const s = createInitialState(ctx())
  assert.throws(() => applyAction(s, { type: 'addNote', projectId: s.projects[0].id, text: '  \n ' }, ctx()), DomainError)
})

test('project names are cleaned, required and unique', () => {
  const ctx = testCtx()
  let s = createInitialState(ctx())
  s = applyAction(s, { type: 'createProject', name: '  Big   rewrite ' }, ctx()).state
  assert.equal(s.projects[1].name, 'Big rewrite')
  assert.throws(() => applyAction(s, { type: 'createProject', name: 'big REWRITE' }, ctx()), /already a project/)
  assert.throws(() => applyAction(s, { type: 'createProject', name: '   ' }, ctx()), /name/)
  s = applyAction(s, { type: 'renameProject', projectId: s.projects[1].id, name: 'Smaller rewrite' }, ctx()).state
  assert.equal(s.projects[1].name, 'Smaller rewrite')
  // renaming to its own name (different case) is fine
  s = applyAction(s, { type: 'renameProject', projectId: s.projects[1].id, name: 'smaller Rewrite' }, ctx()).state
  assert.equal(s.projects[1].name, 'smaller Rewrite')
})

test('next step: set, promote, replace, complete', () => {
  const ctx = testCtx()
  let s = createInitialState(ctx())
  const pid = s.projects[0].id
  s = applyAction(s, { type: 'setNextStep', projectId: pid, text: '  write the migration  ' }, ctx()).state
  assert.equal(s.projects[0].nextStep?.text, 'write the migration')
  const n = applyAction(s, { type: 'addNote', projectId: pid, text: 'check the flaky test' }, ctx())
  s = applyAction(n.state, { type: 'promoteNote', noteId: n.createdId! }, ctx()).state
  assert.equal(s.projects[0].nextStep?.text, 'check the flaky test')
  assert.equal(s.projects[0].nextStep?.fromNoteId, n.createdId)
  const done = applyAction(s, { type: 'completeNextStep', projectId: pid }, ctx())
  s = done.state
  assert.equal(s.projects[0].nextStep, null)
  const record = s.notes.find((x) => x.id === done.createdId)!
  assert.equal(record.kind, 'done')
  assert.equal(record.text, 'check the flaky test')
  assert.throws(() => applyAction(s, { type: 'completeNextStep', projectId: pid }, ctx()), DomainError)
})

test('edit and delete notes', () => {
  const ctx = testCtx()
  let s = createInitialState(ctx())
  const r = applyAction(s, { type: 'addNote', projectId: s.projects[0].id, text: 'first' }, ctx())
  s = applyAction(r.state, { type: 'updateNote', noteId: r.createdId!, text: 'https://example.com/a' }, ctx()).state
  assert.equal(s.notes[0].kind, 'link')
  assert.ok(s.notes[0].updatedAt > s.notes[0].createdAt)
  s = applyAction(s, { type: 'deleteNote', noteId: r.createdId! }, ctx()).state
  assert.equal(s.notes.length, 0)
  assert.throws(() => applyAction(s, { type: 'deleteNote', noteId: r.createdId! }, ctx()), /no longer exists/)
})

test('recent notes and search', () => {
  const ctx = testCtx()
  let s = createInitialState(ctx())
  const pid = s.projects[0].id
  for (const t of ['alpha retry', 'beta', 'gamma retry logic', 'delta']) {
    s = applyAction(s, { type: 'addNote', projectId: pid, text: t }, ctx()).state
  }
  assert.deepEqual(recentNotes(s, pid).map((n) => n.text), ['delta', 'gamma retry logic', 'beta'])
  assert.deepEqual(searchNotes(notesFor(s, pid), 'RETRY logic').map((n) => n.text), ['gamma retry logic'])
  assert.equal(searchNotes(notesFor(s, pid), '  ').length, 4)
})

test('classifyNote', () => {
  assert.equal(classifyNote('https://github.com/x/y/pull/3'), 'link')
  assert.equal(classifyNote('see https://github.com/x/y for details'), 'text')
  assert.equal(classifyNote('remember to call Sam'), 'text')
  assert.equal(classifyNote('line one\nline two'), 'text')
  assert.equal(classifyNote('const a = 1;\nif (a) {\n  go()\n}'), 'code')
  assert.equal(classifyNote('def f(x):\n    return x * 2'), 'code')
  assert.equal(classifyNote('javascript:alert(1)'), 'text')
})

test('links: only http(s), trailing punctuation trimmed', () => {
  assert.deepEqual(findLinks('see (https://example.com/a_b), and http://x.io/q?a=1.'), [
    'https://example.com/a_b',
    'http://x.io/q?a=1'
  ])
  assert.deepEqual(findLinks('https://en.wikipedia.org/wiki/Foo_(bar)'), ['https://en.wikipedia.org/wiki/Foo_(bar)'])
  assert.equal(isSafeExternalUrl('https://example.com'), true)
  assert.equal(isSafeExternalUrl('file:///C:/Windows/system32/calc.exe'), false)
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false)
  assert.equal(isSafeExternalUrl('ms-settings:privacy'), false)
  assert.equal(isSafeExternalUrl('https://user:pw@example.com'), false)
  assert.equal(isSafeExternalUrl('not a url'), false)
})

test('parseAction rejects malformed IPC input', () => {
  assert.deepEqual(parseAction({ type: 'addNote', projectId: 'p', text: 'x' }), { type: 'addNote', projectId: 'p', text: 'x' })
  assert.equal(parseAction({ type: 'addNote', projectId: 'p', text: 5 }), null)
  assert.equal(parseAction({ type: 'addNote', projectId: '', text: 'x' }), null)
  assert.equal(parseAction({ type: 'nuke' }), null)
  assert.equal(parseAction(null), null)
  assert.equal(parseAction({ type: 'updateSettings', patch: { motion: 'wild' } }), null)
  assert.deepEqual(parseAction({ type: 'updateSettings', patch: { motion: 'reduce', shortcut: 'x' } }), {
    type: 'updateSettings',
    patch: { motion: 'reduce' }
  })
  // extra fields are dropped rather than passed through
  assert.deepEqual(parseAction({ type: 'deleteNote', noteId: 'n', evil: true }), { type: 'deleteNote', noteId: 'n' })
})

test('normaliseState repairs damaged data without losing good records', () => {
  const ctx = testCtx()
  const s = normaliseState(
    {
      projects: [
        { id: 'p1', name: 'Real', nextStep: { text: 'go', setAt: 5 } },
        { id: 'p1', name: 'Duplicate' },
        { name: 'no id' },
        'junk'
      ],
      notes: [
        { id: 'n1', projectId: 'p1', text: 'keep me', kind: 'text', createdAt: 1 },
        { id: 'n2', projectId: 'ghost', text: 'orphan' },
        { id: 'n3', projectId: 'p1', text: 42 }
      ],
      selectedProjectId: 'missing',
      settings: { shortcut: 'Alt+P', motion: 'nope', dismissOnBlur: false },
      buddy: { x: 10.4, y: 20, hidden: 'yes' }
    },
    ctx()
  )
  assert.deepEqual(s.projects.map((p) => p.id), ['p1'])
  assert.equal(s.projects[0].nextStep?.text, 'go')
  assert.deepEqual(s.notes.map((n) => n.id), ['n1'])
  assert.equal(s.selectedProjectId, 'p1')
  assert.equal(s.settings.shortcut, 'Alt+P')
  assert.equal(s.settings.motion, 'system')
  assert.equal(s.settings.dismissOnBlur, false)
  assert.deepEqual(s.buddy, { x: 10, y: 20, hidden: false })
  assert.equal(normaliseState('garbage', ctx()).projects[0].name, 'Inbox')
})
