// [LS]root-RLV settings lines and DUMP, and notecard saves while avatars sit or are captured (relay still
// heard, ONSIT ASK answers, no leftover listens, captives released).
//
// Most tests check the relay commands the furniture says and answer them the way a relay worn by the
// avatar would (the answer comes from the avatar's key; for an avatar, llGetOwnerKey returns the avatar
// itself). The tests "with real relays" use a minimal RLV relay worn by the avatar and rezless's RLV
// viewer (Firestorm RLVa profile), and check the restrictions on the captive's viewer.
import { describe, it, expect } from 'vitest'
import { loadLinkset } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER, REGION } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'
import { hover, lastRlv, NAK, openControl, RELAY_CHANNEL, relayConfirms, relayed, relaySource, rlv, rlvDialogs, rules } from './_helpers.js'
import type { Options } from './_helpers.js'

// numbers the avatars this file makes (rlvAvatar in _helpers.ts counts from 1)
let n = 100

const SEAT = (n: number) => `SITTER ${n}
POSE Wait|wait
POSE Dom1|dom
POSE Sub1|sub
{Wait}<0,${n * 0.3},0.5><0,0,0>
{Dom1}<0,${n * 0.3},0.5><0,0,0>
{Sub1}<0,${n * 0.3},0.5><0,0,0>`

const activeListens = (f: Furniture) => rlv(f).listens.filter((l) => l.active).length

function answer(f: Furniture, av: Avatar, button: string, d = lastRlv(f, av)) {
  const b = d.buttons.find((x) => x === button) ?? d.buttons.find((x) => x.startsWith(button))
  if (!b) throw new Error(`button "${button}" not in ${JSON.stringify(d.buttons)}`)
  f.say(av, d.channel, b)
}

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

describe('LuaSitter2 [LS]root-RLV settings lines', () => {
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

  it('reads the notecard with the dataserver reader when the fast reader answers NAK', async () => {
    const f = await furniture('ROLES D|S\nONCAPTURE @unsit=n|@tplm=n', { nak: true })
    f.settle(3_000)
    expect(f.script('[LS]root-RLV').callsOf('llGetNotecardLine').length).toBeGreaterThan(0)
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    expect(relayed(f, bob)).toContain('@unsit=n|@tplm=n')
  })

  it('a line pasted from a DUMP (chat prefix up to "◆") is read', async () => {
    const f = await furniture('ROLES D|S\n[12:00] Furniture: ◆ONCAPTURE @fly=n')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    expect(relayed(f, bob)).toContain('@fly=n')
  })

  it('BRAND names the RLV menus', async () => {
    const { f, alice } = await aliceControlsBob('ROLES D|S\nBRAND Dungeon Deluxe')
    expect(lastRlv(f, alice).message.startsWith('Dungeon Deluxe 3.0-lua1\n\nRLV ▸ Bob')).toBe(true)
  })

  it('HTEXT 0 sends the hover text to other scripts (90207) instead of showing it', async () => {
    const f = await furniture('ROLES D|S\nHTEXT 0')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    relayConfirms(f, bob)
    const sent = f.linked().filter((m) => m.num === 90207)
    expect(sent.at(-1)!.str).toContain('Captive:\n"Bob Resident"')
    expect(sent.at(-1)!.id).toBe('<0.00000, 1.00000, 0.00000>') // green: keys available
    // only the empty text set at start, before the notecard was read
    expect(f.script('[LS]root-RLV').callsOf('llSetText').map((c) => c.args[0])).toEqual([''])
  })

  it('HTEXT 3 lifts the hover text by two lines', async () => {
    const f = await furniture('ROLES D|S\nHTEXT 3')
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    relayConfirms(f, bob)
    expect(hover(f).endsWith('Keys available\n \n ')).toBe(true)
  })

  it('reloads the settings when the pose notecard changes', async () => {
    const f = await furniture('ROLES D|S\nONSIT NONE')
    f.setNotecard('LSpos', card('ROLES D|S\nONSIT CAPTURE\nONCAPTURE @unsit=n|@edit=n'))
    f.settle(3_000)
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(5_000)
    expect(relayed(f, bob)).toContain('@unsit=n|@edit=n')
  })

  it('a second copy ("[LS]root-RLV 1") removes itself and tells the owner', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]root-RLV 1'],
      notecards: { LSpos: card('ROLES D|S') },
    })
    f.start()
    const s = f.script('[LS]root-RLV 1')
    expect(s.callsOf('llRemoveInventory').map((c) => c.args[0])).toEqual(['[LS]root-RLV 1'])
    const d = f.dialogsFor({ key: OWNER, name: 'Owner Resident' }).at(-1)!
    expect(d.message).toContain('[LS]root-RLV 1 ==Script Removed==')
    expect(d.message).toContain('Use only one copy of this script!')
    expect(s.callsOf('llInstantMessage')).toHaveLength(1)
  })

  it('DUMP (90020): only sitter 0 gets the settings lines; another script\'s 90020 is ignored', async () => {
    const f = await furniture('ROLES D|S\nTIMELOCK 5\nRLV 1\nSUBCONTROL 1\nHTEXT 2\nRECAPTURE 1\nONTOUCH ASK\nONRELEASE @clear')
    const before = f.linked().length
    f.sendLinked('[LS]root-RLV', 90020, '1', '[LS]root-RLV')
    f.sendLinked('[LS]root-RLV', 90020, '0', '[LS]faces')
    expect(f.linked().slice(before).filter((m) => m.num === 90021 || m.num === 90022)).toEqual([
      { num: 90021, str: '1', id: '[LS]root-RLV' },
    ])
    f.sendLinked('[LS]root-RLV', 90020, '0', '[LS]root-RLV')
    const lines = f.linked().filter((m) => m.num === 90022).map((m) => m.str)
    expect(lines).toEqual(['TIMELOCK 5', 'RLV 1', 'SUBCONTROL 1', 'HTEXT 2', 'RECAPTURE 1', 'ONTOUCH ASK', 'ONRELEASE @clear'])
  })
})

