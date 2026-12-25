// LuaSitter1 LSroot and LSroot-security.
import { describe, it, expect } from 'vitest'
import { buildFurniture, GROUP, LS1_SCRIPTS, OTHER_GROUP, OWNER } from '../helpers/furniture.js'
import type { Furniture, Avatar } from '../helpers/furniture.js'
import { owner, sources } from './_helpers.js'

describe('LuaSitter1 LSroot', () => {
  it('touching the root prim opens the menu of the sit scripts in a child prim', async () => {
    const f = await buildFurniture({
      sources: LS1_SCRIPTS,
      scripts: ['LSroot'],
      childScripts: { 2: ['LSsit'] },
      contentsLink: 2,
      prims: 2,
      notecards: { LSpos: 'MTYPE 1\nSITTER 0\nPOSE Sit1|anim1\nPOSE Sit2|anim2\n{Sit1}<0,0,0.5><0,0,0>\n{Sit2}<0,0,0.5><0,0,0>' },
      animations: ['anim1', 'anim2'],
    })
    f.start()
    f.settle(5_000)
    const alice = f.avatar('Alice')
    f.sit(alice, 2)
    expect(f.playing(alice)).toEqual(['anim1'])
    f.touch(alice, 1)
    expect(f.lastDialog(alice).buttons).toContain('Sit2')
  })

  it('90005 carries how long the click was held, and a click whose avatar logs off sends none', async () => {
    const f = await buildFurniture({ sources: LS1_SCRIPTS, scripts: ['LSroot'], prims: 2 })
    f.start()
    const alice = f.avatar('Alice')
    const menus = () => f.linked().filter((m) => m.num === 90005)
    f.touch(alice, 1, { hold: 1_500 })
    f.settle(2_000)
    expect(menus()).toHaveLength(1)
    expect(menus()[0]!.id).toBe(alice.key)
    expect(Number(menus()[0]!.str)).toBeCloseTo(1.5, 0)
    f.press(alice)
    f.logOff(alice)
    f.release(alice)
    expect(menus()).toHaveLength(1)
    f.logOn(alice)
    // Second Life gives the first click after that no touch_start, only touch_end: one 90005 with the
    // time since the lost click (as AVsitter1). The click after it is timed normally.
    f.touch(alice)
    expect(menus()).toHaveLength(2)
    f.touch(alice)
    expect(menus()).toHaveLength(3)
    expect(Number(menus()[2]!.str)).toBeLessThan(0.2)
  })

  it('MTYPE 2: a short click plays the next pose, a click held over 2 s opens the menu', async () => {
    const f = await buildFurniture({
      sources: LS1_SCRIPTS,
      scripts: ['LSsit'],
      notecards: { LSpos: 'MTYPE 2\nSITTER 0\nPOSE Sit1|anim1\nPOSE Sit2|anim2\n{Sit1}<0,0,0.5><0,0,0>\n{Sit2}<0,0,0.5><0,0,0>' },
      animations: ['anim1', 'anim2'],
    })
    f.start()
    f.settle(5_000)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const shown = f.dialogsFor(alice).length
    f.touch(alice)
    f.settle(2_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    expect(f.dialogsFor(alice)).toHaveLength(shown)
    f.touch(alice, 1, { hold: 2_500 })
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    expect(f.dialogsFor(alice)).toHaveLength(shown + 1)
  })
})

describe('LuaSitter1 LSroot-security', () => {
  async function secured() {
    const f = await buildFurniture({
      sources,
      scripts: ['LSroot-security'],
      childScripts: { 2: ['LSsit', 'LSsit 1'] },
      contentsLink: 2,
      prims: 3,
      notecards: { LSpos: `MTYPE 1\nSITTER 0\nPOSE Sit1|anim1\nBUTTON [SECURITY]|1\n{Sit1}<0,0,0.5><0,0,0>\nSITTER 1\nPOSE Sit1|anim1\n{Sit1}<1,0,0.5><0,0,0>` },
      animations: ['anim1'],
    })
    f.start()
    f.settle(5_000)
    return f
  }
  const unsat = (f: Furniture) => f.script('LSroot-security').callsOf('llUnSit').map((c) => String(c.args[0]))

  it('the owner switches security to OWNER ONLY with the [SECURITY] button', async () => {
    const f = await secured()
    f.sit(owner, 2)
    f.touch(owner, 1)
    f.click(owner, '[SECURITY]')
    const ims = f.script('LSroot-security').callsOf('llInstantMessage').map((c) => String(c.args[1]))
    expect(ims).toContain('Security set to: OWNER ONLY')
  })

  it('with OWNER ONLY, another avatar is unseated 2 s after sitting', async () => {
    const f = await secured()
    f.sit(owner, 2)
    f.touch(owner, 1)
    f.click(owner, '[SECURITY]')
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(unsat(f)).toHaveLength(0)
    f.settle(3_000)
    expect(unsat(f)).toContain(alice.key)
    expect(unsat(f)).not.toContain(OWNER)
  })

  it('a refused avatar is unseated once, even when someone else sits meanwhile', async () => {
    const f = await secured()
    f.sit(owner, 2)
    f.touch(owner, 1)
    f.click(owner, '[SECURITY]')
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice) // refused: unseated in 2 s
    f.sit(bob) // another link change during the wait
    f.settle(8_000)
    expect(unsat(f).filter((k) => k === alice.key)).toHaveLength(1)
    expect(unsat(f).filter((k) => k === bob.key)).toHaveLength(1)
  })

  it('a refused avatar that stands up before its turn is not unseated', async () => {
    const f = await secured()
    f.sit(owner, 2)
    f.touch(owner, 1)
    f.click(owner, '[SECURITY]')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.stand(alice)
    f.settle(3_000)
    expect(unsat(f)).not.toContain(alice.key)
  })

  it('a non-owner cannot change it', async () => {
    const f = await secured()
    const alice = f.avatar('Alice')
    f.sit(alice, 2)
    f.touch(alice, 1)
    f.click(alice, '[SECURITY]')
    const ims = f.script('LSroot-security').callsOf('llInstantMessage').map((c) => String(c.args[1]))
    expect(ims).toContain('Sorry, only the owner can change this.')
  })
})

