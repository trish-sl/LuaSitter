// LS-notecard-tools: Shift, Generate, MLP convert, the menu, and the same results as the original
// AVsitter2 utilities.
import { describe, it, expect } from 'vitest'
import type { Script } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'
import { ARCHIVE } from './_helpers.js'

const owner: Avatar = { key: OWNER, name: 'Owner Resident' }

async function tools(notecards: Record<string, string>, opts: { animations?: string[]; prims?: number; name?: string } = {}) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['LS-notecard-tools'],
    notecards,
    animations: opts.animations ?? ['walk'],
    prims: opts.prims ?? 1,
    ...(opts.name ? { primNames: { 1: opts.name } } : {}),
  })
  f.start()
  return f
}

// the read-out, said to the owner with llRegionSayTo (print() output is in `chat` too, as llOwnerSay)
const readout = (f: Furniture) => f.script('LS-notecard-tools').chat.filter((c) => c.type === 'regionSayTo').map((c) => c.text.replace(/^◆/, ''))

const printed = (f: Furniture) => f.printed('LS-notecard-tools').join('\n')

const removed = (f: Furniture) => !f.prims[0]!.inventory.some((i) => i.name === 'LS-notecard-tools')

describe('LuaSitter2 LS-notecard-tools Shift', () => {
  const CARD = [
    'SITTER 0',
    'POSE Sit1|walk',
    'PROP Ball|ballobj|<1,0,0>|<0,0,0>',
    '{Sit1}<0.1,0,0.5><0,0,0>',
  ].join('\n')

  it('rotates every position and rotation by the offset said on channel 6', async () => {
    const f = await tools({ LSpos: CARD })
    f.click(owner, 'Shift')
    expect(printed(f)).toContain('INSTRUCTIONS:')
    f.say(owner, 6, '<0,0,180>')
    f.settle(10_000)
    const out = readout(f).join('\n')
    expect(out).toMatch(/\{Sit1\}<-0\.1,-?0,0\.5><0,0,-?180>/)
    expect(out).toMatch(/PROP Ball\|ballobj\|<-1,-?0,0>\|<0,0,-?180>/)
    expect(out).toContain('COPY ABOVE INTO "LSpos" NOTECARD')
    expect(printed(f)).toContain('Conversion complete, removing script.')
    expect(removed(f)).toBe(true)
  })

  it('moves and rotates with "/5 <position>,<rotation>", and shifts PROP lines', async () => {
    const f = await tools({ LSpos: CARD })
    f.click(owner, 'Shift')
    f.say(owner, 5, '<0,0,1>,<0,0,90>')
    f.settle(10_000)
    expect(printed(f)).toContain('Converting rotations in LSpos by offset: <0.00000, 0.00000, 90.00000>')
    const out = readout(f).join('\n')
    // first moved up 1 m, then turned -90 degrees about z
    expect(out).toMatch(/\{Sit1\}<-?0,-0\.1,1\.5><0,0,-90>/)
    expect(out).toMatch(/PROP Ball\|ballobj\|<-?0,-1,1>\|<0,0,-90>/)
  })

  it('says when the offset is not a vector, and keeps listening', async () => {
    const f = await tools({ LSpos: CARD })
    f.click(owner, 'Shift')
    f.say(owner, 5, 'up a bit')
    f.say(owner, 6, '<0,0,0>')
    expect(printed(f).match(/You didn't enter a vector!/g)).toHaveLength(2)
    f.say(owner, 5, '<0,0,1>')
    f.settle(10_000)
    expect(readout(f).join('\n')).toMatch(/\{Sit1\}<0\.1,0,1\.5>/)
  })

  it('touching a child prim converts the positions for that prim', async () => {
    const f = await tools({ LSpos: CARD }, { prims: 2 })
    f.click(owner, 'Shift')
    f.touch(owner, 2)
    f.settle(10_000)
    expect(printed(f)).toContain('Converting LSpos for use in prim #2')
    expect(readout(f).join('\n')).toContain('POSE Sit1|walk')
    expect(removed(f)).toBe(true)
  })

  it('lets the owner pick a per-sitter notecard to shift', async () => {
    const f = await tools({ LSpos: CARD, 'LSpos sitter 1': 'POSE Lie|walk\n{Lie}<0,0,0.2><0,0,0>', 'LSpos 1': 'POSE Dup|walk' })
    f.click(owner, 'Shift')
    expect(f.lastDialog(owner).buttons).toEqual(['LSpos', 'LSpos sitter 1'])
    f.click(owner, 'LSpos sitter 1')
    expect(printed(f)).toContain('shifting notecard "LSpos sitter 1"')
    f.say(owner, 5, '<0,0,1>')
    f.settle(10_000)
    const out = readout(f).join('\n')
    expect(out).toContain('COPY BELOW INTO "LSpos sitter 1" NOTECARD')
    expect(out).toMatch(/\{Lie\}<0,0,1\.2>/)
    expect(out).not.toContain('Sit1')
  })

  it('without a pose notecard, a copy not made by the owner removes itself', async () => {
    const f = await tools({})
    const item = f.prims[0]!.inventory.find((i) => i.name === 'LS-notecard-tools')!
    ;(item as { creator: string }).creator = '00000000-0000-0000-0000-00000000beef'
    f.click(owner, 'Shift')
    expect(printed(f)).toContain('This script must be placed only in the root prim')
    expect(removed(f)).toBe(true)
  })
})

describe('LuaSitter2 LS-notecard-tools MLP convert', () => {
  const MENUITEMS = [
    'MENU Main | ALL',
    'POSE stand | stand // ignored',
    'POSE hug | hugA | hugB',
    'POSE solo | soloA::0.5',
  ].join('\n')
  const POSITIONS = [
    '{stand} <0,0,0> <0,0,0>',
    '{hug} <1,0,0> <0,0,90> <2,0,0> <0,0,0>',
    '{solo} <0,0,1> <0,0,0>',
  ].join('\n')

  it('converts MLP notecards to LSpos lines, one SITTER section per animator', async () => {
    const f = await tools({ '.MENUITEMS': MENUITEMS, '.POSITIONS': POSITIONS })
    f.click(owner, 'MLP convert')
    f.settle(5_000)
    const out = readout(f).filter((l) => l.trim() !== '')
    expect(out).toEqual([
      '--✄--COPY BELOW INTO LSpos NOTECARD--✄--',
      'SITTER 0',
      'SYNC hug|hugA',
      'POSE solo|soloA',
      '{hug}<1,0,0><0,0,90>',
      '{solo}<0,0,1><0,0,0>',
      'SITTER 1',
      'SYNC hug|hugB',
      '{hug}<2,0,0><0,0,0>',
      '--✄--COPY ABOVE INTO LSpos NOTECARD--✄--',
    ])
    expect(removed(f)).toBe(true)
  })

  it('says when there are no MLP notecards; stays in a Utilities box and shows the menu again on touch', async () => {
    const f = await tools({}, { name: 'Utilities' })
    f.click(owner, 'MLP convert')
    expect(printed(f)).toContain('No MLP notecards found!')
    expect(removed(f)).toBe(false)
    f.touch(owner)
    expect(f.lastDialog(owner).buttons).toEqual(['Generate', 'Shift', 'MLP convert'])
  })
})

describe('LuaSitter2 LS-notecard-tools Generate and menu', () => {
  it('Generate without animations says so and goes back to idle', async () => {
    const f = await tools({}, { animations: [] })
    f.click(owner, 'Generate')
    expect(printed(f)).toContain('No animations found in inventory.')
    expect(removed(f)).toBe(false)
  })

  it('Generate in a Utilities box keeps the script', async () => {
    const f = await tools({}, { name: 'AVsitter Utilities' })
    f.click(owner, 'Generate')
    f.settle(5_000)
    expect(readout(f)).toContain('POSE Anim1|walk')
    expect(removed(f)).toBe(false)
  })

  it('the menu times out after 2 minutes', async () => {
    const f = await tools({})
    f.settle(121_000)
    expect(printed(f)).toContain('menu timed out, touch to show it again.')
  })
})

describe('LuaSitter2 LS-notecard-tools more', () => {
  it('Shift: exponents, positions that are not vectors (read as <0,0,0>), PROP lines with a group', async () => {
    const f = await tools({
      LSpos: [
        'SITTER 0',
        'POSE A|walk',
        '{A}<1e1,0,0><0,0,0>',
        '{B}<a,b,c><0,0,0>',
        '{C}<1 2 3><0,0,0>',
        '{D}<1,x,0><0,0,0>',
        'PROP Ball|ballobj|G1|<1,0,0>|<0,0,90>',
      ].join('\n'),
    })
    f.click(owner, 'Shift')
    f.say(owner, 5, '<0,0,1>')
    f.settle(10_000)
    const out = readout(f)
    expect(out).toContain('{A}<10,0,1><0,0,0>')
    expect(out).toContain('{B}<0,0,1><0,0,0>')
    expect(out).toContain('{C}<0,0,1><0,0,0>') // spaces are removed first: "<123>" has no commas
    expect(out).toContain('{D}<0,0,1><0,0,0>')
    expect(out).toContain('PROP Ball|ballobj|G1|<1,0,1>|<0,0,90>')
  })

  it('Shift: offsets and touches are ignored while the read-out runs', async () => {
    const lines = ['SITTER 0', 'POSE A|walk', ...Array.from({ length: 30 }, (_, i) => `{A}<0,0,${i}><0,0,0>`)]
    const f = await tools({ LSpos: lines.join('\n') }, { prims: 2 })
    f.click(owner, 'Shift')
    f.say(owner, 5, '<0,0,1>')
    f.say(owner, 5, '<0,0,7>') // still reading out
    f.say(owner, 6, '<0,0,90>')
    f.touch(owner, 2)
    f.settle(10_000)
    const p = printed(f)
    expect(p.match(/Converting positions in LSpos/g)).toHaveLength(1)
    expect(p).not.toContain('Converting rotations')
    expect(p).not.toContain('for use in prim #2')
    const out = readout(f)
    expect(out.filter((l) => l.startsWith('{A}'))).toHaveLength(30)
    expect(out).toContain('{A}<0,0,30><0,0,0>')
    expect(out.filter((l) => l.includes('COPY BELOW'))).toHaveLength(1)
  })

  it('Shift through the dataserver (NAK): offsets, touches and answers to other requests are ignored meanwhile', async () => {
    const f = await tools({ LSpos: 'x' }, { prims: 2 })
    const s = f.script('LS-notecard-tools')
    const keys = Array.from({ length: 5 }, (_, i) => `99999999-0000-0000-0000-00000000000${i + 1}`)
    let asked = 0
    s.mock('llGetNotecardLineSync', () => '\n\x15\n')
    s.mock('llGetNotecardLine', () => keys[asked++]!) // answered by hand below
    f.click(owner, 'Shift')
    f.say(owner, 5, '<0,0,1>')
    expect(asked).toBe(1)
    // while the notecard is read: offsets and touches are ignored
    f.say(owner, 5, '<0,0,7>')
    f.say(owner, 6, '<0,0,90>')
    f.touch(owner, 2)
    expect(printed(f).match(/Converting/g)).toHaveLength(1)
    expect(asked).toBe(1)
    s.fire('dataserver', { queryid: '77777777-0000-0000-0000-000000000001', data: '{Stray}<0,0,0><0,0,0>' })
    s.fire('dataserver', { queryid: keys[0], data: '{Sit}<0,0,0.5><0,0,0>' })
    s.fire('dataserver', { queryid: keys[1], data: '\n\n\n' })
    f.settle(10_000)
    const out = readout(f)
    expect(out).toContain('{Sit}<0,0,1.5><0,0,0>')
    expect(out.join('\n')).not.toContain('Stray')
    expect(printed(f)).toContain('Conversion complete, removing script.')
  })

  it('the menu is ignored while a tool runs', async () => {
    const f = await tools({ LSpos: 'SITTER 0\nPOSE A|walk' })
    const menu = f.lastDialog(owner)
    f.click(owner, 'Shift')
    f.script('LS-notecard-tools').fire('listen', { channel: menu.channel, name: owner.name, id: owner.key, msg: 'Generate' })
    f.settle(5_000)
    expect(readout(f).join('\n')).not.toContain('POSE Anim1|walk')
    expect(removed(f)).toBe(false)
  })
})

describe('LuaSitter2 LS-notecard-tools with AVpos', () => {
  it('Generate names AVpos when it is the only pose notecard, then removes itself after the read-out', async () => {
    const f = await tools({ AVpos: 'SITTER 0' })
    expect(f.lastDialog(owner).message).toContain('all positions of the AVpos notecard')
    f.click(owner, 'Generate')
    f.settle(5_000)
    const out = readout(f)
    expect(out).toContain('--✄--COPY BELOW INTO AVpos NOTECARD--✄--')
    expect(out).toContain('POSE Anim1|walk')
    expect(printed(f)).toContain('Removing LS-notecard-tools script')
    expect(removed(f)).toBe(true)
  })
})

describe('LuaSitter2 LS-notecard-tools', () => {
  async function tools(notecards: Record<string, string>) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['LS-notecard-tools'],
      notecards,
      animations: ['walk', 'dance'],
    })
    f.start()
    return f
  }
  const readout = (f: Furniture) => f.script('LS-notecard-tools').chat.map((c) => c.text.replace(/^◆/, ''))

  it('Generate reads out a POSE line for every animation, then removes itself', async () => {
    const f = await tools({})
    f.click(owner, 'Generate')
    f.settle(5_000)
    const out = readout(f)
    expect(out).toContain('POSE Anim1|dance')
    expect(out).toContain('POSE Anim2|walk')
    expect(out.some((l) => l.includes('COPY BELOW INTO LSpos NOTECARD'))).toBe(true)
    expect(f.script('LS-notecard-tools').callsOf('llRemoveInventory')).toHaveLength(1)
  })

  it('Shift moves every position by the offset said on channel 5', async () => {
    const f = await tools({ AVpos: 'SITTER 0\nPOSE Sit1|walk\n{Sit1}<0.1,0,0.5><0,0,0>' })
    f.click(owner, 'Shift')
    f.say(owner, 5, '<0,0,1>')
    f.settle(10_000)
    const out = readout(f).join('\n')
    expect(out).toContain('COPY BELOW INTO "AVpos" NOTECARD')
    expect(out).toContain('POSE Sit1|walk')
    expect(out).toMatch(/\{Sit1\}<0\.1(0*)?,0(\.0*)?,1\.5(0*)?>/)
  })
})

