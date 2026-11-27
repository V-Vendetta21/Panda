import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seeded } from '../src/shared/games/rng.ts'
import { evalPath, locate, pathEnd, pickSurprise, planStunt, stageBounds, stageRect, SURPRISES, type StuntName } from '../src/shared/stunts.ts'

const area = { x: 0, y: 0, width: 1920, height: 1040 }
const names: StuntName[] = [...SURPRISES, 'wake']

test('every stunt is continuous: each phase starts where the last one ended', () => {
  for (const name of names)
    for (const pos of [{ x: 300, y: 868 }, { x: 1700, y: 868 }, { x: 900, y: 300 }]) {
      for (let seed = 1; seed < 40; seed++) {
        const p = planStunt(name, { pos, area, scale: 1, rng: seeded(seed) })
        assert.deepEqual(evalPath(p.steps[0].path, 0), pos, `${name} starts at Panda`)
        for (let i = 1; i < p.steps.length; i++) {
          const a = pathEnd(p.steps[i - 1].path)
          const b = evalPath(p.steps[i].path, 0)
          assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.5, `${name}: ${p.steps[i - 1].phase} → ${p.steps[i].phase}`)
        }
        assert.ok(p.total >= 2500 && p.total <= 26000, `${name} lasts ${p.total}ms`)
      }
    }
})

test('moving stunts end on the floor, and walks and flights keep the stage on screen', () => {
  const floor = area.height - 172
  for (const name of ['bamboo', 'roll', 'rocket'] as const)
    for (let seed = 1; seed < 60; seed++) {
      const p = planStunt(name, { pos: { x: 200 + seed * 25, y: 400 }, area, scale: 1, rng: seeded(seed) })
      assert.equal(Math.round(pathEnd(p.steps.at(-1)!.path).y), floor, `${name} ends on the floor`)
      const lim = stageBounds(area, p.stage, 1)
      for (const s of p.steps)
        if (['walk', 'roll', 'fly', 'launch'].includes(s.phase))
          for (let t = 0; t <= 1; t += 0.05) {
            const q = evalPath(s.path, t)
            assert.ok(q.x >= lim.minX - 1 && q.x <= lim.maxX + 1, `${name}/${s.phase} x in range`)
          }
    }
})

test('bamboo walks to the right edge; the roll heads for the farther edge', () => {
  const b = planStunt('bamboo', { pos: { x: 100, y: 868 }, area, scale: 1, rng: seeded(1) })
  const r = stageRect(pathEnd(b.steps.at(-1)!.path), b.stage, 1)
  assert.ok(area.width - (r.x + r.width) < 12, 'stalk stage reaches the right edge')
  assert.equal(planStunt('roll', { pos: { x: 100, y: 868 }, area, scale: 1, rng: seeded(1) }).dir, 1)
  assert.equal(planStunt('roll', { pos: { x: 1700, y: 868 }, area, scale: 1, rng: seeded(1) }).dir, -1)
})

test('a perched Panda hops down before walking', () => {
  const p = planStunt('bamboo', { pos: { x: 500, y: 200 }, area, scale: 1, rng: seeded(3) })
  assert.equal(p.steps[0].phase, 'hopdown')
  const apex = Math.min(...[0.2, 0.4, 0.5].map((t) => evalPath(p.steps[0].path, t).y))
  assert.ok(apex < 200, 'the hop goes up before it comes down')
})

test('locate walks the timeline and finishes', () => {
  const p = { ...planStunt('backflip', { pos: { x: 10, y: 10 }, area, scale: 1, rng: seeded(1) }), startedAt: 1000 }
  assert.equal(locate(p, 1000).step.phase, 'crouch')
  assert.equal(locate(p, 1000 + 500).step.phase, 'leap')
  assert.ok(locate(p, 1000 + p.total + 1).done)
})

test('surprises never repeat back to back and all five come up', () => {
  const rng = seeded(7)
  let last = null
  const seen = new Set()
  for (let i = 0; i < 200; i++) {
    const s = pickSurprise(rng, last)
    assert.notEqual(s, last)
    seen.add(s)
    last = s
  }
  assert.equal(seen.size, 5)
})
