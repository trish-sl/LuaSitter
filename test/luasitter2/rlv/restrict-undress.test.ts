// [LS]root-RLV Restrict and Un/Dress menus (Undress, Detach, Fast Strip, Browse #RLV), 90208 / 90209, and
// these menus after a release or for avatars who are not captives.
//
// Most tests check the relay commands the furniture says and answer them the way a relay worn by the
// avatar would (the answer comes from the avatar's key; for an avatar, llGetOwnerKey returns the avatar
// itself). The tests "with real relays" use a minimal RLV relay worn by the avatar and rezless's RLV
// viewer (Firestorm RLVa profile), and check the restrictions on the captive's viewer.
import { describe, it, expect } from 'vitest'
import { loadLinkset } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, REGION } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'
import { answer, channelOf, lastRlv, NAK, openControl, type Options, RELAY_CHANNEL, relayConfirms, relayed, relaySource, rlv, rlvDialogs, rules, saidLocal } from './_helpers.js'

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

let n = 0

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

describe('LuaSitter2 [LS]root-RLV Restrict menu', () => {
  async function restrict() {
    const r = await aliceControlsBob()
    r.f.say(r.alice, lastRlv(r.f, r.alice).channel, 'Restrict')
    const status = channelOf(r.f, r.bob, /^@getstatus=(\d+)$/)
    r.f.say(r.bob, status, '/sendchat/fly') // Bob's relay: chat already restricted
    return { ...r, status }
  }

  it('asks the relay which restrictions are set, and shows each as allowed (✔) or restricted (✘)', async () => {
    const { f, alice } = await restrict()
    const d = lastRlv(f, alice)
    expect(d.message).toContain('LuaSitter RLV Restrict 3.0-lua1\n\nRLV for Bob Resident')
    expect(d.buttons).toContain('[BACK]')
    expect(d.buttons).toContain('✘ Chat              .')
    expect(d.buttons).toContain('✔ IM                .')
    expect(d.buttons).toContain('✔ Map               .') // two commands, neither set
    for (const b of d.buttons) expect(new TextEncoder().encode(b).length).toBeLessThanOrEqual(24)
  })

  it('a button toggles the restriction, says so, and asks the relay again', async () => {
    const { f, alice, bob, status } = await restrict()
    let before = relayed(f, bob).length
    answer(f, alice, '✔ Map               .')
    expect(relayed(f, bob).slice(before)).toEqual(['@showworldmap=n', '@showminimap=n', `@getstatus=${status}`])
    expect(saidLocal(f)).toContain('Bob is restricted from seeing their map.')
    before = relayed(f, bob).length
    answer(f, alice, '✘ Chat              .')
    expect(relayed(f, bob).slice(before)).toEqual(['@sendchat=y', `@getstatus=${status}`])
    expect(saidLocal(f)).toContain('Bob is no longer restricted from sending chat.')
  })

  it('[BACK] returns to Bob\'s RLV menu', async () => {
    const { f, alice } = await restrict()
    answer(f, alice, '[BACK]')
    f.settle(3_000)
    expect(lastRlv(f, alice).message).toContain('RLV ▸ Bob Resident\nCaptured.')
  })

  it('another script can open it with 90209 (id "captive|controller|title")', async () => {
    const { f, bob, alice } = await aliceControlsBob()
    f.broadcast(90209, '', `${bob.key}|${alice.key}|Limits`)
    f.say(bob, channelOf(f, bob, /^@getstatus=(\d+)$/), '')
    expect(lastRlv(f, alice).message).toContain('LuaSitter RLV Limits 3.0-lua1')
    expect(lastRlv(f, alice).buttons).toContain('✔ Chat              .')
  })
})

