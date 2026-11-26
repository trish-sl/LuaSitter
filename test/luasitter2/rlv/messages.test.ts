// [LS]root-RLV touches (90012) and link messages from other scripts (90015, 90100 [STOP], 90201, 90030,
// 90032), and the captive put back in their pose (PR #149).
//
// Most tests check the relay commands the furniture says and answer them the way a relay worn by the
// avatar would (the answer comes from the avatar's key; for an avatar, llGetOwnerKey returns the avatar
// itself). The tests "with real relays" use a minimal RLV relay worn by the avatar and rezless's RLV
// viewer (Firestorm RLVa profile), and check the restrictions on the captive's viewer.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../../helpers/furniture.js'
import { answer, hover, lastRlv, NAK, near, type Options, relayConfirms, relayed, rlvDialogs, saidLocal } from './_helpers.js'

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

describe('LuaSitter2 [LS]root-RLV touches (90012)', () => {
  it('a captive touching gets "captives can\'t access the menu"; with SUBCONTROL 1 they get the menu', async () => {
    for (const sub of [0, 1]) {
      const f = await furniture(`ROLES D|S\nSUBCONTROL ${sub}`)
      const bob = f.avatar('Bob')
      f.sit(bob)
      f.settle(5_000)
      relayConfirms(f, bob)
      const before = f.linked().length
      f.touch(bob)
      if (sub) {
        expect(f.linked().slice(before)).toContainEqual({ num: 90007, str: '', id: bob.key })
      } else {
        expect(lastRlv(f, bob).message).toContain('Sorry, captives can\'t access the menu. Enjoy your captivity :).')
        expect(f.linked().slice(before).some((m) => m.num === 90007)).toBe(false)
      }
    }
  })

  it('a submissive who is not captured touching: "submissives can\'t access the menu" (SUBCONTROL 1: the menu)', async () => {
    for (const sub of [0, 1]) {
      const f = await furniture(`ROLES D|S\nONSIT NONE\nSUBCONTROL ${sub}`)
      const bob = f.avatar('Bob')
      f.sit(f.avatar('Alice'), 1)
      f.sit(bob, 2) // the S seat
      f.settle(2_000)
      const before = f.linked().length
      f.touch(bob)
      if (sub) {
        expect(f.linked().slice(before)).toContainEqual({ num: 90007, str: '', id: bob.key })
      } else {
        expect(lastRlv(f, bob).message).toContain('Sorry, submissives can\'t access the menu.')
      }
    }
  })

  it('ONSIT ASK: a sitter who has not chosen a role is asked again when touching', async () => {
    const f = await furniture('ROLES D|S\nONSIT ASK')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(2_000)
    const asked = () => rlvDialogs(f, bob).filter((d) => d.message.includes('Please select your role')).length
    expect(asked()).toBe(1)
    f.touch(bob)
    expect(asked()).toBe(2)
  })

  it('someone who does not sit cannot use the menu while a dominant seat is taken', async () => {
    const f = await furniture('ROLES D|S\nONSIT NONE')
    f.sit(f.avatar('Alice'), 1)
    f.settle(2_000)
    const carol = f.avatar('Carol')
    const before = f.linked().length
    f.touch(carol)
    expect(f.linked().slice(before).map((m) => m.num)).toEqual([90012])
  })

  it('touching the empty furniture after a locked capture ended forgets the lock', async () => {
    const { f, alice, bob } = await aliceControlsBob()
    answer(f, alice, 'Lock menu')
    f.stand(alice)
    f.stand(bob)
    f.settle(2_000)
    const carol = f.avatar('Carol')
    near(f)
    const before = f.linked().length
    f.touch(carol) // nobody sits: 90007, then [LS]root-control starts a search for Carol
    expect(f.linked().slice(before)).toContainEqual({ num: 90007, str: '', id: carol.key })
    expect(hover(f)).not.toContain('Locked by')
  })
})

