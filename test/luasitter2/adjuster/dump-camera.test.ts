// [LS]adjuster DUMP (every setting, round trip, a DUMP while a DUMP runs) and [CAMERA] ([SAVE] to the
// right [LS]camera copy, [CLEAR]).
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { adjuster, build, newMenu, ONE, owner, said, workshop } from './_helpers.js'

/** Run DUMP and return the notecard lines between the markers, without "◆" and blank lines. */
function dump(f: Furniture, by = OWNER): string[] {
  const before = adjuster(f).chat.length
  f.broadcast(90100, '0|[DUMP]|', by)
  f.settle(30_000)
  const lines = adjuster(f).chat.slice(before).filter((c) => c.to === OWNER).map((c) => c.text.replace(/^◆/, ''))
  const start = lines.findIndex((l) => l.includes('COPY BELOW INTO'))
  const end = lines.findIndex((l) => l.includes('COPY ABOVE INTO'))
  return lines.slice(start + 1, end).filter((l) => l.trim() !== '')
}

const FRAME = 1000 / 45

describe('LuaSitter2 [LS]adjuster DUMP', () => {
  it('writes every setting line of the header, and they survive a round trip', async () => {
    const header = [
      'MTYPE 2',
      'ETYPE 0',
      'SET 1',
      'SWAP 0',
      'TEXT Hello\\nWorld',
      'ADJUST Lights|90500',
      'SELECT 1',
      'AMENU 1',
      'LROT 1',
      'DFLT 0',
      'WARN 0',
      'BRAND My Brand',
      'ROLES D|S',
    ]
    const card = `${header.join('\n')}\nSITTER 0|Lady\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>`
    const f = await workshop({ card })
    const lines = dump(f)
    for (const h of header) expect(lines).toContain(h)
    expect(lines).toContain('SITTER 0|Lady')
    expect(lines[0]).toMatch(/^"FURNITURE" LuaSitter /)
    // round trip: the dump read back gives the same dump
    const g = await workshop({ card: lines.slice(1).join('\n') })
    expect(dump(g).slice(1)).toEqual(lines.slice(1))
  })

  it('writes HELPER, KFM and ONSIT lines', async () => {
    const card = `HELPER 1\nKFM 1\nONSIT NONE\n${ONE}`
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]adjuster'],
      notecards: { LSpos: card },
      animations: ['anim1'],
    })
    f.start()
    const lines = dump(f)
    expect(lines).toEqual(expect.arrayContaining(['HELPER 1', 'KFM 1', 'ONSIT NONE']))
  })

  it('writes SEQUENCE lines and BUTTON lines with their message', async () => {
    const card = `SITTER 0\nPOSE Sit1|anim1\nSEQUENCE Scene\nBUTTON Light|5001|on\nBUTTON Ball\nTOMENU More\nMENU More\nPOSE Sit2|anim2\n{Sit1}<0,0,0.5><0,0,0>\n{Sit2}<0,0,0.5><0,0,0>`
    const f = await workshop({ card })
    const lines = dump(f)
    expect(lines).toEqual(expect.arrayContaining(['SEQUENCE Scene', 'BUTTON Light|5001|on', 'BUTTON Ball', 'TOMENU More', 'MENU More', 'POSE Sit2|anim2']))
  })

  it('a DUMP asked by someone else goes to the owner, and they are told so', async () => {
    const f = await workshop()
    const bob = f.avatar('Bob')
    const lines = dump(f, bob.key)
    expect(lines).toContain('POSE Sit1|anim1')
    expect(adjuster(f).chat.filter((c) => c.to === bob.key).map((c) => c.text)).toEqual(['Dumping settings to Owner'])
  })
})

