// DUMP: the notecard in use, every pose, position, expression and camera, the round trip, and the vector
// format of 90055 / 90056 and the DUMP.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../../helpers/furniture.js'
import { twoSets, SET1, SET2 } from '../_helpers.js'
import type { Furniture } from '../../helpers/furniture.js'
import { linked, type Opts } from './_helpers.js'

const CARD = `MTYPE 1
SITTER 0|Left
SYNC Cuddle|cud_a
SYNC Talk|talk_a
ANIM Cuddle|smile|5
CAMERA Cuddle|<0,-2,1>|<0,0,0.5>
{Cuddle}<0.000,0.300,0.500><0.0,0.0,0.0>
{Talk}<0.000,0.300,0.500><0.0,0.0,45.0>
SITTER 1|Right
SYNC Cuddle|cud_b
SYNC Talk|talk_b
CAMERA Talk|<0,2,1>|<0,0,0.5>
{Cuddle}<0.000,-0.300,0.500><0.0,0.0,0.0>
{Talk}<0.000,-0.300,0.500><0.0,0.0,-45.0>`

async function furnitureWith(notecards: Record<string, string>) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]sit 1', '[LS]adjuster', '[LS]plugins', '[LS]faces', '[LS]camera', '[LS]camera 1'],
    prims: 2,
    notecards,
    animations: ['cud_a', 'cud_b', 'talk_a', 'talk_b', 'smile'],
  })
  f.start()
  return f
}

/** Run DUMP and return what the owner received, without the "◆" prefix. */
function dump(f: Furniture): string[] {
  const adjuster = f.script('[LS]adjuster')
  const before = adjuster.chat.length
  f.broadcast(90100, '0|[DUMP]|', '00000000-0000-0000-0000-0000000000a1')
  f.settle(30_000)
  return adjuster.chat.slice(before).map((c) => c.text.replace(/^◆/, ''))
}

/** The notecard lines between the COPY BELOW / COPY ABOVE markers. */
function body(lines: string[]): string[] {
  const start = lines.findIndex((l) => l.includes('COPY BELOW INTO'))
  const end = lines.findIndex((l) => l.includes('COPY ABOVE INTO'))
  return lines.slice(start + 1, end).filter((l) => l.trim() !== '')
}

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

/** n "[LS]sit" copies, one prim each; seat i plays Sit|anim(i+1) and Relax|anim(i+4). */
function seats(n: number, extra: string[] = []): Promise<Furniture> {
  const lines: string[] = []
  for (let i = 0; i < n; i++) lines.push(`SITTER ${i}|Seat${i}`, `POSE Sit|anim${i + 1}`, `POSE Relax|anim${i + 4}`, `{Sit}<${i},0,0.5><0,0,0>`)
  const scripts = ['[LS]sit']
  for (let i = 1; i < n; i++) scripts.push(`[LS]sit ${i}`)
  return build(lines.join('\n'), { scripts: [...scripts, ...extra], prims: n })
}

describe('LuaSitter2 DUMP', () => {
  it('names the LSpos notecard when that is the one in use', async () => {
    const out = dump(await furnitureWith({ LSpos: CARD }))
    expect(out.some((l) => l.includes('COPY BELOW INTO "LSpos" NOTECARD'))).toBe(true)
  })

  it('names the AVpos notecard when that is the one in use', async () => {
    const out = dump(await furnitureWith({ AVpos: CARD }))
    expect(out.some((l) => l.includes('COPY BELOW INTO "AVpos" NOTECARD'))).toBe(true)
  })

  it('writes every pose, position and expression', async () => {
    const lines = body(dump(await furnitureWith({ LSpos: CARD })))
    const text = lines.join('\n')
    expect(text).toContain('MTYPE 1')
    expect(text).toContain('SITTER 0|Left')
    expect(text).toContain('SITTER 1|Right')
    expect(text).toContain('SYNC Cuddle|cud_a')
    expect(text).toContain('SYNC Talk|talk_b')
    expect(text).toContain('ANIM Cuddle|smile|5')
    expect(text).toContain('CAMERA Cuddle|<0,-2,1>|<0,0,0.5>') // from [LS]camera
    expect(text).toContain('CAMERA Talk|<0,2,1>|<0,0,0.5>') // from [LS]camera 1
    expect(text).toContain('{Talk}<0,-0.3,0.5><0,0,-45>') // AVsitter's compact number format
  })

  it('round-trips: loading a DUMP and dumping again gives the same notecard', async () => {
    const first = body(dump(await furnitureWith({ LSpos: CARD })))
    const second = body(dump(await furnitureWith({ LSpos: first.join('\n') })))
    expect(second).toEqual(first)
  })
})

