// LuaSitter1 LShelper-script: rezzed by LSadjuster or by hand, labels, POS, DONE / DONEA, SWAP, hover text.
import { describe, it, expect } from 'vitest'
import type { Script } from '@rezless/vitest'
import { buildFurniture, LS1_SCRIPTS, LS1, OWNER } from '../../helpers/furniture.js'
import type { Avatar, Furniture } from '../../helpers/furniture.js'
import { CARD, owner, sources } from './_helpers.js'

/**
 * Furniture in helper mode with a SYNC: two helpers, "LShelper 0" and "LShelper 1",
 * nobody on them. The owner enters helper mode (LSadjuster stands it up), sits on
 * helper 0, chooses the SYNC from its menu (rezzing helper 1) and stands up again.
 */
async function twoHelpers() {
  const f = await buildFurniture({
    sources,
    scripts: ['LSsit', 'LSsit 1', 'LSadjuster'],
    prims: 2,
    notecards: { LSpos: CARD },
    animations: ['anim1', 'anim2'],
    objects: { LShelper: ['LShelper-script'] },
  })
  f.start()
  f.settle(5_000)
  f.sit(owner)
  f.touch(owner)
  f.click(owner, '[ADJUST]')
  f.click(owner, '[HELPER]')
  f.settle(3_000)
  const wa = f.world.avatars.find((a) => a.key === OWNER)!
  if (!f.world.sitAvatar(wa, helperObject(f, 0).prims[0]!)) throw new Error('rezless refused the sit')
  f.settle(2_000)
  f.script('LSsit').grantPermissions() // the owner is not on the furniture: a permission dialog
  f.settle(2_000)
  helperObject(f, 0).touch(1, { avatar: { key: OWNER, name: owner.name } })
  f.settle()
  f.click(owner, 'Hug')
  f.settle(3_000)
  f.world.standAvatar(wa)
  f.settle(2_000)
  return f
}

const helperObject = (f: Furniture, n: number) => f.rezzed().find((l) => l.prims[0]!.name === `LShelper ${n}`)!

const helperScript = (f: Furniture, n: number): Script => helperObject(f, n).allScripts()[0]!

const channelOf = (s: Script) => s.listens.find((l) => l.active)!.channel

/** Chat on the adjuster channel, as from the furniture (same owner) or another sender. */
function tell(f: Furniture, s: Script, message: string, from = f.prims[0]!.key) {
  s.deliverChat({ channel: channelOf(s), name: 'Furniture', key: from, message })
  f.settle()
}

function sitOn(f: Furniture, av: Avatar, n: number) {
  const wa = f.world.avatars.find((a) => a.key === av.key)!
  if (!f.world.sitAvatar(wa, helperObject(f, n).prims[0]!)) throw new Error('rezless refused the sit')
  f.settle(2_000)
}

const INSTRUCTIONS = 'Please see instructions for using the LShelper.'

// LShelper-script
const HCARD = `SITTER 0
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>`

