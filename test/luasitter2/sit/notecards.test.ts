// Pose notecards of [LS]sit: AVpos and LSpos (LSpos wins), the NAK fallback to the dataserver reader,
// per-sitter "LSpos sitter N" cards, reloading when a notecard is edited, added or deleted, notecards too big
// for the memory, and vectors read as LSL reads them.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { linked, type Opts, owner } from './_helpers.js'

const NAK = '\n\x15\n'

async function oneSitter(notecards: Record<string, string>) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit'],
    notecards,
    animations: ['anim1', 'anim2', 'anim3'],
  })
  return f
}

async function build(card: string, opts: { scripts?: string[]; prims?: number; animations?: string[]; descs?: string[]; memoryLimit?: boolean } = {}) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? ['[LS]sit'],
    prims: opts.prims ?? 1,
    notecards: { LSpos: card },
    animations: opts.animations ?? ['anim1', 'anim2', 'anim3'],
  })
  opts.descs?.forEach((d, i) => { f.prims[i]!.description = d })
  if (opts.memoryLimit) {
    // SLua's 128 KiB limit, as robustness.test.ts sets it (rezless only measures by default)
    for (const s of Object.values(f.scripts)) {
      const e = (s as any).slua
      e.memoryLimit = 131072
      e.x.rz_set_memory_limit(e.s, 131072)
    }
  }
  f.start()
  return f
}

/** SLua's memory limit, as robustness.test.ts sets it (rezless only measures by default). */
const SLUA_LIMIT = 131072

async function load(card: string): Promise<{ f?: Furniture; error?: unknown }> {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit'],
    prims: 1,
    notecards: { LSpos: card },
    animations: ['anim1', 'anim2', 'anim3'],
  })
  for (const s of Object.values(f.scripts)) {
    const e = (s as any).slua
    e.memoryLimit = SLUA_LIMIT
    e.x.rz_set_memory_limit(e.s, SLUA_LIMIT)
  }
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

describe('LuaSitter2 notecards', () => {
  const card = (pose1: string, pose2: string) => `SITTER 0
POSE ${pose1}|anim1
POSE ${pose2}|anim2
{${pose1}}<0.0,0.0,0.5><0.0,0.0,0.0>
{${pose2}}<0.0,0.0,0.6><0.0,0.0,90.0>`

  it('reads an AVpos notecard (AVsitter name)', async () => {
    const f = await oneSitter({ AVpos: card('Sit1', 'Sit2') })
    f.start()
    expect(f.printed('[LS]sit').join('\n')).toContain('Loading AVpos')
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.lastDialog(alice).buttons).toEqual(['Sit1', 'Sit2', '[ADJUST]'])
  })

  it('reads an LSpos notecard (LuaSitter name)', async () => {
    const f = await oneSitter({ LSpos: card('Relax', 'Lean') })
    f.start()
    expect(f.printed('[LS]sit').join('\n')).toContain('Loading LSpos')
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).buttons).toEqual(['Relax', 'Lean', '[ADJUST]'])
  })

  it('prefers LSpos when both LSpos and AVpos are present', async () => {
    const f = await oneSitter({ AVpos: card('Old1', 'Old2'), LSpos: card('New1', 'New2') })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).buttons).toEqual(['New1', 'New2', '[ADJUST]'])
  })

  it('falls back to the dataserver reader when the fast reader answers NAK', async () => {
    const f = await oneSitter({ AVpos: card('Sit1', 'Sit2') })
    for (const s of Object.values(f.scripts)) s.mock('llGetNotecardLineSync', () => NAK)
    f.start()
    f.settle(5_000)
    const sit = f.script('[LS]sit')
    expect(sit.callsOf('llGetNotecardLine').length).toBeGreaterThan(0)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.lastDialog(alice).buttons).toEqual(['Sit1', 'Sit2', '[ADJUST]'])
  })

  it('choosing a pose plays its animation', async () => {
    const f = await oneSitter({ AVpos: card('Sit1', 'Sit2') })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(f.playing(alice)).toEqual(['anim2'])
  })
})