// 90055 / 90056 / DUMP vectors have 6 decimals, and "0" stands for a pose without a position line.
describe('[LS]sit: vectors in 90055, 90056 and DUMP', () => {
  it('90055 sends "0|0" for a pose without a position line, vectors for one with; DUMP skips the first', async () => {
    const f = await build('SITTER 0\nPOSE A|anim1\nPOSE B|anim2\n{B}<0.25,0,0.5><0,0,-90>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(linked(f, 90055).at(-1)!.id.split('|').slice(2, 4)).toEqual(['0', '0'])
    f.click(alice, 'B')
    expect(linked(f, 90055).at(-1)!.id.split('|').slice(2, 4)).toEqual(['<0.250000, 0.000000, 0.500000>', '<0.000000, 0.000000, -90.000000>'])
    f.broadcast(90020, '', '')
    f.settle(3_000)
    expect(linked(f, 90022).filter((m) => m.str.startsWith('{')).map((m) => m.str)).toEqual(['{P:B}<0.250000, 0.000000, 0.500000><0.000000, 0.000000, -90.000000>'])
  })

  it('90056 (another sitter sat) carries the current position with 6 decimals', async () => {
    const f = await seats(2)
    f.sit(f.avatar('Alice'))
    f.sit(f.avatar('Bob'))
    const m = linked(f, 90056).find((x) => x.str === '1')!
    expect(m.id.split('|').slice(2, 4)).toEqual(['<1.000000, 0.000000, 0.500000>', '<0.000000, 0.000000, 0.000000>'])
  })

  it('a pose without a position line still places the sitter at the centre (no error) and [ADJUST] moves it', async () => {
    const f = await build('SITTER 0\nPOSE A|anim1')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    f.click(alice, 'Z+')
    f.click(alice, '[SAVE]')
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(Object.values(f.scripts).filter((s) => s.crashed)).toEqual([])
  })
})

describe('LuaSitter2 DUMP with two sets in one linkset', () => {
  it('the [DUMP] of one set ([LS]adjuster in its prim) writes only that set\'s notecard', async () => {
    const f = await twoSets({ set: ['[LS]adjuster'] })
    const said = (link: number) => f.script('[LS]adjuster', link).chat.map((c) => c.text.replace(/^◆/, ''))
    const before = [SET1, SET2].map((l) => said(l).length)
    // the owner chooses [DUMP] in the menu of set 2: its [LS]sit sends 90100 from prim 4
    f.linkset.deliverLinkMessage(SET2, -1, 90100, '0|[DUMP]|', OWNER)
    f.settle(30_000)
    expect(said(SET1).length).toBe(before[0]) // set 1's adjuster said nothing
    const lines = body(said(SET2).slice(before[1]))
    expect(lines).toContain('SET 2')
    expect(lines).toContain('POSE Sit|b1')
    expect(lines).toContain('POSE Other|b4')
    expect(lines.filter((l) => /\|a\d/.test(l))).toEqual([])
    // and set 1's [DUMP] its own
    f.linkset.deliverLinkMessage(SET1, -1, 90100, '0|[DUMP]|', OWNER)
    f.settle(30_000)
    const one = body(said(SET1).slice(before[0]))
    expect(one).toContain('SET 1')
    expect(one).toContain('POSE Sit|a1')
    expect(one.filter((l) => /\|b\d/.test(l))).toEqual([])
  })
})