describe('LuaSitter2 [LS]root-RLV link messages from other scripts', () => {
  it('[STOP] (90015) from a submissive does nothing', async () => {
    const { f, bob } = await aliceControlsBob()
    const before = relayed(f, bob).length
    f.broadcast(90015, '', bob.key)
    expect(relayed(f, bob).slice(before)).toEqual([])
  })

  it('[STOP] (90015) while the menu is locked: only the controller can stop', async () => {
    const { f, alice, bob } = await aliceControlsBob()
    answer(f, alice, 'Lock menu')
    const carol = f.avatar('Carol')
    const before = relayed(f, bob).length
    f.broadcast(90015, '', carol.key)
    f.broadcast(90015, '', '') // a script without an avatar
    expect(relayed(f, bob).slice(before)).toEqual([])
    f.broadcast(90015, '', alice.key)
    expect(relayed(f, bob).slice(before)).toContain('!release')
  })

  it('[STOP] (90015) with "1" releases without saying "was released"', async () => {
    const { f, bob } = await aliceControlsBob()
    f.broadcast(90015, '1', '')
    expect(relayed(f, bob)).toContain('!release')
    expect(saidLocal(f)).not.toContain('Bob Resident was released.')
  })

  it('[STOP] from the pose menu (90100): refused to a submissive, done for the dominant', async () => {
    const { f, alice, bob } = await aliceControlsBob()
    f.broadcast(90100, `1|[STOP]|${bob.key}`, bob.key)
    expect(lastRlv(f, bob).message).toContain('Sorry, submissives can\'t access this.')
    expect(relayed(f, bob)).not.toContain('!release')
    f.broadcast(90100, `0|[STOP]|${alice.key}`, alice.key)
    expect(relayed(f, bob)).toContain('!release')
    expect(f.script('[LS]root-RLV').callsOf('llUnSit').map((c) => String(c.args[0]))).toEqual(expect.arrayContaining([alice.key, bob.key]))
  })

  it('90201 plays WAITPOSE', async () => {
    const f = await furniture('ROLES D|S\nWAITPOSE Wait')
    const before = f.linked().length
    f.broadcast(90201, '', '')
    f.settle(2_000)
    expect(f.linked().slice(before)).toContainEqual({ num: 90000, str: 'Wait', id: '' })
  })

  it('swapping a captive into a dominant seat (90030) releases the captives', async () => {
    const { f, bob } = await aliceControlsBob()
    f.broadcast(90030, '0', '1')
    expect(saidLocal(f)).toContain('Bob Resident was released.')
    expect(relayed(f, bob)).toContain('!release')
    // the roles follow the avatars: Bob now holds the D seat
    expect(f.linked().filter((m) => m.num === 90206).at(-1)!.str.split('|')[0]).toBe(bob.key)
  })

  it('swapping two seats of the same role keeps the captive', async () => {
    const f = await furniture('ROLES D|S|S', { seats: 3 })
    const bob = f.avatar('Bob')
    f.sit(bob, 2)
    f.settle(3_000)
    relayConfirms(f, bob)
    f.broadcast(90032, '1', '2')
    expect(relayed(f, bob)).not.toContain('!release')
    expect(f.linked().filter((m) => m.num === 90206).at(-1)!.str).toBe(`D|S|${bob.key}`)
  })
})

describe('LuaSitter2 [LS]root-RLV captive back in their pose (PR #149)', () => {
  it('a captive who stands and sits again gets their last pose back', async () => {
    const f = await furniture('ROLES D|S')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    relayConfirms(f, bob)
    f.broadcast(90000, 'Other', bob.key)
    f.settle(2_000)
    expect(f.playing(bob)).toEqual(['other'])
    f.stand(bob)
    f.settle(2_000)
    f.sit(bob)
    f.settle(5_000)
    expect(f.playing(bob)).toEqual(['other'])
    // once back, later pose changes are kept as usual
    f.broadcast(90000, 'Wait', bob.key)
    f.settle(2_000)
    expect(f.playing(bob)).toEqual(['wait'])
  })

  it('gives up after 3 tries when the pose cannot be played', async () => {
    const f = await furniture('ROLES D|S')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    relayConfirms(f, bob)
    const sitter = (pose: string) => f.sendLinked('[LS]root-RLV', 90045, `1|${pose}|x|0|${bob.key}`, bob.key)
    sitter('Gone') // the captive's last pose (deleted from the notecard since)
    f.sendLinked('[LS]root-RLV', 90065, '1', bob.key)
    f.sendLinked('[LS]root-RLV', 90070, '1', bob.key)
    const before = f.linked().length
    for (let i = 0; i < 5; i++) sitter('Wait')
    expect(f.linked().slice(before).filter((m) => m.num === 90000 && m.str === 'Gone')).toHaveLength(3)
  })
})
