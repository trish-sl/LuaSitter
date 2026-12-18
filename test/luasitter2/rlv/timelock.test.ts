// [LS]root-RLV timelock: Stop / Start / Hide / Show, ± time, expiry, captives away or relogging, and
// releasing a captive who left the region.
//
// Most tests check the relay commands the furniture says and answer them the way a relay worn by the
// avatar would (the answer comes from the avatar's key; for an avatar, llGetOwnerKey returns the avatar
// itself). The tests "with real relays" use a minimal RLV relay worn by the avatar and rezless's RLV
// viewer (Firestorm RLVa profile), and check the restrictions on the captive's viewer.
import { describe, it, expect } from 'vitest'
import { loadLinkset } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, REGION } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'
import { answer, hover, lastRlv, NAK, openControl, type Options, RELAY_CHANNEL, relaySource, rlv, rlvDialogs, rules } from './_helpers.js'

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

const saidLocal = (f: Furniture) => rlv(f).chat.filter((c) => c.channel === 0).map((c) => c.text)

/** Relay commands said by the furniture to an avatar (after "RLV,<key>,"). */
const relayed = (f: Furniture, av: Avatar) => rlv(f).chat
  .filter((c) => c.channel === RELAY_CHANNEL && c.text.startsWith(`RLV,${av.key},`))
  .map((c) => c.text.slice(`RLV,${av.key},`.length))

const pingOf = (f: Furniture) => `ping,${f.prims[0]!.key},ping,ping`

const ponged = (f: Furniture, av: Avatar) => rlv(f).chat.some((c) => c.channel === RELAY_CHANNEL && c.text === `ping,${av.key},!pong`)

let rlvN = 0

