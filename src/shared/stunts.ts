// "Surprise me" and the wake-up: each stunt is a timeline of named phases. Main moves the
// window along each phase's path; the buddy renderer reads the same plan to animate the
// details (limbs, props, rotation) on its own clock. Both sides evaluate the same pure
// functions here, so they stay in step without streaming positions over IPC.
//
// Positions are the top-left of Panda's scene (the normal 132 × 172 character box) in
// screen DIPs. A stage is the larger, transparent box the window grows to for a stunt, in
// unscaled scene units, with the scene sitting at (ox, oy) inside it.

import type { Rng } from './games/rng.ts'

export const SURPRISES = ['backflip', 'bamboo', 'rocket', 'roll', 'juggle'] as const
export type Surprise = (typeof SURPRISES)[number]
export type StuntName = Surprise | 'wake'

export const STUNT_LABEL: Record<StuntName, string> = {
  backflip: 'Backflip',
  bamboo: 'Bamboo snack',
  rocket: 'Rocket ride',
  roll: 'Panda roll',
  juggle: 'Bamboo juggling',
  wake: 'Wake up'
}

export interface Pt {
  x: number
  y: number
}
export interface Area {
  x: number
  y: number
  width: number
  height: number
}
export type Ease = 'linear' | 'in' | 'out' | 'inOut'
export type Path =
  | { kind: 'hold'; at: Pt }
  | { kind: 'line'; from: Pt; to: Pt; ease: Ease }
  /** A hop: parabola whose apex is `height` above the higher end. */
  | { kind: 'arc'; from: Pt; to: Pt; height: number }
  /** A smooth flight through waypoints (Catmull-Rom), eased in and out. */
  | { kind: 'spline'; pts: Pt[] }
  /** Gravity: accelerates all the way. */
  | { kind: 'fall'; from: Pt; to: Pt }

export interface Step {
  phase: string
  ms: number
  path: Path
}
export interface Stage {
  w: number
  h: number
  ox: number
  oy: number
}
export interface StuntPlan {
  name: StuntName
  stage: Stage
  steps: Step[]
  total: number
  /** Epoch ms; set by main when the stunt starts. */
  startedAt: number
  /** Facing for walks and rolls: 1 = towards the right. */
  dir: 1 | -1
}

export const NORMAL_STAGE: Stage = { w: 132, h: 172, ox: 0, oy: 0 }
const SCENE = { w: 132, h: 172 }

// ---------------------------------------------------------------- path maths

export function ease(e: Ease, t: number): number {
  const x = Math.min(1, Math.max(0, t))
  if (e === 'in') return x * x
  if (e === 'out') return 1 - (1 - x) * (1 - x)
  if (e === 'inOut') return x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x)
  return x
}

const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

function catmull(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const t2 = t * t
  const t3 = t2 * t
  const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
  return { x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) }
}

export function evalPath(p: Path, t: number): Pt {
  const x = Math.min(1, Math.max(0, t))
  switch (p.kind) {
    case 'hold':
      return p.at
    case 'line':
      return lerp(p.from, p.to, ease(p.ease, x))
    case 'fall':
      return lerp(p.from, p.to, x * x)
    case 'arc': {
      // Parabola: the apex rises about `height` above the higher end.
      const base = lerp(p.from, p.to, x)
      const lift = p.height + Math.abs(p.to.y - p.from.y) / 2
      return { x: base.x, y: base.y - 4 * x * (1 - x) * lift }
    }
    case 'spline': {
      const pts = p.pts
      if (pts.length < 2) return pts[0]
      const u = ease('inOut', x) * (pts.length - 1)
      const i = Math.min(pts.length - 2, Math.floor(u))
      const k = u - i
      return catmull(pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)], k)
    }
  }
}

/** Direction of travel in degrees (0 = right, 90 = down), from a small finite difference. */
export function pathAngle(p: Path, t: number): number {
  const a = evalPath(p, Math.max(0, t - 0.01))
  const b = evalPath(p, Math.min(1, t + 0.01))
  if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) return -90
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
}

export function pathEnd(p: Path): Pt {
  return evalPath(p, 1)
}

