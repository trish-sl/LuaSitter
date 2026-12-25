// [LS]root-RLV menus: "RLV ▸" / "◂ Poses", the menu of one avatar, Lock / Unlock, [STOP] while locked,
// "Which submissive?" and its paging.
//
// Most tests check the relay commands the furniture says and answer them the way a relay worn by the
// avatar would (the answer comes from the avatar's key; for an avatar, llGetOwnerKey returns the avatar
// itself). The tests "with real relays" use a minimal RLV relay worn by the avatar and rezless's RLV
// viewer (Firestorm RLVa profile), and check the restrictions on the captive's viewer.
import { describe, it, expect } from 'vitest'
import { loadLinkset } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, REGION } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'
import { answer, channelOf, lastRlv, NAK, near, openControl, relayAnswers, relayConfirms, relayed, relaySource, rlv, rlvDialogs, rules, saidLocal } from './_helpers.js'
import type { Options } from './_helpers.js'

// numbers the avatars this file makes (rlvAvatar in _helpers.ts counts from 1)
let n = 100

const card = (settings: string) => `${settings}
SITTER 0|Top
POSE Wait|wait_a
POSE Dom1|dom_a
POSE Sub1|sub_a
{Wait}<0,0.3,0.5><0,0,0>
{Dom1}<0,0.3,0.5><0,0,0>
{Sub1}<0,0.3,0.5><0,0,0>
SITTER 1|Bottom
POSE Wait|wait_b
POSE Dom1|dom_b
POSE Sub1|sub_b
{Wait}<0,-0.3,0.5><0,0,0>
{Dom1}<0,-0.3,0.5><0,0,0>
{Sub1}<0,-0.3,0.5><0,0,0>`

async function furniture(settings: string, extra: string[] = []) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]sit 1', '[LS]root-RLV', '[LS]root-control', ...extra],
    prims: 2,
    notecards: { LSpos: card(settings) },
    animations: ['wait_a', 'wait_b', 'dom_a', 'dom_b', 'sub_a', 'sub_b'],
  })
  f.start()
  return f
}

/** The avatar's relay answers the "is there a relay?" check (@versionnew) of the RLV menu. */
function relayIsThere(f: Furniture, av: Avatar) {
  f.say(av, channelOf(f, av, /^@versionnew=(-?\d+)$/), 'RestrainedLove viewer v3.4.3')
}

const SEAT = (n: number) => `SITTER ${n}
POSE Wait|wait
POSE Dom1|dom
POSE Sub1|sub
{Wait}<0,${n * 0.3},0.5><0,0,0>
{Dom1}<0,${n * 0.3},0.5><0,0,0>
{Sub1}<0,${n * 0.3},0.5><0,0,0>`

const lspos = (settings: string, seats: number) => [settings, ...Array.from({ length: seats }, (_, i) => SEAT(i))].join('\n')

async function cage(settings: string, seats = 2) {
  const sits = ['[LS]sit', ...Array.from({ length: seats - 1 }, (_, i) => `[LS]sit ${i + 1}`)]
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: [...sits, '[LS]root-RLV', '[LS]root-control', '[LS]root-security'],
    prims: seats,
    notecards: { LSpos: lspos(settings, seats) },
    animations: ['wait', 'dom', 'sub'],
  })
  f.start()
  return f
}

async function rlvAvatar(f: Furniture, name: string, opts: { mode?: 'auto' | 'refuse' } = {}): Promise<Avatar> {
  n += 1
  const av = { key: `00000000-0000-0000-0000-0000001f${n.toString(16).padStart(4, '0')}`, name: `${name} Resident` }
  f.world.addAvatar({
    region: REGION, key: av.key, username: `${name.toLowerCase()}.resident`, name: av.name,
    position: { x: 128, y: 126, z: 25 }, viewer: { profile: 'rlva' },
  })
  const relay = await loadLinkset({
    world: f.world,
    region: REGION,
    owner: av.key,
    position: { x: 128, y: 126, z: 25 },
    prims: [{ name: 'Relay', scripts: [{ name: 'relay', source: { source: relaySource(opts.mode ?? 'auto'), filename: `rlv-relay-${opts.mode ?? 'auto'}.luau` } }] }],
  })
  relay.linkset.attachToAvatar(av.key, 39)
  relay.linkset.startAll()
  f.settle(500)
  return av
}