// LSroot-security
describe('LuaSitter1 LSroot-security: GROUP ONLY and refused touches', () => {
  async function secured() {
    const f = await buildFurniture({
      sources,
      scripts: ['LSroot-security'],
      childScripts: { 2: ['LSsit', 'LSsit 1'] },
      contentsLink: 2,
      prims: 3,
      notecards: { LSpos: `MTYPE 1\nSITTER 0\nPOSE Sit1|anim1\nBUTTON [SECURITY]|1\n{Sit1}<0,0,0.5><0,0,0>\nSITTER 1\nPOSE Sit1|anim1\n{Sit1}<1,0,0.5><0,0,0>` },
      animations: ['anim1'],
    })
    f.start()
    f.settle(5_000)
    return f
  }
  const sec = (f: Furniture) => f.script('LSroot-security')
  const ims = (f: Furniture) => sec(f).callsOf('llInstantMessage').map((c) => [String(c.args[0]), String(c.args[1])])
  const unsat = (f: Furniture) => sec(f).callsOf('llUnSit').map((c) => String(c.args[0]))
  const menusFor = (f: Furniture, av: Avatar) => f.linked().filter((m) => m.num === 90005 && m.id === av.key).length

  async function setTo(f: Furniture, times: number) {
    f.sit(owner, 2)
    for (let i = 0; i < times; i++) {
      f.touch(owner, 1)
      f.click(owner, '[SECURITY]')
    }
  }

  it('[SECURITY] cycles ALL > OWNER ONLY > GROUP ONLY > ALL, announced with link message 0', async () => {
    const f = await secured()
    await setTo(f, 3)
    expect(f.linked().filter((m) => m.num === 0).map((m) => m.str)).toEqual(['OWNER ONLY', 'GROUP ONLY', 'ALL'])
    expect(ims(f).map((m) => m[1])).toEqual(['Security set to: OWNER ONLY', 'Security set to: GROUP ONLY', 'Security set to: ALL'])
    // back to ALL: anyone may use the menu
    const alice = f.avatar('Alice')
    f.touch(alice, 1)
    expect(menusFor(f, alice)).toBe(1)
  })

  it('OWNER ONLY: a touch from someone else is refused with a message, no menu', async () => {
    const f = await secured()
    await setTo(f, 1)
    const alice = f.avatar('Alice')
    f.touch(alice, 1)
    expect(ims(f)).toContainEqual([alice.key, 'Sorry, the owner of this object has set the menu to: OWNER ONLY'])
    expect(menusFor(f, alice)).toBe(0)
    f.touch(owner, 1)
    expect(menusFor(f, owner)).toBeGreaterThan(0)
  })

  it('GROUP ONLY: group members may touch and sit, others are refused and unseated', async () => {
    const f = await secured()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.setGroup(GROUP)
    f.wearTag(alice, GROUP)
    f.wearTag(bob, OTHER_GROUP)
    await setTo(f, 2)
    f.touch(alice, 1)
    expect(menusFor(f, alice)).toBe(1)
    f.touch(bob, 1)
    expect(menusFor(f, bob)).toBe(0)
    expect(ims(f)).toContainEqual([bob.key, 'Sorry, the owner of this object has set the menu to: GROUP ONLY'])
    f.stand(owner)
    f.sit(alice)
    f.sit(bob)
    f.settle(6_000)
    expect(unsat(f)).toEqual([bob.key])
  })

  it('GROUP ONLY follows the active group: no tag is refused, and changing the tag changes the answer', async () => {
    const f = await secured()
    const alice = f.avatar('Alice')
    f.setGroup(GROUP)
    await setTo(f, 2)
    f.touch(alice, 1)
    expect(menusFor(f, alice)).toBe(0)
    f.wearTag(alice, GROUP)
    f.touch(alice, 1)
    expect(menusFor(f, alice)).toBe(1)
  })

  it('an inventory change does not check the sitters again', async () => {
    const f = await secured()
    const alice = f.avatar('Alice')
    f.sit(owner, 2)
    f.sit(alice)
    f.touch(owner, 1)
    f.click(owner, '[SECURITY]') // OWNER ONLY: Alice is already seated, nothing happens yet
    sec(f).fire('changed', { changes: 0x1 }) // CHANGED_INVENTORY
    f.settle(5_000)
    expect(unsat(f)).toEqual([])
  })
})
