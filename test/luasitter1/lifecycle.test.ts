// LuaSitter1 furniture life: taken and rezzed again, given or sold to a new owner (also in place).
import { describe, it, expect } from 'vitest'
import type { Linkset, World } from '@rezless/vitest'
import { buildFurniture, LS1_SCRIPTS, LS1, REGION, FURNITURE_POS } from '../helpers/furniture.js'
import type { Avatar, Furniture } from '../helpers/furniture.js'
import { owner, SOURCES } from './_helpers.js'

const CHANGED_OWNER = 0x80

const sources = { ...LS1_SCRIPTS, 'LShelper-script': LS1 + 'LShelper-script.luau' }

const CARD = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,0>`

async function chair() {
  const f = await buildFurniture({
    sources,
    scripts: ['LSsit', 'LSadjuster'],
    notecards: { LSpos: CARD },
    animations: ['anim1', 'anim2'],
    objects: { LShelper: ['LShelper-script'] },
  })
  f.start()
  f.settle(3_000)
  return f
}

/** Take into inventory and rez again (as `newOwner`), as rezless's viewer fixture does. */
function takeAndRez(world: World, linkset: Linkset, newOwner = linkset.owner): Linkset {
  const saved = linkset.copy()
  linkset.remove()
  const obj = saved.copy({ world, region: REGION, owner: newOwner })
  obj.prims[0]!.params.position = { ...FURNITURE_POS }
  for (const s of obj.allScripts()) (s as unknown as { queueRez(): void }).queueRez()
  ;(obj as unknown as { applyStoppedPastWearChanges(): void }).applyStoppedPastWearChanges()
  obj.advanceTime(3_000)
  return obj
}

/** Sold "Original" in place: changed(CHANGED_OWNER), no on_rez. */
function changeOwnerInPlace(linkset: Linkset, newOwner: string) {
  linkset.owner = newOwner
  for (const s of linkset.allScripts()) if (s.running) s.fire('changed', { changes: CHANGED_OWNER })
  linkset.advanceTime(2_000)
}

function chat(world: World, linkset: Linkset, av: Avatar, channel: number, message: string) {
  world.sendAvatarChat(world.avatars.find((a) => a.key === av.key)!, channel, message)
  linkset.advanceTime(2_000)
}

const hasScript = (linkset: Linkset, name: string) => linkset.prims[0]!.scripts.some((s) => s.scriptName === name && !s.dead)

const ANIMS = ['anim1', 'anim2', 'anim3']

describe('LuaSitter1 lifecycle', () => {
  it('a chair taken with someone on it, rezzed again: the next sitter gets a pose and the menu', async () => {
    const f = await chair()
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    const o = takeAndRez(f.world, f.linkset)
    const wa = f.world.avatars.find((a) => a.key === alice.key)!
    expect(wa.sittingOn).toBeFalsy()
    expect(f.world.sitAvatar(wa, o.prims[0]!)).toBe(true)
    o.advanceTime(2_000)
    const sit = o.allScripts().find((s) => s.scriptName === 'LSsit')!
    const keys = new Set(sit.getPlayingAnimations(alice.key))
    expect(o.prims[0]!.inventory.filter((i) => keys.has(i.key)).map((i) => i.name)).toEqual(['anim1'])
    o.touch(1, { avatar: { key: alice.key, name: alice.name } }) // LuaSitter1 gives the menu on touch
    o.advanceTime(2_000)
    expect(sit.dialogs.at(-1)!.buttons).toEqual(expect.arrayContaining(['Sit1', 'Sit2']))
  })

  it('a copy rezzed by its buyer: the buyer’s /5 cleanup removes LSadjuster', async () => {
    const f = await chair()
    const buyer = f.avatar('Buyer')
    const o = takeAndRez(f.world, f.linkset, buyer.key)
    chat(f.world, o, buyer, 5, 'cleanup')
    expect(hasScript(o, 'LSadjuster')).toBe(false)
  })

  // FIXED (upstream bug too: AVsitter1 AVadjuster.lsl listens in state_entry and has no
  // CHANGED_OWNER): LSadjuster listened for "cleanup" on channel 5 from the owner's key read
  // at start and only reset on_rez, so after a sale "Original" in place (CHANGED_OWNER, no
  // rez) the new owner's /5 cleanup was ignored while the seller could still use it. The
  // listen is now opened again for the new owner on CHANGED_OWNER (LSplus's [EXTRA] menu
  // listen too: see the tests below).
  it('sold in place: the new owner’s /5 cleanup works, the seller’s does nothing (regression: listen keeps the old owner)', async () => {
    const f = await chair()
    const buyer = f.avatar('Buyer')
    changeOwnerInPlace(f.linkset, buyer.key)
    chat(f.world, f.linkset, owner, 5, 'cleanup')
    expect(hasScript(f.linkset, 'LSadjuster')).toBe(true)
    chat(f.world, f.linkset, buyer, 5, 'cleanup')
    expect(hasScript(f.linkset, 'LSadjuster')).toBe(false)
  })
})

describe('LuaSitter1: sold in place (CHANGED_OWNER)', () => {
  const CARD = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
TOMENU Sub
MENU Sub
POSE Sit3|anim3
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,90>
{Sit3}<0,0,0.7><0,0,0>
SITTER 1
POSE Sit1|anim1
POSE Sit2|anim2
TOMENU Sub
MENU Sub
POSE Sit3|anim3
{Sit1}<1,0,0.5><0,0,0>
{Sit2}<1,0,0.6><0,0,90>
{Sit3}<1,0,0.7><0,0,0>`

  const CHANGED_OWNER = 0x80
  function sellInPlace(f: Furniture, to: string) {
    f.linkset.owner = to
    for (const s of f.linkset.allScripts()) if (s.running) s.fire('changed', { changes: CHANGED_OWNER })
    f.settle(2_000)
  }

  it('LSplus: the buyer uses the [EXTRA] menu; the seller\'s answers on its channel are ignored', async () => {
    const f = await buildFurniture({
      sources: SOURCES.ls,
      scripts: ['LSsit', 'LSplus', 'LSadjuster'],
      notecards: { LSpos: CARD },
      animations: ANIMS,
      objects: { LShelper: ['LShelper-script'] },
    })
    f.start()
    f.settle(5_000)
    const buyer = f.avatar('Buyer')
    sellInPlace(f, buyer.key)
    f.sit(buyer)
    f.settle(2_000)
    f.touch(buyer)
    f.click(buyer, '[ADJUST]')
    f.click(buyer, '[HELPER]')
    f.settle(3_000)
    const wb = f.world.avatars.find((a) => a.key === buyer.key)!
    const helper = f.rezzed().find((l) => l.prims[0]!.name === 'LShelper 0')!
    if (!f.world.sitAvatar(wb, helper.prims[0]!)) throw new Error('refused')
    f.settle(2_000)
    f.script('LSsit').grantPermissions()
    f.settle(2_000)
    helper.touch(1, { avatar: { key: buyer.key, name: buyer.name } })
    f.settle(2_000)
    f.click(buyer, '[EXTRA]')
    expect(f.lastDialog(buyer).message).toContain('EXTRAS for Pose:Sit1')
    const channel = f.lastDialog(buyer).channel
    // the seller answers on the menu channel: ignored
    f.say(owner, channel, '[SOUNDS]')
    f.settle(1_000)
    expect(f.lastDialog(buyer).message).toContain('EXTRAS for Pose:Sit1')
    // the buyer's answer works
    const plus = f.script('LSplus')
    const asked = plus.permissionRequests.length
    f.click(buyer, '[CAMERA]')
    expect(plus.permissionRequests.length).toBe(asked + 1)
    expect(plus.permissionRequests.at(-1)!.agent).toBe(buyer.key)
  })

  it('LSadjuster: sold twice in place, only the last owner\'s /5 cleanup works', async () => {
    const f = await buildFurniture({
      sources: SOURCES.ls,
      scripts: ['LSsit', 'LSadjuster'],
      notecards: { LSpos: CARD },
      animations: ANIMS,
      objects: { LShelper: ['LShelper-script'] },
    })
    f.start()
    f.settle(5_000)
    const b1 = f.avatar('Buyer1')
    const b2 = f.avatar('Buyer2')
    sellInPlace(f, b1.key)
    sellInPlace(f, b2.key)
    const has = () => f.prims[0]!.scripts.some((s) => s.scriptName === 'LSadjuster' && !s.dead)
    f.say(owner, 5, 'cleanup')
    f.say(b1, 5, 'cleanup')
    expect(has()).toBe(true)
    f.say(b2, 5, 'cleanup')
    expect(has()).toBe(false)
  })
})
