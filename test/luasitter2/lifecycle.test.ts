// The furniture's lifecycle and ownership, as creators and customers cause it in
// Second Life: taken into inventory and rezzed again, shift-copied, given or sold to another
// owner, deeded to a group, prims linked and unlinked while someone sits, scripts reset or
// stopped, props deleted, sitters teleporting away.
//
// Taking and rezzing go through the avatars' viewers (rezless world.attemptAvatarTake and
// attemptAvatarRez, see takeAndRezObject in helpers/furniture.ts): the take stands the sitters up,
// the rezzed copy has new keys and every script gets on_rez. A copy rezzed by another owner gets
// changed(CHANGED_OWNER) after on_rez, as in Second Life.
//
// Tests marked (BUG: ...) are it.fails: they describe what the user should see and fail today.
import { describe, it, expect } from 'vitest'
import { loadLinkset } from '@rezless/vitest'
import type { Linkset, Script, World } from '@rezless/vitest'
import { buildFurniture, takeAndRezObject, GROUP, LS2_SCRIPTS, OTHER_GROUP, OWNER, REGION } from '../helpers/furniture.js'
import type { Avatar } from '../helpers/furniture.js'
import { owner } from './_helpers.js'

const CHANGED_OWNER = 0x80

/** A piece of furniture rezzed again (from inventory) or copied, with the helpers tests need. */
interface Obj {
  linkset: Linkset
  script(name: string): Script
  sit(av: Avatar, link?: number): void
  stand(av: Avatar): void
  touch(av: Avatar, link?: number): void
  dialogs(av: Avatar): { script: string; message: string; buttons: string[] }[]
  last(av: Avatar): { script: string; message: string; buttons: string[] }
  click(av: Avatar, button: string): void
  playing(av: Avatar): string[]
  settle(ms?: number): void
}

function wrap(world: World, linkset: Linkset): Obj {
  const scripts = (): Script[] => linkset.allScripts()
  const byName = (name: string) => {
    const s = scripts().find((x) => x.scriptName === name)
    if (!s) throw new Error(`no script ${name}`)
    return s
  }
  const allDialogs = (av: Avatar) => {
    const out: { script: string; message: string; buttons: string[]; at: number; idx: number }[] = []
    for (const s of scripts()) {
      s.dialogs.forEach((d, idx) => {
        if (d.agent.toLowerCase() === av.key) out.push({ script: s.scriptName, message: d.message, buttons: [...d.buttons], at: (d as { time?: number }).time ?? 0, idx })
      })
    }
    return out
  }
  // dialog order across scripts: record a global sequence as they appear
  const order: { script: string; idx: number }[] = []
  const sync = () => {
    for (const s of scripts()) {
      for (let i = 0; i < s.dialogs.length; i++) {
        if (!order.some((o) => o.script === s.scriptName && o.idx === i)) order.push({ script: s.scriptName, idx: i })
      }
    }
  }
  const o: Obj = {
    linkset,
    script: byName,
    settle(ms = 1_000) {
      linkset.advanceTime(ms)
      sync()
    },
    sit(av, link) {
      const wa = world.avatars.find((a) => a.key === av.key)!
      const prim = link !== undefined ? linkset.prims[link - 1]! : (linkset.prims.find((p) => p.params.sitTarget.enabled && !world.avatars.some((a) => a.sittingOn === p)) ?? linkset.prims[0]!)
      if (!world.sitAvatar(wa, prim)) throw new Error('refused to seat')
      o.settle()
    },
    stand(av) {
      world.standAvatar(world.avatars.find((a) => a.key === av.key)!)
      o.settle()
    },
    touch(av, link = 1) {
      linkset.touch(linkset.prims[link - 1]!.linkNumber, { avatar: { key: av.key, name: av.name } })
      o.settle()
    },
    dialogs(av) {
      sync()
      const mine = allDialogs(av)
      return order
        .map((x) => mine.find((d) => d.script === x.script && d.idx === x.idx))
        .filter((d): d is NonNullable<typeof d> => !!d)
    },
    last(av) {
      const d = o.dialogs(av).at(-1)
      if (!d) throw new Error(`no dialog for ${av.name}`)
      return d
    },
    click(av, button) {
      const d = o.last(av)
      if (!d.buttons.includes(button)) throw new Error(`no button ${button}: ${JSON.stringify(d.buttons)}`)
      const s = byName(d.script)
      s.answerDialog(button, { name: av.name })
      // the answer, the llDialog forced delay of the next menu (1 s), then 1 s more
      o.settle(2_500)
    },
    playing(av) {
      const keys = new Set(scripts()[0]!.getPlayingAnimations(av.key))
      return linkset.prims[0]!.inventory.filter((i) => i.type === 20 && keys.has(i.key)).map((i) => i.name)
    },
  }
  sync()
  return o
}

