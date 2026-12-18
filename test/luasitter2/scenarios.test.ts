// LuaSitter2 end-to-end scenarios: whole pieces of furniture as a creator builds them,
// driven as a user would (sit, menu buttons, stand), checking what the user sees: the
// animations played, the chain commands whispered to the cuffs (-9119), the LockMeister
// chains drawn, the props rezzed, the dialogs and the chat.
//
// 1. A chain rack whose rings are in a prop ("Chain rings", several prims) rezzed by
//    [LS]plugins, chained by [LS]chains with PROPS 1.
// 2. The same rack with the rings linked to the furniture and LockMeister cuffs.
// 3. A freshly rezzed couples bench with many plugins: two avatars at once, SYNC, swap.
// 4. RLV with a real (minimal) relay worn by the avatar and rezless's RLV viewer.
// 5. A furniture migrated from AVsitter (AVpos, [AV] notecards) running LuaSitter.
//
// Tests marked (FIX) cover AVsitter bugs these scenarios found: two avatars seated in the
// same frame, and the expression and hip fix animations left playing after standing up.
import { describe, it, expect } from 'vitest'
import path from 'node:path'
import { loadLinkset, makeInventoryItem, InventoryType } from '@rezless/vitest'
import { buildFurniture, giveFullPermissions, LS2_SCRIPTS, LS2, OWNER, REGION } from '../helpers/furniture.js'
import type { Furniture, Avatar } from '../helpers/furniture.js'
import { errors } from './_helpers.js'

const LG = -9119
const COMM = -57841689
const LG_OBJECT_FILE = path.normalize(LS2 + 'Plugins/LScontrol/LockGuard/[LS]LockGuard-object.luau')
const LG_DEFAULT = 'size 0.12 0.12 life 1 gravity 0.3 texture d7277e78-06f4-58ae-9f7c-7499e50de18a'
const SOURCES = { ...LS2_SCRIPTS, '[LS]LockGuard-object': LG_OBJECT_FILE }

/**
 * Put an object of several prims in the furniture's root prim, as a creator drops a
 * linked prop in its contents. (The harness's `objects` option makes one-prim objects.)
 * Each prim: [name, scripts inside].
 */
async function addObject(f: Furniture, name: string, prims: [string, string[]][]) {
  const object = await loadLinkset({
    owner: OWNER,
    prims: prims.map(([primName, scripts]) => ({
      name: primName,
      scripts: scripts.map((s) => ({ name: s, source: path.normalize(SOURCES[s]!) })),
    })),
  })
  const item = makeInventoryItem({
    name,
    type: InventoryType.OBJECT,
    key: object.prims[0]!.key,
    object: object.linkset,
  })
  giveFullPermissions(item) // a creator's own prop: copy, modify and transfer for the next owner
  f.prims[0]!.placeInventory(item)
}

/** Chain commands whispered by [LS]chains to the LockGuard cuffs. */
const whispered = (f: Furniture) => f.script('[LS]chains').chat.filter((c) => c.channel === LG).map((c) => c.text)
const linkCmd = (av: Avatar, cuff: string, ring: string, params = LG_DEFAULT) =>
  `lockguard ${av.key} ${cuff} link ${ring}${params ? ' ' + params : ''}`
const unlinkCmd = (av: Avatar, cuff: string) => `lockguard ${av.key} ${cuff} unlink`
/**
 * Press a button of the pose menu. A BUTTON line with a link number (like Chains|90242)
 * sends its message and closes the menu, as in AVsitter, so the sitter touches the
 * furniture first to get the menu again when the last one was already answered.
 */
function press(f: Furniture, av: Avatar, button: string) {
  const last = f.dialogsFor(av).at(-1)
  const shown = last && f.script(last.script).dialogs.filter((d) => d.agent.toLowerCase() === av.key).at(-1) as { answered?: boolean } | undefined
  if (!shown || shown.answered) f.touch(av) // no menu open: touch the furniture for one
  f.click(av, button)
}
const propsNamed = (f: Furniture, name: string) => f.rezzed().filter((l) => l.prims[0]!.name === name)

// ---------------------------------------------------------------------------
// 1. Chain rack, rings in a prop