describe('LuaSitter2 [LS]root-RLV Un/Dress menu', () => {
  async function undress() {
    const r = await aliceControlsBob()
    r.f.say(r.alice, lastRlv(r.f, r.alice).channel, 'Un/Dress')
    return r
  }

  it('offers Browse #RLV, Fast Strip, Undress, Detach and [BACK]', async () => {
    const { f, alice } = await undress()
    const d = lastRlv(f, alice)
    expect(d.message).toContain('LuaSitter RLV Un/Dress 3.0-lua1\n\nUn/Dress menu for Bob Resident')
    expect([...d.buttons].sort()).toEqual([' ', 'Browse #RLV', 'Detach', 'Fast Strip', 'Undress', '[BACK]'])
    answer(f, alice, '[BACK]')
    f.settle(3_000)
    expect(lastRlv(f, alice).message).toContain('RLV ▸ Bob Resident')
  })

  it('Undress lists the clothes Bob wears; choosing one removes it, then asks again', async () => {
    const { f, alice, bob } = await undress()
    answer(f, alice, 'Undress')
    const ch = channelOf(f, bob, /^@getoutfit=(\d+)$/)
    f.say(bob, ch, '100100000000000') // gloves, shirt
    const d = lastRlv(f, alice)
    expect(d.message).toContain('Undress menu for Bob Resident\n\nThe captive\'s RLV setup may prevent some items from being removed.')
    expect([...d.buttons].sort()).toEqual(['[BACK]', 'gloves', 'shirt'])
    const before = relayed(f, bob).length
    answer(f, alice, 'shirt')
    expect(relayed(f, bob).slice(before)).toEqual(['@remoutfit:shirt=force'])
    f.settle(2_000)
    expect(relayed(f, bob).slice(before)).toEqual(['@remoutfit:shirt=force', `@getoutfit=${ch}`])
    answer(f, alice, '[BACK]') // back to the Un/Dress menu
    expect(lastRlv(f, alice).message).toContain('Un/Dress menu for Bob Resident')
  })

  it('Detach lists the attachments, paged past 11, and removes the one chosen', async () => {
    const { f, alice, bob } = await undress()
    answer(f, alice, 'Detach')
    const ch = channelOf(f, bob, /^@getattach=(\d+)$/)
    f.say(bob, ch, '1'.repeat(41)) // everything worn
    const page1 = lastRlv(f, alice).buttons
    expect(page1).toEqual(expect.arrayContaining(['[BACK]', '[<<]', '[>>]', 'chest', 'skull']))
    expect(page1).toHaveLength(12)
    answer(f, alice, '[>>]')
    const page2 = lastRlv(f, alice).buttons
    expect(page2).not.toContain('chest')
    answer(f, alice, '[<<]')
    answer(f, alice, '[<<]') // wraps to the last page
    expect(lastRlv(f, alice).buttons).toContain('root')
    answer(f, alice, '[>>]') // and past the last page back to the first
    expect(lastRlv(f, alice).buttons).toContain('chest')
    answer(f, alice, '[<<]')
    const before = relayed(f, bob).length
    answer(f, alice, 'root')
    f.settle(2_000)
    expect(relayed(f, bob).slice(before)).toEqual(['@remattach:root=force', `@getattach=${ch}`])
  })

  it('nothing worn: says so', async () => {
    const { f, alice, bob } = await undress()
    answer(f, alice, 'Detach')
    f.say(bob, channelOf(f, bob, /^@getattach=(\d+)$/), '0000')
    expect(lastRlv(f, alice).message).toContain('The captive is not wearing any items to detach.')
  })

  it('Fast Strip asks first; YES! removes every clothing layer and attachment but the skull', async () => {
    const { f, alice, bob } = await undress()
    answer(f, alice, 'Fast Strip')
    expect(lastRlv(f, alice).message).toContain('Are you really sure?')
    const before = relayed(f, bob).length
    answer(f, alice, 'YES!')
    const sent = relayed(f, bob).slice(before)
    expect(sent).toContain('@remoutfit:gloves=force')
    expect(sent).toContain('@remoutfit:tattoo=force')
    expect(sent).toContain('@remattach:chest=force')
    expect(sent).toContain('@remattach:root=force')
    expect(sent).not.toContain('@remattach:skull=force')
    expect(sent.filter((c) => c.startsWith('@remoutfit:') || c.startsWith('@remattach:'))).toHaveLength(11 + 31)
    expect(lastRlv(f, alice).message).toContain('Un/Dress menu for Bob Resident')
  })

  it('Browse #RLV: a folder can be worn ([➕]) or removed ([➖]), and [BACK] goes up a folder', async () => {
    const { f, alice, bob } = await undress()
    answer(f, alice, 'Browse #RLV')
    const ch = channelOf(f, bob, /^@getinvworn=(\d+)$/)
    f.say(bob, ch, '|10,Shoes|20')
    expect(lastRlv(f, alice).message).toContain('Folder: /\n[none worn]')
    answer(f, alice, '◑ Shoes')
    expect(relayed(f, bob).at(-1)).toBe(`@getinvworn:Shoes=${ch}`)
    f.say(bob, ch, '|20')
    const d = lastRlv(f, alice)
    expect(d.message).toContain('Folder: /Shoes\n[some worn]')
    expect(d.buttons).toEqual(expect.arrayContaining(['[➕]', '[➖]']))
    let before = relayed(f, bob).length
    answer(f, alice, '[➕]')
    f.settle(4_000)
    expect(relayed(f, bob).slice(before)).toEqual(['@attach:Shoes=force', `@getinvworn:Shoes=${ch}`])
    before = relayed(f, bob).length
    answer(f, alice, '[➖]')
    expect(relayed(f, bob).slice(before)).toEqual(['@detach:Shoes=force'])
    answer(f, alice, '[BACK]')
    expect(relayed(f, bob).at(-1)).toBe(`@getinvworn:=${ch}`)
    f.say(bob, ch, '|30,Shoes|33')
    expect(lastRlv(f, alice).message).toContain('[all worn]')
    expect(lastRlv(f, alice).buttons).toContain('● Shoes')
    answer(f, alice, '[BACK]') // at the top: the Un/Dress menu
    expect(lastRlv(f, alice).message).toContain('Un/Dress menu for Bob Resident')
  })

  it('Browse #RLV: an empty #RLV folder', async () => {
    const { f, alice, bob } = await undress()
    answer(f, alice, 'Browse #RLV')
    f.say(bob, channelOf(f, bob, /^@getinvworn=(\d+)$/), '|0')
    expect(lastRlv(f, alice).message).toContain('#RLV folder empty')
  })

  it('stops listening to the relay when the captive stands up', async () => {
    const { f, alice, bob } = await undress()
    answer(f, alice, 'Undress')
    const ch = channelOf(f, bob, /^@getoutfit=(\d+)$/)
    const shown = rlvDialogs(f, alice).length
    f.stand(bob)
    f.settle(2_000)
    f.say(bob, ch, '100100000000000')
    expect(rlvDialogs(f, alice)).toHaveLength(shown)
  })

  it('another script can open it with 90208', async () => {
    const { f, bob, alice } = await aliceControlsBob()
    f.broadcast(90208, '', `${bob.key}|${alice.key}|Clothes`)
    expect(lastRlv(f, alice).message).toContain('LuaSitter RLV Clothes 3.0-lua1\n\nUn/Dress menu for Bob Resident')
  })
})