// [LS]adjuster ignores a [DUMP] while one runs (cleared by COPY ABOVE or a 10 s timeout).
describe('[LS]adjuster: DUMP while a DUMP runs', () => {
  const said = (f: Furniture) => f.script('[LS]adjuster').chat.filter((c) => c.channel === 0).map((c) => c.text)
  const below = (f: Furniture) => said(f).filter((t) => t.includes('COPY BELOW')).length

  it('a chain that never ends (a plugin that does not answer) blocks a DUMP for 10 s only', async () => {
    // "[LS]commands" is asked last in the chain; an inert copy never answers 90020
    const f = await build('SITTER 0\nPOSE Sit|anim1', { scripts: ['[LS]sit', '[LS]adjuster'], placeholders: ['[LS]commands'] })
    const dump = () => f.broadcast(90100, '0|[DUMP]|', OWNER)
    dump()
    f.settle(3_000)
    expect(below(f)).toBe(1)
    dump() // still running: ignored
    f.settle(3_000)
    expect(below(f)).toBe(1)
    f.settle(10_000)
    dump()
    f.settle(3_000)
    expect(below(f)).toBe(2)
  })

  it('a DUMP right after "COPY ABOVE" runs at once', async () => {
    const f = await build('SITTER 0\nPOSE Sit|anim1', { scripts: ['[LS]sit', '[LS]adjuster'] })
    f.broadcast(90100, '0|[DUMP]|', OWNER)
    let n = 0
    while (!said(f).some((t) => t.includes('COPY ABOVE')) && n++ < 200) f.advance(FRAME)
    f.broadcast(90100, '0|[DUMP]|', OWNER)
    f.settle(5_000)
    expect(said(f).filter((t) => t.includes('COPY ABOVE')).length).toBe(2)
  })
})

describe('LuaSitter2 [LS]adjuster [CAMERA]', () => {
  const PERMISSION_TRACK_CAMERA = 0x400

  it('without a camera script, [SAVE] stores the camera as a prim property (90011)', async () => {
    const f = await workshop()
    newMenu(f)
    f.click(owner, '[CAMERA]')
    expect(f.lastDialog(owner).message).toContain('(prim property)')
    const adj = adjuster(f)
    adj.setCamera({ pos: { x: 128, y: 126, z: 26 }, rot: { x: 0, y: 0, z: 0.7071068, s: 0.7071068 } })
    f.click(owner, '[SAVE]') // asks the sitter for camera tracking (granted, the sitter is seated)
    expect(adj.permissionRequests.at(-1)).toMatchObject({ agent: owner.key, permissions: PERMISSION_TRACK_CAMERA })
    const m = f.linked().find((l) => l.num === 90011)!
    expect(m.str).toBe('<0.00000, -2.00000, 1.00000>') // eye, relative to the furniture
    expect(m.id).toBe('<0.00000, -1.00000, 1.00000>') // looking along +Y
    expect(said(f)).toContain('Camera property saved for all sitters in prim (takes effect next sit).')
    expect(f.lastDialog(owner).message).toContain('Camera:')
  })

  it('with [LS]camera, [SAVE] sends the camera of the sitter to it (90174)', async () => {
    const f = await workshop({ scripts: ['[LS]camera'] })
    newMenu(f)
    f.click(owner, '[CAMERA]')
    expect(f.lastDialog(owner).message).toContain('(using [LS]camera script)')
    const adj = adjuster(f)
    adj.setCamera({ pos: { x: 128, y: 126, z: 26 }, rot: { x: 0, y: 0, z: 0, s: 1 } })
    f.click(owner, '[SAVE]')
    expect(f.linked()).toContainEqual(expect.objectContaining({ num: 90174, str: '0', id: '<0.00000, -2.00000, 1.00000>|<1.00000, -2.00000, 1.00000>' }))
  })

  it('[CLEAR] clears the camera of every prim, or asks [LS]camera to (90174 "none")', async () => {
    const f = await workshop()
    newMenu(f)
    f.click(owner, '[CAMERA]')
    f.click(owner, '[CLEAR]')
    expect(adjuster(f).callsOf('llSetLinkCamera').length).toBeGreaterThanOrEqual(2)
    expect(said(f)).toContain('Camera property cleared from all prims (takes effect next sit).')

    const g = await workshop({ scripts: ['[LS]camera'] })
    newMenu(g)
    g.click(owner, '[CAMERA]')
    g.click(owner, '[CLEAR]')
    expect(g.linked()).toContainEqual(expect.objectContaining({ num: 90174, str: '0', id: 'none' }))
  })
})