describe('Scenario: chain rack with the rings in a prop (PROPS 1)', () => {
  const LSPOS = `SITTER 0
POSE Stand|stand_anim
POSE Cross|cross_anim
PROP Cross|Chain rings|0|<0,0,1>|<0,0,0>
BUTTON Chains|90242
{Stand}<0,0,0.5><0,0,0>
{Cross}<0,0,0.5><0,0,0>`
  const CHAINS = `PROPS 1
CHAIN Cross|0|rightwrist,ring1,leftwrist,ring2`

  async function rack(opts: { lspos?: string; chains?: string; ringNames?: [string, string]; prims?: number } = {}) {
    const f = await buildFurniture({
      sources: SOURCES,
      scripts: ['[LS]sit', ...(opts.prims && opts.prims > 1 ? ['[LS]sit 1'] : []), '[LS]plugins', '[LS]chains'],
      prims: opts.prims ?? 1,
      notecards: { LSpos: opts.lspos ?? LSPOS, '[LS]chains_settings': opts.chains ?? CHAINS },
      animations: ['stand_anim', 'cross_anim'],
    })
    const [r1, r2] = opts.ringNames ?? ['ring1', 'ring2']
    await addObject(f, 'Chain rings', [
      ['Chain rings', ['[LS]object', '[LS]LockGuard-object']],
      [r1, []],
      [r2, []],
    ])
    f.start()
    return f
  }
  /** The rezzed "Chain rings" prop and the keys of its ring prims. */
  function ringProp(f: Furniture) {
    const all = propsNamed(f, 'Chain rings')
    expect(all).toHaveLength(1)
    const p = all[0]!
    return { prop: p, ring1: p.prims[1]!.key, ring2: p.prims[2]!.key }
  }

  it('Cross rezzes the prop, the prop names its rings, and the cuffs are chained to them', async () => {
    const f = await rack()
    expect(f.printed('[LS]chains')).toEqual([]) // no notecard problem (rings in props are not checked)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['stand_anim'])
    expect(f.rezzed()).toHaveLength(0)
    expect(whispered(f)).toEqual([])
    press(f, alice, 'Cross')
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['cross_anim'])
    const { prop, ring1, ring2 } = ringProp(f)
    // [LS]chains asked the prop for its rings, the prop answered with its ring prims
    expect(f.script('[LS]chains').chat.filter((c) => c.channel === COMM).map((c) => [c.text, c.to]))
      .toEqual([['INFORM', prop.prims[0]!.key]])
    const answer = prop.allScripts().find((s) => s.scriptName === '[LS]LockGuard-object')!
      .chat.filter((c) => c.channel === COMM).map((c) => c.text)
    // (the root prim's name "Chain rings" contains "ring" too, so it is named as well: harmless)
    expect(answer).toEqual([`ATTACHPOINTS|Chain rings|${prop.prims[0]!.key}|ring1|${ring1}|ring2|${ring2}`])
    // the cuffs waiting for the rings were linked to the prop's ring prims
    expect(whispered(f)).toEqual([linkCmd(alice, 'rightwrist', ring1), linkCmd(alice, 'leftwrist', ring2)])
  })

  it('the Chains button unlinks, and pressing it again links to the same prop rings', async () => {
    const f = await rack()
    const alice = f.avatar('Alice')
    f.sit(alice)
    press(f, alice, 'Cross')
    f.settle(3_000)
    const { ring1, ring2 } = ringProp(f)
    const menu = f.lastDialog(alice)
    expect(menu.script).toBe('[LS]sit')
    expect(menu.buttons).toContain('Chains')
    let before = whispered(f).length
    press(f, alice, 'Chains')
    expect(whispered(f).slice(before).sort()).toEqual([unlinkCmd(alice, 'leftwrist'), unlinkCmd(alice, 'rightwrist')])
    expect(propsNamed(f, 'Chain rings')).toHaveLength(1) // the prop stays
    expect(f.playing(alice)).toEqual(['cross_anim']) // the pose goes on
    before = whispered(f).length
    press(f, alice, 'Chains')
    expect(whispered(f).slice(before)).toEqual([linkCmd(alice, 'rightwrist', ring1), linkCmd(alice, 'leftwrist', ring2)])
  })

  it('a pose without the prop unlinks the cuffs and removes the prop', async () => {
    const f = await rack()
    const alice = f.avatar('Alice')
    f.sit(alice)
    press(f, alice, 'Cross')
    f.settle(3_000)
    const before = whispered(f).length
    press(f, alice, 'Stand')
    f.settle(5_000)
    expect(f.playing(alice)).toEqual(['stand_anim'])
    expect(whispered(f).slice(before).sort()).toEqual([unlinkCmd(alice, 'leftwrist'), unlinkCmd(alice, 'rightwrist')])
    expect(propsNamed(f, 'Chain rings')).toHaveLength(0)
    // back to Cross: a new prop (new keys), and the cuffs go to its rings
    press(f, alice, 'Cross')
    f.settle(3_000)
    const { ring1, ring2 } = ringProp(f)
    expect(whispered(f).slice(-2)).toEqual([linkCmd(alice, 'rightwrist', ring1), linkCmd(alice, 'leftwrist', ring2)])
  })

  it('standing up unlinks and removes the prop; chains switched off are on again for the next sitter', async () => {
    const f = await rack()
    const alice = f.avatar('Alice')
    f.sit(alice)
    press(f, alice, 'Cross')
    f.settle(3_000)
    press(f, alice, 'Chains') // off
    let before = whispered(f).length
    f.stand(alice)
    f.settle(5_000)
    expect(f.playing(alice)).toEqual([])
    expect(whispered(f).slice(before)).toEqual([]) // already unlinked by the Chains button
    expect(propsNamed(f, 'Chain rings')).toHaveLength(0)
    // Alice again: her chains are on again
    f.sit(alice)
    press(f, alice, 'Cross')
    f.settle(3_000)
    let { ring1, ring2 } = ringProp(f)
    expect(whispered(f).slice(-2)).toEqual([linkCmd(alice, 'rightwrist', ring1), linkCmd(alice, 'leftwrist', ring2)])
    // Alice stands with chains on: they are unlinked; Bob sits next and is chained
    before = whispered(f).length
    f.stand(alice)
    f.settle(5_000)
    expect(whispered(f).slice(before).sort()).toEqual([unlinkCmd(alice, 'leftwrist'), unlinkCmd(alice, 'rightwrist')])
    const bob = f.avatar('Bob')
    f.sit(bob)
    press(f, bob, 'Cross')
    f.settle(3_000)
    ;({ ring1, ring2 } = ringProp(f))
    expect(whispered(f).slice(-2)).toEqual([linkCmd(bob, 'rightwrist', ring1), linkCmd(bob, 'leftwrist', ring2)])
  })

  it('legacy TOGGLE 98|99 with "Chains On" / "Chains Off" buttons', async () => {
    const lspos = LSPOS.replace('BUTTON Chains|90242', 'BUTTON Chains On|98\nBUTTON Chains Off|99')
    const f = await rack({ lspos, chains: `${CHAINS}\nTOGGLE 98|99` })
    expect(f.printed('[LS]chains')).toEqual([])
    const alice = f.avatar('Alice')
    f.sit(alice)
    press(f, alice, 'Cross')
    f.settle(3_000)
    const { ring1, ring2 } = ringProp(f)
    let before = whispered(f).length
    press(f, alice, 'Chains Off')
    expect(whispered(f).slice(before).sort()).toEqual([unlinkCmd(alice, 'leftwrist'), unlinkCmd(alice, 'rightwrist')])
    before = whispered(f).length
    press(f, alice, 'Chains Off') // already off: nothing
    expect(whispered(f).slice(before)).toEqual([])
    press(f, alice, 'Chains On')
    expect(whispered(f).slice(before)).toEqual([linkCmd(alice, 'rightwrist', ring1), linkCmd(alice, 'leftwrist', ring2)])
    before = whispered(f).length
    press(f, alice, 'Chains On') // already on: nothing
    expect(whispered(f).slice(before)).toEqual([])
  })

  it('two sitters, each with their own prop: chains go to their own prop, and the Chains button is per sitter', async () => {
    const seat = (n: number) => `SITTER ${n}
POSE Stand|stand_anim
POSE Cross|cross_anim
PROP Cross|Chain rings|${n}|<${n},0,1>|<0,0,0>
BUTTON Chains|90242
{Stand}<${n},0,0.5><0,0,0>
{Cross}<${n},0,0.5><0,0,0>`
    const f = await rack({
      prims: 2,
      lspos: `${seat(0)}\n${seat(1)}`,
      chains: 'PROPS 1\nCHAIN Cross|*|rightwrist,ring1,leftwrist,ring2',
    })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    press(f, alice, 'Cross')
    f.settle(3_000)
    press(f, bob, 'Cross')
    f.settle(3_000)
    const props = propsNamed(f, 'Chain rings')
    expect(props).toHaveLength(2)
    // which prop is whose: the one rezzed at x = 1 m from the furniture is SITTER 1's
    const [pa, pb] = [...props].sort((p, q) => p.prims[0]!.params.position.x - q.prims[0]!.params.position.x)
    const aRings = [pa!.prims[1]!.key, pa!.prims[2]!.key]
    const bRings = [pb!.prims[1]!.key, pb!.prims[2]!.key]
    const links = whispered(f).filter((t) => t.includes(' link '))
    expect(links.filter((t) => t.includes(alice.key)).slice(-2)).toEqual([
      linkCmd(alice, 'rightwrist', aRings[0]!), linkCmd(alice, 'leftwrist', aRings[1]!)])
    expect(links.filter((t) => t.includes(bob.key)).slice(-2)).toEqual([
      linkCmd(bob, 'rightwrist', bRings[0]!), linkCmd(bob, 'leftwrist', bRings[1]!)])
    // Alice switches her chains off: Bob's stay
    const before = whispered(f).length
    press(f, alice, 'Chains')
    expect(whispered(f).slice(before).sort()).toEqual([unlinkCmd(alice, 'leftwrist'), unlinkCmd(alice, 'rightwrist')])
    // Bob stands: his prop goes, Alice's stays, Alice's chains stay off
    f.stand(bob)
    f.settle(5_000)
    expect(propsNamed(f, 'Chain rings')).toHaveLength(1)
    expect(whispered(f).slice(before).filter((t) => t.includes(alice.key) && t.includes(' link '))).toEqual([])
  })

  it('ring prims are matched by their exact name: "Ring1" / "RING2" in the prop do not answer for ring1 / ring2', async () => {
    // [LS]LockGuard-object reports every prim whose name contains "ring" in any case, but
    // [LS]chains looks a prop's rings up by the exact name of the CHAIN line (case counts,
    // and, unlike linked prims, a name that only contains it is not taken either).
    const f = await rack({ ringNames: ['Ring1', 'RING2'] })
    expect(f.printed('[LS]chains')).toEqual([]) // with PROPS 1 nothing is reported
    const alice = f.avatar('Alice')
    f.sit(alice)
    press(f, alice, 'Cross')
    f.settle(3_000)
    const { prop } = ringProp(f)
    const answer = prop.allScripts().find((s) => s.scriptName === '[LS]LockGuard-object')!
      .chat.filter((c) => c.channel === COMM).map((c) => c.text)
    expect(answer[0]).toMatch(/^ATTACHPOINTS\|Chain rings\|[-0-9a-f]+\|Ring1\|[-0-9a-f]+\|RING2\|[-0-9a-f]+$/)
    expect(whispered(f)).toEqual([]) // no chain: the names must be written alike
  })

  it('a prop ring named "ring1 left" is not found for ring1 (props need the exact name)', async () => {
    const f = await rack({ ringNames: ['ring1 left', 'ring2'] })
    const alice = f.avatar('Alice')
    f.sit(alice)
    press(f, alice, 'Cross')
    f.settle(3_000)
    const { ring2 } = ringProp(f)
    expect(whispered(f)).toEqual([linkCmd(alice, 'leftwrist', ring2)])
  })
})

