// Personal position adjustment ([ADJUST]): Position / Rotation and step buttons, arrow keys, [SAVE],
// [SAVE ALL], [DEFAULT], and the cap on saved poses.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { posesCard } from './_helpers.js'

const card = (...poses: string[]) =>
  ['SITTER 0', ...poses.map((p, i) => `POSE ${p}|anim${i + 1}`), ...poses.map((p, i) => `{${p}}<0,0,${0.5 + i * 0.1}><0,0,0>`)].join('\n')

async function oneSitter(notecards: Record<string, string>, extra: string[] = []) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', ...extra],
    notecards,
    animations: ['anim1', 'anim2', 'anim3'],
  })
  f.start()
  return f
}

const PRIM_ROT_LOCAL = 29

async function chair(card: string, opts: { animations?: string[]; scripts?: string[]; placeholders?: string[]; prims?: number; notecards?: Record<string, string> } = {}) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? ['[LS]sit'],
    placeholders: opts.placeholders,
    prims: opts.prims,
    notecards: { LSpos: card, ...(opts.notecards ?? {}) },
    animations: opts.animations ?? ['anim1', 'anim2', 'anim3'],
  })
  f.start()
  return f
}

/** The last local rotation [LS]sit gave its sitter, as a quaternion. */
function lastRotation(f: Furniture, script = '[LS]sit'): unknown {
  const calls = f.script(script).callsOf('llSetLinkPrimitiveParamsFast')
  for (let i = calls.length - 1; i >= 0; i--) {
    const rules = calls[i]!.args[1] as unknown[]
    const at = rules.indexOf(PRIM_ROT_LOCAL)
    if (at >= 0) return JSON.stringify(rules[at + 1])
  }
  return null
}

const PRIM_POS_LOCAL = 33

/** The last local position / rotation [LS]sit gave its sitter (rounded, as text). */
function lastRule(f: Furniture, rule: number, script = '[LS]sit'): string {
  const calls = f.script(script).callsOf('llSetLinkPrimitiveParamsFast')
  for (let i = calls.length - 1; i >= 0; i--) {
    const rules = calls[i]!.args[1] as unknown[]
    const at = rules.indexOf(rule)
    if (at >= 0) {
      const v = rules[at + 1] as Record<string, number>
      return JSON.stringify(Object.fromEntries(Object.entries(v).map(([k, n]) => [k, Math.round(n * 1000) / 1000])))
    }
  }
  return ''
}

const sitterZ = (f: Furniture) => (JSON.parse(lastRule(f, PRIM_POS_LOCAL)) as { z: number }).z

describe('LuaSitter2 personal position adjustment', () => {
  /** The last local position the sit script gave its sitter. */
  function sitterZ(f: Furniture): number {
    const PRIM_POS_LOCAL = 33
    const calls = f.script('[LS]sit').callsOf('llSetLinkPrimitiveParamsFast')
    for (let i = calls.length - 1; i >= 0; i--) {
      const rules = calls[i]!.args[1] as unknown[]
      const at = rules.indexOf(PRIM_POS_LOCAL)
      if (at >= 0) return Math.round((rules[at + 1] as { z: number }).z * 1000) / 1000
    }
    throw new Error('no position set')
  }

  async function adjusting() {
    const f = await oneSitter({ LSpos: card('Sit1', 'Sit2') })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    expect(f.lastDialog(alice).message).toContain('Personal adjustment')
    return { f, alice }
  }

  it('Z+ raises the sitter by the step (0.05 m)', async () => {
    const { f, alice } = await adjusting()
    expect(sitterZ(f)).toBe(0.5)
    f.click(alice, 'Z+')
    expect(sitterZ(f)).toBe(0.55)
  })

  it('[SAVE] keeps the offset for that pose only', async () => {
    const { f, alice } = await adjusting()
    f.click(alice, 'Z+')
    f.click(alice, '[SAVE]')
    f.broadcast(90000, 'Sit2', alice.key)
    expect(sitterZ(f)).toBe(0.6)
    f.broadcast(90000, 'Sit1', alice.key)
    expect(sitterZ(f)).toBe(0.55)
  })

  it('without [SAVE] the offset is lost on the next pose', async () => {
    const { f, alice } = await adjusting()
    f.click(alice, 'Z+')
    f.broadcast(90000, 'Sit2', alice.key)
    f.broadcast(90000, 'Sit1', alice.key)
    expect(sitterZ(f)).toBe(0.5)
  })

  it('[SAVE ALL] applies the offset to every pose', async () => {
    const { f, alice } = await adjusting()
    f.click(alice, 'Z+')
    f.click(alice, '[SAVE ALL]')
    f.click(alice, '[ALL POSES]')
    f.broadcast(90000, 'Sit2', alice.key)
    expect(sitterZ(f)).toBe(0.65)
  })

  it('[DEFAULT] goes back to the notecard position', async () => {
    const { f, alice } = await adjusting()
    f.click(alice, 'Z+')
    f.click(alice, '[SAVE]')
    f.click(alice, '[DEFAULT]')
    expect(sitterZ(f)).toBe(0.5)
  })
})