describe('LuaSitter1 LShelper-script rezzed by LSadjuster', () => {
  it('names, colours and sizes itself after its sitter number, with a hover text', async () => {
    const f = await twoHelpers()
    const h1 = helperObject(f, 1).prims[0]!
    // 1 cm smaller per sitter number. (A helper not made by the script's creator keeps
    // its own size, here rezless' default 0.5 m; the original helper is 0.2 x 0.2 x 3.5 m.)
    expect(h1.params.size.z).toBeCloseTo(0.49, 5)
    expect(helperObject(f, 0).prims[0]!.params.size.z).toBeCloseTo(0.5, 5)
    expect(h1.params.faces[0]!.color).toEqual({ x: 0.5, y: 1, z: 1 }) // the second colour
    expect(h1.params.faces[0]!.alpha).toBeCloseTo(0.4, 5)
    const text = helperScript(f, 1).callsOf('llSetLinkPrimitiveParamsFast')
      .map((c) => c.args[1] as unknown[]).filter((r) => r[0] === 26) // PRIM_TEXT
      .at(-1)!
    expect(text[1]).toBe('SITTER 1\n▽\n ')
    expect(helperScript(f, 0).chat.map((c) => c.text)).toContain('REG|0')
  })

  it('POS moves it to the position and rotation given, also farther than 10 m', async () => {
    const f = await twoHelpers()
    const s = helperScript(f, 0)
    tell(f, s, 'POS|0|<128, 150, 25.5>|<0, 0, 0.70711, 0.70711>')
    const prim = helperObject(f, 0).prims[0]!
    expect(prim.params.position).toEqual({ x: 128, y: 150, z: 25.5 })
    expect(prim.params.rotation.z).toBeCloseTo(0.70711, 4)
    expect(helperObject(f, 1).prims[0]!.params.position).toEqual({ x: 129, y: 128, z: 25.5 }) // the other stays
  })

  it('DONE removes only the helper with that number; DONEA removes every helper', async () => {
    const f = await twoHelpers()
    const s = helperScript(f, 0)
    tell(f, s, 'DONE|1')
    expect(s.dead).toBe(false)
    tell(f, s, 'DONE|0')
    expect(s.dead).toBe(true)
    const s1 = helperScript(f, 1)
    tell(f, s1, 'DONEA')
    expect(f.rezzed()).toHaveLength(0)
  })

  it('ignores commands from objects of other owners', async () => {
    const f = await twoHelpers()
    const s = helperScript(f, 0)
    tell(f, s, 'DONEA', f.avatar('Mallory').key)
    expect(s.dead).toBe(false)
    tell(f, s, 'POS|0|<130, 130, 30>|<0, 0, 0, 1>', f.avatar('Mallory').key)
    expect(helperObject(f, 0).prims[0]!.params.position).toEqual({ x: 128, y: 128, z: 25.5 })
  })

  it('SWAP gives the two helpers each other\'s number', async () => {
    const f = await twoHelpers()
    const h0 = helperObject(f, 0)
    const h1 = helperObject(f, 1)
    tell(f, h0.allScripts()[0]!, 'SWAP|1|0')
    tell(f, h1.allScripts()[0]!, 'SWAP|1|0')
    expect(h0.prims[0]!.name).toBe('LShelper 1')
    expect(h1.prims[0]!.name).toBe('LShelper 0')
    expect(h1.allScripts()[0]!.chat.map((c) => c.text)).toContain('REG|0') // registers again
  })

  it('an avatar sitting on it is reported (ANIMA) and its sit animation is stopped', async () => {
    const f = await twoHelpers()
    const alice = f.avatar('Alice')
    sitOn(f, alice, 1)
    const s = helperScript(f, 1)
    expect(s.chat.map((c) => c.text)).toContain(`ANIMA|1|${alice.key}`)
    expect(s.permissionRequests.at(-1)!.agent).toBe(alice.key) // granted: she sits on the helper
    expect(s.callsOf('llStopAnimation').map((c) => String(c.args[0]))).toContain('sit')
  })

  it('DONEA with an avatar on it stops the avatar\'s animations and reports GETUP first', async () => {
    const f = await twoHelpers()
    const alice = f.avatar('Alice')
    sitOn(f, alice, 1)
    const s = helperScript(f, 1)
    f.script('LSsit 1').grantPermissions() // the adjuster gave her sitter 1's pose
    f.settle(2_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    tell(f, s, 'DONEA')
    expect(s.chat.map((c) => c.text)).toContain(`GETUP|1|${alice.key}`)
    expect(s.callsOf('llStopAnimation').map((c) => String(c.args[0]))).toContain(f.itemKey('anim2'))
    expect(s.dead).toBe(true)
  })

  it('deletes itself after 7 days', async () => {
    const f = await twoHelpers()
    const s = helperScript(f, 0)
    f.advance(600_000_000) // nearly 7 days (604800 s)
    expect(s.dead).toBe(false)
    f.advance(10_000_000)
    expect(s.dead).toBe(true)
  })
})

describe('LuaSitter1 LShelper-script rezzed by hand', () => {
  async function handRezzed() {
    const f = await buildFurniture({ sources, scripts: ['LShelper-script'] })
    f.start()
    f.script('LShelper-script').fire('on_rez', { start_param: 0 })
    f.settle()
    return f
  }

  it('touching it gives the instructions', async () => {
    const f = await handRezzed()
    const alice = f.avatar('Alice')
    f.touch(alice)
    f.settle(2_000)
    expect(f.script('LShelper-script').callsOf('llInstantMessage').map((c) => c.args.map(String))).toEqual([[alice.key, INSTRUCTIONS]])
  })

  it('an avatar sitting on it gets the instructions and is unseated', async () => {
    const f = await handRezzed()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(3_000)
    const s = f.script('LShelper-script')
    expect(s.callsOf('llInstantMessage').map((c) => String(c.args[1]))).toEqual([INSTRUCTIONS])
    expect(s.callsOf('llUnSit').map((c) => String(c.args[0]))).toEqual([alice.key])
  })

  it('shrinks to a ball when it is the original helper (made by the script\'s creator)', async () => {
    // the prim and the script made by the same creator (the owner)
    const f = await buildFurniture({ sources, scripts: ['LShelper-script'], scriptCreator: OWNER })
    const s = f.script('LShelper-script')
    f.start()
    s.fire('on_rez', { start_param: 0 })
    f.settle()
    const size = f.prims[0]!.params.size
    expect([size.x, size.y, size.z].map((v) => Math.round(v * 1000) / 1000)).toEqual([0.2, 0.2, 0.2])
  })

  it('warns its creator when it is not set to "Anyone Can Move"', async () => {
    const f = await buildFurniture({ sources, scripts: ['LShelper-script'], scriptCreator: OWNER })
    const s = f.script('LShelper-script')
    s.mock('llGetObjectPermMask', () => 0)
    f.start()
    expect(f.printed('LShelper-script')).toContain("WARNING! LShelper should be set to 'Anyone Can Move'")
  })
})

describe('LuaSitter1 LShelper-script: hover text, POS and touches', () => {
  const sources = {
    ...LS1_SCRIPTS,
    'LShelper-script': LS1 + 'LShelper-script.luau',
    'LSsittarget-add': LS1 + 'LSsittarget-add.luau',
  }

  async function oneHelper() {
    const f = await buildFurniture({
      sources,
      scripts: ['LSsit', 'LSadjuster'],
      notecards: { LSpos: HCARD },
      animations: ['anim1'],
      objects: { LShelper: ['LShelper-script'] },
    })
    f.start()
    f.settle(5_000)
    f.sit(owner)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    return f
  }
  const helperObject = (f: Furniture) => f.rezzed().find((l) => l.prims[0]!.name.startsWith('LShelper'))!
  const helper = (f: Furniture): Script => helperObject(f).allScripts()[0]!
  const channelOf = (s: Script) => s.listens.find((l) => l.active)!.channel
  function tell(f: Furniture, s: Script, message: string) {
    s.deliverChat({ channel: channelOf(s), name: 'Furniture', key: f.prims[0]!.key, message })
    f.settle()
  }
  const hoverTexts = (s: Script) => s.callsOf('llSetLinkPrimitiveParamsFast')
    .filter((c) => (c.args[1] as unknown[])[0] === 26) // PRIM_TEXT
    .map((c) => ({ link: c.args[0] as number, text: (c.args[1] as unknown[])[1] as string }))

  it('a helper of several prims shows its hover text on link 2, raised; with an avatar on it, on itself', async () => {
    const f = await oneHelper()
    const s = helper(f)
    const alice = f.avatar('Alice')
    // a two-prim helper: link 2 is a prim
    s.mock('llGetNumberOfPrims', () => 2)
    tell(f, s, 'POS|0|<128, 128, 26>|<0, 0, 0, 1>')
    expect(hoverTexts(s).at(-1)).toEqual({ link: 2, text: 'SITTER 0\n▽\n \n \n \n \n \n \n \n \n ' })
    // a one-prim helper with an avatar sitting on it: link 2 is the avatar
    s.mock('llGetLinkKey', (_ctx, args) => (args[0] === 2 ? alice.key : f.prims[0]!.key))
    tell(f, s, 'POS|0|<128, 128, 26.5>|<0, 0, 0, 1>')
    expect(hoverTexts(s).at(-1)).toEqual({ link: 0, text: 'SITTER 0\n▽' })
  })

  it('POS repeats the move in 10 m steps when one move does not reach the place', async () => {
    const f = await oneHelper()
    const s = helper(f)
    // in Second Life a prim moves at most 10 m per PRIM_POSITION: pretend it stayed put
    s.mock('llGetPos', () => ({ x: 128, y: 128, z: 25.5 }))
    tell(f, s, 'POS|0|<128, 153, 25.5>|<0, 0, 0, 1>')
    const rules = s.callsOf('llSetLinkPrimitiveParamsFast').map((c) => c.args[1] as unknown[]).at(-2)!
    // 25 m: three PRIM_POSITION (6) rules
    expect(rules.filter((r) => r === 6)).toHaveLength(3)
    expect(rules).toHaveLength(6)
  })

  it('reads numbers and vectors as LSL casts: hex sitter numbers, unreadable POS values', async () => {
    const f = await oneHelper()
    const s = helper(f)
    tell(f, s, 'POS|0|junk|junk')
    const rules = s.callsOf('llSetLinkPrimitiveParamsFast').map((c) => c.args[1] as unknown[])
      .filter((r) => r[0] === 6 && r[2] === 8).at(-1)! // PRIM_POSITION, ..., PRIM_ROTATION
    expect(rules[1]).toEqual({ x: 0, y: 0, z: 0 }) // ZERO_VECTOR
    expect(rules[3]).toEqual({ x: 0, y: 0, z: 0, s: 1 }) // ZERO_ROTATION
    tell(f, s, 'DONE|0x1') // sitter 1: not this helper
    expect(s.dead).toBe(false)
    tell(f, s, 'DONE|0x0')
    expect(s.dead).toBe(true)
  })

  it('a touch from someone else while an avatar sits on it is ignored; a refused permission stops nothing', async () => {
    const f = await oneHelper()
    const s = helper(f)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    const wa = f.world.avatars.find((a) => a.key === alice.key)!
    // Second Life grants a sitter's permissions without asking; to reach the refused
    // branch, answer the request by hand
    s.autoGrantPermissions = 'none'
    if (!f.world.sitAvatar(wa, helperObject(f).prims[0]!)) throw new Error('rezless refused the sit')
    f.settle(2_000)
    const said = s.chat.length
    helperObject(f).touch(1, { avatar: { key: bob.key, name: bob.name } })
    f.settle()
    expect(s.chat.slice(said)).toEqual([])
    helperObject(f).touch(1, { avatar: { key: alice.key, name: alice.name } })
    f.settle()
    expect(s.chat.slice(said).map((c) => c.text)).toEqual([`MENU|0|${alice.key}`])
    s.denyPermissions()
    f.settle()
    expect(s.callsOf('llStopAnimation')).toHaveLength(0)
  })
})