describe('LuaSitter2 [LS]root-RLV in DUMP (AVsitter issue #18)', () => {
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

  it('writes the RLV settings', async () => {
    const f = await furniture('ROLES D|S\nONSIT ASK\nTIMELOCK 5\nDOMPOSE Dom1', ['[LS]adjuster'])
    const adjuster = f.script('[LS]adjuster')
    f.broadcast(90100, '0|[DUMP]|', OWNER)
    f.settle(30_000)
    const text = adjuster.chat.map((c) => c.text).join('\n')
    expect(text).toContain('ROLES D|S')
    expect(text).toContain('ONSIT ASK')
    expect(text).toContain('TIMELOCK 5')
    expect(text).toContain('DOMPOSE Dom1')
  })
})

// After a reset while avatars sit (a notecard save), the ask-role and relay-check listens are opened
// at start, so the relay of a seated avatar is heard and role answers are taken. Edge cases: several
// saves in a row, a save with nobody seated, standing up after a save (no listens left behind).
describe('[LS]root-RLV: listens after a notecard save while avatars sit', () => {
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

  const lspos = (settings: string) => [settings, SEAT(0), SEAT(1)].join('\n')

  async function cage(settings: string) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]root-RLV', '[LS]root-control', '[LS]root-security'],
      prims: 2,
      notecards: { LSpos: lspos(settings) },
      animations: ['wait', 'dom', 'sub'],
    })
    f.start()
    return f
  }

  async function rlvAvatar(f: Furniture, name: string): Promise<Avatar> {
    n += 1
    const av = { key: `00000000-0000-0000-0000-0000002f${n.toString(16).padStart(4, '0')}`, name: `${name} Resident` }
    f.world.addAvatar({
      region: REGION, key: av.key, username: `${name.toLowerCase()}.resident`, name: av.name,
      position: { x: 128, y: 126, z: 25 }, viewer: { profile: 'rlva' },
    })
    const relay = await loadLinkset({
      world: f.world,
      region: REGION,
      owner: av.key,
      position: { x: 128, y: 126, z: 25 },
      prims: [{ name: 'Relay', scripts: [{ name: 'relay', source: { source: relaySource, filename: 'rlv-relay-fix2.luau' } }] }],
    })
    relay.linkset.attachToAvatar(av.key, 39)
    relay.linkset.startAll()
    f.settle(500)
    return av
  }

  function save(f: Furniture, settings: string, extra: string) {
    f.setNotecard('LSpos', lspos(settings) + extra)
    f.settle(5_000)
  }

  const NONE = 'ROLES D|S\nONSIT NONE'

  it('after two saves in a row, the relay is still heard and the capture works', async () => {
    const f = await cage(NONE)
    const alice = await rlvAvatar(f, 'Alice')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(alice, 1)
    f.sit(bob, 2)
    f.settle(3_000)
    save(f, NONE, '\n')
    save(f, NONE, '\n\n')
    openControl(f, alice, bob)
    expect(lastRlv(f, alice).message).not.toContain('No RLV relay found')
    answer(f, alice, 'Capture')
    f.settle(4_000)
    expect(rules(f, bob)).toContain('unsit')
    expect(rlv(f).crashed).toBe(false)
  })

  it('the listens after a save while seated are the same as before it (no extra, no leak)', async () => {
    const f = await cage(NONE)
    const alice = await rlvAvatar(f, 'Alice')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(alice, 1)
    f.sit(bob, 2)
    f.settle(3_000)
    const before = activeListens(f)
    save(f, NONE, '\n')
    expect(activeListens(f)).toBe(before)
    // a sit / stand after the save replaces the listens instead of adding more
    f.stand(bob)
    f.settle(2_000)
    f.sit(bob, 2)
    f.settle(3_000)
    expect(activeListens(f)).toBe(before)
  })

  it('a save with nobody seated opens no ask-role / relay-check listens', async () => {
    const f = await cage(NONE)
    f.settle(2_000)
    const idle = activeListens(f)
    save(f, NONE, '\n')
    expect(activeListens(f)).toBe(idle)
    expect(rlv(f).crashed).toBe(false)
  })

  it('standing up after a save while seated closes the listens it opened', async () => {
    const f = await cage(NONE)
    f.settle(2_000)
    const idle = activeListens(f)
    const alice = await rlvAvatar(f, 'Alice')
    f.sit(alice, 1)
    f.settle(3_000)
    save(f, NONE, '\n')
    expect(activeListens(f)).toBeGreaterThan(idle)
    f.stand(alice)
    f.settle(2_000)
    expect(activeListens(f)).toBe(idle)
  })

  it('an avatar who sits after the save is still asked and captured as before', async () => {
    const f = await cage(NONE)
    const alice = await rlvAvatar(f, 'Alice')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(alice, 1)
    f.settle(3_000)
    save(f, NONE, '\n')
    f.sit(bob, 2)
    f.settle(3_000)
    openControl(f, alice, bob)
    expect(lastRlv(f, alice).message).not.toContain('No RLV relay found')
    answer(f, alice, 'Capture')
    f.settle(4_000)
    expect(rules(f, bob)).toContain('unsit')
  })

  it('ONSIT ASK: a role question answered after the save is heard', async () => {
    const ASK = 'ROLES D|S\nONSIT ASK\nWAITPOSE Wait\nDOMPOSE Dom1\nSUBPOSE Sub1'
    const f = await cage(ASK)
    const alice = await rlvAvatar(f, 'Alice')
    f.sit(alice, 1)
    f.settle(3_000)
    const asked = rlvDialogs(f, alice).filter((d) => d.message.includes('Please select your role')).length
    save(f, ASK, '\n')
    const roles = rlvDialogs(f, alice).filter((d) => d.message.includes('Please select your role'))
    expect(roles.length).toBe(asked + 1)
    answer(f, alice, roles.at(-1)!.buttons[0]!, roles.at(-1)!)
    f.settle(4_000)
    expect(f.playing(alice)).toEqual(['dom'])
  })
})