describe('LuaSitter2 per-sitter notecards', () => {
  const main = `SITTER 0
POSE Sit1|anim1
{Sit1}<0.0,0.0,0.5><0.0,0.0,0.0>
SITTER 1
POSE Main1|anim2
{Main1}<0.5,0.0,0.5><0.0,0.0,0.0>`

  const own = 'POSE Own1|anim3\n{Own1}<0.5,0.0,0.5><0.0,0.0,0.0>'

  async function twoSitters(extra: Record<string, string>) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1'],
      prims: 2,
      notecards: { LSpos: main, ...extra },
      animations: ['anim1', 'anim2', 'anim3'],
    })
    f.start()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    return { f, alice, bob }
  }

  it('"LSpos sitter 1" replaces sitter 1\'s section', async () => {
    const { f, alice, bob } = await twoSitters({ 'LSpos sitter 1': own })
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.playing(bob)).toEqual(['anim3'])
    f.broadcast(90005, '', bob.key)
    expect(f.lastDialog(bob).buttons).toContain('Own1')
    expect(f.lastDialog(bob).buttons).not.toContain('Main1')
  })

  for (const name of ['LSpos 1', 'AVpos 1']) {
    it(`"${name}" (the name of a duplicate copy) is not read as a per-sitter notecard`, async () => {
      const { f, bob } = await twoSitters({ [name]: own })
      expect(f.playing(bob)).toEqual(['anim2'])
      f.broadcast(90005, '', bob.key)
      expect(f.lastDialog(bob).buttons).not.toContain('Own1')
    })
  }
})

describe('LuaSitter2 notecard changes', () => {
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

  it('editing LSpos reloads the poses', async () => {
    const f = await oneSitter({ LSpos: card('Sit1', 'Sit2') })
    f.setNotecard('LSpos', card('Lie1', 'Lie2', 'Lie3'))
    const alice = f.avatar('Alice')
    f.sit(alice)
    const buttons = f.lastDialog(alice).buttons
    expect(buttons).toHaveLength(4)
    expect(buttons).toEqual(expect.arrayContaining(['Lie1', 'Lie2', 'Lie3', '[ADJUST]']))
  })

  it('adding LSpos next to AVpos switches to LSpos', async () => {
    const f = await oneSitter({ AVpos: card('Old1') })
    f.setNotecard('LSpos', card('New1'))
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).buttons).toContain('New1')
  })

  it('deleting LSpos falls back to AVpos', async () => {
    const f = await oneSitter({ AVpos: card('Old1'), LSpos: card('New1') })
    f.setNotecard('LSpos', null)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).buttons).toContain('Old1')
  })

  it('adding an animation does not reload the notecard', async () => {
    const f = await oneSitter({ LSpos: card('Sit1') })
    const reads = f.script('[LS]sit').callsOf('llGetNotecardLineSync').length
    f.setItem('anim9', 'animation')
    expect(f.script('[LS]sit').callsOf('llGetNotecardLineSync').length).toBe(reads)
  })

  it('[LS]plugins reloads when the sequence notecard changes', async () => {
    const f = await oneSitter({ LSpos: card('Sit1', 'Sit2') + '\nSEQUENCE Go' }, ['[LS]plugins'])
    f.setNotecard('[LS]sequence_settings', 'SEQUENCE Go\nPLAY Sit2')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Go')
    f.settle(2_000)
    expect(f.playing(alice)).toEqual(['anim2'])
  })

  // The scripts reset, as in AVsitter. FIX: AVsitter then left the sitter unanimated;
  // [LS]sit takes the seated avatar on again with the new notecard.
  it('editing the notecard while someone sits reloads it and plays the first pose again', async () => {
    const f = await oneSitter({ LSpos: card('Sit1', 'Sit2') })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(f.playing(alice)).toEqual(['anim2'])
    f.setNotecard('LSpos', card('Sit1', 'Sit2', 'Sit3'))
    f.settle(2_000)
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.lastDialog(alice).buttons).toContain('Sit3')
  })
})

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