// ---------------------------------------------------------------------------
// 2. Chain rack, rings linked to the furniture, LockMeister cuffs

const LM = -8888

/**
 * A LockMeister cuff worn by an avatar: answers "<wearer><code>" with "<wearer><code> ok"
 * (LMV1). It does not answer the LMV2 request, as many older cuffs do.
 */
const CUFF_SOURCE = (code: string) => `
local owner = tostring(ll.GetOwner())
ll.Listen(${LM}, "", NULL_KEY, "")
LLEvents:on("listen", function(_ch: number, _name: string, id: uuid, msg: string)
    if msg == owner .. "${code}" then
        ll.RegionSayTo(id, ${LM}, owner .. "${code} ok")
    end
end)
`

/** Put a LockMeister cuff on an avatar; returns the key of the cuff prim. */
async function wearCuff(f: Furniture, av: Avatar, code: string, point: number): Promise<string> {
  const cuff = await loadLinkset({
    world: f.world,
    region: REGION,
    owner: av.key,
    position: { x: 128, y: 126, z: 25 },
    prims: [{ name: `Cuff ${code}`, scripts: [{ name: 'lm cuff', source: { source: CUFF_SOURCE(code), filename: `lm-cuff-${code}.luau` } }] }],
  })
  cuff.linkset.attachToAvatar(av.key, point)
  cuff.linkset.startAll()
  f.settle(500)
  return cuff.prims[0]!.key
}

