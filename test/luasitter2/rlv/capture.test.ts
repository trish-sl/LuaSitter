// [LS]root-RLV captures: ONSIT CAPTURE, capture by menu (the relay search), release, relays that refuse,
// relay pings and RECAPTURE, and captures with real relays worn by avatars with an RLV viewer.
//
// Most tests check the relay commands the furniture says and answer them the way a relay worn by the
// avatar would (the answer comes from the avatar's key; for an avatar, llGetOwnerKey returns the avatar
// itself). The tests "with real relays" use a minimal RLV relay worn by the avatar and rezless's RLV
// viewer (Firestorm RLVa profile), and check the restrictions on the captive's viewer.
import { describe, it, expect } from 'vitest'
import { loadLinkset } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER, REGION } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'
import { channelOf, hover, lastRlv, NAK, near, openControl, type Options, RELAY_CHANNEL, relayAnswers, relayConfirms, relayed, relaySource, rlv, rlvDialogs, rules, saidLocal } from './_helpers.js'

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

/** An avatar's attachment says something on a channel, without letting time pass (unlike f.say). */
function hear(f: Furniture, av: Avatar, channel: number, message: string) {
  f.linkset.deliverChat({ channel, name: av.name, key: av.key, message })
}

let n = 0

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

describe('LuaSitter2 [LS]root-RLV capture and release', () => {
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

  it('ONSIT CAPTURE (default) captures a sitter: the ONCAPTURE commands go to their relay', async () => {
    const f = await furniture('ROLES D|S\nONCAPTURE @unsit=n|@fartouch=n')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    const cmds = relayed(f, bob).join('|')
    expect(cmds).toContain('@unsit=n')
    expect(cmds).toContain('@fartouch=n')
    expect(cmds).toMatch(/@getstatus=-?\d+/)
  })

  it('ONSIT NONE does not capture', async () => {
    const f = await furniture('ROLES D|S\nONSIT NONE')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    expect(relayed(f, bob)).toHaveLength(0)
  })

  it('RLV 0 sends no relay commands', async () => {
    const f = await furniture('ROLES D|S\nRLV 0')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    expect(relayed(f, bob)).toHaveLength(0)
  })

  it('the capture is confirmed when the relay answers: "was captured!"', async () => {
    const f = await furniture('ROLES D|S')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    relayAnswers(f, bob)
    expect(f.script('[LS]root-RLV').chat.map((c) => c.text)).toContain('Bob Resident was captured!')
  })

  it('[STOP] (90015) releases the captive with the ONRELEASE commands', async () => {
    const f = await furniture('ROLES D|S\nONRELEASE @unsit=y|@clear')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    relayAnswers(f, bob)
    const before = relayed(f, bob).length
    f.broadcast(90015, '', OWNER)
    f.settle(3_000)
    const released = relayed(f, bob).slice(before).join('|')
    expect(released).toContain('@unsit=y')
    expect(released).toContain('@clear')
  })

  it('a voluntary sitter is released when the TIMELOCK runs out', async () => {
    const f = await furniture('ROLES D|S\nTIMELOCK 1')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    relayAnswers(f, bob)
    const before = relayed(f, bob).length
    f.settle(30_000)
    expect(relayed(f, bob).slice(before).join('|')).not.toContain('@unsit=force')
    f.settle(40_000)
    expect(relayed(f, bob).slice(before).join('|')).toContain('@unsit=force') // default ONRELEASE
  })

  it('shows the RLV status as hover text', async () => {
    const f = await furniture('ROLES D|S')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    relayAnswers(f, bob)
    const texts = f.script('[LS]root-RLV').callsOf('llSetText').map((c) => String(c.args[0]))
    expect(texts.some((t) => t.includes('Bob'))).toBe(true)
  })
})