const hover = (f: Furniture) => rlv(f).callsOf('llSetText').map((c) => String(c.args[0])).at(-1) ?? ''

describe('LuaSitter2 [LS]root-RLV menus', () => {
  /**
   * Bob is captured in the S seat; Alice sits in the D seat. ([LS]root-security tells
   * the sit scripts that RLV is present, as in every RLV build.)
   */
  async function dominantOpensRlv() {
    const f = await furniture('ROLES D|S', ['[LS]root-security'])
    const bob = f.avatar('Bob')
    const alice = f.avatar('Alice')
    f.sit(bob)
    f.settle(5_000)
    relayAnswers(f, bob)
    f.sit(alice)
    f.settle(3_000)
    f.broadcast(90005, '', alice.key)
    return { f, bob, alice }
  }

  it('the pose menu has "RLV ▸" and [STOP], explained in the menu text', async () => {
    const { f, alice } = await dominantOpensRlv()
    const d = f.lastDialog(alice)
    expect(d.script).toBe('[LS]sit')
    expect(d.buttons).toContain('RLV ▸')
    expect(d.buttons).toContain('[STOP]')
    expect(d.buttons).not.toContain('Control...')
    expect(d.message).toContain('RLV ▸ = capture and RLV controls')
    expect(d.message).toContain('[STOP] = release everyone and stand up')
  })

  it('"RLV ▸" still sends "Control..." (90100) for LSL plugins, and opens the RLV menu of the captive', async () => {
    const { f, alice } = await dominantOpensRlv()
    f.click(alice, 'RLV ▸')
    expect(f.linked().some((m) => m.num === 90100 && m.str.split('|')[1] === 'Control...')).toBe(true)
    f.settle(3_000) // relay check timeout
    const d = f.lastDialog(alice)
    expect(d.script).toBe('[LS]root-RLV')
    expect(d.message).toContain('RLV ▸ Bob')
    expect(d.message).toContain('Captured.')
    expect(d.message).toContain('Release = free Bob')
    expect(d.buttons).toEqual(expect.arrayContaining(['Release', 'Timelock', 'Restrict', 'Un/Dress', '◂ Poses']))
    expect(d.buttons.some((b) => b === 'Lock menu' || b === 'Unlock menu')).toBe(true)
    expect(d.buttons).not.toContain('Release!')
    expect(d.buttons).not.toContain('Menu...')
  })

  it('"◂ Poses" opens the captive\'s pose menu for the controller (90004)', async () => {
    const { f, alice, bob } = await dominantOpensRlv()
    f.click(alice, 'RLV ▸')
    f.settle(3_000)
    f.click(alice, '◂ Poses')
    expect(f.linked()).toContainEqual({ num: 90004, str: '', id: `${alice.key}|${bob.key}` })
  })

  it('Lock menu / Unlock menu say who holds the menu', async () => {
    const { f, alice } = await dominantOpensRlv()
    f.click(alice, 'RLV ▸')
    f.settle(3_000)
    const first = f.lastDialog(alice)
    const toggle = first.buttons.includes('Lock menu') ? 'Lock menu' : 'Unlock menu'
    f.click(alice, toggle)
    const after = f.lastDialog(alice)
    if (toggle === 'Lock menu') {
      expect(after.message).toContain('Menu locked by Alice Resident.')
      expect(after.buttons).toContain('Unlock menu')
    } else {
      expect(after.message).toContain('Menu unlocked: anyone can take control.')
      expect(after.buttons).toContain('Lock menu')
    }
  })

  it('the Timelock menu explains its buttons', async () => {
    const { f, alice } = await dominantOpensRlv()
    f.click(alice, 'RLV ▸')
    f.settle(3_000)
    f.click(alice, 'Timelock')
    const d = f.lastDialog(alice)
    expect(d.message).toContain('RLV ▸ Bob Resident ▸ Timelock')
    expect(d.message).toContain('+/- = add or remove time')
    expect(d.message).toContain('[BACK] = RLV menu')
    f.click(alice, '[BACK]')
    expect(f.lastDialog(alice).message).toContain('RLV ▸ Bob')
  })

  it('time added in the Timelock menu counts down and releases the captive (no TIMELOCK line)', async () => {
    // upstream bug: the countdown had stopped at capture time (time 0), so added time stayed frozen
    const { f, alice, bob } = await dominantOpensRlv()
    f.click(alice, 'RLV ▸')
    f.settle(3_000)
    f.click(alice, 'Timelock')
    const plus = f.lastDialog(alice).buttons.filter((b) => /^\+\d+min$/.test(b)).sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)))[0]
    expect(plus).toBeDefined()
    const minutes = parseInt(plus!.slice(1))
    const before = relayed(f, bob).length
    f.click(alice, plus!)
    f.settle(minutes * 60_000 - 5_000)
    expect(relayed(f, bob).slice(before)).not.toContain('!release')
    f.settle(10_000)
    expect(relayed(f, bob).slice(before)).toContain('!release')
  })

  it('Browse #RLV: long non-ASCII folder names give buttons that fit a dialog, and each opens its folder', async () => {
    const { f, alice, bob } = await dominantOpensRlv()
    f.click(alice, 'RLV ▸')
    f.settle(3_000)
    f.click(alice, 'Un/Dress')
    f.click(alice, 'Browse #RLV')
    const ask = relayed(f, bob).map((c) => /^@getinvworn=(\d+)$/.exec(c)).filter(Boolean).at(-1)
    expect(ask).toBeDefined()
    const long1 = 'Одежда летняя красная' // 2 bytes per letter
    const long2 = 'Одежда летняя синяя'
    f.say(bob, Number(ask![1]), `|10,${long1}|30,${long2}|30,Shoes|10`)
    const d = f.lastDialog(alice)
    const folders = d.buttons.filter((b) => b.startsWith('●') || b.startsWith('○') || b.startsWith('◑'))
    expect(folders).toHaveLength(3)
    for (const b of folders) expect(new TextEncoder().encode(b).length).toBeLessThanOrEqual(24)
    expect(new Set(folders).size).toBe(3) // the two long names, cut alike, are told apart
    f.click(alice, folders[1]!)
    expect(relayed(f, bob).at(-1)).toBe(`@getinvworn:${long2}=${ask![1]}`)
  })

  it('the upstream button names still work (for example "Release!")', async () => {
    const { f, alice, bob } = await dominantOpensRlv()
    f.click(alice, 'RLV ▸')
    f.settle(3_000)
    const before = relayed(f, bob).length
    f.say(alice, f.lastDialog(alice).channel, 'Release!')
    expect(relayed(f, bob).slice(before)).toContain('!release')
  })
})