/**
 * Take the furniture into its owner's inventory and rez it again, as `newOwner` (a gift or a
 * sale of a copy) or as the same owner.
 */
function takeAndRez(world: World, linkset: Linkset, newOwner = linkset.owner): Obj {
  const obj = takeAndRezObject(world, linkset, newOwner)
  const o = wrap(world, obj)
  o.settle(3_000)
  return o
}

/**
 * Shift-copy the furniture (the viewer's Duplicate). The copy's prims have new keys, so its scripts
 * draw their own random numbers (rezless seeds each script from its prim's key and its name), as
 * each copy does in Second Life.
 */
function duplicate(world: World, linkset: Linkset, offset = { x: 2, y: 0, z: 0 }): Obj {
  const copy = linkset.duplicate(offset, { startScripts: false })
  copy.startAll()
  const o = wrap(world, copy)
  o.settle(3_000)
  return o
}

/** The owner sells the original in place (For Sale: Original) or deeds it: changed(CHANGED_OWNER), no rez. */
function changeOwnerInPlace(linkset: Linkset, newOwner: string) {
  linkset.owner = newOwner
  for (const s of linkset.allScripts()) if (s.running) s.fire('changed', { changes: CHANGED_OWNER })
  linkset.advanceTime(2_000)
}

const card = (...poses: string[]) =>
  ['SITTER 0', ...poses.map((p, i) => `POSE ${p}|anim${i + 1}`), ...poses.map((p, i) => `{${p}}<0,0,${0.5 + i * 0.1}><0,0,0>`)].join('\n')

async function chair(extra: string[] = [], opts: { notecards?: Record<string, string>; objects?: Record<string, string[]>; prims?: number } = {}) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', ...extra],
    notecards: opts.notecards ?? { LSpos: card('Sit1', 'Sit2') },
    animations: ['anim1', 'anim2', 'anim3'],
    ...(opts.objects ? { objects: opts.objects } : {}),
    ...(opts.prims ? { prims: opts.prims } : {}),
  })
  f.start()
  return f
}

// ---------------------------------------------------------------------------

describe('taken into inventory and rezzed again', () => {
  it('a chair taken with someone on it stands them; rezzed again, the next sitter gets pose and menu', async () => {
    const f = await chair()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(f.playing(alice)).toEqual(['anim2'])
    const o = takeAndRez(f.world, f.linkset)
    // the take stood Alice up and her pose stopped with the object (rezless 0.21, as in Second Life)
    expect(f.playing(alice)).toEqual([])
    expect(o.playing(alice)).toEqual([])
    o.sit(alice)
    expect(o.playing(alice)).toEqual(['anim1'])
    expect(o.last(alice).buttons).toEqual(expect.arrayContaining(['Sit1', 'Sit2']))
    o.click(alice, 'Sit2')
    expect(o.playing(alice)).toEqual(['anim2'])
    o.stand(alice)
    expect(o.playing(alice)).toEqual([])
  })
})

describe('the furniture taken or deleted while someone sits', () => {
  // Second Life stops the animations an object's scripts started 0.2-0.3 s after the object is taken,
  // deleted, or detached (rezless 0.21 models it): no script of the furniture is left to stop them.
  const CARD = 'SITTER 0\nPOSE Sit1|anim1\nANIM Sit1|smile|-\n{Sit1}<0,0,0.5><0,0,0>'
  async function seated() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]faces'],
      notecards: { LSpos: CARD },
      animations: ['anim1', 'smile', 'LShipfix'],
    })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(2_000)
    expect(f.playing(alice).sort()).toEqual(['LShipfix', 'anim1', 'smile'])
    return { f, alice }
  }

  it('taken: the sitter stands, and the pose, the expression and the hip fix stop a quarter second later', async () => {
    const { f, alice } = await seated()
    const take = f.world.attemptAvatarTake(f.world.avatarByKey(OWNER)!, f.prims[0]!)
    expect(take.status).toBe('taken')
    expect(f.linkset.sitters()).toEqual([])
    expect(f.playing(alice).sort()).toEqual(['LShipfix', 'anim1', 'smile']) // not yet
    f.advance(300)
    expect(f.playing(alice)).toEqual([])
  })

  it('deleted: the sitter stands, and every animation the furniture started stops a quarter second later', async () => {
    const { f, alice } = await seated()
    f.linkset.remove(true)
    expect(f.world.avatarByKey(alice.key)!.sittingOn).toBeFalsy()
    f.advance(300)
    expect(f.playing(alice)).toEqual([])
    // the avatar can sit on other furniture afterwards: nothing is left playing for it to fight
    expect(f.playingBuiltIn(alice)).not.toContain('sit')
  })
})