describe('LuaSitter2 [LS]root-RLV capture by menu (relay search)', () => {
  /** Answer the last [LS]root-RLV dialog of an avatar (even if another script's dialog came later). */
  function answer(f: Furniture, av: Avatar, button: string) {
    const d = lastRlv(f, av)
    if (!d.buttons.includes(button)) throw new Error(`button "${button}" not in ${JSON.stringify(d.buttons)}`)
    f.say(av, d.channel, button)
  }

  const owner: Avatar = { key: OWNER, name: 'Owner Resident' }

  /** The owner touches the empty furniture: [LS]root-control starts the relay search (90211). */
  async function search(settings = 'ROLES D|S\nONSIT NONE') {
    const f = await furniture(settings)
    const bob = f.avatar('Bob')
    near(f)
    f.touch(owner)
    return { f, bob }
  }

  it('asks every avatar nearby for a relay, and lists those who answer', async () => {
    const { f, bob } = await search()
    const ch = channelOf(f, bob, /^@versionnew=(\d+)$/)
    expect(relayed(f, owner)).toContain(`@versionnew=${ch}`)
    f.say(bob, ch, 'RestrainedLove viewer v3.4.3') // Bob's relay answers, the owner's does not
    f.settle(1_000)
    const d = lastRlv(f, owner)
    expect(d.message).toContain('RLV ▸ Capture new\n\nWho do you want to capture?\nOnly avatars wearing an RLV relay are listed.')
    expect(d.buttons).toEqual(['Bob', '[SECURITY]']) // [SECURITY] for the owner while nobody sits
  })

  it('the menu comes at once when every avatar found has answered', async () => {
    const { f, bob } = await search()
    const ch = channelOf(f, bob, /^@versionnew=(\d+)$/)
    const shown = rlvDialogs(f, owner).length
    hear(f, bob, ch, 'RestrainedLove viewer v3.4.3')
    hear(f, bob, ch, 'RestrainedLove viewer v3.4.3') // a second answer is counted once
    f.settle(100)
    expect(rlvDialogs(f, owner)).toHaveLength(shown) // still waiting for the owner's relay
    hear(f, owner, ch, 'RestrainedLove viewer v3.4.3')
    f.settle(100) // well before the 1.5 s timeout
    expect([...lastRlv(f, owner).buttons].sort()).toEqual(['Bob', 'Owner', '[SECURITY]'])
  })

  it('choosing someone makes their relay sit them, and they are captured when they sit', async () => {
    const { f, bob } = await search()
    f.say(bob, channelOf(f, bob, /^@versionnew=(\d+)$/), 'RestrainedLove viewer v3.4.3')
    f.settle(1_000)
    answer(f, owner, 'Bob')
    expect(relayed(f, bob).at(-1)).toBe(`@sit:${f.prims[0]!.key}=force`)
    f.sit(bob, 2) // the relay makes Bob sit (ONSIT NONE: only because the owner chose him)
    f.settle(3_000)
    expect(relayed(f, bob)).toContain('@unsit=n')
    relayConfirms(f, bob)
    expect(saidLocal(f)).toContain('Bob Resident was captured!')
    expect(hover(f)).toContain('Locked by:\n"Owner Resident"')
  })

  it('choosing yourself: "you can not capture yourself"', async () => {
    const { f } = await search()
    f.say(owner, channelOf(f, owner, /^@versionnew=(\d+)$/), 'RestrainedLove viewer v3.4.3')
    f.settle(1_000)
    answer(f, owner, 'Owner')
    expect(lastRlv(f, owner).message).toContain('Sorry, you can not capture yourself.')
  })

  it('[SECURITY] opens the security menu for the owner (90100)', async () => {
    const { f } = await search()
    f.settle(1_000)
    answer(f, owner, '[SECURITY]')
    expect(f.linked()).toContainEqual({ num: 90100, str: '0|[SECURITY]', id: OWNER })
  })

  it('nobody answers: "No RLV relays found in range (20 m)."', async () => {
    const { f } = await search()
    f.settle(1_000)
    expect(lastRlv(f, owner).message).toContain('No RLV relays found in range (20 m).')
  })

  it('nobody nearby: "No avatars found in range!"', async () => {
    const f = await furniture('ROLES D|S')
    for (const a of f.world.avatars) a.position = { x: 10, y: 10, z: 25 } // everyone far away
    f.touch(owner)
    f.settle(2_000)
    const d = lastRlv(f, owner)
    expect(d.message).toContain('No avatars found in range!')
    expect(d.buttons).toEqual(['[SECURITY]'])
  })

  it('no search without a submissive seat', async () => {
    const f = await furniture('ROLES D|D')
    near(f)
    const before = f.script('[LS]root-RLV').chat.length
    f.broadcast(90211, '', OWNER)
    f.settle(2_000)
    expect(f.script('[LS]root-RLV').chat.slice(before)).toEqual([])
  })

  it('ONTOUCH CAPTURE: touching the empty furniture makes the toucher\'s relay sit them, then captures them', async () => {
    const f = await furniture('ROLES D|S\nONSIT NONE\nONTOUCH CAPTURE')
    const bob = f.avatar('Bob')
    const before = f.linked().length
    f.touch(bob)
    expect(relayed(f, bob)).toEqual([`@sit:${f.prims[0]!.key}=force`])
    expect(f.linked().slice(before).some((m) => m.num === 90007)).toBe(false)
    f.sit(bob, 2)
    f.settle(3_000)
    expect(relayed(f, bob)).toContain('@unsit=n')
  })

  it('ONTOUCH NONE: touching the empty furniture does nothing', async () => {
    const f = await furniture('ROLES D|S\nONTOUCH NONE')
    const bob = f.avatar('Bob')
    const before = f.linked().length
    f.touch(bob)
    f.settle(2_000)
    expect(f.linked().slice(before).map((m) => m.num)).toEqual([90012])
    expect(relayed(f, bob)).toEqual([])
  })
})