describe('LuaSitter2 [LS]root-RLV menu of one avatar', () => {
  const SEAT = (n: number) => `SITTER ${n}
POSE Wait|wait
POSE Dom1|dom
POSE Sub1|sub
POSE Other|other
{Wait}<0,0.3,0.5><0,0,0>
{Dom1}<0,0.3,0.5><0,0,0>
{Sub1}<0,0.3,0.5><0,0,0>
{Other}<0,0.3,0.5><0,0,0>`

  /** A pose notecard with RLV settings and one SITTER section per role. */
  const card = (settings: string, seats = 2) =>
    [settings, ...Array.from({ length: seats }, (_, i) => SEAT(i))].join('\n')

  /**
   * [LS]sit per seat, [LS]root-RLV, [LS]root-control and [LS]root-security (touches go
   * through it, as in every RLV build). The avatars stand 2 m from the furniture, in
   * range of the relay search (20 m).
   */
  async function furniture(settings: string, opts: Options = {}) {
    const seats = opts.seats ?? 2
    const sits = ['[LS]sit', ...Array.from({ length: seats - 1 }, (_, i) => `[LS]sit ${i + 1}`)]
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: opts.scripts ?? [...sits, '[LS]root-RLV', '[LS]root-control', '[LS]root-security', ...(opts.extra ?? [])],
      prims: seats,
      notecards: { [opts.cardName ?? 'LSpos']: card(settings, seats) },
      animations: ['wait', 'dom', 'sub', 'other'],
    })
    if (opts.nak) f.script('[LS]root-RLV').mock('llGetNotecardLineSync', () => NAK)
    f.start()
    return f
  }

  const hover = (f: Furniture) => f.script('[LS]root-RLV').callsOf('llSetText').map((c) => String(c.args[0])).at(-1) ?? ''

  /** Bob sits and is captured (ONSIT CAPTURE, in the S seat); Alice sits in the D seat and opens Bob's RLV menu. */
  async function aliceControlsBob(settings = 'ROLES D|S', opts: Options = {}) {
    const f = await furniture(settings, opts)
    const bob = f.avatar('Bob')
    const alice = f.avatar('Alice')
    f.sit(bob)
    f.settle(5_000)
    relayConfirms(f, bob)
    f.sit(alice)
    f.settle(3_000)
    const open = () => {
      f.broadcast(90100, `0|Control...|${bob.key}`, alice.key) // "RLV ▸" in Alice's pose menu, with Bob's menu
      f.settle(3_000) // no answer to the relay check: the menu comes after 2 s
    }
    open()
    return { f, bob, alice, open }
  }

  /** Alice sits in the D seat, Bob in the S seat, nobody captured (ONSIT NONE); Alice opens Bob's menu. */
  async function notCaptured(settings = 'ROLES D|S\nONSIT NONE') {
    const f = await furniture(settings)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice, 1)
    f.sit(bob, 2)
    f.settle(3_000)
    f.broadcast(90100, `0|Control...|${bob.key}`, alice.key)
    return { f, alice, bob }
  }

  it('asks Bob\'s relay first; without an answer in 2 s: "No RLV relay found"', async () => {
    const { f, alice, bob } = await notCaptured()
    expect(relayed(f, bob).at(-1)).toMatch(/^@versionnew=\d+$/)
    expect(rlvDialogs(f, alice)).toEqual([])
    f.settle(2_000)
    const d = lastRlv(f, alice)
    expect(d.message).toContain('RLV ▸ Bob Resident\nNo RLV relay found for Bob Resident.')
    expect(d.buttons).not.toContain('Capture')
  })

  it('when the relay answers: "Not captured." and Capture, which captures Bob and locks the menu for Alice', async () => {
    const { f, alice, bob } = await notCaptured()
    relayIsThere(f, bob)
    const d = lastRlv(f, alice)
    expect(d.message).toContain('RLV ▸ Bob Resident\nNot captured.')
    expect(d.message).toContain('Capture = hold Bob Resident here with RLV')
    expect(d.buttons).toEqual(expect.arrayContaining(['[BACK]', 'Capture', '◂ Poses']))
    expect(d.buttons).not.toContain('[STOP]') // Alice sits: no [STOP] here
    const before = relayed(f, bob).length
    answer(f, alice, 'Capture')
    expect(relayed(f, bob).slice(before)).toEqual(expect.arrayContaining(['@unsit=n', expect.stringMatching(/^@getstatus=\d+$/)]))
    relayConfirms(f, bob)
    expect(saidLocal(f)).toContain('Bob Resident was captured!')
    expect(hover(f)).toContain('Locked by:\n"Alice Resident"')
    expect(f.script('[LS]root-RLV').callsOf('llSetText').at(-1)!.args[1]).toEqual({ x: 1, y: 0, z: 0 }) // red
  })

  it('the menu of someone in a dominant seat says they have not chosen the submissive role', async () => {
    const f = await furniture('ROLES D|S\nONSIT NONE')
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    f.sit(bob, 1) // the D seat
    f.settle(3_000)
    f.broadcast(90100, `0|Control...|${bob.key}`, carol.key)
    relayIsThere(f, bob)
    const d = lastRlv(f, carol)
    expect(d.message).toContain('Bob Resident has not chosen the submissive role.')
    expect(d.buttons).not.toContain('Capture')
  })

  it('a submissive cannot open the RLV menu', async () => {
    const { f, bob } = await aliceControlsBob()
    f.broadcast(90100, `0|Control...|${bob.key}`, bob.key)
    expect(lastRlv(f, bob).message).toContain('Sorry, submissives can\'t access this.')
    expect(lastRlv(f, bob).buttons).toEqual(['OK'])
  })

  it('[BACK] gives a sitting controller their pose menu (90005), a non-sitter the avatar menu (90007)', async () => {
    const { f, alice } = await aliceControlsBob()
    answer(f, alice, '[BACK]')
    expect(f.linked()).toContainEqual({ num: 90005, str: '', id: alice.key })
    const f2 = await furniture('ROLES D|S|S', { seats: 3 }) // a free S seat: [BACK] to the avatar menu
    const bob = f2.avatar('Bob')
    const carol = f2.avatar('Carol')
    f2.sit(bob)
    f2.settle(5_000)
    relayConfirms(f2, bob)
    f2.broadcast(90100, `0|Control...|${bob.key}`, carol.key)
    f2.settle(3_000)
    const before = f2.linked().length
    answer(f2, carol, '[BACK]')
    expect(f2.linked().slice(before)).toContainEqual({ num: 90007, str: '', id: carol.key })
  })

  it('Lock menu / Unlock menu say so in chat and colour the hover text', async () => {
    const { f, alice } = await aliceControlsBob()
    answer(f, alice, 'Lock menu')
    expect(saidLocal(f)).toContain('Alice Resident takes the keys.')
    expect(hover(f)).toContain('Locked by:\n"Alice Resident"')
    answer(f, alice, 'Unlock menu')
    expect(saidLocal(f)).toContain('Alice Resident relinquishes the keys.')
    expect(hover(f)).toContain('Keys available')
  })

  it('a locked menu: someone else gets "this item is locked by Alice Resident"', async () => {
    const { f, alice, bob } = await aliceControlsBob()
    f.say(alice, lastRlv(f, alice).channel, 'Take Keys') // the upstream name
    const carol = f.avatar('Carol')
    f.broadcast(90100, `0|Control...|${bob.key}`, carol.key)
    expect(lastRlv(f, carol).message).toContain('Sorry, this item is locked by Alice Resident.')
    // the dominant sitter still gets the menu when touching
    const before = f.linked().length
    f.sendLinked('[LS]root-RLV', 90012, '1', alice.key)
    expect(f.linked().slice(before)).toContainEqual({ num: 90007, str: '', id: alice.key })
  })

  it('Release frees Bob: "was released", the ONRELEASE commands, !release, and Bob stands up', async () => {
    const { f, alice, bob } = await aliceControlsBob()
    const before = relayed(f, bob).length
    answer(f, alice, 'Release')
    expect(saidLocal(f)).toContain('Bob Resident was released.')
    expect(relayed(f, bob).slice(before)).toEqual(['@unsit=force', '!release'])
    expect(f.script('[LS]root-RLV').callsOf('llUnSit').map((c) => String(c.args[0]))).toContain(bob.key)
    expect(hover(f)).toBe('')
  })

  it('a controller who does not sit gets [STOP] (release everyone, all stand)', async () => {
    const f = await furniture('ROLES D|S')
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    f.sit(bob)
    f.settle(5_000)
    relayConfirms(f, bob)
    // Carol touches: [LS]root-security -> 90012 -> 90007 -> [LS]root-control (one sitter) -> 90100
    f.touch(carol)
    f.settle(3_000)
    const d = lastRlv(f, carol)
    expect(d.message).toContain('[STOP] = release everyone, all stand')
    answer(f, carol, '[STOP]')
    expect(saidLocal(f)).toContain('Bob Resident was released.')
    expect(f.script('[LS]root-RLV').callsOf('llUnSit').map((c) => String(c.args[0]))).toContain(bob.key)
  })

  it('"Which submissive?" lists the captives when there are several (ONSIT CAPIFSUB)', async () => {
    const f = await furniture('ROLES D|S|S\nONSIT CAPIFSUB\nDOMPOSE Dom1', { seats: 3 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    f.sit(alice, 1) // D seat: not captured, plays DOMPOSE, gets the menu
    f.settle(3_000)
    expect(relayed(f, alice)).toEqual([])
    expect(f.playing(alice)).toEqual(['dom'])
    f.sit(bob, 2)
    f.settle(3_000)
    relayConfirms(f, bob)
    f.sit(carol, 3)
    f.settle(3_000)
    relayConfirms(f, carol)
    f.broadcast(90100, `0|Control...|${alice.key}`, alice.key) // "RLV ▸" in Alice's own menu
    const d = lastRlv(f, alice)
    expect(d.message).toContain('RLV ▸ which submissive?')
    expect([...d.buttons].sort()).toEqual(['Bob', 'Carol'])
    answer(f, alice, 'Carol')
    f.settle(3_000)
    expect(lastRlv(f, alice).message).toContain('RLV ▸ Carol Resident\nCaptured.')
  })

  it('no submissive sitting: says so, and offers "Capture new…" for the free seat', async () => {
    const f = await furniture('ROLES D|S\nONSIT CAPIFSUB')
    const alice = f.avatar('Alice')
    f.sit(alice, 1)
    f.settle(3_000)
    f.broadcast(90100, `0|Control...|${alice.key}`, alice.key)
    const d = lastRlv(f, alice)
    expect(d.message).toContain('RLV ▸ there are no submissives sitting.')
    expect(d.message).toContain('Capture new… = capture an avatar nearby who wears an RLV relay.')
    expect(d.buttons).toContain('Capture new…')
    near(f)
    answer(f, alice, 'Capture new…')
    expect(relayed(f, alice).at(-1)).toMatch(/^@versionnew=\d+$/) // the relay search asks everyone nearby
  })
})