describe('taken into inventory and rezzed again: linkset data', () => {
  const records = (l: Linkset) => Object.fromEntries([...l.linksetData].filter(([k]) => k.startsWith('LSsit:')).map(([k, v]) => [k, v.value]))

  it('the seat records and a creator\'s own data go with the object; rezzed again, two new sitters get both seats', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1'],
      prims: 2,
      notecards: { LSpos: 'SITTER 0\nPOSE Sit|anim1\n{Sit}<0,0,0.5><0,0,0>\nSITTER 1\nPOSE Sit|anim2\n{Sit}<1,0,0.5><0,0,0>' },
      animations: ['anim1', 'anim2'],
      linksetData: { 'creator:serial': 'A-0001', 'creator:secret': { value: 'hidden', password: 'pw' } },
    })
    f.start()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    expect(records(f.linkset)).toEqual({ 'LSsit:1:0': alice.key, 'LSsit:1:1': bob.key })
    const o = takeAndRez(f.world, f.linkset)
    // the avatars named in the records were stood up by the take: their records are gone
    expect(records(o.linkset)).toEqual({})
    expect(o.linkset.linksetData.get('creator:serial')?.value).toBe('A-0001')
    expect(o.linkset.linksetData.get('creator:secret')).toMatchObject({ value: 'hidden', password: 'pw' })
    const carol = f.avatar('Carol')
    o.sit(carol)
    o.sit(bob)
    expect([o.playing(carol), o.playing(bob)]).toEqual([['anim1'], ['anim2']])
    expect(records(o.linkset)).toEqual({ 'LSsit:1:0': carol.key, 'LSsit:1:1': bob.key })
  })
})

const PROPCARD = `${card('Sit1', 'Sit2')}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`
const BALL = { ball: ['[LS]object'] }
const balls = (world: World) => world.linksets.filter((l) => !l.dead && l.prims[0]!.name === 'ball')

describe('props when the furniture is taken, copied or reset', () => {
  it('a prop out when the furniture is taken dies; rezzed again, the prop pose rezzes one prop, removed on stand', async () => {
    const f = await chair(['[LS]plugins'], { notecards: { LSpos: PROPCARD }, objects: BALL })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(balls(f.world)).toHaveLength(1)
    const o = takeAndRez(f.world, f.linkset)
    o.settle(12_000) // the prop's 10 s "rezzer gone" watchdog
    expect(balls(f.world)).toHaveLength(0)
    o.sit(alice)
    o.click(alice, 'Sit2')
    o.settle(2_000)
    expect(balls(f.world)).toHaveLength(1)
    o.stand(alice)
    o.settle(2_000)
    expect(balls(f.world)).toHaveLength(0)
  })

  it('a prop the owner deleted by hand is rezzed again the next time its pose is chosen', async () => {
    const f = await chair(['[LS]plugins'], { notecards: { LSpos: PROPCARD }, objects: BALL })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    balls(f.world)[0]!.remove() // deleted in the viewer: no DEREZ said
    f.click(alice, 'Sit1')
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(balls(f.world)).toHaveLength(1)
  })

  it('shift-copied while someone sits: each copy runs on its own (poses, menus, props)', async () => {
    const f = await chair(['[LS]plugins'], { notecards: { LSpos: PROPCARD }, objects: BALL })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    const copy = duplicate(f.world, f.linkset)
    expect(f.playing(alice)).toEqual(['anim2'])
    copy.sit(bob)
    expect(copy.playing(bob)).toEqual(['anim1'])
    expect(copy.last(bob).buttons).toEqual(expect.arrayContaining(['Sit1', 'Sit2']))
    copy.click(bob, 'Sit2')
    copy.settle(2_000)
    expect(balls(f.world)).toHaveLength(2)
    // Alice stands up from the original: her prop goes, Bob's stays
    f.stand(alice)
    f.settle(2_000)
    expect(balls(f.world)).toHaveLength(1)
    expect(copy.playing(bob)).toEqual(['anim2'])
    copy.stand(bob)
    copy.settle(2_000)
    expect(balls(f.world)).toHaveLength(0)
  })

  // FIXED: [LS]plugins picked a new random prop channel when it started, so a prop already out
  // kept listening on the old one and nothing removed it after the owner reset the scripts
  // (the furniture still existed, so the prop's "rezzer gone" watchdog never fired either).
  // The channel is now derived from the prim's key: the same across resets (same range,
  // still carried in the start parameter, so LSL [AV]object props work as before).
  it('a prop out when the owner resets [LS]plugins is still removed when its sitter stands', async () => {
    const f = await chair(['[LS]plugins'], { notecards: { LSpos: PROPCARD }, objects: BALL })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(balls(f.world)).toHaveLength(1)
    f.script('[LS]plugins').reset()
    f.settle(3_000)
    f.stand(alice)
    f.settle(15_000)
    expect(balls(f.world)).toHaveLength(0)
  })
})

