import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDuration, parseIntent, wordsToNumbers } from '../src/shared/intents.ts'

const min = 60_000

test('durations in the ways people type and Whisper transcribes them', () => {
  assert.equal(parseDuration('20 minutes'), 20 * min)
  assert.equal(parseDuration('a 20-minute timer'), 20 * min)
  assert.equal(parseDuration('twenty minute timer'), 20 * min)
  assert.equal(parseDuration('twenty-five minutes'), 25 * min)
  assert.equal(parseDuration('1h 30m'), 90 * min)
  assert.equal(parseDuration('an hour and a half'), 90 * min)
  assert.equal(parseDuration('half an hour'), 30 * min)
  assert.equal(parseDuration('90 sec'), 90_000)
  assert.equal(parseDuration('2 hours 5 minutes'), 125 * min)
  assert.equal(parseDuration('timer 1:30'), 90_000)
  assert.equal(parseDuration('no time here'), null)
  assert.equal(wordsToNumbers('forty two'), '42')
})

test('timer intents', () => {
  assert.deepEqual(parseIntent('Set a 20-minute timer.'), { kind: 'timer.start', ms: 20 * min, label: '' })
  assert.deepEqual(parseIntent('Hey Panda, can you set a timer for twenty minutes?'), {
    kind: 'timer.start',
    ms: 20 * min,
    label: ''
  })
  assert.deepEqual(parseIntent('set a 10 minute tea timer'), { kind: 'timer.start', ms: 10 * min, label: 'tea' })
  assert.deepEqual(parseIntent('timer for laundry 40 min'), { kind: 'timer.start', ms: 40 * min, label: 'laundry' })
  assert.deepEqual(parseIntent('start a pomodoro'), { kind: 'timer.start', ms: 25 * min, label: '' })
  assert.equal(parseIntent('pause the timer').kind, 'timer.pause')
  assert.equal(parseIntent('resume timer').kind, 'timer.resume')
  assert.equal(parseIntent('cancel the timer').kind, 'timer.cancel')
  assert.equal(parseIntent('how much time is left?').kind, 'timer.status')
})

test('memory, notes, apps, games', () => {
  assert.deepEqual(parseIntent('Remember that the demo is on Friday'), { kind: 'memory.add', text: 'the demo is on Friday' })
  assert.deepEqual(parseIntent('remember I prefer tea'), { kind: 'memory.add', text: 'I prefer tea' })
  assert.equal(parseIntent('what do you remember about me?').kind, 'memory.list')
  assert.deepEqual(parseIntent('forget that I prefer tea'), { kind: 'memory.forget', query: 'I prefer tea' })
  assert.deepEqual(parseIntent('note: check the retry logic'), { kind: 'note', text: 'check the retry logic' })
  assert.deepEqual(parseIntent('open VS Code'), { kind: 'app.open', name: 'VS Code' })
  assert.deepEqual(parseIntent('please launch the terminal app'), { kind: 'app.open', name: 'terminal' })
  assert.equal(parseIntent("let's play rock paper scissors").kind, 'rps')
})

test('small talk and open chat', () => {
  assert.deepEqual(parseIntent('hello'), { kind: 'smalltalk', topic: 'hello' })
  assert.deepEqual(parseIntent('thanks!'), { kind: 'smalltalk', topic: 'thanks' })
  assert.deepEqual(parseIntent('What is the capital of Peru?'), { kind: 'chat', text: 'What is the capital of Peru?' })
  // "remember" mid-sentence is a question, not a save
  assert.equal(parseIntent('do you remember the name of that film?').kind, 'chat')
})