describe('LuaSitter2 [LS]root-RLV "Which submissive?" with more than 12 captives', () => {
  it('is paged; a blank filler button shows the page again; a name on page 2 opens that captive\'s menu', async () => {
    const n = 13
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]root-RLV'],
      notecards: { LSpos: `ROLES D|${Array(n).fill('S').join('|')}\nSITTER 0\nPOSE Sit|wait` },
      animations: ['wait'],
    })
    f.start()
    const subs: Avatar[] = []
    for (let i = 1; i <= n; i++) {
      const av = f.avatar(`Sub${i}`)
      subs.push(av)
      f.sendLinked('[LS]root-RLV', 90060, String(i), av.key) // [LS]sit: sitter i sat down (ONSIT CAPTURE)
    }
    const carol = f.avatar('Carol')
    f.sendLinked('[LS]root-RLV', 90100, `0|Control...|${carol.key}`, carol.key)
    const page1 = lastRlv(f, carol).buttons
    expect(page1).toHaveLength(12)
    expect(page1).toEqual(expect.arrayContaining(['[<<]', '[>>]']))
    answer(f, carol, '[>>]')
    const page2 = lastRlv(f, carol).buttons
    expect(page2).toContain(' ')
    const names = new Set([...page1, ...page2].filter((b) => b.startsWith('Sub')))
    expect(names.size).toBe(n)
    const shown = rlvDialogs(f, carol).length
    answer(f, carol, ' ')
    expect(rlvDialogs(f, carol)).toHaveLength(shown + 1)
    expect(lastRlv(f, carol).buttons).toEqual(page2)
    const pick = page2.find((b) => b.startsWith('Sub'))!
    answer(f, carol, pick)
    const target = subs.find((s) => s.name === `${pick} Resident`)!
    expect(relayed(f, target).at(-1)).toMatch(/^@versionnew=\d+$/) // the relay check of their menu
  })
})