// [LS]root-RLV
describe('[LS]root-RLV: notecard saved while avatars sit', () => {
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

  const relayed = (f: Furniture, av: Avatar) => rlv(f).chat
    .filter((c) => c.channel === RELAY_CHANNEL && c.text.startsWith(`RLV,${av.key},`))
    .map((c) => c.text.slice(`RLV,${av.key},`.length))

  // FIXED: [LS]root-RLV opened its relay-check and ask-role listens only in
  // changed(CHANGED_LINK), never at start (same in AVsitter [AV]root-RLV.lsl:1235-1243).
  // After a notecard save while avatars sit, the relay of a seated submissive was not
  // heard ("No RLV relay found") until someone sat or stood. state_entry now opens
  // them when avatars are seated.
  it('after a notecard save, the dominant can still capture the seated submissive', async () => {
    const f = await cage('ROLES D|S\nONSIT NONE')
    const alice = await rlvAvatar(f, 'Alice')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(alice, 1)
    f.sit(bob, 2)
    f.settle(3_000)
    f.setNotecard('LSpos', lspos('ROLES D|S\nONSIT NONE', 2) + '\n')
    f.settle(5_000)
    openControl(f, alice, bob)
    expect(lastRlv(f, alice).message).not.toContain('No RLV relay found')
    answer(f, alice, 'Capture')
    f.settle(4_000)
    expect(rules(f, bob)).toContain('unsit')
  })

  it('a captive away (stood up, RECAPTURE 1) when the notecard is saved is released too', async () => {
    const f = await cage('ROLES D|S\nRECAPTURE 1')
    const bob = await rlvAvatar(f, 'Bob')
    const alice = f.avatar('Alice')
    f.sit(bob)
    f.settle(5_000)
    expect(rules(f, bob)).toContain('unsit')
    f.sit(alice)
    f.stand(bob)
    f.settle(2_000)
    f.setNotecard('LSpos', lspos('ROLES D|S\nRECAPTURE 1\nTIMELOCK 5', 2))
    f.settle(5_000)
    expect(relayed(f, bob)).toContain('!release')
    expect(rlv(f).crashed).toBe(false)
  })
})