describe('[LS]adjuster with [LS]camera copies', () => {
  const CARD = 'SITTER 0\nSYNC S|anim1\n{S}<0,0,0.5><0,0,0>\nSITTER 1\nSYNC S|anim2\n{S}<1,0,0.5><0,0,0>'

  async function workshop(scripts: string[]) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]adjuster', ...scripts],
      prims: 2,
      notecards: { LSpos: CARD },
      animations: ['anim1', 'anim2'],
      objects: { '[LS]helper': ['[LS]helperscript'] },
    })
    f.start()
    f.sit(owner)
    f.settle(1_000)
    return f
  }

  /** [NEW] > [CAMERA] for sitter `n`, then [SAVE] with the owner's camera. */
  function saveCamera(f: Furniture, n: number) {
    f.broadcast(90100, `${n}|[NEW]|${OWNER}`, OWNER)
    f.click(owner, '[CAMERA]')
    const text = f.lastDialog(owner).message
    f.script('[LS]adjuster').setCamera({ pos: { x: 128, y: 126, z: 26 }, rot: { x: 0, y: 0, z: 0, s: 1 } })
    f.click(owner, '[SAVE]')
    return text
  }

  it('saving a camera for sitter 1 without "[LS]camera 1" says so and sends nothing (FIX)', async () => {
    const f = await workshop(['[LS]camera'])
    expect(saveCamera(f, 1)).toContain("(SITTER 1 has no camera script: add a copy named '[LS]camera 1')")
    expect(f.script('[LS]adjuster').chat.map((c) => c.text)).toContain("Camera not saved: SITTER 1 needs its own camera script, '[LS]camera 1'.")
    expect(f.linked().filter((m) => m.num === 90174 || m.num === 90011)).toEqual([])
  })

  it('with "[LS]camera 1", the camera of sitter 1 is sent to it (90174) and saved', async () => {
    const f = await workshop(['[LS]camera', '[LS]camera 1'])
    expect(saveCamera(f, 1)).toContain('(using [LS]camera 1 script)')
    expect(f.linked()).toContainEqual(expect.objectContaining({ num: 90174, str: '1' }))
    expect(f.script('[LS]camera 1').chat.map((c) => c.text).some((t) => t.endsWith('for SITTER 1.'))).toBe(true) // nobody in seat 1: no pose
  })

  it('the upstream [AV]camera copies are used too', async () => {
    const f = await workshop([])
    // an inert stand-in named like the upstream copy: only the name matters to the adjuster
    const g = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]adjuster'],
      placeholders: ['[AV]camera 1'],
      prims: 2,
      notecards: { LSpos: CARD },
      animations: ['anim1', 'anim2'],
    })
    g.start()
    g.sit(owner)
    g.settle(1_000)
    expect(saveCamera(g, 1)).toContain('(using [AV]camera 1 script)')
    expect(g.linked()).toContainEqual(expect.objectContaining({ num: 90174, str: '1' }))
    // nothing at all: the prim property, as upstream
    expect(saveCamera(f, 1)).toContain('(prim property)')
    expect(f.linked().filter((m) => m.num === 90011)).toHaveLength(1)
  })

  it('DUMP asks [LS]camera for sitter 0 only when sitter 1 has no copy, and finishes', async () => {
    const card = 'SITTER 0\nSYNC S|anim1\nCAMERA S|<0,-2,1>|<0,0,0.5>\n{S}<0,0,0.5><0,0,0>\nSITTER 1\nSYNC S|anim2\nCAMERA S|<0,2,1>|<0,0,0.5>\n{S}<1,0,0.5><0,0,0>'
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]adjuster', '[LS]faces', '[LS]camera'],
      prims: 2,
      notecards: { LSpos: card },
      animations: ['anim1', 'anim2'],
    })
    f.start()
    f.settle(1_000)
    f.broadcast(90100, '0|[DUMP]|', OWNER)
    f.settle(30_000)
    const asked = f.linked().filter((m) => m.num === 90020).map((m) => `${m.str} ${m.id}`)
    expect(asked).toContain('0 [LS]camera')
    expect(asked).not.toContain('1 [LS]camera')
    const lines = f.script('[LS]adjuster').chat.map((c) => c.text.replace(/^◆/, ''))
    expect(lines).toContain('CAMERA S|<0,-2,1>|<0,0,0.5>')
    expect(lines).not.toContain('CAMERA S|<0,2,1>|<0,0,0.5>')
    expect(lines.some((l) => l.includes('COPY ABOVE INTO'))).toBe(true)
  })
})