describe('LuaSitter2 [LS]root-RLV timelock', () => {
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

  /** RLV relay commands said by the furniture to an avatar (the part after "RLV,<key>,"). */
  function relayed(f: Furniture, av: Avatar): string[] {
    return f.script('[LS]root-RLV').chat
      .filter((c) => c.channel === RELAY_CHANNEL && c.text.startsWith(`RLV,${av.key},`))
      .map((c) => c.text.slice(`RLV,${av.key},`.length))
  }

  /** The channel of the last relay command to an avatar matching `re` (with a "(\d+)" group). */
  function channelOf(f: Furniture, av: Avatar, re: RegExp): number {
    const m = relayed(f, av).map((c) => re.exec(c)).filter(Boolean).at(-1)
    if (!m) throw new Error(`no ${re} sent to ${av.name}`)
    return Number(m[1])
  }

  /** The avatar's relay answers the capture check (@getstatus), which confirms the capture. */
  function relayConfirms(f: Furniture, av: Avatar) {
    f.say(av, channelOf(f, av, /^@getstatus=(-?\d+)$/), '/unsit')
    f.settle(2_000)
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

  it('shows the time left in the hover text and the menu (TIMELOCK 2)', async () => {
    const { f, alice } = await aliceControlsBob('ROLES D|S\nTIMELOCK 2')
    expect(hover(f)).toMatch(/Timelocked for:\n1 min, \d+ sec/)
    expect(lastRlv(f, alice).message).toMatch(/Captured\. Timelock: 1 min, \d+ sec/)
  })

  it('Hide / Show hides the time from the hover text', async () => {
    const { f, alice } = await aliceControlsBob('ROLES D|S\nTIMELOCK 2')
    answer(f, alice, 'Timelock')
    answer(f, alice, 'Hide')
    expect(hover(f)).toContain('Timelocked for:\n(hidden)')
    expect(lastRlv(f, alice).message).toContain('Timelock Hidden')
    expect(lastRlv(f, alice).message).toContain('Hide/Show = hide the time from the hover text')
    answer(f, alice, 'Show')
    expect(hover(f)).not.toContain('(hidden)')
  })

  it('Stop pauses the countdown (and offers -time); Start runs it again until the release', async () => {
    const { f, alice, bob } = await aliceControlsBob('ROLES D|S\nTIMELOCK 1')
    answer(f, alice, 'Timelock')
    answer(f, alice, 'Stop')
    const d = lastRlv(f, alice)
    expect(d.message).toContain('Timelock Stopped')
    expect(d.buttons).toEqual(expect.arrayContaining(['Start', '-1min', '-30min', '-1hrs']))
    expect(hover(f)).not.toContain('Timelocked for')
    f.settle(120_000)
    expect(relayed(f, bob)).not.toContain('!release')
    answer(f, alice, '[BACK]')
    expect(lastRlv(f, alice).message).toContain('(stopped)')
    answer(f, alice, 'Timelock')
    answer(f, alice, 'Start')
    f.settle(70_000)
    expect(relayed(f, bob)).toContain('!release')
  })

  it('+1hrs adds an hour; -1hrs on a stopped timelock goes down to 0, not below', async () => {
    const { f, alice } = await aliceControlsBob('ROLES D|S\nTIMELOCK 1')
    answer(f, alice, 'Timelock')
    answer(f, alice, '+1hrs')
    expect(lastRlv(f, alice).message).toMatch(/Time remaining: 1 hrs, 0 min\n/)
    answer(f, alice, 'Stop')
    answer(f, alice, '-1hrs')
    answer(f, alice, '-1hrs')
    const d = lastRlv(f, alice)
    expect(d.message).toContain('Time remaining: 0 sec')
    expect(d.buttons.filter((b) => b === ' ')).toHaveLength(2) // no Start / Stop, no Hide
  })

  it('time added while stopped does not start the countdown', async () => {
    const { f, alice, bob } = await aliceControlsBob('ROLES D|S')
    answer(f, alice, 'Timelock')
    answer(f, alice, '+1min')
    answer(f, alice, 'Stop')
    answer(f, alice, '+1min')
    f.settle(150_000)
    expect(relayed(f, bob)).not.toContain('!release')
    answer(f, alice, 'Start')
    f.settle(125_000)
    expect(relayed(f, bob)).toContain('!release')
  })

  it('an unknown button in the Timelock menu changes nothing', async () => {
    const { f, alice } = await aliceControlsBob('ROLES D|S\nTIMELOCK 1')
    answer(f, alice, 'Timelock')
    const shown = rlvDialogs(f, alice).length
    f.say(alice, lastRlv(f, alice).channel, 'Nonsense')
    expect(rlvDialogs(f, alice)).toHaveLength(shown)
  })
})

describe('[LS]root-RLV: timelock with real relays', () => {
  /** Press a button of the last [LS]root-RLV dialog of an avatar (startsWith for padded labels). */
  function answer(f: Furniture, av: Avatar, button: string, d = lastRlv(f, av)) {
    const b = d.buttons.find((x) => x === button) ?? d.buttons.find((x) => x.startsWith(button))
    if (!b) throw new Error(`button "${button}" not in ${JSON.stringify(d.buttons)}`)
    f.say(av, d.channel, b)
  }

  // FIXED (was a bug, also in AVsitter: same code in [AV]root-RLV timer() and the RELAY_CHANNEL ping
  // handler). When the timelock runs out, timelockTick ([LS]root-RLV.luau:566-571) only
  // releases captives who are sitting; a captive who has logged off or crashed stays in
  // CAPTIVES. With RECAPTURE 1 their relay's ping on relog is answered with !pong
  // (luau:1730-1737), so they are force-sat and held again, now with no timelock at all
  // (TimelockSecUntilRelease is 0 and is not reset because CAPTIVES is not empty), i.e.
  // held until someone releases them, although their time was up. Severity: medium.
  // Fix: when the timelock reaches 0, drop (or mark released) captives who are away, so
  // their ping is not answered. Compatibility: none (RECAPTURE semantics unchanged
  // while the timelock runs).
  it('a captive whose timelock ran out while logged off is not recaptured on relog', async () => {
    const f = await cage('ROLES D|S\nTIMELOCK 1\nRECAPTURE 1')
    const bob = await rlvAvatar(f, 'Bob')
    const alice = f.avatar('Alice')
    f.sit(bob)
    f.settle(5_000)
    expect(saidLocal(f)).toContain('Bob Resident was captured!')
    f.sit(alice) // keeps the furniture occupied, so the countdown goes on
    f.settle(2_000)
    f.logOff(bob) // Bob crashes / logs off
    f.settle(90_000) // the timelock (1 min) runs out meanwhile
    f.logOn(bob) // his relay is worn again
    f.say(bob, RELAY_CHANNEL, pingOf(f)) // Bob is back: his relay asks the furniture
    expect(ponged(f, bob)).toBe(false)
  })

  // Not a bug, for contrast: with time left, the relog is answered (RECAPTURE 1).
  it('a captive who relogs with time left on the timelock is recaptured (RECAPTURE 1)', async () => {
    const f = await cage('ROLES D|S\nTIMELOCK 5\nRECAPTURE 1')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(bob)
    f.settle(5_000)
    f.logOff(bob)
    f.settle(10_000)
    f.logOn(bob)
    f.say(bob, RELAY_CHANNEL, pingOf(f))
    expect(ponged(f, bob)).toBe(true)
  })

  // FIXED (was a bug, also in AVsitter: same listen handler in [AV]root-RLV). A capture from the menu
  // ("Capture", or "Capture new…") leaves the timelock stopped (documented: "The timelock
  // countdown is not automatically started"). The capture is confirmed by any message on
  // RELAY_GETCAPTURESTATUSchannel from anything owned by a sitter (luau:1701-1725). Only
  // the first answer matches PairWhoStartedCapture; every later one takes the "voluntary
  // sitter" branch and sets TimelockPaused = false (luau:1724). An avatar wearing two
  // relays (both answer @getstatus) gets the countdown started and is freed when it
  // runs out. Severity: low-medium (the controller's stopped timelock runs by itself).
  // Fix: accept the status answer only for a pending capture (remember the target and
  // forget it after the first answer), and ignore answers from captives already held.
  // Compatibility: none.
  it('a menu capture of someone wearing two relays keeps the timelock stopped', async () => {
    const f = await cage('ROLES D|S\nONSIT NONE\nTIMELOCK 1')
    const alice = await rlvAvatar(f, 'Alice')
    const bob = await rlvAvatar(f, 'Bob', { relays: 2 })
    f.sit(alice, 1)
    f.sit(bob, 2)
    f.settle(3_000)
    openControl(f, alice, bob)
    answer(f, alice, 'Capture')
    f.settle(4_000)
    expect(rules(f, bob)).toContain('unsit')
    f.settle(90_000)
    expect(rules(f, bob)).toContain('unsit') // still held: Alice never started the timelock
  })

  // Not a bug, for contrast: with one relay the timelock stays stopped after a menu capture.
  it('a menu capture (one relay) keeps the timelock stopped, as documented', async () => {
    const f = await cage('ROLES D|S\nONSIT NONE\nTIMELOCK 1')
    const alice = await rlvAvatar(f, 'Alice')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(alice, 1)
    f.sit(bob, 2)
    f.settle(3_000)
    openControl(f, alice, bob)
    answer(f, alice, 'Capture')
    f.settle(90_000)
    expect(rules(f, bob)).toContain('unsit')
    openControl(f, alice, bob)
    expect(lastRlv(f, alice).message).toContain('(stopped)')
  })

  // FIXED (same cause as above, used on purpose): the status channel is a positive channel and
  // is said in clear on the public relay channel ("@getstatus=<channel>"), so the captive
  // can type "/<channel> x" in chat to start a timelock the controller stopped, and be
  // released when it runs out (an escape). Same fix.
  it('a captive cannot start a stopped timelock by chatting on the status channel', async () => {
    const f = await cage('ROLES D|S\nONSIT NONE\nTIMELOCK 1')
    const alice = await rlvAvatar(f, 'Alice')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(alice, 1)
    f.sit(bob, 2)
    f.settle(3_000)
    openControl(f, alice, bob)
    answer(f, alice, 'Capture')
    f.settle(4_000)
    expect(rules(f, bob)).toContain('unsit')
    const channel = Number(/@getstatus=(\d+)/.exec(relayed(f, bob).join('|'))![1])
    f.say(bob, channel, 'hello') // Bob chats on the status channel
    f.settle(90_000)
    expect(rules(f, bob)).toContain('unsit')
  })
})

describe('[LS]root-RLV: release before the notecard reset, away captives on timelock expiry', () => {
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

  it('editing the notecard releases the captive (said in chat, relay told !release)', async () => {
    const f = await cage('ROLES D|S\nONCAPTURE @unsit=n|@tplm=n')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(bob)
    f.settle(5_000)
    expect(rules(f, bob)).toEqual(expect.arrayContaining(['unsit', 'tplm']))
    f.setNotecard('LSpos', lspos('ROLES D|S\nONCAPTURE @unsit=n|@tplm=n\nTIMELOCK 10', 2))
    f.settle(5_000)
    expect(rules(f, bob)).toEqual([])
    expect(relayed(f, bob)).toContain('!release')
    expect(saidLocal(f)).toContain('Bob Resident was released.')
    expect(rlv(f).crashed).toBe(false)
  })

  it('a captive away when the timelock runs out is released (relay told !release) and dropped from the hover text', async () => {
    const f = await cage('ROLES D|S\nTIMELOCK 1\nRECAPTURE 1')
    const bob = await rlvAvatar(f, 'Bob')
    const alice = f.avatar('Alice')
    f.sit(bob)
    f.settle(5_000)
    f.sit(alice)
    f.settle(2_000)
    f.logOff(bob) // away: logged off
    f.settle(90_000)
    expect(relayed(f, bob)).toContain('!release')
    expect(hover(f)).not.toContain('Bob Resident')
  })
})

// Releasing a captive who is away from the region (llKey2Name "") on timelock expiry and on [STOP]:
// the name recorded at capture, and !release.
describe('[LS]root-RLV: releasing a captive who is away from the region', () => {
  /** A minimal RLV relay (ORG 1.100). */
  const relaySource = `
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

  async function cage(settings: string, seats = 2) {
    const sits = ['[LS]sit', ...Array.from({ length: seats - 1 }, (_, i) => `[LS]sit ${i + 1}`)]
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: [...sits, '[LS]root-RLV', '[LS]root-control', '[LS]root-security'],
      prims: seats,
      notecards: { LSpos: [settings, ...Array.from({ length: seats }, (_, i) => SEAT(i))].join('\n') },
      animations: ['wait', 'dom', 'sub'],
    })
    f.start()
    f.world.addRegion('Far', { x: 2048, y: 0 })
    return f
  }

  async function rlvAvatar(f: Furniture, name: string): Promise<Avatar> {
    rlvN += 1
    const av = { key: `00000000-0000-0000-0000-0000002f${rlvN.toString(16).padStart(4, '0')}`, name: `${name} Resident` }
    f.world.addAvatar({
      region: REGION, key: av.key, username: `${name.toLowerCase()}.resident`, name: av.name,
      position: { x: 128, y: 126, z: 25 }, viewer: { profile: 'rlva' },
    })
    const relay = await loadLinkset({
      world: f.world, region: REGION, owner: av.key, position: { x: 128, y: 126, z: 25 },
      prims: [{ name: 'Relay', scripts: [{ name: 'relay', source: { source: relaySource, filename: 'rlv-relay-regress.luau' } }] }],
    })
    relay.linkset.attachToAvatar(av.key, 39)
    relay.linkset.startAll()
    f.settle(500)
    return av
  }

  const rlv = (f: Furniture) => f.script('[LS]root-RLV')
  const saidLocal = (f: Furniture) => rlv(f).chat.filter((c) => c.channel === 0).map((c) => c.text)
  const hover = (f: Furniture) => rlv(f).callsOf('llSetText').map((c) => String(c.args[0])).at(-1) ?? ''
  const relayed = (f: Furniture, av: Avatar) => rlv(f).chat
    .filter((c) => c.channel === RELAY_CHANNEL && c.text.startsWith(`RLV,${av.key},`))
    .map((c) => c.text.slice(`RLV,${av.key},`.length))
  /** What llKey2Name last answered [LS]root-RLV for an avatar. */
  const nameNow = (f: Furniture, av: Avatar) => rlv(f).callsOf('llKey2Name').filter((c) => String(c.args[0]) === av.key).at(-1)?.returned
  for (const away of ['teleports to another region', 'logs off'] as const) {
    describe(`the captive ${away}`, () => {
      /** Bob, captured on sit; Alice sits too (keeps the timelock counting); then Bob leaves: he teleports to
       * another region (which knows his name for about 49 s more, as in Second Life; after that llKey2Name
       * answers ""), or he logs off (no name at once). `awayMs`: how long he has been away. */
      async function bobAway(settings: string, awayMs = 3_000) {
        const f = await cage(settings)
        const bob = await rlvAvatar(f, 'Bob')
        const alice = f.avatar('Alice')
        f.sit(bob)
        f.settle(5_000)
        expect(saidLocal(f)).toContain('Bob Resident was captured!')
        f.sit(alice)
        f.settle(2_000)
        if (away === 'logs off') {
          f.logOff(bob)
        } else {
          const wb = f.world.avatars.find((a) => a.key === bob.key)!
          expect(f.world.teleportAvatar(wb, { x: 2048 + 128, y: 128, z: 30 })).toBe(true)
        }
        f.settle(awayMs)
        expect(f.seated.map((a) => a.key)).toEqual([alice.key])
        return { f, bob, alice }
      }

      it('while away, the hover text still lists the name recorded at capture', async () => {
        const { f } = await bobAway('ROLES D|S\nTIMELOCK 5', 60_000)
        expect(hover(f)).toContain('Captive:\n"Bob Resident"')
      })

      it('timelock expiry: "<name at capture> was released." and the relay is told !release', async () => {
        const { f, bob } = await bobAway('ROLES D|S\nTIMELOCK 2')
        const n = relayed(f, bob).length
        f.settle(150_000) // the 2 minutes run out about 110 s after Bob left
        expect(saidLocal(f).filter((t) => t.endsWith('was released.'))).toEqual(['Bob Resident was released.'])
        expect(nameNow(f, bob)).toBe('') // the release asked for the name: unknown, Bob is away
        expect(relayed(f, bob).slice(n)).toContain('!release')
        expect(hover(f)).toBe('')
      })

      it('[STOP] from the pose menu (90100): "<name at capture> was released." and !release', async () => {
        const { f, bob } = await bobAway('ROLES D|S', 60_000)
        const n = relayed(f, bob).length
        f.broadcast(90100, '0|[STOP]', 'a-plugin') // not an avatar key: stops as in AVsitter
        f.settle(3_000)
        expect(saidLocal(f).filter((t) => t.endsWith('was released.'))).toEqual(['Bob Resident was released.'])
        expect(nameNow(f, bob)).toBe('') // the release asked for the name: unknown, Bob is away
        expect(relayed(f, bob).slice(n)).toContain('!release')
        expect(hover(f)).toBe('')
        expect(f.seated).toEqual([])
      })
    })
  }
})