/** Where a plan is at `now`: the step, its progress, and the scene position. */
export function locate(plan: StuntPlan, now: number): { index: number; step: Step; t: number; pos: Pt; done: boolean } {
  let left = Math.max(0, now - plan.startedAt)
  for (let i = 0; i < plan.steps.length; i++) {
    const s = plan.steps[i]
    if (left < s.ms) {
      const t = s.ms ? left / s.ms : 1
      return { index: i, step: s, t, pos: evalPath(s.path, t), done: false }
    }
    left -= s.ms
  }
  const last = plan.steps[plan.steps.length - 1]
  return { index: plan.steps.length - 1, step: last, t: 1, pos: pathEnd(last.path), done: true }
}

/** Window rect for a scene position on a stage, at a given scale. */
export function stageRect(pos: Pt, stage: Stage, scale: number): Area {
  return {
    x: Math.round(pos.x - stage.ox * scale),
    y: Math.round(pos.y - stage.oy * scale),
    width: Math.round(stage.w * scale),
    height: Math.round(stage.h * scale)
  }
}

// ---------------------------------------------------------------- planning

export interface PlanCtx {
  /** Scene top-left now. */
  pos: Pt
  /** Work area of the display Panda is on. */
  area: Area
  scale: number
  rng: Rng
}

/** Pick a surprise, never the same one twice in a row. */
export function pickSurprise(rng: Rng, last: Surprise | null): Surprise {
  const pool = SURPRISES.filter((s) => s !== last)
  return pool[Math.floor(rng() * pool.length) % pool.length]
}

const clamp = (v: number, lo: number, hi: number) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)))

/** The range of scene positions that keeps the whole stage inside the work area. */
export function stageBounds(area: Area, stage: Stage, s: number) {
  return {
    minX: area.x + stage.ox * s,
    maxX: area.x + area.width - (stage.w - stage.ox) * s,
    minY: area.y + stage.oy * s,
    maxY: area.y + area.height - (stage.h - stage.oy) * s
  }
}

class Builder {
  steps: Step[] = []
  cur: Pt
  constructor(pos: Pt) {
    this.cur = { ...pos }
  }
  hold(phase: string, ms: number) {
    this.steps.push({ phase, ms, path: { kind: 'hold', at: { ...this.cur } } })
    return this
  }
  line(phase: string, ms: number, to: Pt, e: Ease = 'inOut') {
    this.steps.push({ phase, ms, path: { kind: 'line', from: { ...this.cur }, to, ease: e } })
    this.cur = { ...to }
    return this
  }
  arc(phase: string, ms: number, to: Pt, height: number) {
    this.steps.push({ phase, ms, path: { kind: 'arc', from: { ...this.cur }, to, height } })
    this.cur = { ...to }
    return this
  }
  fall(phase: string, ms: number, to: Pt) {
    this.steps.push({ phase, ms, path: { kind: 'fall', from: { ...this.cur }, to } })
    this.cur = { ...to }
    return this
  }
  spline(phase: string, ms: number, pts: Pt[]) {
    this.steps.push({ phase, ms, path: { kind: 'spline', pts: [{ ...this.cur }, ...pts] } })
    this.cur = { ...pts[pts.length - 1] }
    return this
  }
  /** If Panda sits on a window ledge, hop down to the floor first. */
  toFloor(area: Area, s: number) {
    const floorY = area.y + area.height - SCENE.h * s
    if (floorY - this.cur.y > 4) {
      const drop = floorY - this.cur.y
      this.arc('hopdown', clamp(Math.sqrt(drop) * 26, 420, 900), { x: this.cur.x, y: floorY }, 26 * s)
    } else if (Math.abs(floorY - this.cur.y) > 0.5) this.cur = { x: this.cur.x, y: floorY }
    return this
  }
}

function plan(name: StuntName, stage: Stage, b: Builder, dir: 1 | -1 = 1): StuntPlan {
  return { name, stage, steps: b.steps, total: b.steps.reduce((n, s) => n + s.ms, 0), startedAt: 0, dir }
}

export const STAGES: Record<StuntName, Stage> = {
  backflip: { w: 192, h: 322, ox: 30, oy: 150 },
  bamboo: { w: 220, h: 282, ox: 14, oy: 110 },
  rocket: { w: 210, h: 330, ox: 39, oy: 70 },
  roll: { w: 152, h: 212, ox: 10, oy: 40 },
  juggle: { w: 212, h: 352, ox: 40, oy: 180 },
  wake: { w: 172, h: 282, ox: 20, oy: 110 }
}