/** Particle chains drawn by [LS]chains: [link, target key, or "" when cleared]. */
function particles(f: Furniture): [number, string][] {
  return f.script('[LS]chains').callsOf('llLinkParticleSystem').map((c) => {
    const rules = c.args[1] as unknown[]
    for (let i = 0; i < rules.length; i += 2) if (rules[i] === 20) return [c.args[0] as number, String(rules[i + 1])]
    return [c.args[0] as number, '']
  })
}

describe('Scenario: chain rack with the rings linked to it, LockMeister cuffs', () => {
  const LSPOS = `SITTER 0
POSE Stand|stand_anim
POSE Cross|cross_anim
BUTTON Chains|90242
{Stand}<0,0,0.5><0,0,0>
{Cross}<0,0,0.5><0,0,0>`
  const CHAINS = `STYLE lockmeister|size 0.08 0.08 life 2 gravity 0.5 color 0.8 0.8 0.8
CHAIN Cross|0|rcuff,ring1,lcuff,ring2`

  it('Cross asks the cuffs, draws a chain from each ring prim to its cuff; Chains, a new pose and standing clear them', async () => {
    const f = await buildFurniture({
      sources: SOURCES,
      scripts: ['[LS]sit', '[LS]chains'],
      prims: 3,
      primNames: { 1: 'Rack', 2: 'ring1', 3: 'ring2' },
      notecards: { LSpos: LSPOS, '[LS]chains_settings': CHAINS },
      animations: ['stand_anim', 'cross_anim'],
    })
    f.start()
    expect(f.printed('[LS]chains')).toEqual([])
    const alice = f.avatar('Alice')
    const rcuff = await wearCuff(f, alice, 'rcuff', 6) // right forearm
    const lcuff = await wearCuff(f, alice, 'lcuff', 7) // left forearm
    f.sit(alice)
    expect(particles(f)).toEqual([])
    press(f, alice, 'Cross')
    f.settle(2_000)
    expect(f.playing(alice)).toEqual(['cross_anim'])
    const asked = f.script('[LS]chains').chat.filter((c) => c.channel === LM).map((c) => c.text)
    expect(asked.slice(0, 2)).toEqual([`${alice.key}rcuff`, `${alice.key}lcuff`])
    // the ring prims (links 2 and 3) draw a chain to the cuffs that answered
    expect(particles(f)).toEqual([[2, rcuff], [3, lcuff]])
    const rules = f.script('[LS]chains').callsOf('llLinkParticleSystem')[0]!.args[1] as unknown[]
    const rule = (code: number) => { for (let i = 0; i < rules.length; i += 2) if (rules[i] === code) return rules[i + 1] }
    expect(rule(7)).toBeCloseTo(2) // PSYS_PART_MAX_AGE: the STYLE life
    expect(rule(1)).toEqual(expect.objectContaining({ x: expect.closeTo(0.8, 5) })) // PSYS_PART_START_COLOR
    // Chains off: both chains cleared; on: drawn again after asking the cuffs again
    press(f, alice, 'Chains')
    expect(particles(f).slice(-2).sort()).toEqual([[2, ''], [3, '']])
    press(f, alice, 'Chains')
    f.settle(2_000)
    expect(particles(f).slice(-2)).toEqual([[2, rcuff], [3, lcuff]])
    // a pose without chains clears them
    press(f, alice, 'Stand')
    expect(particles(f).slice(-2).sort()).toEqual([[2, ''], [3, '']])
    // Cross again, then stand up: cleared
    press(f, alice, 'Cross')
    f.settle(2_000)
    expect(particles(f).slice(-2)).toEqual([[2, rcuff], [3, lcuff]])
    f.stand(alice)
    expect(particles(f).slice(-2).sort()).toEqual([[2, ''], [3, '']])
    expect(f.playing(alice)).toEqual([])
  })
})

