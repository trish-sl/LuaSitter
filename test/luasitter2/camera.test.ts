// [LS]camera (one copy per sitter): pose and DEFAULT cameras, camera BUTTONs, DUMP, notecards.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../helpers/furniture.js'
import type { Furniture } from '../helpers/furniture.js'
import { POSES, setCard, twoSets, SET1, SET2 } from './_helpers.js'

const CAMERA_ACTIVE = 12

const CAMERA_FOCUS = 17

const CAMERA_POSITION = 13

const CARD = `SITTER 0
SYNC Sit1|cud_a
SYNC Sit2|talk_a
CAMERA Sit1|<0,-2,1>|<0,0,0.5>
CAMERA DEFAULT|<0,-4,2>|<0,0,0.5>
{Sit1}<0,0.3,0.5><0,0,0>
{Sit2}<0,0.3,0.5><0,0,0>
SITTER 1
SYNC Sit1|cud_b
SYNC Sit2|talk_b
CAMERA Sit1|<0,2,1>|<0,0,0.5>
{Sit1}<0,-0.3,0.5><0,0,0>
{Sit2}<0,-0.3,0.5><0,0,0>`

async function furniture(copies: string[], card = CARD, opts: { sitters?: number; notecards?: Record<string, string> } = {}) {
  const sitters = opts.sitters ?? 2
  const sits = ['[LS]sit']
  for (let i = 1; i < sitters; i++) sits.push(`[LS]sit ${i}`)
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: [...sits, ...copies],
    prims: sitters,
    notecards: { LSpos: card, ...(opts.notecards ?? {}) },
    animations: ['cud_a', 'cud_b', 'talk_a', 'talk_b', 'sit1', 'sit2'],
  })
  f.start()
  return f
}

const camera = (f: Furniture, copy = '[LS]camera') => f.script(copy).cameraParams