describe('[LS]root-RLV: notecard edits with real relays', () => {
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

  // FIXED (was a bug, also in AVsitter: [AV]root-RLV changed() calls llResetScript on a new notecard
  // key, same code). Saving the pose notecard (or adding/renaming it) while someone is
  // captured resets the script ([LS]root-RLV.luau:1806-1809): CAPTIVES, the controller
  // and SITTING_AVATARS are lost and nothing is sent to the relay. The captive stays
  // seated and restricted (@unsit=n and whatever ONCAPTURE set), the hover text no longer
  // lists them, their RLV menu offers no Release, and even [STOP] only llUnSits them
  // (release_all has nobody to release), leaving every restriction on their viewer until
  // they use their relay's safeword. Severity: high (a creator editing the notecard of a
  // furniture in use, or an owner resetting, leaves the captive restricted).
  // Fix: release (or remember) the captives before the reset, e.g. send
  // baseReleaseRestrictions + "!release" to each captive first, or re-read the notecard
  // without resetting. Compatibility: no notecard/API change.
  it('editing the notecard while someone is captured does not leave them restricted', async () => {
    const f = await cage('ROLES D|S\nONCAPTURE @unsit=n|@tplm=n')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(bob)
    f.settle(5_000)
    expect(rules(f, bob)).toEqual(expect.arrayContaining(['unsit', 'tplm']))
    f.setNotecard('LSpos', lspos('ROLES D|S\nONCAPTURE @unsit=n|@tplm=n\nTIMELOCK 10', 2)) // the owner saves the notecard
    f.settle(5_000)
    // the owner (or the captive's friend) presses [STOP]: everybody is released and stands
    f.broadcast(90015, '', OWNER)
    f.settle(3_000)
    expect(rules(f, bob)).toEqual([])
  })
})
