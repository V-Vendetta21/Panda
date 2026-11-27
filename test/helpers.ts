import type { Ctx } from '../src/shared/notebook.ts'

/** Deterministic clock + ids for tests. */
export function testCtx(start = 1_700_000_000_000): () => Ctx {
  let now = start
  let n = 0
  return () => ({ now: (now += 1000), newId: () => `id-${++n}` })
}