describe('LuaSitter2 [LS]camera: pose cameras', () => {
  it('sets the camera of the pose when the sitter sits', async () => {
    const f = await furniture(['[LS]camera'])
    const alice = f.avatar('Alice')
    f.sit(alice)
    const cam = camera(f)
    expect(cam.get(CAMERA_ACTIVE)).toBe(1)
    expect(cam.has(CAMERA_POSITION)).toBe(true)
    expect(cam.has(CAMERA_FOCUS)).toBe(true)
  })

  it('switches to the DEFAULT camera for a pose without its own CAMERA line', async () => {
    const f = await furniture(['[LS]camera'])
    const alice = f.avatar('Alice')
    f.sit(alice)
    const sit1 = JSON.stringify(camera(f).get(CAMERA_POSITION))
    f.click(alice, 'Sit2')
    const sit2 = JSON.stringify(camera(f).get(CAMERA_POSITION))
    expect(sit2).not.toBe(sit1)
  })

  it('copy N sets the camera of sitter N; copy 0 does not take it over', async () => {
    const f = await furniture(['[LS]camera', '[LS]camera 1'])
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const asked = (copy: string) => f.script(copy).permissionRequests.map((r) => r.agent)
    expect(asked('[LS]camera')).not.toContain(bob.key)
    expect(asked('[LS]camera 1')).toContain(bob.key)
    expect(camera(f, '[LS]camera 1').get(CAMERA_ACTIVE)).toBe(1)
  })

  it('a sitter without a camera copy gets no camera', async () => {
    const f = await furniture(['[LS]camera'])
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    expect(f.script('[LS]camera').permissionRequests.map((r) => r.agent)).not.toContain(bob.key)
  })

  it('a pose without a camera and no DEFAULT switches the camera off', async () => {
    const f = await furniture(['[LS]camera'], `${POSES}\nCAMERA Sit1|<0,-2,1>|<0,0,0.5>`, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(camera(f).get(CAMERA_ACTIVE)).toBe(1)
    f.click(alice, 'Sit2')
    expect(camera(f).get(CAMERA_ACTIVE)).toBe(0)
  })

  it('when another sitter stands up, the camera of the sitter is set again', async () => {
    const card = `SITTER 0\nSYNC S|sit1\nCAMERA S|<0,-2,1>|<0,0,0.5>\n{S}<0,0,0.5><0,0,0>\nSITTER 1\nSYNC S|sit2\n{S}<0,0,0.5><0,0,0>`
    const f = await furniture(['[LS]camera'], card)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const sets = () => f.script('[LS]camera').callsOf('llSetCameraParams').length
    const n = sets()
    f.stand(bob)
    f.settle(500)
    expect(sets()).toBeGreaterThan(n)
  })
})

describe('LuaSitter2 [LS]camera: buttons and the adjuster', () => {
  const CAMS = `${POSES}
BUTTON Close up|90230|close
BUTTON Wide|90231|wide
BUTTON Pose camera|90230|RESET
CAMERA Sit1|<0,-2,1>|<0,0,0.5>
CAMERA close|<0,-1,0.8>|<0,0,0.6>
CAMERA wide|<0,-6,3>|<0,0,0.5>`

  const position = (f: Furniture) => {
    const p = camera(f).get(CAMERA_POSITION) as { x: number; y: number; z: number }
    return [p.x, p.y, p.z].map((v) => Math.round(v * 100) / 100)
  }

  it('a camera BUTTON (90230) sets that camera and gives the menu back; RESET returns to the pose camera', async () => {
    const f = await furniture(['[LS]camera'], CAMS, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(position(f)).toEqual([128, 126, 26])
    const menus = f.dialogsFor(alice).length
    f.click(alice, 'Close up')
    expect(position(f)).toEqual([128, 127, 25.8])
    expect(f.dialogsFor(alice).length).toBeGreaterThan(menus) // the menu again
    f.click(alice, 'Pose camera')
    expect(position(f)).toEqual([128, 126, 26])
  })

  it('a 90231 camera BUTTON sets the camera without giving the menu back, and is kept for poses without a camera', async () => {
    const f = await furniture(['[LS]camera'], CAMS, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    const menus = f.dialogsFor(alice).length
    f.click(alice, 'Wide')
    expect(position(f)).toEqual([128, 122, 28])
    expect(f.dialogsFor(alice).length).toBe(menus)
    f.broadcast(90005, '', alice.key)
    f.click(alice, 'Sit2') // no CAMERA line for Sit2: the button's camera stays
    expect(position(f)).toEqual([128, 122, 28])
  })

  it('the adjuster saves a camera for the current pose (90174), and clears it with "none"', async () => {
    const f = await furniture(['[LS]camera'], POSES, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.sendLinked('[LS]camera', 90174, '0', '<0,-3,1>|<0,0,0.5>')
    const said = () => f.script('[LS]camera').chat.map((c) => c.text)
    expect(said()).toEqual(expect.arrayContaining(["CAMERA saved to 'Sit2' for SITTER 0.", 'CAMERA Sit2|<0,-3,1>|<0,0,0.5>']))
    expect(position(f)).toEqual([128, 125, 26])
    f.sendLinked('[LS]camera', 90174, '0', 'none')
    expect(said()).toContain("CAMERA cleared from 'Sit2' for SITTER 0.")
    expect(camera(f).get(CAMERA_ACTIVE)).toBe(0)
  })

  it('90174 for another sitter is left to that sitter\'s copy', async () => {
    const f = await furniture(['[LS]camera'], POSES, { sitters: 1 })
    f.sendLinked('[LS]camera', 90174, '1', '<0,-3,1>|<0,0,0.5>')
    expect(f.script('[LS]camera').chat.filter((c) => c.type !== 'ownerSay')).toEqual([])
  })
})

describe('LuaSitter2 [LS]camera: DUMP', () => {
  it('dumps the CAMERA lines, then 90021 with the name asked for', async () => {
    const f = await furniture(['[LS]camera'], `${POSES}\nANIM Sit1|8|2\nCAMERA Sit1|<0,-2,1>|<0,0,0.5>`, { sitters: 1 })
    f.sendLinked('[LS]camera', 90020, '0', '[LS]camera')
    f.settle(2_000)
    const out = f.linked().filter((m) => m.num === 90022 || m.num === 90021).map((m) => `${m.num} ${m.str} ${m.id}`)
    expect(out).toEqual([
      '90022 CAMERA Sit1|<0,-2,1>|<0,0,0.5> 0',
      '90021 0 [LS]camera',
    ])
  })

  it('copy 1 answers "[LS]camera" for sitter 1 (as upstream), copy 0 does not; other names are ignored', async () => {
    const f = await furniture(['[LS]camera', '[LS]camera 1'])
    for (const other of ['[LS]plugins', '[LS]faces']) f.broadcast(90020, '1', other)
    f.settle(1_000)
    expect(f.linked().filter((m) => m.num === 90022 || m.num === 90021)).toHaveLength(0)
    f.broadcast(90020, '1', '[LS]camera')
    f.settle(2_000)
    const out = f.linked().filter((m) => m.num === 90022 || m.num === 90021).map((m) => `${m.num} ${m.str} ${m.id}`)
    expect(out).toEqual(['90022 CAMERA Sit1|<0,2,1>|<0,0,0.5> 1', '90021 1 [LS]camera'])
    expect(f.script('[LS]camera').linkedMessages.filter((m) => m.num === 90022)).toHaveLength(0)
  })

  it('a second DUMP asked during one is sent after it', async () => {
    const f = await furniture(['[LS]camera'], `${POSES}\nCAMERA Sit1|<0,-2,1>|<0,0,0.5>\nCAMERA Sit2|<0,-3,1>|<0,0,0.5>`, { sitters: 1 })
    f.sendLinked('[LS]camera', 90020, '0', '[LS]camera')
    f.sendLinked('[LS]camera', 90020, '0', '[LS]camera')
    f.settle(3_000)
    const out = f.linked().filter((m) => m.num === 90022 || m.num === 90021).map((m) => m.num)
    expect(out).toEqual([90022, 90022, 90021, 90022, 90022, 90021])
  })
})

describe('LuaSitter2 [LS]camera: notecards', () => {
  const TWO = `SITTER 0\nSYNC S|sit1\n{S}<0,0.3,0.5><0,0,0>\nSITTER 1\nSYNC S|sit2\nCAMERA S|<0,2,1>|<0,0,0.5>\n{S}<0,-0.3,0.5><0,0,0>`
  const dumpOf = (f: Furniture, from: number) => f.linked().slice(from).filter((m) => m.num === 90022).map((m) => m.str)

  it('"LSpos sitter 1" replaces the CAMERA lines of sitter 1 from the main notecard', async () => {
    const f = await furniture(['[LS]camera', '[LS]camera 1'], TWO, {
      notecards: { 'LSpos sitter 1': 'SYNC S|sit2\nCAMERA S|<0,5,1>|<0,0,0.5>\n{S}<0,-0.3,0.5><0,0,0>' },
    })
    f.sendLinked('[LS]camera 1', 90020, '1', '[LS]camera')
    f.settle(2_000)
    expect(dumpOf(f, 0)).toEqual(['CAMERA S|<0,5,1>|<0,0,0.5>'])
  })

  it('a copy for sitter 1 resets when the main notecard or its own card changes, not for another sitter\'s card', async () => {
    const f = await furniture(['[LS]camera', '[LS]camera 1'], TWO)
    const ready = (copy: string) => f.printed(copy).filter((t) => t.includes('Ready')).length
    expect(ready('[LS]camera 1')).toBe(1)
    f.setNotecard('LSpos', `${TWO}\nCAMERA S|<0,3,1>|<0,0,0.5>`)
    f.settle(2_000)
    expect(ready('[LS]camera 1')).toBe(2)
    f.setNotecard('LSpos sitter 1', 'SYNC S|sit2\nCAMERA S|<0,5,1>|<0,0,0.5>\n{S}<0,-0.3,0.5><0,0,0>')
    f.settle(2_000)
    expect(ready('[LS]camera 1')).toBe(3)
    expect(ready('[LS]camera')).toBe(2) // not for sitter 1's card
    f.setNotecard('LSpos sitter 1', null)
    f.settle(2_000)
    expect(ready('[LS]camera 1')).toBe(4)
    const before = f.linked().length
    f.sendLinked('[LS]camera 1', 90020, '1', '[LS]camera')
    f.settle(2_000)
    expect(dumpOf(f, before)).toEqual(['CAMERA S|<0,2,1>|<0,0,0.5>', 'CAMERA S|<0,3,1>|<0,0,0.5>'])
  })

  it('a copy named "[LS]camera 01" is sitter 1\'s copy (the number after the space, as upstream)', async () => {
    const f = await furniture(['[LS]camera 01'], TWO)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    expect(f.script('[LS]camera 01').permissionRequests.map((r) => r.agent)).toEqual([bob.key])
  })

  it('reads AVpos through the dataserver when the fast reader answers NAK; no notecard: nothing loaded', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]camera'],
      notecards: { AVpos: `${POSES}\nCAMERA Sit1|<0,-2,1>|<0,0,0.5>` },
      animations: ['sit1', 'sit2'],
    })
    f.script('[LS]camera').mock('llGetNotecardLineSync', () => '\n\x15\n')
    f.start()
    f.settle(3_000)
    expect(f.script('[LS]camera').callsOf('llGetNotecardLine').length).toBeGreaterThan(0)
    expect(f.printed('[LS]camera').join('\n')).toContain('1 Cameras Ready')
    const g = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['[LS]sit', '[LS]camera'], notecards: {}, animations: [] })
    g.start()
    g.settle(1_000)
    expect(g.printed('[LS]camera')).toEqual([])
  })
})

