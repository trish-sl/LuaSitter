// [LS]plugins props: rezzed with [LS]object inside, replaced and removed with the pose or when the sitter
// stands, BUTTON props, permission checks, PROP3, DUMP, swaps, props with [LS]menu.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../../helpers/furniture.js'
import { setCard, twoSets, SET1, SET2 } from '../_helpers.js'
import { balls, FRAME, lateProp, names, plugins, POSES, propChair, propNames, PROPS, rezLate, said } from './_helpers.js'

async function furniture(card: string, opts: { notecards?: Record<string, string>; scripts?: string[]; sitters?: number; sounds?: boolean } = {}) {
  const sitters = opts.sitters ?? 1
  const sits = ['[LS]sit']
  for (let i = 1; i < sitters; i++) sits.push(`[LS]sit ${i}`)
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? [...sits, '[LS]plugins'],
    prims: sitters,
    notecards: { LSpos: card, ...(opts.notecards ?? {}) },
    animations: ['anim1', 'anim2', 'anim3'],
    objects: PROPS,
  })
  f.start()
  return f
}

describe('LuaSitter2 props', () => {
  async function furniture(card: string, notecards: Record<string, string> = {}, objects?: Record<string, string[]>) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { LSpos: card, ...notecards },
      animations: ['anim1', 'anim2', 'anim3'],
      objects,
    })
    f.start()
    return f
  }

  const card = `${POSES}
PROP Sit2|ball|G1|<0,0,1>|<0,0,0>
PROP Sit3|cube|G1|<0,0,1>|<0,0,0>`
  const props = { ball: ['[LS]object'], cube: ['[LS]object'] }
  const names = (f: Awaited<ReturnType<typeof furniture>>) => f.rezzed().map((l) => l.prims[0]!.name).sort()

  it('a pose with a PROP line rezzes the prop', async () => {
    const f = await furniture(card, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(names(f)).toEqual([])
    f.click(alice, 'Sit2')
    expect(names(f)).toEqual(['ball'])
  })

  it('a pose with another prop of the same group replaces it', async () => {
    const f = await furniture(card, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.click(alice, 'Sit3')
    f.settle(5_000)
    expect(names(f)).toEqual(['cube'])
  })

  it('a pose without a prop removes it', async () => {
    const f = await furniture(card, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.click(alice, 'Sit1')
    f.settle(5_000)
    expect(names(f)).toEqual([])
  })

  it('the prop is removed when the sitter stands up', async () => {
    const f = await furniture(card, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.stand(alice)
    f.settle(5_000)
    expect(names(f)).toEqual([])
  })

  it('a BUTTON with the prop name rezzes it (90200)', async () => {
    const f = await furniture(`${POSES}\nBUTTON Rez Ball|90200\nPROP Rez Ball|ball|G2|<0,0,1>|<0,0,0>`, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Rez Ball')
    expect(names(f)).toEqual(['ball'])
  })

  it('without PROP lines no listen is opened (unused features cost nothing)', async () => {
    const f = await furniture(POSES)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(f.script('[LS]plugins').listens).toHaveLength(0)
  })
})

describe('LuaSitter2 [LS]plugins props', () => {
  it('a missing prop object is reported', async () => {
    const f = await furniture(`${POSES}\nPROP Sit2|nothing|G1|<0,0,1>|<0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(said(f)).toContain("Could not find prop 'nothing'.")
    expect(f.rezzed()).toHaveLength(0)
  })

  it('a prop that is not copy for the next owner is not rezzed', async () => {
    const f = await furniture(`${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`)
    plugins(f).mock('llGetInventoryPermMask', () => 0x2000 | 0x4000) // transfer and modify
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(said(f)).toContain("Can't rez 'ball'. Props and their content must be COPY-OK  for NEXT owner")
    expect(f.rezzed()).toHaveLength(0)
  })

  it('the prop item\'s own next-owner permissions are checked: no copy (a new prim\'s default), or an attachment prop without transfer', async () => {
    const PERM_MOVE = 0x80000, PERM_TRANSFER = 0x2000, PERM_MODIFY = 0x4000, PERM_COPY = 0x8000
    const nextMask = (f: Awaited<ReturnType<typeof furniture>>, next: number) => {
      const item = f.prims[0]!.inventory.find((i) => i.name === 'ball')!
      item.permMask = { ...item.permMask, next }
    }
    // left as a new prim is made: move and transfer for the next owner
    const f = await furniture(`${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`)
    nextMask(f, PERM_MOVE | PERM_TRANSFER)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(said(f)).toContain("Can't rez 'ball'. Props and their content must be COPY-OK  for NEXT owner")
    expect(f.rezzed()).toHaveLength(0)
    // copy, but no transfer: fine for a PROP, refused for an attachment prop
    const g = await furniture(`${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>\nPROP1 Sit3|ball|G2|<0,0,1>|<0,0,0>|chest`)
    nextMask(g, PERM_MOVE | PERM_MODIFY | PERM_COPY)
    const bob = g.avatar('Bob')
    g.sit(bob)
    g.click(bob, 'Sit2')
    expect(names(g)).toEqual(['ball'])
    g.click(bob, 'Sit3')
    expect(said(g)).toContain("Can't rez 'ball'. Attachment props and their content must be COPY-TRANSFER  for NEXT owner")
  })

  it('an attachment prop must be copy and transfer', async () => {
    const f = await furniture(`${POSES}\nPROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest`)
    plugins(f).mock('llGetInventoryPermMask', () => 0x8000) // copy only
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(said(f)).toContain("Can't rez 'ball'. Attachment props and their content must be COPY-TRANSFER  for NEXT owner")
  })

  it('WARN 2 checks the owner\'s permissions, WARN 3 none', async () => {
    const two = await furniture(`WARN 2\n${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`)
    const masks: number[] = []
    plugins(two).mock('llGetInventoryPermMask', (_ctx, args) => { masks.push(args[1] as number); return 0 })
    const alice = two.avatar('Alice')
    two.sit(alice)
    two.click(alice, 'Sit2')
    expect(masks).toEqual([4, 1]) // MASK_NEXT, then MASK_OWNER
    expect(said(two)).toContain("Can't rez 'ball'. Props and their content must be COPY-OK")

    const three = await furniture(`WARN 3\n${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`)
    plugins(three).mock('llGetInventoryPermMask', () => 0)
    const bob = three.avatar('Bob')
    three.sit(bob)
    three.click(bob, 'Sit2')
    expect(names(three)).toEqual(['ball'])
  })

  it('a PROP3 stays when the pose changes and the sitter stands, until a "remprop_" BUTTON removes it', async () => {
    const card = `${POSES}\nPROP3 Sit2|ball|G1|<0,0,1>|<0,0,0>\nBUTTON Remove ball|90200|remprop_Sit2`
    const f = await furniture(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(names(f)).toEqual(['ball'])
    f.click(alice, 'Sit1')
    f.settle(3_000)
    expect(names(f)).toEqual(['ball'])
    f.click(alice, 'Remove ball')
    f.settle(3_000)
    expect(names(f)).toEqual([])
  })

  it('a BUTTON without a prop removes the props of that sitter', async () => {
    const card = `${POSES}\nBUTTON Ball|90200\nBUTTON Nothing|90200\nPROP Ball|ball|G1|<0,0,1>|<0,0,0>`
    const f = await furniture(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Ball')
    expect(names(f)).toEqual(['ball'])
    f.click(alice, 'Nothing')
    f.settle(3_000)
    expect(names(f)).toEqual([])
  })

  it('a 90220 BUTTON rezzes the prop without giving the menu back', async () => {
    const f = await furniture(`${POSES}\nBUTTON Ball|90220\nPROP Ball|ball|G1|<0,0,1>|<0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const before = f.dialogsFor(alice).length
    f.click(alice, 'Ball')
    expect(names(f)).toEqual(['ball'])
    expect(f.dialogsFor(alice).length).toBe(before)
  })

  it('DUMP writes the PROP lines of the sitter, with type and attach point', async () => {
    const card = `${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>\nPROP1 Sit3|cube|G2|<0,0.5,1>|<0,0,90>|right hand`
    const f = await furniture(card)
    f.sendLinked('[LS]plugins', 90020, '0', '[LS]plugins')
    f.settle(2_000)
    const out = f.linked().filter((m) => m.num === 90022 || m.num === 90021).map((m) => `${m.num} ${m.str}`)
    expect(out).toEqual([
      '90022 PROP Sit2|ball|G1|<0.000000, 0.000000, 1.000000>|<0.000000, 0.000000, 0.000000>|',
      '90022 PROP1 Sit3|cube|G2|<0.000000, 0.500000, 1.000000>|<0.000000, 0.000000, 90.000000>|right hand',
      '90021 0',
    ])
  })

  it('swapping sitters (90030) removes the props of both', async () => {
    const card = `SITTER 0\nSYNC S|anim1\nSYNC T|anim2\n{S}<0,0,0.5><0,0,0>\n{T}<0,0,0.5><0,0,0>\nPROP T|ball|G1|<0,0,1>|<0,0,0>\nSITTER 1\nSYNC S|anim1\nSYNC T|anim2\n{S}<1,0,0.5><0,0,0>\n{T}<1,0,0.5><0,0,0>\nPROP T|cube|G1|<1,0,1>|<0,0,0>`
    const f = await furniture(card, { sitters: 2 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.click(alice, 'T')
    expect(names(f)).toEqual(['ball', 'cube'])
    f.sendLinked('[LS]plugins', 90030, '0', '1')
    f.settle(3_000)
    expect(names(f)).toEqual([])
  })

  it('a PROP3 stays when its sitter stands, and is removed when the last sitter leaves', async () => {
    const card = `SITTER 0
SYNC S|anim1
SYNC T|anim2
{S}<0,0,0.5><0,0,0>
{T}<0,0,0.5><0,0,0>
PROP3 T|ball|G1|<0,0,1>|<0,0,0>
SITTER 1
SYNC S|anim1
SYNC T|anim2
{S}<1,0,0.5><0,0,0>
{T}<1,0,0.5><0,0,0>`
    const f = await furniture(card, { sitters: 2 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.click(alice, 'T')
    expect(names(f)).toEqual(['ball'])
    f.stand(alice)
    f.settle(3_000)
    expect(names(f)).toEqual(['ball'])
    f.stand(bob) // nobody seated: CHANGED_LINK removes every prop
    f.settle(3_000)
    expect(names(f)).toEqual([])
  })

  // The channel is derived from the prim's key (a rezzed copy has a new key),
  // no longer drawn at random, so it stays the same across resets (see props-rezzing.test.ts)
  it('sets the prop channel again when the furniture is rezzed (from its key)', async () => {
    const f = await furniture(`${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`)
    plugins(f).fire('on_rez', { start_param: 0 })
    f.settle()
    expect(plugins(f).callsOf('llFrand')).toEqual([])
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(names(f)).toEqual(['ball'])
    f.click(alice, 'Sit1') // the new channel still reaches the prop
    f.settle(3_000)
    expect(names(f)).toEqual([])
  })

  it('the adjuster adds a prop to the current pose of sitter 1 (90171)', async () => {
    const card = `SITTER 0\nSYNC S|anim1\n{S}<0,0,0.5><0,0,0>\nSITTER 1\nSYNC S|anim2\n{S}<1,0,0.5><0,0,0>`
    const f = await furniture(card, { sitters: 2 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.sendLinked('[LS]plugins', 90171, '1', 'cube')
    expect(said(f)).toEqual(expect.arrayContaining(["PROP added: 'cube' to 'S' for SITTER 1", 'Position your prop and click [SAVE].']))
    expect(names(f)).toEqual(['cube'])
  })
})

describe('LuaSitter2 [LS]plugins with [LS]menu (no sit script)', () => {
  const MENU = `BUTTON Ball\nBUTTON Cube\nBUTTON Off\nPROP Ball|ball|G1|<0,0,1>|<0,0,0>\nPROP Cube|cube|G1|<0,0,1>|<0,0,0>`

  it('a BUTTON rezzes its prop, a prop of the same group replaces it, a BUTTON without a prop removes all', async () => {
    const f = await furniture(MENU, { scripts: ['[LS]menu', '[LS]plugins'] })
    const bob = f.avatar('Bob')
    f.touch(bob)
    f.click(bob, 'Ball')
    expect(names(f)).toEqual(['ball'])
    f.click(bob, 'Cube')
    f.settle(3_000)
    expect(names(f)).toEqual(['cube'])
    f.click(bob, 'Off')
    f.settle(3_000)
    expect(names(f)).toEqual([])
  })

  it('a prop added with the menu\'s [NEW] (90173) is rezzed and announced', async () => {
    const f = await furniture(MENU, { scripts: ['[LS]menu', '[LS]plugins'] })
    f.sendLinked('[LS]plugins', 90173, 'My Ball', 'ball')
    expect(said(f)).toEqual(expect.arrayContaining(["PROP added: 'ball' to 'My Ball'", 'Position your prop and click [SAVE].']))
    expect(names(f)).toEqual(['ball'])
  })
})

describe('[LS]plugins props', () => {
  async function plugins(card: string, notecards: Record<string, string> = {}, objects?: Record<string, string[]>) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { LSpos: card, ...notecards },
      animations: ['anim1', 'anim2', 'anim3'],
      objects,
    })
    f.start()
    return f
  }

  const card = `${POSES}
PROP Sit2|ball|G1|<0,0,1>|<0,0,0>
PROP Sit3|cube|G1|<0,0,1>|<0,0,0>`
  const props = { ball: ['[LS]object'], cube: ['[LS]object'] }

  // BUG (LuaSitter only, medium): editing (or adding/removing) "[LS]sequence_settings"
  // while someone sits resets the whole of [LS]plugins (resetAll, [LS]plugins.luau:1232-1237),
  // so the PROP module forgets who sits where (SITTERS, filled only by 90070,
  // [LS]plugins.luau:681-683). [LS]sit is not reset by that notecard and sends no new
  // 90070, so the 90045 check "id == getSitter(sitter)" (line 602) fails: the seated
  // sitter's poses no longer rez their props until they stand and sit again.
  // Upstream [AV]prop is a separate script that a sequence notecard edit does not
  // reset. Fix: learn the sitter from 90045 itself (as the FAVS module already does,
  // line 1375-1378), or keep SITTERS when only the sequence notecard changed.
  it('props still rez for a seated sitter after "[LS]sequence_settings" is edited (BUG: plugins reset forgets the sitters)', async () => {
    const f = await plugins(card, { '[LS]sequence_settings': 'SEQUENCE Scene\nPLAY Sit1\nWAIT 5' }, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(propNames(f)).toEqual(['ball'])
    f.click(alice, 'Sit1')
    f.settle(3_000)
    expect(propNames(f)).toEqual([])
    // the creator edits the sequences while Alice keeps sitting
    f.setNotecard('[LS]sequence_settings', 'SEQUENCE Scene\nPLAY Sit3\nWAIT 5')
    f.settle(2_000)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(propNames(f)).toEqual(['ball'])
  })

  // BUG (upstream AVsitter too, low): props are removed only by chat (REM_INDEX / REM_ALL,
  // [LS]plugins.luau:433-439) that the prop hears once its own script runs and listens
  // ([LS]object.luau:165). In Second Life a rezzed object's script can start a moment
  // after llRezAtRoot returns (region lag). If the sitter stands (or the pose changes)
  // in that moment, the removal is said before the prop listens, and the prop then
  // stays rezzed for good: its "REZ" report (handled at [LS]plugins.luau:791-808) is not
  // checked against the current sitters and poses, and the 10 s watchdog only removes it
  // when the furniture is gone. Fix: when a prop reports REZ for a sitter who is gone
  // (or a pose no longer played), answer with REM_INDEX|<id>. Only the furniture side
  // changes; the chat protocol and notecards stay as they are.
  // The prop is held (linkset.holdRezzes) and turns up only after the sitter stood.
  it('a prop that turns up only after its sitter stood up is removed (BUG: late REZ never answered)', async () => {
    const f = await plugins(card, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const hold = rezLate(f, 'Sit2')
    expect(f.rezzed()).toHaveLength(0) // not there yet
    f.stand(alice)
    f.settle(3_000)
    const obj = lateProp(f, hold)
    f.settle(15_000)
    expect(obj.chat.map((c) => c.text)).toContain('REZ|0')
    expect(f.rezzed()).toHaveLength(0)
  })

  it('a pose change that comes before the prop has rezzed still ends with only the new pose\'s prop', async () => {
    const f = await plugins(card, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const sit = f.script('[LS]sit')
    sit.fire('link_message', { sender_num: sit.host.linkNumber, num: 90000, str: 'Sit2', id: '' })
    f.advance(FRAME * 3)
    sit.fire('link_message', { sender_num: sit.host.linkNumber, num: 90000, str: 'Sit3', id: '' })
    f.settle(5_000)
    expect(propNames(f)).toEqual(['cube'])
  })

  it('two sitters with props of the same group: each sitter\'s pose change removes only their own prop', async () => {
    const two = `SITTER 0
POSE A|anim1
POSE B|anim2
{A}<0,0,0.5><0,0,0>
{B}<0,0,0.5><0,0,0>
PROP A|ball|G1|<0,0,1>|<0,0,0>
SITTER 1
POSE A|anim1
POSE B|anim2
{A}<0,0,0.5><0,0,0>
{B}<0,0,0.5><0,0,0>
PROP A|cube|G1|<0,0,1>|<0,0,0>`
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]plugins'],
      prims: 2,
      notecards: { LSpos: two },
      animations: ['anim1', 'anim2'],
      objects: props,
    })
    f.start()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(3_000)
    expect(propNames(f)).toEqual(['ball', 'cube'])
    f.broadcast(90005, '', bob.key)
    f.click(bob, 'B')
    f.settle(3_000)
    expect(propNames(f)).toEqual(['ball'])
    f.stand(alice)
    f.settle(3_000)
    expect(propNames(f)).toEqual([])
  })

  it('a PROP1 whose sitter stands before granting the attach permission is removed, and a late grant does nothing', async () => {
    const f = await plugins(`${POSES}\nPROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest`, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const prop = f.rezzed()[0]!
    const obj = prop.allScripts()[0]!
    expect(obj.permissionRequests.at(-1)!.agent).toBe(alice.key)
    f.stand(alice)
    f.settle(3_000)
    expect(f.rezzed()).toHaveLength(0)
    expect(prop.attachment ?? null).toBeNull()
  })

  it('BUTTON prop: the same button again re-rezzes it (no duplicate), remprop_ removes it', async () => {
    const f = await plugins(`${POSES}\nBUTTON Ball|90200\nBUTTON Clear|90200|remprop_Ball\nPROP Ball|ball|G2|<0,0,1>|<0,0,0>`, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Ball')
    f.settle(2_000)
    f.click(alice, 'Ball')
    f.settle(3_000)
    expect(propNames(f)).toEqual(['ball'])
    f.sendLinked('[LS]plugins', 90200, 'remprop_Ball', alice.key)
    f.settle(3_000)
    expect(propNames(f)).toEqual([])
  })
})

// PROP and CAMERA vectors with text after a number are read as LSL reads them.
describe('[LS]plugins / [LS]camera: vectors with text after a number', () => {
  it('PROP: "<0.5,0,1.25x>" rezzes at <0.5,0,1.25>; a well-formed vector is unchanged', async () => {
    const f = await propChair(`${POSES}\nPROP Sit2|ball|G1|<0.5,0,1.25x>|<0,0,0>\nPROP Sit3|ball|G1|<0.5, 0, 1.25>|<0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const root = f.linkset.prims[0]!.regionPosition()
    for (const pose of ['Sit2', 'Sit3']) {
      f.click(alice, pose)
      f.settle(2_000)
      const ball = balls(f.world)
      expect(ball).toHaveLength(1)
      const p = ball[0]!.prims[0]!.regionPosition()
      expect(p.x - root.x).toBeCloseTo(0.5, 4)
      expect(p.z - root.z).toBeCloseTo(1.25, 4)
    }
  })

  it('CAMERA: "<0.1,-1.2,2.4x>" focus is read as <0.1,-1.2,2.4>', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: ['[LS]sit', '[LS]camera'],
      notecards: { LSpos: `${POSES}\nCAMERA Sit1|<0.1,-1.6,3.3>|<0.1,-1.2,2.4x>` },
      animations: ['anim1', 'anim2', 'anim3'],
    })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(1_000)
    const focus = f.script('[LS]camera').cameraParams.get(17) as { x: number; y: number; z: number }
    const root = f.linkset.prims[0]!.regionPosition()
    expect(focus.z - root.z).toBeCloseTo(2.4, 3)
    expect(focus.y - root.y).toBeCloseTo(-1.2, 3)
  })
})

// [LS]sit and [LS]plugins in a child prim ([LS]root in the root prim), with the props in that prim.
// In Second Life a prop's OBJECT_REZZER_KEY is the prim whose script rezzed it, not the root
// (rezless 0.16 models this): [LS]object and [LS]plugins must accept that prim as the furniture.
describe('[LS]plugins in a child prim', () => {
  async function childPlugins(card: string) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]root'],
      childScripts: { 2: ['[LS]sit', '[LS]plugins'] },
      contentsLink: 2,
      objectsLink: 2,
      prims: 2,
      notecards: { LSpos: card },
      animations: ['anim1', 'anim2', 'anim3'],
      objects: PROPS,
    })
    f.start()
    return f
  }

  it('props are rezzed, kept while the furniture is there, and removed with the pose, on standing and when the furniture goes', async () => {
    const f = await childPlugins(`${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(names(f)).toEqual(['ball'])
    const prop = f.rezzed()[0]!
    expect(prop.rez?.rezzerKey).toBe(f.prims[1]!.key) // rezzed by the child prim
    // the "rezzer gone" watchdog (every 10 s) finds the furniture's prim
    f.settle(25_000)
    expect(prop.dead).toBe(false)
    // REM_* from the child prim are obeyed
    f.click(alice, 'Sit1')
    f.settle(3_000)
    expect(names(f)).toEqual([])
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(names(f)).toEqual(['ball'])
    f.stand(alice)
    f.settle(3_000)
    expect(names(f)).toEqual([])
    // sitting again, then the furniture is deleted: the prop's watchdog derezzes it
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(names(f)).toEqual(['ball'])
    const last = f.rezzed()[0]!
    f.linkset.remove()
    last.advanceTime(11_000)
    expect(last.dead).toBe(true)
  })
})

describe('LuaSitter2 [LS]plugins props with two sets in one linkset', () => {
  it('each set\'s [LS]plugins rezzes and removes the props of its own poses and sitters', async () => {
    const card = (set: number, a: string, prop: string) => setCard(set, a).replace('SITTER 1', `PROP Other|${prop}|G1|<0,0,1>|<0,0,0>\nSITTER 1`)
    const f = await twoSets({ set: ['[LS]plugins'], cards: [card(1, 'a', 'ball'), card(2, 'b', 'cube')], objects: PROPS })
    const [alice, bob, carol] = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n))
    f.sit(alice!, SET1)
    f.sit(bob!, SET1 + 1)
    f.sit(carol!, SET2)
    f.click(alice!, 'Other')
    f.settle(2_000)
    expect(names(f)).toEqual(['ball'])
    f.click(carol!, 'Other')
    f.settle(2_000)
    expect(names(f)).toEqual(['ball', 'cube'])
    // each prop was rezzed by its set's prim
    const rezzer = (name: string) => f.rezzed().find((l) => l.prims[0]!.name === name)!.rez?.rezzerKey
    expect([rezzer('ball'), rezzer('cube')]).toEqual([f.prims[SET1 - 1]!.key, f.prims[SET2 - 1]!.key])
    // set 1's sitter standing removes set 1's prop only; set 2's pose change removes its own
    f.stand(alice!)
    f.settle(2_000)
    expect(names(f)).toEqual(['cube'])
    f.click(carol!, 'Sit')
    f.settle(2_000)
    expect(names(f)).toEqual([])
  })
})