export function planStunt(name: StuntName, ctx: PlanCtx): StuntPlan {
  const { area, scale: s, rng } = ctx
  const stage = STAGES[name]
  const b = new Builder(ctx.pos)
  const floorY = area.y + area.height - SCENE.h * s

  switch (name) {
    case 'backflip':
      return plan(name, stage, b.hold('crouch', 420).hold('leap', 1000).hold('land', 340).hold('tada', 1400))

    case 'wake':
      return plan(name, stage, b.hold('startle', 320).hold('jump', 680).hold('land', 280).hold('shake', 700).hold('look', 1100))

    case 'juggle':
      return plan(name, stage, b.hold('spot', 800).hold('juggle', 4400).hold('toss', 1000).hold('bonk', 700).hold('balance', 1500).hold('bow', 1400))

    case 'bamboo': {
      b.toFloor(area, s)
      const lim = stageBounds(area, stage, s)
      const target = { x: clamp(lim.maxX - 6, lim.minX, lim.maxX), y: floorY }
      const dist = Math.abs(target.x - b.cur.x)
      const dir: 1 | -1 = target.x >= b.cur.x ? 1 : -1
      if (dist > 2) b.line('walk', clamp((dist / (230 * s)) * 1000, 500, 5200), target, 'linear')
      b.hold('turn', 300).hold('grow', 900).hold('tug', 1600).hold('snap', 520).hold('munch', 4400).hold('content', 1800)
      return plan(name, stage, b, dir)
    }

    case 'roll': {
      b.toFloor(area, s)
      b.hold('tuck', 480)
      const lim = stageBounds(area, stage, s)
      const toLeft = b.cur.x - lim.minX > lim.maxX - b.cur.x
      const dir: 1 | -1 = toLeft ? -1 : 1
      const target = { x: toLeft ? lim.minX + 2 : lim.maxX - 2, y: floorY }
      const dist = Math.abs(target.x - b.cur.x)
      if (dist > 2) b.line('roll', clamp((dist / (560 * s)) * 1000, 650, 3800), target, 'in')
      const back = { x: target.x - dir * 70 * s, y: floorY }
      b.hold('bonk', 300).arc('bounce', 560, back, 24 * s).hold('unroll', 420).hold('dizzy', 1900).hold('shake', 640)
      return plan(name, stage, b, dir)
    }

    case 'rocket': {
      const lim = stageBounds(area, stage, s)
      b.hold('board', 1100).hold('countdown', 1900)
      const up = { x: b.cur.x, y: clamp(b.cur.y - 260 * s, lim.minY, lim.maxY) }
      b.line('launch', 950, up, 'in')
      // Loop around the screen: waypoints alternate sides so the flight sweeps across.
      const pts: Pt[] = []
      const n = 5
      for (let i = 0; i < n; i++) {
        const side = i % 2 === 0 ? (up.x < (lim.minX + lim.maxX) / 2 ? 1 : 0) : up.x < (lim.minX + lim.maxX) / 2 ? 0 : 1
        const fx = side ? 0.6 + rng() * 0.4 : rng() * 0.4
        const fy = rng() * 0.6
        pts.push({ x: lim.minX + (lim.maxX - lim.minX) * fx, y: lim.minY + Math.max(0, lim.maxY - lim.minY) * fy })
      }
      b.spline('fly', 5600, pts)
      const sput = { x: clamp(b.cur.x + (rng() < 0.5 ? -1 : 1) * 50 * s, lim.minX, lim.maxX), y: clamp(b.cur.y + 20 * s, lim.minY, lim.maxY) }
      b.line('sputter', 1000, sput, 'out')
      const mid = { x: clamp(b.cur.x + 40 * s, lim.minX, lim.maxX), y: b.cur.y + (floorY - b.cur.y) * 0.45 }
      if (mid.y > b.cur.y) b.fall('dive', 720, mid)
      b.hold('eject', 380)
      const chuteDist = Math.max(0, floorY - b.cur.y)
      b.line('chute', clamp((chuteDist / (120 * s)) * 1000, 700, 4200), { x: b.cur.x - 30 * s, y: floorY }, 'out')
      b.hold('land', 320).hold('dizzy', 1800)
      return plan(name, stage, b)
    }
  }
}