describe('LuaSitter2 [LS]root-RLV relay pings', () => {
  const ping = (f: Furniture) => `ping,${f.prims[0]!.key},ping,ping`

  it('a captive\'s relay that pings after a relog is forgotten without RECAPTURE', async () => {
    const f = await furniture('ROLES D|S')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    relayConfirms(f, bob)
    f.logOff(bob) // Bob logs off: he leaves the seat
    f.settle(2_000)
    f.logOn(bob)
    f.say(bob, RELAY_CHANNEL, ping(f)) // back online, the relay asks the furniture
    expect(f.script('[LS]root-RLV').chat.some((c) => c.text.endsWith(',!pong'))).toBe(false)
    f.broadcast(90015, '', '')
    expect(relayed(f, bob)).not.toContain('!release') // no captive left to release
  })

  it('RECAPTURE 1: the furniture answers the ping (!pong, which makes the relay sit them again), keeping the captive', async () => {
    const f = await furniture('ROLES D|S\nRECAPTURE 1')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    relayConfirms(f, bob)
    f.logOff(bob) // the S seat is free again
    f.settle(2_000)
    f.logOn(bob)
    f.say(bob, RELAY_CHANNEL, ping(f))
    expect(f.script('[LS]root-RLV').chat.filter((c) => c.channel === RELAY_CHANNEL).at(-1))
      .toMatchObject({ text: `ping,${bob.key},!pong`, type: 'regionSay' })
    f.say(bob, RELAY_CHANNEL, 'ping,someone,else') // not our ping
    f.broadcast(90015, '', '')
    expect(relayed(f, bob)).toContain('!release')
  })
})

// With real (minimal) RLV relays worn by the avatars and rezless's RLV viewer (Firestorm RLVa
// profile): the restrictions on the captive's viewer, the relay commands, chat, dialogs and hover text.

describe('[LS]root-RLV: captures with real relays', () => {
  const SEAT = (n: number) => `SITTER ${n}
POSE Wait|wait
POSE Dom1|dom
POSE Sub1|sub
{Wait}<0,${n * 0.3},0.5><0,0,0>
{Dom1}<0,${n * 0.3},0.5><0,0,0>
{Sub1}<0,${n * 0.3},0.5><0,0,0>`

  const lspos = (settings: string, seats: number) => [settings, ...Array.from({ length: seats }, (_, i) => SEAT(i))].join('\n')

  /** [LS]sit per seat, [LS]root-RLV, [LS]root-control, [LS]root-security (as in every RLV build). */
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

  const saidLocal = (f: Furniture) => rlv(f).chat.filter((c) => c.channel === 0).map((c) => c.text)

  const hover = (f: Furniture) => rlv(f).callsOf('llSetText').map((c) => String(c.args[0])).at(-1) ?? ''

  /** Relay commands said by the furniture to an avatar (after "RLV,<key>,"). */
  const relayed = (f: Furniture, av: Avatar) => rlv(f).chat
    .filter((c) => c.channel === RELAY_CHANNEL && c.text.startsWith(`RLV,${av.key},`))
    .map((c) => c.text.slice(`RLV,${av.key},`.length))

  it('ONSIT CAPTURE holds the captive in the viewer; [STOP] (90015) clears the restrictions and stands them', async () => {
    const f = await cage('ROLES D|S\nONCAPTURE @unsit=n|@tplm=n')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(bob)
    f.settle(5_000)
    expect(rules(f, bob)).toEqual(expect.arrayContaining(['unsit', 'tplm']))
    expect(hover(f)).toContain('"Bob Resident"')
    f.broadcast(90015, '', OWNER)
    f.settle(3_000)
    expect(rules(f, bob)).toEqual([])
    expect(f.seated).toEqual([])
    expect(hover(f)).toBe('')
  })

  it('two captives: releasing one frees only that one; the other stays held and listed', async () => {
    const f = await cage('ROLES D|S|S\nONSIT NONE', 3)
    const alice = await rlvAvatar(f, 'Alice')
    const bob = await rlvAvatar(f, 'Bob')
    const carol = await rlvAvatar(f, 'Carol')
    f.sit(alice, 1)
    f.sit(bob, 2)
    f.sit(carol, 3)
    f.settle(3_000)
    for (const av of [bob, carol]) {
      openControl(f, alice, av)
      answer(f, alice, 'Capture')
      f.settle(4_000)
      expect(rules(f, av)).toContain('unsit')
    }
    expect(hover(f)).toContain('Captives:')
    openControl(f, alice, bob)
    answer(f, alice, 'Release')
    f.settle(3_000)
    expect(rules(f, bob)).toEqual([])
    expect(f.seated.map((a) => a.key)).not.toContain(bob.key)
    expect(rules(f, carol)).toContain('unsit')
    expect(hover(f)).toContain('"Carol Resident"')
    expect(hover(f)).not.toContain('"Bob Resident"')
  })

  it('a relay that refuses (ko) is not counted as a capture: no "was captured!", no hover text', async () => {
    const f = await cage('ROLES D|S')
    const bob = await rlvAvatar(f, 'Bob', { mode: 'refuse' })
    f.sit(bob)
    f.settle(5_000)
    expect(rules(f, bob)).toEqual([])
    expect(saidLocal(f)).not.toContain('Bob Resident was captured!')
    expect(hover(f)).toBe('')
    f.stand(bob) // free to stand
    expect(f.seated).toEqual([])
  })

  it('someone else answering on the controller\'s dialog channel is ignored', async () => {
    const f = await cage('ROLES D|S')
    const bob = await rlvAvatar(f, 'Bob')
    const alice = f.avatar('Alice')
    f.sit(bob)
    f.settle(5_000)
    f.sit(alice)
    f.settle(3_000)
    openControl(f, alice, bob)
    const d = lastRlv(f, alice)
    const carol = f.avatar('Carol')
    f.say(carol, d.channel, 'Release')
    f.say(bob, d.channel, 'Release')
    expect(rules(f, bob)).toContain('unsit')
    expect(relayed(f, bob)).not.toContain('!release')
  })

  it('40 capture / release cycles leave no listens or timers behind (SL: 65 listens at most)', async () => {
    const f = await cage('ROLES D|S\nTIMELOCK 5')
    const bob = await rlvAvatar(f, 'Bob')
    const alice = f.avatar('Alice')
    let most = 0
    for (let i = 0; i < 40; i++) {
      f.sit(bob)
      f.settle(4_000)
      f.sit(alice)
      f.settle(2_000)
      openControl(f, alice, bob)
      answer(f, alice, 'Restrict')
      f.settle(1_000)
      most = Math.max(most, rlv(f).listens.length)
      f.broadcast(90015, '1', '')
      f.settle(3_000)
    }
    expect(rlv(f).running).toBe(true)
    expect(rlv(f).crashed).toBe(false)
    expect(most).toBeLessThan(10)
    expect(rules(f, bob)).toEqual([])
  })
})