describe('[LS]root-RLV: the menu lock and [STOP] (90100)', () => {
  function answer(f: Furniture, av: Avatar, button: string, d = lastRlv(f, av)) {
    const b = d.buttons.find((x) => x === button) ?? d.buttons.find((x) => x.startsWith(button))
    if (!b) throw new Error(`button "${button}" not in ${JSON.stringify(d.buttons)}`)
    f.say(av, d.channel, b)
  }

  /** Alice (dominant, seat 1) captures Bob (seat 2) from the menu: the menu is locked by Alice. */
  async function aliceHoldsBob(settings = 'ROLES D|S\nONSIT NONE') {
    const f = await cage(settings)
    const alice = await rlvAvatar(f, 'Alice')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(alice, 1)
    f.sit(bob, 2)
    f.settle(3_000)
    openControl(f, alice, bob)
    answer(f, alice, 'Capture')
    f.settle(4_000)
    return { f, alice, bob }
  }

  it('a confirmed menu capture locks the menu for the controller', async () => {
    const { f, bob } = await aliceHoldsBob()
    expect(rules(f, bob)).toContain('unsit')
    expect(hover(f)).toContain('Locked by:\n"Alice Resident"')
  })

  it('the controller\'s own [STOP] (90100) still releases everybody while the menu is locked', async () => {
    const { f, alice, bob } = await aliceHoldsBob()
    f.broadcast(90100, '0|[STOP]', alice.key)
    f.settle(3_000)
    expect(rules(f, bob)).toEqual([])
    expect(f.seated).toEqual([])
  })

  it('a 90100 [STOP] whose id is not an avatar (a plugin) still stops while locked, as in AVsitter', async () => {
    const { f, bob } = await aliceHoldsBob()
    f.broadcast(90100, '0|[STOP]', '')
    f.settle(3_000)
    expect(rules(f, bob)).toEqual([])
    expect(f.seated).toEqual([])
  })

  it('another avatar\'s 90100 [STOP] while locked is refused with "this item is locked by"', async () => {
    const { f, bob } = await aliceHoldsBob()
    const carol = f.avatar('Carol')
    f.broadcast(90100, '0|[STOP]', carol.key)
    f.settle(2_000)
    expect(rules(f, bob)).toContain('unsit')
    expect(f.dialogsFor(carol).at(-1)?.message).toContain('this item is locked by Alice Resident')
  })

  it('after a refused capture, a capture that is accepted locks the menu', async () => {
    const f = await cage('ROLES D|S|S\nONSIT NONE', 3)
    const alice = await rlvAvatar(f, 'Alice')
    const bob = await rlvAvatar(f, 'Bob', { mode: 'refuse' })
    const dave = await rlvAvatar(f, 'Dave')
    f.sit(alice, 1)
    f.sit(bob, 2)
    f.sit(dave, 3)
    f.settle(3_000)
    openControl(f, alice, bob)
    answer(f, alice, 'Capture')
    f.settle(5_000)
    expect(lastRlv(f, alice).message).not.toContain('Menu locked')
    openControl(f, alice, dave)
    answer(f, alice, 'Capture')
    f.settle(4_000)
    expect(rules(f, dave)).toContain('unsit')
    expect(rules(f, bob)).toEqual([])
    expect(hover(f)).toContain('Locked by:\n"Alice Resident"')
    expect(hover(f)).not.toContain('Bob Resident')
  })
})

