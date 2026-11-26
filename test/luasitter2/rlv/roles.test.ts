// [LS]root-RLV roles: ONSIT ASK (role question, WAITPOSE, DOMPOSE, the S seat), ASKONLY, CAPIFSUB,
// SUBCONTROL, and other setups (AVpos, RLV 0, one seat).
//
// Most tests check the relay commands the furniture says and answer them the way a relay worn by the
// avatar would (the answer comes from the avatar's key; for an avatar, llGetOwnerKey returns the avatar
// itself). The tests "with real relays" use a minimal RLV relay worn by the avatar and rezless's RLV
// viewer (Firestorm RLVa profile), and check the restrictions on the captive's viewer.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'
import { answer, channelOf, hover, lastRlv, NAK, near, type Options, relayConfirms, relayed } from './_helpers.js'

/** The role question shown to an avatar, if any. */
const roleDialog = (f: Furniture, av: Avatar) =>
  f.dialogsFor(av).filter((d) => d.script === '[LS]root-RLV' && d.message.includes('Please select your role')).at(-1)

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

describe('LuaSitter2 [LS]root-RLV roles (ONSIT ASK)', () => {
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

  const ASK = 'ROLES D|S\nONSIT ASK\nWAITPOSE Wait\nDOMPOSE Dom1\nSUBPOSE Sub1'

  it('asks a new sitter to choose a role, and plays WAITPOSE meanwhile', async () => {
    const f = await furniture(ASK)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(3_000)
    const d = roleDialog(f, alice)
    expect(d).toBeDefined()
    expect(d!.buttons).toHaveLength(2)
    expect(f.playing(alice)).toEqual(['wait_a'])
  })

  it('choosing the dominant role plays DOMPOSE after 1 s, then gives the control menu', async () => {
    const f = await furniture(ASK)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(3_000)
    const d = roleDialog(f, alice)!
    const before = f.linked().length
    f.script('[LS]root-RLV').answerDialog(d.buttons[0]!, { name: alice.name, dialog: f.script('[LS]root-RLV').dialogs.at(-1)! })
    f.advance(500)
    // still waiting (upstream: llSleep(1)); nothing sent yet
    expect(f.linked().slice(before).some((m) => m.num === 90000)).toBe(false)
    f.settle(3_000)
    const after = f.linked().slice(before)
    const play = after.findIndex((m) => m.num === 90000 && m.str === 'Dom1')
    const control = after.findIndex((m) => m.num === 90007 && m.id === alice.key)
    expect(play).toBeGreaterThanOrEqual(0)
    expect(control).toBeGreaterThan(play) // same order as upstream
    expect(f.playing(alice)).toEqual(['dom_a'])
  })

  it('a message that arrives during the 1 s wait is handled after it, as LSL did during llSleep', async () => {
    const f = await furniture(ASK)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(3_000)
    const rlv = f.script('[LS]root-RLV')
    const before = f.linked().length
    rlv.answerDialog(roleDialog(f, alice)!.buttons[0]!, { name: alice.name, dialog: rlv.dialogs.at(-1)! })
    // the dominant choice now waits 1 s, then plays DOMPOSE, waits 1 s, gives the control menu;
    // meanwhile [LS]adjuster asks for the RLV DUMP lines
    rlv.fire('link_message', { sender_num: rlv.host.linkNumber, num: 90020, str: '0', id: '[LS]root-RLV' })
    f.settle(5_000)
    const after = f.linked().slice(before)
    const control = after.findIndex((m) => m.num === 90007)
    const dumped = after.findIndex((m) => m.num === 90022)
    expect(control).toBeGreaterThanOrEqual(0)
    expect(dumped).toBeGreaterThan(control) // answered after the task, not in the middle of it
  })

  it('choosing the submissive role in the dominant seat moves the sitter to the submissive seat', async () => {
    const f = await furniture(ASK)
    const alice = f.avatar('Alice')
    f.sit(alice) // sits in SITTER 0, the D seat
    f.settle(3_000)
    const d = roleDialog(f, alice)!
    const rlv = f.script('[LS]root-RLV')
    rlv.answerDialog(d.buttons[1]!, { name: alice.name, dialog: rlv.dialogs.at(-1)! })
    f.settle(5_000)
    expect(f.linked()).toContainEqual({ num: 90030, str: '0', id: '1' })
    expect(f.playing(alice)).toEqual(['sub_b'])
    expect(relayed(f, alice)).toContain('@unsit=n') // captured: default ONCAPTURE
  })
})

