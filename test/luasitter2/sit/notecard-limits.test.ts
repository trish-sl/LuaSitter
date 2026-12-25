// Pose notecards of [LS]sit about as big as the memory allows: they load fully or stop with the message.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { owner } from './_helpers.js'

async function build(card: string, opts: { scripts?: string[]; prims?: number; animations?: string[]; descs?: string[]; memoryLimit?: boolean } = {}) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? ['[LS]sit'],
    prims: opts.prims ?? 1,
    notecards: { LSpos: card },
    animations: opts.animations ?? ['anim1', 'anim2', 'anim3'],
    ...(opts.memoryLimit !== undefined ? { memoryLimit: opts.memoryLimit } : {}),
  })
  opts.descs?.forEach((d, i) => { f.prims[i]!.description = d })
  f.start()
  return f
}

async function load(card: string): Promise<{ f?: Furniture; error?: unknown }> {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit'],
    prims: 1,
    notecards: { LSpos: card },
    animations: ['anim1', 'anim2', 'anim3'],
  })
  // the script runs out of memory at SLua's 128 KiB limit (buildFurniture's default)
  try {
    f.start()
    f.settle(5_000)
  } catch (error) {
    return { error }
  }
  return { f }
}

/** A card of `poses` POSE lines (names cut to `nameLen`), with a position line for each when `positions`. */
function card(poses: number, nameLen: number, positions: boolean): string {
  const lines = ['SITTER 0']
  for (let p = 0; p < poses; p++) {
    const name = (`P${p}-` + 'x'.repeat(40)).slice(0, nameLen)
    lines.push(`POSE ${name}|anim${(p % 3) + 1}`)
    if (positions) lines.push(`{${name}}<0,0,0.5><0,0,0>`)
  }
  return lines.join('\n')
}

describe('[LS]sit: a notecard too big for the memory', () => {
  it('stops reading, tells the owner where, and the seat still works', async () => {
    const lines = ['SITTER 0']
    for (let p = 0; p < 900; p++) lines.push(`SYNC ${('P' + p + '-' + 'ä'.repeat(40)).slice(0, 23)}|anim${(p % 3) + 1}`)
    const f = await build(lines.join('\n'), { memoryLimit: true })
    f.settle(10_000)
    const sit = f.script('[LS]sit')
    expect(sit.crashed).toBe(false)
    expect(sit.chat.map((c) => c.text).join('\n')).toMatch(/not enough memory: LSpos was read up to line \d+, the rest is ignored/)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.lastDialog(alice).script).toBe('[LS]sit')
    expect(sit.crashed).toBe(false)
  })
})

// A pose notecard about as big as the script's memory allows must either load fully or stop
// cleanly with the "not enough memory" message, wherever the limit falls. Regression: the
// free-memory check did not foresee the growth of the pose lists, which double their array part
// at once when the pose count reaches a power of two; with smaller code the read went further and
// that growth crashed the script instead of stopping it.
describe('[LS]sit: notecards around the memory limit', () => {
  const cases: [number, boolean][] = [[6, false], [23, false], [6, true], [23, true]]
  for (const [nameLen, positions] of cases) {
    it(`never crashes: names of ${nameLen} characters${positions ? ', with position lines' : ''}`, async () => {
      let stopped = 0
      for (const poses of [250, 400, 500, 511, 512, 513, 600, 700, 800, 1000, 1023, 1024, 1025, 1200, 1600]) {
        const { f, error } = await load(card(poses, nameLen, positions))
        expect(error, `${poses} poses: crashed`).toBeUndefined()
        const sit = f!.script('[LS]sit')
        expect(sit.crashed, `${poses} poses: crashed`).toBeFalsy()
        const said = sit.chat.map((c) => c.text).join('\n') + '\n' + sit.printed.join('\n')
        if (/not enough memory: LSpos was read up to line \d+, the rest is ignored/.test(said)) {
          stopped++
        } else {
          expect(said, `${poses} poses: neither loaded nor stopped`).toMatch(new RegExp(`${poses} Items Ready`))
        }
      }
      // the sweep reaches the limit for every kind of card
      expect(stopped).toBeGreaterThan(0)
    }, 120_000)
  }
})

describe('[LS]sit: the growth reserve only applies to lines that add a menu entry', () => {
  // A DUMP-style card: all POSE lines first, then all position lines. With exactly 512
  // poses the count sits at a power of two for every position line; position lines add
  // no menu entry, so they must still load (the pre-optimisation [LS]sit loaded this card
  // fully). Before this fix the growth reserve stopped the read at the first position line.
  it('512 poses followed by their position lines load fully, positions included', async () => {
    const names = Array.from({ length: 512 }, (_, p) => (`P${p}-xxxx`).slice(0, 6))
    const text = ['SITTER 0', ...names.map((n, p) => `POSE ${n}|anim${(p % 3) + 1}`), ...names.map((n) => `{${n}}<0,0,0.5><0,0,0>`)].join('\n')
    const { f, error } = await load(text)
    expect(error).toBeUndefined()
    const sit = f!.script('[LS]sit')
    const said = sit.chat.map((c) => c.text).join('\n') + '\n' + sit.printed.join('\n')
    expect(said).not.toMatch(/not enough memory/)
    expect(said).toMatch(/512 Items Ready/)
  }, 120_000)
})