describe('[LS]root-RLV: stale Restrict menus', () => {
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

  const relayed = (f: Furniture, av: Avatar) => rlv(f).chat
    .filter((c) => c.channel === RELAY_CHANNEL && c.text.startsWith(`RLV,${av.key},`))
    .map((c) => c.text.slice(`RLV,${av.key},`.length))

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

  it('releasing the captive from the menu closes the Restrict menu', async () => {
    const { f, alice, bob } = await aliceHoldsBob('ROLES D|S\nONSIT NONE\nONRELEASE @unsit=y')
    openControl(f, alice, bob)
    answer(f, alice, 'Restrict')
    f.settle(1_000)
    const restrict = lastRlv(f, alice)
    expect(restrict.message).toContain('RLV for Bob Resident')
    openControl(f, alice, bob)
    answer(f, alice, 'Release')
    f.settle(2_000)
    expect(rules(f, bob)).toEqual([])
    answer(f, alice, '✔ Chat', restrict)
    f.settle(1_000)
    expect(rules(f, bob)).not.toContain('sendchat')
    expect(relayed(f, bob)).not.toContain('@sendchat=n')
  })

  it('another dominant taking control (menu unlocked) closes the previous controller\'s Restrict menu', async () => {
    const f = await cage('ROLES D|D|S\nONSIT NONE', 3)
    const alice = await rlvAvatar(f, 'Alice')
    const carol = await rlvAvatar(f, 'Carol')
    const bob = await rlvAvatar(f, 'Bob')
    f.sit(alice, 1)
    f.sit(carol, 2)
    f.sit(bob, 3)
    f.settle(3_000)
    openControl(f, alice, bob)
    answer(f, alice, 'Capture')
    f.settle(4_000)
    openControl(f, alice, bob)
    answer(f, alice, 'Unlock menu')
    f.settle(500)
    openControl(f, alice, bob)
    answer(f, alice, 'Restrict')
    f.settle(1_000)
    const restrict = lastRlv(f, alice)
    expect(restrict.message).toContain('RLV for Bob Resident')
    openControl(f, carol, bob) // Carol takes control
    answer(f, alice, '✔ Chat', restrict)
    f.settle(1_000)
    expect(rules(f, bob)).not.toContain('sendchat')
    // Carol's own Restrict menu works
    answer(f, carol, 'Restrict')
    f.settle(1_000)
    answer(f, carol, '✔ Chat')
    f.settle(1_000)
    expect(rules(f, bob)).toContain('sendchat')
  })
})