describe('LuaSitter2 [LS]root-RLV roles', () => {
  it('ONSIT ASKONLY: choosing the submissive role moves the sitter without capturing', async () => {
    const f = await furniture('ROLES D|S\nONSIT ASKONLY')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(2_000)
    answer(f, bob, 'Submissive')
    f.settle(3_000)
    expect(f.linked()).toContainEqual({ num: 90030, str: '0', id: '1' })
    expect(relayed(f, bob)).toEqual([])
  })

  it('a second dominant when there is only one dominant seat is unseated: "no available seats"', async () => {
    const f = await furniture('ROLES D|S\nONSIT ASK')
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice, 1)
    f.settle(2_000)
    answer(f, alice, 'Dominant')
    f.settle(3_000)
    f.sit(bob, 2)
    f.settle(2_000)
    answer(f, bob, 'Dominant')
    f.settle(2_000)
    expect(lastRlv(f, bob).message).toContain('Sorry, there no available seats for Dominant.')
    expect(f.script('[LS]root-RLV').callsOf('llUnSit').map((c) => String(c.args[0]))).toContain(bob.key)
  })

  it('a role answer from someone who does not sit is ignored', async () => {
    const f = await furniture('ROLES D|S\nONSIT ASK')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(2_000)
    const ch = lastRlv(f, bob).channel
    const carol = f.avatar('Carol')
    const before = f.linked().length
    f.say(carol, ch, 'Dominant')
    f.settle(3_000)
    expect(f.linked().slice(before).filter((m) => m.num === 90206)).toEqual([])
  })
})

describe('LuaSitter2 [LS]root-RLV more setups', () => {
  it('reads the settings from AVpos when there is no LSpos, with LSL-style numbers (TIMELOCK 0x2)', async () => {
    const f = await furniture('ROLES D|S\nTIMELOCK 0x2', { cardName: 'AVpos' })
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    relayConfirms(f, bob)
    expect(hover(f)).toMatch(/Timelocked for:\n1 min, \d+ sec/)
  })

  it('RLV 0: the RLV menu says "RLV is off."', async () => {
    const f = await furniture('ROLES D|S\nRLV 0')
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    f.sit(bob)
    f.settle(3_000)
    f.broadcast(90100, `0|Control...|${bob.key}`, carol.key)
    f.settle(3_000)
    expect(lastRlv(f, carol).message).toContain('RLV ▸ Bob Resident\nRLV is off.')
  })

  it('one seat (no "[LS]sit 1"): a captive plays SUBPOSE in their own seat', async () => {
    const f = await furniture('ROLES S\nSUBPOSE Sub1', { seats: 1 })
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    expect(relayed(f, bob)).toContain('@unsit=n')
    expect(f.linked()).toContainEqual({ num: 90000, str: 'Sub1', id: bob.key })
    expect(f.playing(bob)).toEqual(['sub'])
  })

  it('a new captive in the seat of one who left: the one who left is forgotten', async () => {
    const f = await furniture('ROLES D|S')
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    f.sit(bob)
    f.settle(5_000)
    relayConfirms(f, bob)
    f.stand(bob) // still a captive (to restore if they come back)
    f.settle(2_000)
    f.sit(carol) // takes the only S seat
    f.settle(5_000)
    relayConfirms(f, carol)
    expect(hover(f)).toContain('Captive:\n"Carol Resident"\n')
    f.broadcast(90015, '', '')
    expect(relayed(f, carol)).toContain('!release')
    expect(relayed(f, bob)).not.toContain('!release')
  })

  it('a relay search started by another script (90211) makes the relay sit the avatar on the root prim', async () => {
    const f = await furniture('ROLES D|S\nONSIT NONE')
    const bob = f.avatar('Bob')
    const owner: Avatar = { key: OWNER, name: 'Owner Resident' }
    near(f)
    f.broadcast(90211, '', OWNER) // no touch: no prim was touched
    f.say(bob, channelOf(f, bob, /^@versionnew=(\d+)$/), 'RestrainedLove viewer v3.4.3')
    f.settle(1_000)
    answer(f, owner, 'Bob')
    expect(relayed(f, bob).at(-1)).toBe(`@sit:${f.prims[0]!.key}=force`)
  })

  it('takes new relay channels when rezzed', async () => {
    const f = await furniture('ROLES D|S')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    const first = channelOf(f, bob, /^@getstatus=(\d+)$/)
    f.stand(bob)
    f.settle(2_000)
    f.script('[LS]root-RLV').fire('on_rez', { start_param: 0 })
    f.settle()
    f.sit(bob)
    f.settle(5_000)
    expect(channelOf(f, bob, /^@getstatus=(\d+)$/)).not.toBe(first)
  })
})