describe('LuaSitter2 LS-notecard-tools: setup and answers out of turn', () => {
  async function tools(notecards: Record<string, string>, scriptCreator?: string) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['LS-notecard-tools'],
      notecards,
      animations: ['walk'],
      ...(scriptCreator ? { scriptCreator } : {}),
    })
    f.start()
    return f
  }
  const tool = (f: Furniture) => f.script('LS-notecard-tools')
  const printed = (f: Furniture) => f.printed('LS-notecard-tools').join('\n')
  const readout = (f: Furniture) => tool(f).chat.filter((c) => c.type === 'regionSayTo').map((c) => c.text.replace(/^◆/, ''))
  const removed = (f: Furniture) => !f.prims[0]!.inventory.some((i) => i.name === 'LS-notecard-tools')

  it('is kept without a pose notecard when the owner made the script (rezless 0.14: script creator)', async () => {
    const f = await tools({}, OWNER)
    f.click(owner, 'Shift')
    expect(printed(f)).not.toContain('Removing script!')
    expect(removed(f)).toBe(false)
    expect(printed(f)).toContain('INSTRUCTIONS:')
  })

  it('Shift: a touch on the root prim and a typed answer that is not a notecard change nothing', async () => {
    const card = 'SITTER 0\nPOSE Sit1|walk\n{Sit1}<0.1,0,0.5><0,0,0>'
    const f = await tools({ LSpos: card, 'LSpos sitter 1': card })
    f.click(owner, 'Shift')
    expect(f.lastDialog(owner).buttons).toEqual(['LSpos', 'LSpos sitter 1'])
    // typed on the dialog's channel (rezless 0.14 speaks on negative channels)
    f.say(owner, f.lastDialog(owner).channel, 'no such card')
    expect(printed(f)).not.toContain('shifting notecard')
    f.touch(owner) // the root prim: not a target prim
    expect(printed(f)).not.toContain('Converting')
    f.say(owner, 5, '<1,0,0>')
    f.settle(10_000)
    expect(printed(f)).toContain('Converting positions in LSpos by offset')
    expect(readout(f).join('\n')).toContain('{Sit1}<1.1,0,0.5><0,0,0>')
  })

  it('MLP convert skips MENU / TOMENU and other commands, lines without a position, and other notecards', async () => {
    const f = await tools({
      '.MENUITEMS': 'MENU Main | ALL\nTOMENU Sub\nLINKMSG x | 1\nPOSE solo | soloA',
      '.POSITIONS': '// positions\n\n{solo} <0,0,1> <0,0,0>',
      Notes: 'not an MLP card',
    })
    f.click(owner, 'MLP convert')
    f.settle(5_000)
    expect(readout(f).filter((l) => l.trim() !== '')).toEqual([
      '--✄--COPY BELOW INTO LSpos NOTECARD--✄--',
      'SITTER 0',
      'POSE solo|soloA',
      '{solo}<0,0,1><0,0,0>',
      '--✄--COPY ABOVE INTO LSpos NOTECARD--✄--',
    ])
  })
})