describe('LuaSitter2 [LS]camera with two sets in one linkset', () => {
  it('"[LS]camera" in each set\'s prim sets the camera of that set\'s sitter 0, from its own notecard', async () => {
    const card = (set: number, a: string) => setCard(set, a).replace('SITTER 1', `CAMERA Sit|<${set},0,1>|<0,0,0.5>\nSITTER 1`)
    const f = await twoSets({ set: ['[LS]camera'], cards: [card(1, 'a'), card(2, 'b')] })
    const [alice, bob, carol] = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n))
    f.sit(alice!, SET1)
    f.sit(bob!, SET1 + 1)
    f.sit(carol!, SET2)
    f.settle(2_000)
    const cam = (link: number) => f.script('[LS]camera', link)
    expect(cam(SET1).permissionRequests.map((r) => r.agent.toLowerCase())).toEqual([alice!.key])
    expect(cam(SET2).permissionRequests.map((r) => r.agent.toLowerCase())).toEqual([carol!.key])
    const x = (link: number) => (cam(link).cameraParams.get(CAMERA_POSITION) as { x: number }).x
    // the camera position is the furniture's position plus the pose's camera offset (x = 1 or 2)
    expect(x(SET2) - x(SET1)).toBeCloseTo(1, 3)
  })
})

describe('LuaSitter2 [LS]camera: a swap with an empty seat', () => {
  it('only the new seat\'s copy answers a camera button afterwards (FIX)', async () => {
    const f = await furniture(['[LS]camera', '[LS]camera 1'])
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.broadcast(90030, '0', '1')
    f.settle(3_000)
    const calls = (n: string) => f.script(n).callsOf('llSetCameraParams').length
    const before = [calls('[LS]camera'), calls('[LS]camera 1')]
    const dialogs = f.dialogsFor(alice).length
    f.broadcast(90230, '<0,-3,1>|<0,0,0.5>', alice.key)
    f.settle(2_000)
    expect(calls('[LS]camera') - before[0]!).toBe(0)
    expect(calls('[LS]camera 1') - before[1]!).toBe(1)
    expect(f.dialogsFor(alice).length - dialogs).toBeLessThanOrEqual(1)
  })
})