describe('LuaSitter2 [LS]sit: personal adjust', () => {
  it('Position / Rotation switches what X+ ... Z- change, and the step button cycles the step', async () => {
    const f = await chair('SITTER 0\nPOSE Sit|anim1\n{Sit}<0,0,0.5><0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    let d = f.lastDialog(alice)
    expect(d.buttons).toEqual(expect.arrayContaining(['Position', '0.05m']))
    f.click(alice, '0.05m')
    expect(f.lastDialog(alice).buttons).toContain('0.25m')
    f.click(alice, '0.25m')
    expect(f.lastDialog(alice).buttons).toContain('0.01m')
    f.click(alice, 'Position')
    d = f.lastDialog(alice)
    expect(d.buttons).toEqual(expect.arrayContaining(['Rotation', '1°']))
    const before = lastRotation(f)
    f.click(alice, 'Z+')
    expect(lastRotation(f)).not.toBe(before)
    f.click(alice, '1°')
    expect(f.lastDialog(alice).buttons).toContain('5°')
    f.click(alice, 'Rotation')
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['Position', '0.05m']))
  })

  it('with [LS]commands, the keys menu shows Rotation too', async () => {
    const f = await chair('SITTER 0\nPOSE Sit|anim1\n{Sit}<0,0,0.5><0,0,0>', { scripts: ['[LS]sit', '[LS]commands'] })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    f.click(alice, 'Position')
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['Rotation', '5°', 'Keys']))
  })
})

describe('LuaSitter2 [LS]sit: personal positions', () => {
  async function chair(card: string, opts: { scripts?: string[]; prims?: number; objects?: Record<string, string[]>; animations?: string[]; notecards?: Record<string, string>; beforeStart?: (f: Furniture) => void } = {}) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: opts.scripts ?? ['[LS]sit'],
      prims: opts.prims,
      notecards: { LSpos: card, ...(opts.notecards ?? {}) },
      animations: opts.animations ?? ['anim1', 'anim2', 'anim3'],
      objects: opts.objects,
    })
    opts.beforeStart?.(f)
    f.start()
    return f
  }

  it('[SAVE] again for the same pose replaces the saved offset', async () => {
    const f = await chair(posesCard(2))
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    f.click(alice, 'Z+')
    f.click(alice, '[SAVE]')
    f.click(alice, 'Z+')
    f.click(alice, '[SAVE]')
    f.broadcast(90000, 'P02', alice.key)
    expect(sitterZ(f)).toBe(0.5)
    f.broadcast(90000, 'P01', alice.key)
    expect(sitterZ(f)).toBe(0.6)
  })

  it('keeps at most the cap of saved poses (10 with little memory), dropping the oldest', async () => {
    // the cap is (free memory - 8000) / 250, at least 10: mock a nearly full memory for the
    // smallest cap (7000: above the 6000 bytes [LS]sit keeps free while loading the notecard)
    const f = await chair(posesCard(11), { beforeStart: (f) => f.script('[LS]sit').mock('llGetFreeMemory', () => 7000) })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    for (let i = 1; i <= 11; i++) {
      f.broadcast(90000, `P${String(i).padStart(2, '0')}`, alice.key)
      f.click(alice, 'Z+')
      f.click(alice, '[SAVE]')
    }
    f.broadcast(90000, 'P02', alice.key)
    expect(sitterZ(f)).toBe(0.55)
    f.broadcast(90000, 'P01', alice.key) // the oldest, dropped for the 11th
    expect(sitterZ(f)).toBe(0.5)
  })

  it('[SAVE ALL] replaces the poses the sitter saved before', async () => {
    const f = await chair(posesCard(2))
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    f.click(alice, 'Z+')
    f.click(alice, '[SAVE]') // P01: +0.05
    f.click(alice, 'Z+')
    f.click(alice, '[SAVE ALL]')
    f.click(alice, '[ALL POSES]') // every pose: +0.1, the P01 entry is gone
    f.broadcast(90000, 'P02', alice.key)
    expect(sitterZ(f)).toBe(0.6)
    f.broadcast(90000, 'P01', alice.key)
    expect(sitterZ(f)).toBe(0.6)
  })

  it('arrow keys (90018) in Rotation mode turn the pose; unknown keys do nothing', async () => {
    const f = await chair(posesCard(1))
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    f.click(alice, 'Position') // now Rotation
    expect(f.lastDialog(alice).buttons).toContain('Rotation')
    const pos = lastRule(f, PRIM_POS_LOCAL)
    const rot = lastRule(f, PRIM_ROT_LOCAL)
    f.broadcast(90018, 'nokey', alice.key)
    expect(lastRule(f, PRIM_ROT_LOCAL)).toBe(rot)
    f.broadcast(90018, 'fwd|nokey', alice.key) // Rotation: up arrow = Y+ (1°)
    expect(lastRule(f, PRIM_POS_LOCAL)).toBe(pos)
    expect(lastRule(f, PRIM_ROT_LOCAL)).not.toBe(rot)
  })
})