describe('two pieces of furniture of one owner in a region', () => {
  // FIXED: [LS]object obeyed any REM_ command heard on its channel (one of 9000), from any
  // object, so two pieces of furniture in a region that drew the same channel removed each
  // other's props. [LS]object now obeys REM_* only from the object that rezzed it (any prim
  // of it; the LSL [AV]prop also says them from the prim that rezzed). Note: since the prop
  // channel is derived from the prim's key (see above), this copy no longer draws the same
  // channel as the original; plugins/object.test.ts checks REM_* from another object on the
  // same channel directly.
  it('a second chair that drew the same prop channel does not remove the first chair’s prop', async () => {
    const f = await chair(['[LS]plugins'], { notecards: { LSpos: PROPCARD }, objects: BALL })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    const copy = duplicate(f.world, f.linkset, { x: 30, y: 0, z: 0 })
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    const alicesBall = balls(f.world)[0]!
    copy.sit(bob)
    copy.click(bob, 'Sit2')
    copy.settle(2_000)
    expect(balls(f.world)).toHaveLength(2)
    expect(alicesBall.dead).toBe(false)
  })
})

const SECURE_CARD = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,0>`
const RECEIVER = 'update receiver (auto removing)'

/** An avatar says something in chat on a channel. */
function chat(world: World, linkset: Linkset, av: Avatar, channel: number, message: string) {
  world.sendAvatarChat(world.avatars.find((a) => a.key === av.key)!, channel, message)
  linkset.advanceTime(2_000)
}
const hasScript = (linkset: Linkset, name: string) => linkset.prims[0]!.scripts.some((s) => s.scriptName === name && !s.dead)

describe('given or sold to another owner', () => {
  async function shopChair() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]adjuster', '[LS]root-security', RECEIVER],
      notecards: { LSpos: SECURE_CARD },
      animations: ['anim1', 'anim2'],
    })
    f.start()
    return f
  }

  it('a copy rezzed by its buyer: the buyer owns the setup tool, the security menu and the menus; the update receiver is gone', async () => {
    const f = await shopChair()
    const buyer = f.avatar('Buyer')
    expect(f.printed('[LS]adjuster').join('\n')).toContain('is a setup tool') // creator's notice
    const o = takeAndRez(f.world, f.linkset, buyer.key)
    expect(hasScript(o.linkset, RECEIVER)).toBe(false)
    expect([...o.script('[LS]adjuster').printed].join('\n')).toContain('You can use it to adjust') // customer's notice
    // the buyer sits and changes the security
    o.sit(buyer)
    expect(o.playing(buyer)).toEqual(['anim1'])
    o.touch(buyer)
    o.click(buyer, '[ADJUST]')
    o.click(buyer, '[SECURITY]')
    expect(o.last(buyer).buttons).toEqual(expect.arrayContaining(['Sit', 'Menu']))
    o.click(buyer, 'Menu')
    o.click(buyer, 'OWNER')
    expect(o.last(buyer).message).toContain('Menu access: OWNER')
    // the creator is now someone else: no menu for her
    o.sit(owner)
    o.touch(owner)
    expect(o.last(owner).message).toContain('Menu access is set to: OWNER')
    // the buyer's /5 cleanup removes the setup tool
    chat(f.world, o.linkset, buyer, 5, 'cleanup')
    expect(hasScript(o.linkset, '[LS]adjuster')).toBe(false)
  })

  it('sold in place (Original): the update receiver deletes itself and the new owner gets the security menu', async () => {
    const f = await shopChair()
    const buyer = f.avatar('Buyer')
    changeOwnerInPlace(f.linkset, buyer.key)
    expect(hasScript(f.linkset, RECEIVER)).toBe(false)
    const o = wrap(f.world, f.linkset)
    o.sit(buyer)
    o.touch(buyer)
    o.click(buyer, '[ADJUST]')
    o.click(buyer, '[SECURITY]')
    expect(o.last(buyer).buttons).toEqual(expect.arrayContaining(['Sit', 'Menu']))
    o.click(buyer, 'Sit')
    o.click(buyer, 'OWNER')
    expect(o.last(buyer).message).toContain('Sit access: OWNER')
  })

  // FIXED: [LS]adjuster resets on CHANGED_OWNER, as on rez. Was:
  // An object sold "Original" (or bought from a vendor that hands over the rezzed object)
  // changes owner where it stands: changed(CHANGED_OWNER), no on_rez. [LS]adjuster opened its
  // chat listen (/5 cleanup, /5 helper, /5 targets) for the owner's key at start and never
  // reopens it: the new owner's commands are ignored until a reset or a take and rez, while
  // the seller, standing nearby, can still type /5 cleanup and delete the setup tool and the
  // helper object from furniture they no longer own.
  //   Cause: [LS]adjuster.luau init() line ~1024 ll.Listen(chat_channel, "", ll.GetOwner(), "");
  //   changed handler (line ~783) ignores CHANGED_OWNER.
  //   Upstream: same ([AV]adjuster: llListen in state_entry, reset only on_rez).
  //   Severity: low (workaround: take and rez, or reset scripts). The old owner being able to
  //   delete the setup tool and helper from an object they sold is the worse half.
  //   Suggested fix: reset (or reopen the listen) on CHANGED_OWNER, as on_rez does.
  //   Compatibility: none.
  it('sold in place: the new owner’s /5 cleanup removes the setup tool, the old owner’s does nothing (regression: the listen kept the old owner)', async () => {
    const f = await shopChair()
    const buyer = f.avatar('Buyer')
    changeOwnerInPlace(f.linkset, buyer.key)
    chat(f.world, f.linkset, owner, 5, 'cleanup') // the seller, standing nearby
    expect(hasScript(f.linkset, '[LS]adjuster')).toBe(true)
    chat(f.world, f.linkset, buyer, 5, 'cleanup')
    expect(hasScript(f.linkset, '[LS]adjuster')).toBe(false)
  })
})

describe('deeded to a group', () => {
  it('a chair deeded to a group still seats, poses and rezzes and removes its props', async () => {
    const f = await chair(['[LS]plugins'], { notecards: { LSpos: PROPCARD }, objects: BALL })
    changeOwnerInPlace(f.linkset, GROUP)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    const out = balls(f.world)
    expect(out).toHaveLength(1)
    expect(out[0]!.owner).toBe(GROUP) // props of a group-owned object belong to the group
    f.stand(alice)
    f.settle(2_000)
    expect(balls(f.world)).toHaveLength(0)
  })

  for (const access of ['GROUP', 'OWNER']) {
    it(`Sit access ${access}, set before deeding: ${access === 'GROUP' ? 'the group may sit' : 'nobody may sit, not even the old owner'}`, async () => {
      const f = await chair(['[LS]root-security'])
      f.setGroup(GROUP)
      f.sit(owner)
      f.touch(owner)
      for (const b of ['[ADJUST]', '[SECURITY]', 'Sit', access]) f.click(owner, b)
      f.stand(owner)
      changeOwnerInPlace(f.linkset, GROUP)
      const alice = f.avatar('Alice')
      const bob = f.avatar('Bob')
      f.wearTag(owner, GROUP)
      f.wearTag(alice, GROUP)
      f.wearTag(bob, OTHER_GROUP)
      const stays = (av: Avatar) => {
        f.sit(av)
        f.settle(3_000)
        const on = f.seated.some((a) => a.key === av.key)
        if (on) f.stand(av)
        return on
      }
      expect([owner, alice, bob].map(stays)).toEqual([access === 'GROUP', access === 'GROUP', false])
    })
  }
})

describe('linking, unlinking and leaving while seated', () => {
  const COUPLE = `SITTER 0