describe('[LS]root-RLV: [STOP] with real relays', () => {
  /** An avatar with an RLVa viewer, wearing `relays` relays, 2 m from the furniture. */
  async function rlvAvatar(f: Furniture, name: string, opts: { relays?: number; mode?: 'auto' | 'refuse' } = {}): Promise<Avatar> {
    n += 1
    const av = { key: `00000000-0000-0000-0000-0000000f${n.toString(16).padStart(4, '0')}`, name: `${name} Resident` }
    f.world.addAvatar({
      region: REGION, key: av.key, username: `${name.toLowerCase()}.resident`, name: av.name,
      position: { x: 128, y: 126, z: 25 }, viewer: { profile: 'rlva' },
    })
    for (let i = 0; i < (opts.relays ?? 1); i++) {
      const relay = await loadLinkset({
        world: f.world,
        region: REGION,
        owner: av.key,
        position: { x: 128, y: 126, z: 25 },
        prims: [{ name: `Relay ${i + 1}`, scripts: [{ name: 'relay', source: { source: relaySource(opts.mode ?? 'auto'), filename: `rlv-relay-${opts.mode ?? 'auto'}.luau` } }] }],
      })
      relay.linkset.attachToAvatar(av.key, i === 0 ? 39 : 2) // neck, skull
      relay.linkset.startAll()
    }
    f.settle(500)
    return av
  }

  /** Press a button of the last [LS]root-RLV dialog of an avatar (startsWith for padded labels). */
  function answer(f: Furniture, av: Avatar, button: string, d = lastRlv(f, av)) {
    const b = d.buttons.find((x) => x === button) ?? d.buttons.find((x) => x.startsWith(button))
    if (!b) throw new Error(`button "${button}" not in ${JSON.stringify(d.buttons)}`)
    f.say(av, d.channel, b)
  }

  // FIXED (was a bug, also in AVsitter: [AV]root-RLV link_message 90100 "[STOP]" has the same code).
  // The menu lock ("Lock menu" / "Take Keys", also set by a menu capture) is checked for
  // 90015 (luau:1530-1545) but not for the [STOP] button of the pose menu, 90100
  // (luau:1549-1553: only isSub is checked). Another dominant sitter is given their pose
  // menu while the menu is locked (luau:1521-1523), and its [STOP] releases every
  // captive and stands everybody, overriding the controller's lock. Severity: medium
  // (the lock is meant to keep others from freeing the captive).
  // Fix: in the 90100 [STOP] branch, refuse when controllerHasKeys and id ~= CONTROLLER
  // (info_dialog "this item is locked by ..."), as 90015 does. Compatibility: LSL plugins
  // sending 90100 [STOP] for a non-controller while locked would be refused, as their
  // 90015 already is.
  it('a second dominant\'s [STOP] does not release a captive locked by the controller', async () => {
    const f = await cage('ROLES D|D|S\nONSIT NONE', 3)
    const alice = await rlvAvatar(f, 'Alice')
    const carol = await rlvAvatar(f, 'Carol')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(alice, 1)
    f.sit(carol, 2)
    f.sit(bob, 3)
    f.settle(3_000)
    openControl(f, alice, bob)
    answer(f, alice, 'Capture') // a menu capture locks the menu for Alice
    f.settle(4_000)
    expect(rules(f, bob)).toContain('unsit')
    expect(hover(f)).toContain('Locked by:\n"Alice Resident"')
    // Carol's 90015 is refused, as the lock says
    f.broadcast(90015, '', carol.key)
    f.settle(2_000)
    expect(rules(f, bob)).toContain('unsit')
    // but Carol touches, gets her pose menu, and presses [STOP]
    f.touch(carol)
    f.settle(2_000)
    const menu = f.lastDialog(carol)
    expect(menu.script).toBe('[LS]sit 1')
    expect(menu.buttons).toContain('[STOP]')
    f.click(carol, '[STOP]')
    f.settle(3_000)
    expect(rules(f, bob)).toContain('unsit')
  })
})