describe('[LS]root-RLV: refused captures with real relays', () => {
  const SEAT = (n: number) => `SITTER ${n}
POSE Wait|wait
POSE Dom1|dom
POSE Sub1|sub
{Wait}<0,${n * 0.3},0.5><0,0,0>
{Dom1}<0,${n * 0.3},0.5><0,0,0>
{Sub1}<0,${n * 0.3},0.5><0,0,0>`

  const lspos = (settings: string, seats: number) => [settings, ...Array.from({ length: seats }, (_, i) => SEAT(i))].join('\n')

  /** [LS]sit per seat, [LS]root-RLV, [LS]root-control, [LS]root-security (as in every RLV build). */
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

  // FIXED (was a bug, also in AVsitter: "Capture!" sets controllerHasKeys = TRUE before anything is
  // captured, same code). "Capture" (luau:1677-1687) locks the menu at once. When the
  // relay refuses (ask mode, the avatar says no) nothing is captured, but the lock stays:
  // Bob's RLV menu offers no "Unlock menu" (only captives' menus have it, luau:702-708),
  // so not even the controller can drop it, and every other dominant is told "this item
  // is locked by Alice" until everybody has stood up and someone touches the empty
  // furniture. Severity: low. Fix: take the keys when the capture is confirmed (status
  // answer for PairWhoStartedCapture), or drop them when the capture is not confirmed.
  // Compatibility: none.
  it('a refused menu capture does not leave the menu locked', async () => {
    const f = await cage('ROLES D|D|S\nONSIT NONE', 3)
    const alice = await rlvAvatar(f, 'Alice')
    const carol = await rlvAvatar(f, 'Carol')
    const bob = await rlvAvatar(f, 'Bob', { mode: 'refuse' })
    f.sit(alice, 1)
    f.sit(carol, 2)
    f.sit(bob, 3)
    f.settle(3_000)
    openControl(f, alice, bob)
    answer(f, alice, 'Capture')
    f.settle(5_000)
    expect(rules(f, bob)).toEqual([]) // nothing captured
    expect(lastRlv(f, alice).message).toContain('Not captured.')
    openControl(f, carol, bob)
    expect(lastRlv(f, carol).message).not.toContain('this item is locked by')
  })
})