// LS-notecard-tools, compared with the original LSL utilities
describe('LS-notecard-tools against the original AVsitter2 utilities', () => {
  const owner = { key: OWNER, name: 'Owner Resident' }

  /** The ◆ read-out lines of a script (without the ◆). */
  const readout = (s: Script) => s.chat.filter((c) => c.type === 'regionSayTo' && c.text.startsWith('◆')).map((c) => c.text.slice(1))

  async function oneTool(script: string, source: string, notecards: Record<string, string>, desc?: string) {
    const f = await buildFurniture({ sources: { [script]: source }, scripts: [script], notecards, animations: ['walk'] })
    if (desc !== undefined) f.prims[0]!.description = desc
    f.start()
    return f
  }

  // odd numbers: rounding at .5, negative zero, big values, exponents, spaces; Unicode
  // names; comments; a line copied from a read-out (◆); an empty line
  const ODD = [
    'SITTER 0|Hér',
    '# a comment',
    'POSE Ünïcødé ☺|walk',
    '{Ünïcødé ☺}<0.0005,-0.0005,0.00049><0.05,-0.05,179.95>',
    '{Neg}<-0.0001,-0.0004,0><-0.04,-0.01,0>',
    '{Spaces} < 0.5 , 0.25 , 1 > < 0 , 0 , 90 >',
    '◆{FromDump}<1.2345,0,0><0,0,0>',
    'PROP Ball|ballobj|<1.0005,0,-0.0005>|<0,0,0.05>',
    'PROP3 Group|Ball|ballobj|<2,0,0>|<0,0,0>',
    '',
    '// trailing comment',
  ].join('\n')

  for (const [label, chan, msg] of [
    ['a position offset (/5)', 5, '<0.0005,0,-1>'],
    ['a rotation offset (/6)', 6, '<0,0,90>'],
    ['both (/5 <pos>,<rot>)', 5, '<1,2,3>,<0,45,0>'],
  ] as const) {
    it(`Shift with ${label} reads out the same lines as AVpos-shifter`, async () => {
      const up = await oneTool('AVpos-shifter', ARCHIVE + 'Utilities/AVpos-shifter.lsl', { AVpos: ODD })
      up.say(owner, chan, msg)
      up.settle(20_000)
      const ls = await oneTool('LS-notecard-tools', LS2_SCRIPTS['LS-notecard-tools']!, { AVpos: ODD })
      ls.click(owner, 'Shift')
      ls.say(owner, chan, msg)
      ls.settle(20_000)
      const a = readout(up.script('AVpos-shifter'))
      const b = readout(ls.script('LS-notecard-tools'))
      expect(a.length).toBeGreaterThan(10)
      expect(b).toEqual(a)
    })
  }

  const MENUITEMS = [
    'MENU Main | ALL',
    'POSE stand | stand // ignored',
    'POSE hug | hugA | hugB',
    'POSE Ünï | soloA::0.5;x',
    'POSE nospace|x',
    'TOMENU Sub',
  ].join('\n')
  const POSITIONS = [
    '{stand} <0,0,0> <0,0,0>',
    '{hug} <1.0005,0,-0.0005> <0,0,90.05> <2,0,0> <0,0,0>',
    '{Ünï} <0,0,1> <0,0,0> // comment',
    '{nospace}<-0.0001,0,0><-0.04,0,0>',
  ].join('\n')

  it('MLP convert reads out the same lines as MLP-converter (with a description offset)', async () => {
    const cards = { '.MENUITEMS': MENUITEMS, '.POSITIONS': POSITIONS }
    const up = await oneTool('MLP-converter', ARCHIVE + 'Utilities/MLP-converter.lsl', cards, '<0,0,0.0005>')
    up.settle(20_000)
    const ls = await oneTool('LS-notecard-tools', LS2_SCRIPTS['LS-notecard-tools']!, cards, '<0,0,0.0005>')
    ls.click(owner, 'MLP convert')
    ls.settle(20_000)
    const a = readout(up.script('MLP-converter')).map((l) => l.replace('AVpos', 'LSpos'))
    const b = readout(ls.script('LS-notecard-tools'))
    expect(a.length).toBeGreaterThan(5)
    expect(b).toEqual(a)
  })

  // FIXED (LuaSitter only, low): FormatFloat formatted with string.format("%.6f"), but
  // LSL's (string)float (Mono) first rounds the float to 7 significant digits, then to 6
  // decimals: from 10000 m on the read-out had one digit more, and -0.5 moved by the
  // MLP description offset <0,0,0.0005> read out "-0.499" (AVsitter: "-0.5").
  it('Shift and MLP convert format numbers as LSL does', async () => {
    const card = 'SITTER 0\nPOSE Sit|walk\n{Big}<12345.6789,-99999.5,1e3><359.99,-180,720>'
    const up = await oneTool('AVpos-shifter', ARCHIVE + 'Utilities/AVpos-shifter.lsl', { AVpos: card })
    // a position offset: a 90 degree rotation of such big numbers differs by float32
    // arithmetic (LSL and SLua compute quaternions differently), not by formatting
    up.say(owner, 5, '<0.5,0,0>')
    up.settle(20_000)
    const ls = await oneTool('LS-notecard-tools', LS2_SCRIPTS['LS-notecard-tools']!, { AVpos: card })
    ls.click(owner, 'Shift')
    ls.say(owner, 5, '<0.5,0,0>')
    ls.settle(20_000)
    const shifted = readout(ls.script('LS-notecard-tools')).find((l) => l.startsWith('{Big}'))
    expect.soft(shifted).toBe(readout(up.script('AVpos-shifter')).find((l) => l.startsWith('{Big}')))

    const cards = { '.MENUITEMS': 'POSE half | walk', '.POSITIONS': '{half} <0,0,-0.5> <0,0,0>' }
    const mlp = await oneTool('LS-notecard-tools', LS2_SCRIPTS['LS-notecard-tools']!, cards, '<0,0,0.0005>')
    mlp.click(owner, 'MLP convert')
    mlp.settle(10_000)
    expect(readout(mlp.script('LS-notecard-tools'))).toContain('{half}<0,0,-0.5><0,0,0>')
  })
})