describe('[LS]root-RLV: Restrict menu with real relays', () => {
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

  /** Press a button of the last [LS]root-RLV dialog of an avatar (startsWith for padded labels). */
  function answer(f: Furniture, av: Avatar, button: string, d = lastRlv(f, av)) {
    const b = d.buttons.find((x) => x === button) ?? d.buttons.find((x) => x.startsWith(button))
    if (!b) throw new Error(`button "${button}" not in ${JSON.stringify(d.buttons)}`)
    f.say(av, d.channel, b)
  }

  // FIXED (was a bug, also in AVsitter: [AV]root-RLV-extra keeps its menu and status listens until the
  // captive stands up, same code). The Restrict / Un/Dress menu keeps listening to its
  // controller until X.slave stands up (luau:1471-1473 is the only xClose call besides a
  // new xOpen); release() (luau:528-544) does not close it. When the captive is released
  // but stays seated (ONRELEASE without @unsit=force, or a relay that ignores it), the
  // controller's Restrict dialog that is still open keeps sending @sendchat=n etc. to the
  // relay of someone who is no longer a captive: nothing will ever send them !release,
  // so these restrictions stay until their relay's safeword. The same stale menu also
  // works for a controller who has lost control to someone who locked the menu.
  // Severity: medium. Fix: xClose() in release() when id == X.slave (and when a new
  // controller takes over); ignore X menu answers for a non-captive. Compatibility: none.
  it('the Restrict menu stops working when its captive is released', async () => {
    const f = await cage('ROLES D|S\nTIMELOCK 1\nONRELEASE @unsit=y')
    const bob = await rlvAvatar(f, 'Bob')
    const alice = f.avatar('Alice')
    f.sit(bob)
    f.settle(5_000)
    f.sit(alice)
    f.settle(2_000)
    openControl(f, alice, bob)
    answer(f, alice, 'Restrict')
    f.settle(1_000)
    const restrict = lastRlv(f, alice)
    expect(restrict.message).toContain('RLV for Bob Resident')
    f.settle(70_000) // the timelock frees Bob; ONRELEASE @unsit=y: he stays seated
    expect(saidLocal(f)).toContain('Bob Resident was released.')
    expect(rules(f, bob)).toEqual([])
    expect(f.seated.map((a) => a.key)).toContain(bob.key)
    answer(f, alice, '✔ Chat', restrict) // Alice's Restrict dialog is still open
    expect(rules(f, bob)).not.toContain('sendchat')
  })
})

// A Restrict / Un/Dress menu opened by another script (90208 / 90209) for an avatar who is not a
// captive here keeps working, as in [AV]root-RLV-extra.
describe('[LS]root-RLV: a 90208 / 90209 menu for an avatar who is not a captive here', () => {
  const RELAY_CHANNEL = -1812221819
  const relayed = (f: Furniture, av: Avatar) => f.script('[LS]root-RLV').chat
    .filter((c) => c.channel === RELAY_CHANNEL && c.text.startsWith(`RLV,${av.key},`))
    .map((c) => c.text.slice(`RLV,${av.key},`.length))
  const lastRlv = (f: Furniture, av: Avatar) => f.dialogsFor(av).filter((d) => d.script === '[LS]root-RLV').at(-1)!

  async function rlv() {
    const seat = (n: number) => `SITTER ${n}\nPOSE Wait|wait\n{Wait}<0,0.3,0.5><0,0,0>`
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]root-RLV', '[LS]root-control', '[LS]root-security'],
      prims: 2, notecards: { LSpos: `ROLES D|S\n${seat(0)}\n${seat(1)}` }, animations: ['wait'],
    })
    f.start()
    return f
  }

  it('90209 (Restrict): the controller\'s clicks reach the avatar\'s relay', async () => {
    const f = await rlv()
    const alice = f.avatar('Alice')
    const carol = f.avatar('Carol') // not seated, not captured
    f.broadcast(90209, '', `${carol.key}|${alice.key}|Limits`)
    const status = Number(/^@getstatus=(\d+)$/.exec(relayed(f, carol).at(-1)!)![1])
    f.say(carol, status, '')
    expect(lastRlv(f, alice).message).toContain('LuaSitter RLV Limits')
    const before = relayed(f, carol).length
    f.say(alice, lastRlv(f, alice).channel, '✔ Chat              .')
    expect(relayed(f, carol).slice(before)).toEqual(['@sendchat=n', `@getstatus=${status}`])
  })

  it('90208 (Un/Dress): Undress asks the avatar\'s relay for the outfit', async () => {
    const f = await rlv()
    const alice = f.avatar('Alice')
    const carol = f.avatar('Carol')
    f.broadcast(90208, '', `${carol.key}|${alice.key}|Clothes`)
    expect(lastRlv(f, alice).message).toContain('Un/Dress menu for Carol Resident')
    f.say(alice, lastRlv(f, alice).channel, 'Undress')
    expect(relayed(f, carol).at(-1)).toMatch(/^@getoutfit=\d+$/)
  })
})
