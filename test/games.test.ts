import assert from 'node:assert/strict'
import { test } from 'node:test'
import { candidates, describeTile, generateRound, isValid, judge } from '../src/shared/games/bamboo-bluff.ts'
import { EXCHANGES_TO_WIN, pandaAdds, press, replay, startPaw, toPlayer, type Stamp } from '../src/shared/games/pawprint.ts'
import { catchable, makeRun, nextDrop, PLAYER_GAP, pressLane, startInk, tick, untimedPanda, untimedPress, WINDOW } from '../src/shared/games/ink-catch.ts'
import { seeded } from '../src/shared/games/rng.ts'

test('Bamboo Bluff: every generated round is uniquely solvable, and only with both hints', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const r = generateRound(seeded(seed))
    assert.ok(isValid(r), `seed ${seed}`)
    assert.ok(candidates(r.tiles, [r.hints[0]]).length >= 2, 'first hint is still ambiguous')
    assert.deepEqual(candidates(r.tiles, r.hints), [r.answer], 'both hints pick one tile')
    assert.notEqual(r.hints[0].feature, r.hints[1].feature)
    assert.equal(new Set(r.tiles.map(describeTile)).size, 3, 'tiles are distinct')
  }
})

test('Bamboo Bluff: a miss says which hint ruled the tile out', () => {
  const r = generateRound(seeded(7))
  const wrong = [0, 1, 2].find((i) => i !== r.answer)!
  const j = judge(r, wrong, 2)
  assert.equal(j.correct, false)
  assert.ok(j.ruledOutBy, 'the wrong tile breaks one of the hints')
  assert.equal(r.tiles[wrong][j.ruledOutBy!.feature] === j.ruledOutBy!.value, false)
  assert.equal(judge(r, r.answer, 2).correct, true)
})

test('Pawprint Pattern: turns, additions and the win after three exchanges', () => {
  const rng = seeded(3)
  let s = startPaw(rng)
  assert.equal(s.trail.length, 2)
  assert.equal(press(s, 0).event, 'ignored', 'no input during Panda’s turn')
  for (let ex = 1; ex <= EXCHANGES_TO_WIN; ex++) {
    s = toPlayer(s)
    for (const st of s.trail) s = press(s, st).state
    const before = s.trail.length
    const r = press(s, 2)
    s = r.state
    assert.equal(s.trail.length, before + 1, 'your addition joins the trail')
    assert.equal(s.exchanges, ex)
    if (ex < EXCHANGES_TO_WIN) {
      assert.equal(r.event, 'added')
      assert.equal(s.phase, 'panda')
      const len = s.trail.length
      s = pandaAdds(s, rng)
      assert.equal(s.trail.length, len + 1, 'Panda adds one')
    } else {
      assert.equal(r.event, 'won')
      assert.equal(s.phase, 'won')
    }
  }
})

test('Pawprint Pattern: a wrong stamp ends the round and shows where it broke', () => {
  let s = toPlayer(startPaw(seeded(9)))
  s = press(s, s.trail[0]).state
  const wrong = ((s.trail[1] + 1) % 4) as Stamp
  const r = press(s, wrong)
  assert.equal(r.event, 'wrong')
  assert.deepEqual(r.state.broke, { at: 1, expected: s.trail[1], pressed: wrong })
  const again = replay(r.state)
  assert.equal(again.phase, 'panda')
  assert.deepEqual(again.trail, s.trail, 'replay keeps the same trail')
})

test('Ink Catch: run shape, pace and spacing of your drops', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const drops = makeRun(seeded(seed))
    assert.ok(drops[0].practice && drops[0].owner === 'player')
    const mine = drops.filter((d) => d.owner === 'player' && !d.practice).map((d) => d.at)
    assert.ok(mine.length >= 6, `seed ${seed}: enough drops for you`)
    for (let i = 1; i < mine.length; i++) assert.ok(mine[i] - mine[i - 1] >= PLAYER_GAP, 'never two of your drops at once')
    const gaps = drops.slice(2).map((d, i) => d.at - drops[i + 1].at)
    assert.ok(gaps.at(-1)! < gaps[0], 'pace increases')
    const end = Math.max(...drops.map((d) => d.at))
    assert.ok(end >= 20_000 && end <= 60_000, `run lasts 20–60 s (${end})`)
  }
})

test('Ink Catch: catching, wrong lanes, early presses, Panda’s drops and streaks', () => {
  let s = startInk(makeRun(seeded(5)))
  const practice = s.drops[0]
  assert.equal(pressLane(s, practice.lane, 0).result, 'early')
  s = pressLane(s, practice.lane, practice.at).state
  assert.equal(s.drops[0].result, 'caught')
  assert.equal(s.caught, 0, 'practice doesn’t score')
  const mine = s.drops.filter((d) => d.owner === 'player' && !d.practice)
  // catch the first, miss the second by pressing the wrong lane
  s = tick(s, mine[0].at - 1).state
  let r = pressLane(s, mine[0].lane, mine[0].at + WINDOW - 5)
  assert.equal(r.result, 'caught')
  s = tick(r.state, mine[1].at - 1).state
  r = pressLane(s, (mine[1].lane + 1) % 3, mine[1].at)
  assert.equal(r.result, 'missed')
  assert.equal(r.state.streak, 0)
  s = r.state
  // a late drop is missed by the clock; Panda's drops are always caught
  const t = tick(s, mine[2].at + WINDOW + 1)
  assert.ok(t.events.some((e) => e.drop.id === mine[2].id && e.result === 'missed'))
  assert.ok(t.events.filter((e) => e.drop.owner === 'panda').every((e) => e.result === 'caught'))
  s = tick(t.state, 1e9).state
  assert.ok(s.done)
  assert.equal(s.caught + s.missed, mine.length)
  assert.ok(s.bestStreak >= 1)
  assert.equal(catchable(s, 1e9), null)
})

test('Ink Catch untimed: same lane rule and the same scoring', () => {
  const drops = makeRun(seeded(11))
  // timed: catch every drop perfectly
  let timed = startInk(structuredClone(drops))
  for (const d of drops.filter((x) => x.owner === 'player').sort((a, b) => a.at - b.at)) {
    timed = tick(timed, d.at - 1).state
    timed = pressLane(timed, d.lane, d.at).state
  }
  timed = tick(timed, 1e9).state
  // untimed: answer each waiting drop with its lane
  let untimed = startInk(structuredClone(drops))
  for (let guard = 0; guard < 100 && !untimed.done; guard++) {
    const d = nextDrop(untimed)!
    untimed = d.owner === 'panda' ? untimedPanda(untimed) : untimedPress(untimed, d.lane).state
  }
  assert.ok(untimed.done)
  assert.deepEqual([untimed.caught, untimed.missed, untimed.bestStreak], [timed.caught, timed.missed, timed.bestStreak])
  // a wrong lane counts as a miss in untimed mode too
  let u = startInk(structuredClone(drops))
  u = untimedPress(u, drops[0].lane).state // practice
  while (nextDrop(u)!.owner === 'panda') u = untimedPanda(u)
  const d = nextDrop(u)!
  const miss = untimedPress(u, (d.lane + 1) % 3)
  assert.equal(miss.result, 'missed')
  assert.equal(miss.state.missed, 1)
})