// Vectors with text after a number are read as LSL's (vector) cast reads them ([LS]sit,
// [LS]adjuster, [LS]helperscript).
describe('vectors read as LSL reads them', () => {
  async function build(card: string, opts: Opts = {}): Promise<Furniture> {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: opts.scripts ?? ['[LS]sit'],
      prims: opts.prims ?? 1,
      notecards: { LSpos: card },
      animations: opts.animations ?? ['anim1', 'anim2', 'anim3', 'anim4', 'anim5', 'anim6'],
      placeholders: opts.placeholders,
      objects: opts.objects,
    })
    f.start()
    return f
  }

  /** The position and rotation [LS]sit sends in 90055 for the first pose. */
  async function posRot(line: string): Promise<string[]> {
    const f = await build(`SITTER 0\nPOSE Sit|anim1\n{Sit}${line}`)
    f.sit(f.avatar('Alice'))
    return linked(f, 90055).at(-1)!.id.split('|').slice(2, 4)
  }

  it('text after a number, and exponents', async () => {
    expect(await posRot('<0,0,0.6x><0,0,45deg>')).toEqual(['<0.000000, 0.000000, 0.600000>', '<0.000000, 0.000000, 45.000000>'])
    expect(await posRot('<1e-1,-2.5,0.5e1abc><0,0,90>')).toEqual(['<0.100000, -2.500000, 5.000000>', '<0.000000, 0.000000, 90.000000>'])
    expect(await posRot('<.5,0,1.><0,0,0>')).toEqual(['<0.500000, 0.000000, 1.000000>', '<0.000000, 0.000000, 0.000000>'])
  })

  it('text after the first or second number makes the whole vector ZERO_VECTOR, as in LSL', async () => {
    expect(await posRot('<0.6x,0,1><0,0,45>')).toEqual(['<0.000000, 0.000000, 0.000000>', '<0.000000, 0.000000, 45.000000>'])
    expect(await posRot('<0,y,1><0,0,45>')).toEqual(['<0.000000, 0.000000, 0.000000>', '<0.000000, 0.000000, 45.000000>'])
    expect(await posRot('<0,0,x><0,0,45>')).toEqual(['<0.000000, 0.000000, 0.000000>', '<0.000000, 0.000000, 45.000000>'])
  })

  it('well-formed vectors, a 4th number and text after the vector read as before', async () => {
    expect(await posRot('<0.123,-0.5,1.25><0,0,90>')).toEqual(['<0.123000, -0.500000, 1.250000>', '<0.000000, 0.000000, 90.000000>'])
    expect(await posRot('<1,2,3,4><0,0,0,1>')).toEqual(['<1.000000, 2.000000, 3.000000>', '<0.000000, 0.000000, 0.000000>'])
    expect(await posRot('<1,2,3> <0,0,90> // note')).toEqual(['<1.000000, 2.000000, 3.000000>', '<0.000000, 0.000000, 90.000000>'])
  })

  it('[LS]adjuster reads a 90055 position with text after a number ([SAVE] sends it back)', async () => {
    const f = await build('SITTER 0\nPOSE Sit|anim1', { scripts: ['[LS]sit', '[LS]adjuster'] })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.sendLinked('[LS]adjuster', 90055, '0', 'P:Sit|anim1|<0.5,0,1.25x>|<0,0,45deg>|1|0')
    f.sendLinked('[LS]adjuster', 90100, '0|[SAVE]|' + owner.key, alice.key)
    f.settle()
    expect(linked(f, 90301).at(-1)!.id).toBe('P:Sit|<0.50000, 0.00000, 1.25000>|<0.00000, 0.00000, 45.00000>|')
  })

  it('[LS]helperscript goes to a POS with text after a number', async () => {
    const f = await build('SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>', {
      scripts: ['[LS]sit', '[LS]adjuster'], objects: { '[LS]helper': ['[LS]helperscript'] },
    })
    f.sit(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    const s = f.rezzed()[0]!.allScripts()[0]!
    s.mock('llGetPos', () => ({ x: 1, y: 2, z: 3 }))
    const chan = s.listens.find((l) => l.channel !== 5)!.channel
    s.deliverChat({ channel: chan, name: 'Furniture', key: f.prims[0]!.key, message: `POS|0|<140,128,25m>|<0,0,0,1>|0|${OWNER}` })
    f.settle()
    const jumps = s.callsOf('llSetRegionPos').map((c) => {
      const v = c.args[0] as { x: number; y: number; z: number }
      return [v.x, v.y, v.z].map((n) => Math.round(n * 100) / 100)
    })
    expect(jumps).toEqual([[140, 128, 25]])
  })
})