describe('Scenario: a freshly rezzed couples bench with many plugins', () => {
  // ROLES D|S: Alice (SITTER 0) holds the menu; without ROLES every seat is S and nobody
  // could open it ([LS]root-RLV: "submissives can't access the menu", as in AVsitter)
  // ONSIT NONE: sitters stay in the seat they took (the default, CAPTURE, moves the first
  // sitter to the S seat and tries to capture them)
  const LSPOS = `ROLES D|S
ONSIT NONE
SITTER 0|Her
SYNC Cuddle|cuddle_a
POSE Relax|relax_a
ANIM Cuddle|smile|2
CAMERA Cuddle|<0,-2,1>|<0,0,0.5>
BUTTON Lamp|90250|Lamp on
BUTTON Chains|90242
{Cuddle}<0,0.3,0.5><0,0,0>
{Relax}<0,0.3,0.5><0,0,90>
SITTER 1|Him
SYNC Cuddle|cuddle_b
POSE Relax|relax_b
{Cuddle}<0,-0.3,0.5><0,0,0>
{Relax}<0,-0.3,0.5><0,0,90>`
  const OPTIONS = 'OPTION Lamp on|lamp|light 1 0.8 0.6 1 10 0.75|glow 0.2'
  const CHAINS = 'CHAIN Cuddle|1|collar,ring1'

  async function bench() {
    const f = await buildFurniture({
      sources: SOURCES,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]plugins', '[LS]faces', '[LS]camera', '[LS]camera 1', '[LS]root-security', '[LS]root-RLV',
        '[LS]root-control', '[LS]chains', '[LS]options'],
      prims: 3,
      primNames: { 1: 'Bench', 2: 'ring1', 3: 'lamp' },
      notecards: { LSpos: LSPOS, '[LS]options_settings': OPTIONS, '[LS]chains_settings': CHAINS },
      animations: ['cuddle_a', 'cuddle_b', 'relax_a', 'relax_b', 'smile'],
    })
    f.start() // every script starts in the same frame, as when the bench is rezzed
    f.settle(3_000)
    return f
  }

  it('starts without errors or notecard problems, with a sit target per seat', async () => {
    const f = await bench()
    expect(errors(f)).toEqual([])
    expect(f.printed('[LS]chains')).toEqual([])
    expect(f.prims[0]!.params.sitTarget.enabled).toBe(true)
    expect(f.prims[1]!.params.sitTarget.enabled).toBe(true)
    expect(f.prims[2]!.params.sitTarget.enabled).toBe(false) // the lamp
  })

  // BUG (also in AVsitter [AV]sitA, same code): with SET -1 (the default for several
  // sitters), each [LS]sit copy's changed(CHANGED_LINK) gives every seated avatar that is
  // not in SITTERS the first free seat. SITTERS is only filled after the permission
  // request is answered, so when two avatars are seated before the sit scripts handle
  // the first CHANGED_LINK (here: the same simulator frame), both are given seat 0:
  // "[LS]sit" asks Bob and then Alice for permissions (Alice wins), "[LS]sit 1" asks
  // nobody, and Bob sits without any animation. One frame apart (23 ms) works (next test).
  it('two avatars seated in the same frame both get their pose (FIX)', async () => {
    const f = await bench()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    const wa = (av: Avatar) => f.world.avatars.find((a) => a.key === av.key)!
    f.world.sitAvatar(wa(alice), f.prims[0]!)
    f.world.sitAvatar(wa(bob), f.prims[1]!)
    f.settle(3_000)
    expect(f.seated.map((a) => a.name)).toEqual(['Alice Resident', 'Bob Resident'])
    // SET -1: seats go to the avatars from the last link down (here Bob first); what
    // matters is that each gets a different seat and its pose
    const poses = [...f.playing(alice), ...f.playing(bob)].filter((a) => a.startsWith('cuddle_')).sort()
    expect(poses).toEqual(['cuddle_a', 'cuddle_b'])
  })

  it('two avatars sit one frame apart: both play Cuddle in their seats, faces, chains; Relax, SYNC, Lamp, swap, stand', async () => {
    const f = await bench()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    const wa = (av: Avatar) => f.world.avatars.find((a) => a.key === av.key)!
    // both click "Sit" at nearly the same moment
    f.world.sitAvatar(wa(alice), f.prims[0]!)
    f.advance(23) // one simulator frame
    f.world.sitAvatar(wa(bob), f.prims[1]!)
    f.settle(3_000)
    expect(f.seated.map((a) => a.name)).toEqual(['Alice Resident', 'Bob Resident'])
    expect(f.playing(alice)).toEqual(expect.arrayContaining(['cuddle_a']))
    expect(f.playing(bob)).toEqual(['cuddle_b'])
    // Alice's expression (ANIM Cuddle) plays; Bob (SITTER 1) gets the collar chain
    expect(f.linked().some((m) => m.num === 90001 && m.str === 'smile' && m.id === alice.key)).toBe(true)
    const lg = () => f.script('[LS]chains').chat.filter((c) => c.channel === LG).map((c) => c.text)
    expect(lg()).toEqual([linkCmd(bob, 'collar', f.prims[1]!.key)])
    // the sit targets keep each seat's side (y +0.3 / -0.3 in the notecard)
    expect(f.prims[0]!.params.sitTarget.offset.y).toBeGreaterThan(0)
    expect(f.prims[1]!.params.sitTarget.offset.y).toBeLessThan(0)

    // Alice chooses Relax (a POSE, hers only); Bob keeps Cuddle
    press(f, alice, 'Relax')
    expect(f.playing(alice)).toEqual(['relax_a'])
    expect(f.playing(bob)).toEqual(['cuddle_b'])
    // Alice chooses Cuddle (SYNC) again: both
    press(f, alice, 'Cuddle')
    expect(f.playing(alice).filter((a) => a !== 'smile')).toEqual(['cuddle_a'])
    expect(f.playing(bob)).toEqual(['cuddle_b'])
    // the Lamp button lights the lamp prim
    press(f, alice, 'Lamp')
    expect(f.linked()).toContainEqual({ num: 90250, str: 'Lamp on', id: alice.key })
    expect(f.prims[2]!.params.faces[0]!.glow).toBeCloseTo(0.2)
    // [SWAP]: Alice takes SITTER 1, Bob SITTER 0; the chain follows the seat
    const before = lg().length
    press(f, alice, '[SWAP]')
    f.settle(2_000)
    expect(f.playing(alice)).toEqual(['cuddle_b'])
    expect(f.playing(bob).filter((a) => a !== 'smile')).toEqual(['cuddle_a'])
    expect(lg().slice(before)).toEqual([unlinkCmd(bob, 'collar'), linkCmd(alice, 'collar', f.prims[1]!.key)])
    // both stand
    f.stand(alice)
    f.stand(bob)
    f.settle(3_000)
    expect(f.playing(alice)).toEqual([])
    // the pose stops; the expression goes on (a bug, see the next test)
    expect(f.playing(bob).filter((a) => a !== 'smile')).toEqual([])
    expect(lg().at(-1)).toBe(unlinkCmd(alice, 'collar'))
    expect(errors(f)).toEqual([])
  })

  // BUG (also in AVsitter: [AV]faces / [AV]sitA, same code): on a stand, [LS]sit sends
  // 90065 and clears MY_SITTER at once; [LS]faces answers 90065 with 90002 (stop
  // the expression), which [LS]sit then ignores because the avatar is no longer
  // MY_SITTER. A looping expression animation keeps playing on the avatar who stood up
  // (Second Life does not stop an object's animations when the avatar stands). The
  // existing faces test only checks that 90002 is sent.
  it('standing up stops the expression animation (FIX)', async () => {
    const f = await bench()
    const alice = f.avatar('Alice')
    f.sit(alice, 1)
    f.settle(500)
    expect(f.playing(alice)).toEqual(['cuddle_a', 'smile'])
    f.stand(alice)
    f.settle(5_000)
    expect(f.linked().filter((m) => m.num === 90002 && m.id === alice.key).map((m) => m.str)).toContain('smile')
    expect(f.playing(alice)).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// 4. RLV with a relay worn by the avatar and rezless's RLV viewer (Firestorm RLVa)

const RELAY_CHANNEL = -1812221819

/**
 * A minimal RLV relay (ORG protocol 1.100): commands for its wearer are passed to the
 * viewer ("@..." with llOwnerSay) and acknowledged; "!release" clears what it set. It
 * accepts every controller, as a relay in "auto" mode does. Real relays do more (ask
 * mode, blacklists, !pong, !version); LuaSitter only needs this.
 */
const RELAY_SOURCE = `
local owner = tostring(ll.GetOwner())
ll.Listen(${RELAY_CHANNEL}, "", NULL_KEY, "")
LLEvents:on("listen", function(_ch: number, _name: string, id: uuid, msg: string)
    local parts = string.split(msg, ",")
    if #parts < 3 or parts[2] ~= owner then
        return
    end
    local ident = parts[1]
    for _, cmd in string.split(parts[3], "|") do
        if string.sub(cmd, 1, 1) == "@" then
            ll.OwnerSay(cmd)
        elseif cmd == "!release" then
            ll.OwnerSay("@clear")
        end
        ll.RegionSayTo(id, ${RELAY_CHANNEL}, ident .. "," .. tostring(id) .. "," .. cmd .. ",ok")
    end
end)
`

describe('Scenario: RLV furniture with a real relay and an RLV viewer', () => {
  const SEAT = (n: number) => `SITTER ${n}
POSE Wait|wait
POSE Dom1|dom
POSE Sub1|sub
{Wait}<0,${n ? -0.3 : 0.3},0.5><0,0,0>
{Dom1}<0,${n ? -0.3 : 0.3},0.5><0,0,0>
{Sub1}<0,${n ? -0.3 : 0.3},0.5><0,0,0>`

  async function cage(settings: string) {
    const f = await buildFurniture({
      sources: SOURCES,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]root-RLV', '[LS]root-control', '[LS]root-security'],
      prims: 2,
      notecards: { LSpos: `${settings}\n${SEAT(0)}\n${SEAT(1)}` },
      animations: ['wait', 'dom', 'sub'],
    })
    f.start()
    return f
  }
  let n = 0
  /** An avatar with an RLVa viewer, wearing the relay, 2 m from the furniture. */
  async function rlvAvatar(f: Furniture, name: string): Promise<Avatar> {
    n += 1
    const av = { key: `00000000-0000-0000-0000-0000000e${n.toString(16).padStart(4, '0')}`, name: `${name} Resident` }
    f.world.addAvatar({
      region: REGION, key: av.key, username: `${name.toLowerCase()}.resident`, name: av.name,
      position: { x: 128, y: 126, z: 25 }, viewer: { profile: 'rlva' },
    })
    const relay = await loadLinkset({
      world: f.world,
      region: REGION,
      owner: av.key,
      position: { x: 128, y: 126, z: 25 },
      prims: [{ name: 'Relay', scripts: [{ name: 'relay', source: { source: RELAY_SOURCE, filename: 'rlv-relay.luau' } }] }],
    })
    relay.linkset.attachToAvatar(av.key, 39) // ATTACH_NECK
    relay.linkset.startAll()
    f.settle(500)
    return av
  }
  const wa = (f: Furniture, av: Avatar) => f.world.avatars.find((a) => a.key === av.key)!
  const rules = (f: Furniture, av: Avatar) => wa(f, av).viewer!.restrictions.snapshot().map((r) => r.rule)
  const saidLocal = (f: Furniture) => f.script('[LS]root-RLV').chat.filter((c) => c.channel === 0).map((c) => c.text)

  it('ONTOUCH CAPTURE: touching makes the relay force-sit the toucher (10 frames later), who is captured and cannot stand', async () => {
    const f = await cage('ROLES D|S\nONSIT NONE\nSUBPOSE Sub1\nONTOUCH CAPTURE\nONCAPTURE @unsit=n|@fartouch=n')
    const bob = await rlvAvatar(f, 'Bob')
    f.linkset.touch(f.prims[0]!.linkNumber, { avatar: { key: bob.key, name: bob.name } })
    // the touch goes [LS]root-security -> [LS]root-RLV -> relay -> viewer: a few frames
    f.advance(200)
    expect(f.seated).toEqual([]) // the force sit waits 10 frames (222 ms) in the viewer
    f.advance(300)
    expect(f.seated.map((a) => a.key)).toEqual([bob.key])
    f.settle(5_000)
    // captured: put in the S seat, Sub pose, restrictions set in the viewer, confirmed by @getstatus
    expect(f.playing(bob)).toEqual(['sub'])
    expect(rules(f, bob)).toEqual(expect.arrayContaining(['unsit', 'fartouch']))
    expect(saidLocal(f)).toContain('Bob Resident was captured!')
    expect(f.world.userStandAvatar(wa(f, bob))).toBe(false) // @unsit=n
    f.settle()
    expect(f.seated.map((a) => a.key)).toEqual([bob.key])
  })

  it('[STOP] (90015) releases the captive: restrictions cleared, the relay stands them up', async () => {
    const f = await cage('ROLES D|S\nONSIT NONE\nONTOUCH CAPTURE')
    const bob = await rlvAvatar(f, 'Bob')
    f.touch(bob)
    f.settle(5_000)
    expect(f.seated.map((a) => a.key)).toEqual([bob.key])
    expect(rules(f, bob)).toContain('unsit')
    f.broadcast(90015, '', OWNER)
    f.settle(3_000)
    expect(rules(f, bob)).toEqual([])
    expect(f.seated).toEqual([]) // default ONRELEASE: @unsit=force
    expect(f.playing(bob)).toEqual([])
  })

  it('capture by menu: the owner\'s relay search finds Bob\'s relay, Bob is force-sat and captured', async () => {
    const f = await cage('ROLES D|S\nONSIT NONE\nSUBPOSE Sub1')
    const bob = await rlvAvatar(f, 'Bob')
    const owner: Avatar = { key: OWNER, name: 'Owner Resident' }
    f.touch(owner) // nobody sits: the relay search (ONTOUCH ASK, the default)
    f.settle(2_000) // the viewer answers @versionnew for Bob's relay; the menu after 1.5 s at most
    const d = f.dialogsFor(owner).filter((x) => x.script === '[LS]root-RLV').at(-1)!
    expect(d.buttons).toContain('Bob')
    f.say(owner, d.channel, 'Bob')
    f.settle(5_000)
    expect(f.seated.map((a) => a.key)).toEqual([bob.key])
    expect(f.playing(bob)).toEqual(['sub'])
    expect(rules(f, bob)).toContain('unsit')
    expect(saidLocal(f)).toContain('Bob Resident was captured!')
  })

  it('ONSIT ASK: Bob sits, chooses the submissive role, is moved to the S seat and captured through his relay', async () => {
    const f = await cage('ROLES D|S\nONSIT ASK\nWAITPOSE Wait\nDOMPOSE Dom1\nSUBPOSE Sub1')
    const bob = await rlvAvatar(f, 'Bob')
    f.world.userSitAvatar(wa(f, bob), f.prims[0]!) // Bob clicks Sit: the D seat
    f.settle(3_000)
    expect(f.playing(bob)).toEqual(['wait'])
    const ask = f.dialogsFor(bob).filter((x) => x.script === '[LS]root-RLV').at(-1)!
    expect(ask.message).toContain('Please select your role')
    f.say(bob, ask.channel, ask.buttons[1]!) // Submissive
    f.settle(5_000)
    expect(f.playing(bob)).toEqual(['sub'])
    expect(wa(f, bob).sittingOn).toBe(f.prims[0]!) // still on the same prim: AVsitter moves the pose, not the avatar
    expect(rules(f, bob)).toContain('unsit')
    expect(saidLocal(f)).toContain('Bob Resident was captured!')
    expect(f.world.userStandAvatar(wa(f, bob))).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// 5. A furniture migrated from AVsitter: its notecards and items keep their AVsitter names

describe('Scenario: AVsitter furniture migrated to LuaSitter (AVpos, [AV] notecards, AVhipfix)', () => {
  // an AVsitter2 AVpos as found in older products: header settings, MTYPE, a SYNC, a
  // submenu, a PROP, an ANIM line and a SEQUENCE button
  const AVPOS = `MTYPE 1
ETYPE 1
SITTER 0|Her
TOMENU Solo
SYNC Hug|hug_a
POSE Wave|wave_a
SEQUENCE Show
MENU Solo
POSE Lie|lie_a
PROP Lie|pillow|G1|<0,0,0.6>|<0,0,0>
ANIM Hug|smile|3
{Hug}<0.000,0.300,0.500><0.0,0.0,0.0>
{Wave}<0.000,0.300,0.500><0.0,0.0,0.0>
{Lie}<0.000,0.300,0.400><0.0,0.0,90.0>
SITTER 1|Him
SYNC Hug|hug_b
POSE Wave|wave_b
{Hug}<0.000,-0.300,0.500><0.0,0.0,0.0>
{Wave}<0.000,-0.300,0.500><0.0,0.0,0.0>`
  const SEQ = `SEQUENCE Show
PLAY Wave
WAIT 5
PLAY Hug
WAIT 5`
  const XCITE = 'XCITE Hug|*|10|90\nXCITE *|*|1|50'

  async function migrated() {
    const f = await buildFurniture({
      sources: SOURCES,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]plugins', '[LS]faces', '[LS]Xcite!'],
      prims: 2,
      notecards: { AVpos: AVPOS, '[AV]sequence_settings': SEQ, '[AV]Xcite_settings': XCITE },
      animations: ['hug_a', 'hug_b', 'wave_a', 'wave_b', 'lie_a', 'smile', 'AVhipfix'],
      objects: { pillow: ['[LS]object'] },
    })
    f.start()
    return f
  }

  it('reads every AVsitter notecard, and two sitters use poses, the submenu, the prop, faces, Xcite! and the sequence', async () => {
    const f = await migrated()
    expect(f.printed('[LS]Xcite!').at(-1)).toMatch(/:2 items Ready/) // [AV]Xcite_settings
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice, 1)
    f.sit(bob, 2)
    f.settle(1_000)
    expect(f.playing(alice).sort()).toEqual(['AVhipfix', 'hug_a', 'smile'])
    expect(f.playing(bob).sort()).toEqual(['AVhipfix', 'hug_b'])
    const xcite = () => f.linked().filter((m) => m.num === 20001).map((m) => m.str)
    expect(xcite()).toContain('Alice Resident|10|90||')
    // the menu: the submenu and the sequence button
    f.touch(alice) // MTYPE 1: the menu comes on touch, not on sit
    const menu = f.lastDialog(alice)
    expect(menu.buttons).toEqual(expect.arrayContaining(['Hug', 'Wave', 'Solo*', 'Show']))
    // Wave (a POSE: Alice only)
    press(f, alice, 'Wave')
    expect(f.playing(alice).sort()).toEqual(['AVhipfix', 'wave_a'])
    expect(f.playing(bob).sort()).toEqual(['AVhipfix', 'hug_b'])
    expect(xcite()).toContain('Alice Resident|1|50||') // XCITE *|*
    // Solo > Lie rezzes the pillow
    press(f, alice, 'Solo*')
    press(f, alice, 'Lie')
    f.settle(3_000)
    expect(f.playing(alice).sort()).toEqual(['AVhipfix', 'lie_a'])
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['pillow'])
    // the Show sequence from [AV]sequence_settings: Wave, then Hug 5 s later; the pillow goes
    press(f, alice, '[BACK]')
    press(f, alice, 'Show')
    f.settle(2_000)
    expect(f.playing(alice).sort()).toEqual(['AVhipfix', 'wave_a'])
    f.settle(5_000)
    expect(f.playing(alice).sort()).toEqual(['AVhipfix', 'hug_a', 'smile'])
    expect(f.playing(bob).sort()).toEqual(['AVhipfix', 'hug_b'])
    expect(f.rezzed()).toEqual([])
    // both stand: no pose animation left (the expression and the hip fix go on: known bugs,
    // see the bench scenario and the next test)
    f.stand(alice)
    f.stand(bob)
    f.settle(3_000)
    const left = (av: Avatar) => f.playing(av).filter((a) => a !== 'smile' && a !== 'AVhipfix')
    expect(left(alice)).toEqual([])
    expect(left(bob)).toEqual([])
    expect(errors(f)).toEqual([])
  })

  // BUG (also in AVsitter: [AV]sitA starts AVhipfix in run_time_permissions and never
  // stops it): the hip fix animation started when a sitter sits is not stopped when they
  // stand up, so it keeps playing on the avatar (Second Life does not stop an object's
  // animations on a stand). To check in-world: a looping hip fix with a low priority may
  // go unnoticed under a standing AO.
  it('standing up stops the hip fix animation (FIX)', async () => {
    const f = await migrated()
    const bob = f.avatar('Bob')
    f.sit(bob) // the first free seat: SITTER 0
    expect(f.playing(bob)).toContain('AVhipfix')
    f.stand(bob)
    f.settle(3_000)
    expect(f.playing(bob)).not.toContain('AVhipfix')
  })
})
