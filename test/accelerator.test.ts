import assert from 'node:assert/strict'
import { test } from 'node:test'
import { acceleratorFromKey, displayAccelerator, type KeyLike } from '../src/shared/accelerator.ts'

const k = (code: string, mods: Partial<KeyLike> = {}, key = code): KeyLike => ({
  key,
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods
})

test('records common shortcuts', () => {
  assert.deepEqual(acceleratorFromKey(k('Space', { ctrlKey: true, shiftKey: true }, ' '), false), {
    kind: 'ok',
    accelerator: 'Control+Shift+Space'
  })
  assert.deepEqual(acceleratorFromKey(k('KeyP', { altKey: true }, 'p'), false), { kind: 'ok', accelerator: 'Alt+P' })
  assert.deepEqual(acceleratorFromKey(k('Digit2', { ctrlKey: true, altKey: true }, '2'), false), {
    kind: 'ok',
    accelerator: 'Control+Alt+2'
  })
  assert.deepEqual(acceleratorFromKey(k('F9'), false), { kind: 'ok', accelerator: 'F9' })
  assert.deepEqual(acceleratorFromKey(k('KeyJ', { metaKey: true }, 'j'), true), { kind: 'ok', accelerator: 'Command+J' })
})

test('ignores lone modifiers, cancels on Esc, rejects plain typing keys', () => {
  assert.equal(acceleratorFromKey(k('ShiftLeft', { shiftKey: true }, 'Shift'), false).kind, 'pending')
  assert.equal(acceleratorFromKey(k('Escape', {}, 'Escape'), false).kind, 'cancel')
  assert.equal(acceleratorFromKey(k('KeyA', {}, 'a'), false).kind, 'invalid')
  assert.equal(acceleratorFromKey(k('KeyA', { shiftKey: true }, 'A'), false).kind, 'invalid')
  assert.equal(acceleratorFromKey(k('IntlRo', { ctrlKey: true }), false).kind, 'invalid')
})

test('friendly labels', () => {
  assert.equal(displayAccelerator('Control+Shift+Space', false), 'Ctrl+Shift+Space')
  assert.equal(displayAccelerator('Super+Alt+N', false), 'Win+Alt+N')
  assert.equal(displayAccelerator('Command+Shift+Space', true), '⌘⇧Space')
})