POSE Sit1|anim1
{Sit1}<0,0.3,0.5><0,0,0>
SITTER 1
POSE Sit1|anim2
{Sit1}<0,-0.3,0.5><0,0,0>`

  async function couch(extra: string[] = []) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', ...extra],
      prims: 2,
      notecards: { LSpos: COUPLE },
      animations: ['anim1', 'anim2'],
    })
    f.start()
    return f
  }

  it('the owner links a prim to the couch while two sit: both keep their poses, and stand normally', async () => {
    const f = await couch()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.playing(bob)).toEqual(['anim2'])
    const extra = await loadLinkset({ world: f.world, region: REGION, owner: OWNER, position: { x: 129, y: 128, z: 25 }, prims: [{ name: 'Cushion', scripts: [] }] })
    f.linkset.absorb(extra.linkset)
    f.settle(3_000)
    expect(f.linkset.prims).toHaveLength(3)
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.playing(bob)).toEqual(['anim2'])
    f.stand(alice)
    f.stand(bob)
    expect(f.playing(alice)).toEqual([])
    expect(f.playing(bob)).toEqual([])
    // and the couch still seats two
    f.sit(bob)
    f.sit(alice)
    expect(f.playing(bob)).toEqual(['anim1'])
    expect(f.playing(alice)).toEqual(['anim2'])
  })

  it('a prim unlinked while two sit stands both; the couch with one prim still seats one with a pose', async () => {
    const f = await couch()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.linkset.breakOff(f.prims[1]!)
    f.settle(3_000)
    expect(f.seated).toHaveLength(0)
    expect(f.playing(alice)).toEqual([])
    expect(f.playing(bob)).toEqual([])
    f.sit(alice)
    f.settle(2_000) // the owner's "not enough prims" dialog (llDialog: 1 s forced delay) comes first
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('a sitter who teleports away frees the seat and their prop goes', async () => {
    const f = await chair(['[LS]plugins'], { notecards: { LSpos: PROPCARD }, objects: BALL })
    f.world.addRegion('Far', { x: 2048, y: 0 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(balls(f.world)).toHaveLength(1)
    f.world.teleportAvatar(f.world.avatars.find((a) => a.key === alice.key)!, { x: 2048 + 128, y: 128, z: 30 })
    f.settle(3_000)
    expect(f.seated).toHaveLength(0)
    expect(balls(f.world)).toHaveLength(0)
    f.sit(bob)
    expect(f.playing(bob)).toEqual(['anim1'])
    expect(f.lastDialog(bob).buttons).toEqual(expect.arrayContaining(['Sit1', 'Sit2']))
  })
})

describe('sequences and notecards over a take or a rename', () => {
  it('a sequence running when the furniture is taken does not drive the next sitter after the rez', async () => {
    const f = await chair(['[LS]plugins'], {
      notecards: { LSpos: `${card('Sit1', 'Sit2', 'Sit3')}\nSEQUENCE Scene`, '[LS]sequence_settings': 'SEQUENCE Scene\nPLAY Sit2\nWAIT 4\nPLAY Sit3\nWAIT 4' },
    })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Scene')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    const o = takeAndRez(f.world, f.linkset)
    const bob = f.avatar('Bob')
    o.sit(bob)
    expect(o.playing(bob)).toEqual(['anim1'])
    o.settle(10_000) // two sequence steps later
    expect(o.playing(bob)).toEqual(['anim1'])
  })

  it('LSpos renamed to AVpos while someone sits: the poses reload from AVpos and the sitter keeps a pose', async () => {
    const f = await chair()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.prims[0]!.renameInventory('LSpos', 'AVpos')
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['anim1'])
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['Sit1', 'Sit2']))
    f.click(alice, 'Sit2')
    expect(f.playing(alice)).toEqual(['anim2'])
  })
})
