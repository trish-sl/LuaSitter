// [LS]commands: chat commands (menu, next / prev, adjust, swap, keys), the COMMANDS channel, arrow keys
// moving the pose, and the access rules.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../helpers/furniture.js'
import type { Furniture, Avatar } from '../helpers/furniture.js'
import { NAK, twoSitters, twoSets, SET1, SET2 } from './_helpers.js'

const COUPLE = (settings = '') => `${settings}
SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
POSE Sit3|anim3
{Sit1}<0,0.3,0.5><0,0,0>
{Sit2}<0,0.3,0.5><0,0,0>
{Sit3}<0,0.3,0.5><0,0,0>
SITTER 1
POSE Sit1|anim1
POSE Sit2|anim2
POSE Sit3|anim3
{Sit1}<0,-0.3,0.5><0,0,0>
{Sit2}<0,-0.3,0.5><0,0,0>
{Sit3}<0,-0.3,0.5><0,0,0>`

async function furniture(settings = '', extra: string[] = ['[LS]commands']) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]sit 1', ...extra],
    prims: 2,
    notecards: { LSpos: COUPLE(settings) },
    animations: ['anim1', 'anim2', 'anim3'],
  })
  f.start()
  return f
}

const told = (f: Furniture, av: Avatar) =>
  f.script('[LS]commands').chat.filter((c) => c.to?.toLowerCase() === av.key).map((c) => c.text)

/** Where [LS]sit last placed its sitter (llSetLinkPrimitiveParamsFast position). */
function lastPlacement(f: Furniture, script = '[LS]sit'): string {
  const calls = f.script(script).callsOf('llSetLinkPrimitiveParamsFast')
  return JSON.stringify(calls.at(-1)?.args ?? null)
}

const CONTROL_FWD = 0x1

const CONTROL_DOWN = 0x20

const SITTER = (n: number) => `SITTER ${n}
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0.3,0.5><0,0,0>
{Sit2}<0,0.3,0.5><0,0,0>`

const moves = (f: Furniture) => f.linked().filter((m) => m.num === 90018)

describe('LuaSitter2 [LS]commands: chat commands', () => {
  it('without the plugin nothing listens and the adjust menu is unchanged', async () => {
    const f = await furniture('', [])
    const alice = f.avatar('Alice')
    f.sit(alice)
    for (const s of Object.values(f.scripts)) {
      expect(s.listens.filter((l) => l.channel === 1888)).toEqual([])
    }
    f.click(alice, '[ADJUST]')
    expect(f.lastDialog(alice).buttons).toContain('[SAVE ALL]')
    expect(f.lastDialog(alice).buttons).not.toContain('Keys')
  })

  it('"menu" gives the sitter the pose menu; only seated sitters are heard', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    const before = f.dialogsFor(alice).length
    f.say(alice, 1888, 'menu')
    expect(f.dialogsFor(alice).length).toBe(before + 1)
    expect(f.lastDialog(alice).buttons).toContain('Sit2')
    f.say(bob, 1888, 'menu') // not sitting
    expect(f.dialogsFor(bob)).toHaveLength(0)
  })

  it('"next" and "prev" step through the poses of the menu, wrapping around', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    f.say(alice, 1888, 'next')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    f.say(alice, 1888, 'prev')
    f.say(alice, 1888, 'prev')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim3'])
  })

  it('"adjust" opens the personal adjust menu, "swap" swaps the sitters', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.say(alice, 1888, 'adjust')
    expect(f.lastDialog(alice).message).toContain('Personal adjustment:')
    f.say(alice, 1888, 'swap')
    f.settle(2_000)
    expect(f.linked()).toContainEqual({ num: 90030, str: '0', id: '1' })
  })

  it('"help" lists the commands; unknown and unavailable commands say so', async () => {
    const f = await furniture('AMENU 0\nSWAP 0')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.say(alice, 1888, 'help')
    f.say(alice, 1888, 'dance')
    f.say(alice, 1888, 'adjust')
    f.say(alice, 1888, 'rlv')
    const text = told(f, alice).join('\n')
    expect(text).toContain('Commands on channel 1888: menu, adjust, keys, swap, next, prev, rlv, help.')
    expect(text).toContain('Unknown command "dance"')
    expect(text).toContain('"adjust" is not available here.')
    expect(text).toContain('"rlv" is not available here.')
  })

  it('COMMANDS sets the channel, COMMANDS 0 turns the commands off', async () => {
    const f = await furniture('COMMANDS 77')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.say(alice, 1888, 'next')
    f.say(alice, 77, 'next')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim2'])

    const off = await furniture('COMMANDS 0')
    const bob = off.avatar('Bob')
    off.sit(bob)
    expect(off.script('[LS]commands').listens).toHaveLength(0)
  })

  it('opens one listen per seated sitter, filtered on their key, and closes it when they stand', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const open = () => f.script('[LS]commands').listens.filter((l) => l.channel === 1888 && l.active !== false)
    expect(open().map((l) => String(l.key).toLowerCase()).sort()).toEqual([alice.key, bob.key].sort())
    f.stand(alice)
    expect(open().map((l) => String(l.key).toLowerCase())).toEqual([bob.key])
  })

  it('answers the DUMP chain with its COMMANDS line', async () => {
    const f = await furniture('COMMANDS 77')
    f.sendLinked('[LS]commands', 90020, '0', '[LS]commands')
    expect(f.linked()).toContainEqual({ num: 90022, str: 'COMMANDS 77', id: '0' })
    expect(f.linked()).toContainEqual({ num: 90021, str: '0', id: '[LS]commands' })
  })
})

describe('LuaSitter2 [LS]commands: keys', () => {
  async function adjusting() {
    const f = await furniture()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    return { f, alice }
  }

  it('the adjust menu has "Keys" instead of [SAVE ALL]; [SAVE] then asks which', async () => {
    const { f, alice } = await adjusting()
    const d = f.lastDialog(alice)
    expect(d.buttons).toContain('Keys')
    expect(d.buttons).not.toContain('[SAVE ALL]')
    f.click(alice, '[SAVE]')
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['[THIS POSE]', '[ALL POSES]']))
    f.click(alice, '[THIS POSE]')
    expect(f.script('[LS]sit').chat.map((c) => c.text)).toContain('Personal position saved for this pose.')
  })

  it('Keys takes the arrow keys: each press moves the pose one step; Keys again gives them back', async () => {
    const { f, alice } = await adjusting()
    f.click(alice, 'Keys')
    const cmd = f.script('[LS]commands')
    expect(cmd.controls).not.toBeNull()
    expect(f.lastDialog(alice).message).toContain('Personal adjustment:') // the menu stays open
    const before = lastPlacement(f)
    // Alice's viewer taps the up arrow (rezless 0.19: held movement keys send control events to the
    // script that took them)
    f.holdKeys(alice, ['forward'])
    f.advance(100)
    f.releaseKeys(alice)
    f.settle(500)
    expect(f.linked()).toContainEqual({ num: 90018, str: 'fwd', id: alice.key })
    const after = lastPlacement(f)
    expect(after).not.toBe(before)
    // PgUp and the left arrow together (seated, the left arrow is "turn left")
    f.holdKeys(alice, ['up', 'turnLeft'])
    f.advance(100)
    f.releaseKeys(alice)
    f.settle(500)
    expect(f.linked()).toContainEqual({ num: 90018, str: 'left|up', id: alice.key })
    f.click(alice, 'Keys')
    expect(cmd.controls).toBeNull()
    expect(told(f, alice)).toContain('Keys off.')
  })

  it('a held key repeats a few times per second; the seated left/right arrows count as left/right', async () => {
    const { f, alice } = await adjusting()
    f.click(alice, 'Keys')
    const moves = () => f.linked().filter((m) => m.num === 90018)
    f.holdKeys(alice, ['turnLeft']) // the left arrow, held down
    f.advance(100)
    expect(moves()).toHaveLength(1)
    f.advance(900)
    // a press, then a repeat about every 0.3 s while it is held
    expect(moves().length).toBeGreaterThanOrEqual(3)
    expect(moves().length).toBeLessThanOrEqual(4)
    expect(new Set(moves().map((m) => m.str))).toEqual(new Set(['left']))
    f.releaseKeys(alice)
    const held = moves().length
    f.settle(1_000)
    expect(moves()).toHaveLength(held) // let go: no more moves
    // the seated avatar does not walk or turn: it stays in its seat, only its pose moved
    expect(f.world.avatarByKey(alice.key)!.sittingOn).toBe(f.prims[0])
  })

  it('Shift+Left/Right (strafe) turn the pose; keys always move by the smallest step (0.01 m, 1°)', async () => {
    const { f, alice } = await adjusting()
    f.click(alice, 'Keys')
    f.holdKeys(alice, ['left']) // Shift+Left while seated
    f.advance(100)
    f.releaseKeys(alice)
    f.settle(500)
    expect(f.linked().filter((m) => m.num === 90018).at(-1)!.str).toBe('turnleft')
    // [LS]sit: placement = [link, [PRIM_ROT_LOCAL, rot, PRIM_POS_LOCAL, pos]]
    const placed = () => (f.script('[LS]sit').callsOf('llSetLinkPrimitiveParamsFast').at(-1)!.args[1] as unknown[])
    const rot = placed()[1] as { z: number }
    expect(rot.z).toBeCloseTo(Math.sin((1 * Math.PI) / 180 / 2), 4) // turned 1° around Z
    const pos0 = placed()[3] as { x: number }
    f.broadcast(90018, 'fwd', alice.key) // the menu step is 0.05 m, the key moves 0.01 m
    f.settle(300)
    expect((placed()[3] as { x: number }).x - pos0.x).toBeCloseTo(0.01, 5)
    f.broadcast(90018, 'turnright', alice.key)
    f.settle(300)
    expect((placed()[1] as { z: number }).z).toBeCloseTo(0, 4) // turned back
  })

  it('keys are given back after 60 s without a key, and on [BACK]', async () => {
    const { f, alice } = await adjusting()
    f.click(alice, 'Keys')
    const cmd = f.script('[LS]commands')
    f.settle(61_000)
    expect(cmd.controls).toBeNull()
    expect(told(f, alice)).toContain('Keys off (no key pressed for 60 s).')
    f.say(alice, 1888, 'keys') // the command works too
    expect(cmd.controls).not.toBeNull()
    f.say(alice, 1888, 'adjust')
    f.click(alice, '[BACK]')
    expect(cmd.controls).toBeNull()
  })
})

describe('LuaSitter2 [LS]commands: rules', () => {
  it('with [LS]root-security, a sitter without menu access is refused; "menu" works like a touch', async () => {
    const f = await furniture('', ['[LS]commands', '[LS]root-security'])
    const owner: Avatar = { key: OWNER, name: 'Owner Resident' }
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.say(alice, 1888, 'next')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim2']) // default access: everyone
    expect(f.linked().some((m) => m.num === 90013 && m.str === 'next')).toBe(true)
    // the owner sets Menu access to OWNER
    f.sit(owner)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[SECURITY]')
    f.click(owner, 'Menu')
    f.click(owner, 'OWNER')
    f.say(alice, 1888, 'next')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    expect(f.lastDialog(alice).message).toContain('Sorry, Menu access is set to')
  })

  it('in RLV furniture only a dominant seat may use commands other than "menu"', async () => {
    const f = await furniture('ROLES D|S', ['[LS]commands', '[LS]root-RLV', '[LS]root-control', '[LS]root-security'])
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice) // captured (ONSIT CAPTURE): moved to the S seat, sitter 1
    f.settle(3_000)
    f.sit(bob) // the D seat, sitter 0
    f.settle(3_000)
    expect(f.linked()).toContainEqual({ num: 90070, str: '1', id: alice.key })
    f.say(alice, 1888, 'next')
    expect(told(f, alice)).toContain('"next" is not available here.')
    f.say(bob, 1888, 'rlv')
    expect(f.linked().some((m) => m.num === 90100 && m.str === `0|Control...|${bob.key}`)).toBe(true)
  })
})

describe('LuaSitter2 [LS]commands: keys', () => {
  async function furniture(settings = '', opts: { sitters?: number; extra?: string[]; name?: string; nak?: boolean } = {}) {
    const n = opts.sitters ?? 2
    const scripts = ['[LS]sit']
    const sections: string[] = []
    for (let i = 0; i < n; i++) {
      if (i > 0) scripts.push(`[LS]sit ${i}`)
      sections.push(SITTER(i))
    }
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: [...scripts, '[LS]commands', ...(opts.extra ?? [])],
      prims: n,
      notecards: { [opts.name ?? 'LSpos']: `${settings}\n${sections.join('\n')}` },
      animations: ['anim1', 'anim2'],
    })
    if (opts.nak) f.script('[LS]commands').mock('llGetNotecardLineSync', () => NAK)
    f.start()
    f.settle(2_000)
    return f
  }

  it('"keys" takes the arrow keys, and "keys" again gives them back', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    f.sit(alice)
    const cmd = f.script('[LS]commands')
    f.say(alice, 1888, 'keys')
    expect(cmd.controls).not.toBeNull()
    expect(told(f, alice).at(-1)).toMatch(/^Keys on: arrows and PgUp\/PgDn move your pose/)
    f.say(alice, 1888, 'keys')
    expect(cmd.controls).toBeNull()
    expect(told(f, alice).at(-1)).toBe('Keys off.')
  })

  it('a key held down moves the pose again after 0.3 s, not before', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.say(alice, 1888, 'keys')
    const cmd = f.script('[LS]commands')
    cmd.sendControl(CONTROL_DOWN) // pressed
    expect(moves(f)).toHaveLength(1)
    // still held (level set, no edge): too soon
    cmd.fire('control', { id: alice.key, level: CONTROL_DOWN, edge: 0 })
    expect(moves(f)).toHaveLength(1)
    f.settle(400)
    cmd.fire('control', { id: alice.key, level: CONTROL_DOWN, edge: 0 })
    expect(moves(f)).toHaveLength(2)
    expect(moves(f).at(-1)).toEqual({ num: 90018, str: 'down', id: alice.key })
    // released (level 0): nothing
    f.settle(400)
    cmd.fire('control', { id: alice.key, level: 0, edge: 0 })
    expect(moves(f)).toHaveLength(2)
  })

  it('ignores keys from another avatar, and keys before they are taken', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const cmd = f.script('[LS]commands')
    cmd.fire('control', { id: alice.key, level: CONTROL_FWD, edge: CONTROL_FWD }) // keys not taken yet
    f.say(alice, 1888, 'keys')
    cmd.fire('control', { id: bob.key, level: CONTROL_FWD, edge: CONTROL_FWD })
    // Bob holding his own arrow keys reaches no script: the controls taken are Alice's
    f.holdKeys(bob, ['forward'])
    f.advance(500)
    f.releaseKeys(bob)
    f.settle(500)
    expect(moves(f)).toEqual([])
  })

  it('gives the keys back when their sitter stands up', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.say(alice, 1888, 'keys')
    const cmd = f.script('[LS]commands')
    expect(cmd.controls).not.toBeNull()
    f.stand(alice)
    expect(cmd.controls).toBeNull()
    expect(cmd.listens.filter((l) => l.channel === 1888)).toEqual([])
  })
})

describe('LuaSitter2 [LS]commands: swap', () => {
  async function furniture(settings = '', opts: { sitters?: number; extra?: string[]; name?: string; nak?: boolean } = {}) {
    const n = opts.sitters ?? 2
    const scripts = ['[LS]sit']
    const sections: string[] = []
    for (let i = 0; i < n; i++) {
      if (i > 0) scripts.push(`[LS]sit ${i}`)
      sections.push(SITTER(i))
    }
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: [...scripts, '[LS]commands', ...(opts.extra ?? [])],
      prims: n,
      notecards: { [opts.name ?? 'LSpos']: `${settings}\n${sections.join('\n')}` },
      animations: ['anim1', 'anim2'],
    })
    if (opts.nak) f.script('[LS]commands').mock('llGetNotecardLineSync', () => NAK)
    f.start()
    f.settle(2_000)
    return f
  }

  it('with [LS]select, "swap" opens the seat menu', async () => {
    const f = await furniture('', { extra: ['[LS]select'] })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.say(alice, 1888, 'swap')
    expect(f.linked()).toContainEqual({ num: 90009, str: alice.key, id: alice.key })
    expect(f.lastDialog(alice).script).toBe('[LS]select')
  })

  it('"swap" is not available with one seat, or with ONSIT ASK', async () => {
    const one = await furniture('', { sitters: 1 })
    const alice = one.avatar('Alice')
    one.sit(alice)
    one.say(alice, 1888, 'swap')
    expect(told(one, alice)).toContain('"swap" is not available here.')

    const ask = await furniture('ONSIT ASK')
    const bob = ask.avatar('Bob')
    ask.sit(bob)
    ask.say(bob, 1888, 'swap')
    expect(told(ask, bob)).toContain('"swap" is not available here.')
    expect(ask.linked().some((m) => m.num === 90101 && m.str.includes('[SWAP]'))).toBe(false)
  })
})

describe('LuaSitter2 [LS]commands: settings', () => {
  async function furniture(settings = '', opts: { sitters?: number; extra?: string[]; name?: string; nak?: boolean } = {}) {
    const n = opts.sitters ?? 2
    const scripts = ['[LS]sit']
    const sections: string[] = []
    for (let i = 0; i < n; i++) {
      if (i > 0) scripts.push(`[LS]sit ${i}`)
      sections.push(SITTER(i))
    }
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: [...scripts, '[LS]commands', ...(opts.extra ?? [])],
      prims: n,
      notecards: { [opts.name ?? 'LSpos']: `${settings}\n${sections.join('\n')}` },
      animations: ['anim1', 'anim2'],
    })
    if (opts.nak) f.script('[LS]commands').mock('llGetNotecardLineSync', () => NAK)
    f.start()
    f.settle(2_000)
    return f
  }

  const dumpLine = (f: Furniture) => {
    f.sendLinked('[LS]commands', 90020, '0', '[LS]commands')
    return f.linked().filter((m) => m.num === 90022).map((m) => m.str)
  }

  it('reads COMMANDS from AVpos when there is no LSpos', async () => {
    const f = await furniture('COMMANDS 42', { name: 'AVpos' })
    expect(dumpLine(f)).toEqual(['COMMANDS 42'])
  })

  it('reads lines with the ◆ prefix, and a COMMANDS line without a number means channel 1888', async () => {
    const f = await furniture('◆COMMANDS')
    expect(dumpLine(f)).toEqual(['COMMANDS 1888'])
    const g = await furniture('◆COMMANDS 9')
    expect(dumpLine(g)).toEqual(['COMMANDS 9'])
  })

  it('falls back to the dataserver reader when the fast reader answers NAK', async () => {
    const f = await furniture('COMMANDS 77', { nak: true })
    expect(f.script('[LS]commands').callsOf('llGetNotecardLine').length).toBeGreaterThan(0)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.say(alice, 77, 'next')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim2'])
  })

  it('reads the notecard again when it is edited, not when another item changes', async () => {
    const f = await furniture('COMMANDS 77')
    f.setItem('anim3', 'animation')
    expect(dumpLine(f)).toEqual(['COMMANDS 77'])
    f.setNotecard('LSpos', `COMMANDS 55\n${SITTER(0)}\n${SITTER(1)}`)
    expect(dumpLine(f).at(-1)).toBe('COMMANDS 55')
  })

  it('ignores a command allowed back (90016) for someone who is not seated', async () => {
    const f = await furniture()
    const eve = f.avatar('Eve')
    f.sendLinked('[LS]commands', 90016, 'next', eve.key)
    expect(f.linked().some((m) => m.num === 90017)).toBe(false)
    expect(told(f, eve)).toEqual([])
  })
})

// [LS]commands
describe('[LS]commands', () => {
  // ---------------------------------------------------------------------------
  // [LS]sit: stale and foreign answers
  // ---------------------------------------------------------------------------
  const COUPLE = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0.3,0.5><0,0,0>
{Sit2}<0,0.3,0.5><0,0,0>
SITTER 1
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,-0.3,0.5><0,0,0>
{Sit2}<0,-0.3,0.5><0,0,0>`

  const told = (f: Furniture, av: Avatar) =>
    f.script('[LS]commands').chat.filter((c) => c.to?.toLowerCase() === av.key).map((c) => c.text)

  // FIXED (was a bug, LuaSitter only: [LS]commands is new): [LS]commands.luau:193-194 keysStart() calls
  // keysOff() without a message, so when a second sitter says "keys" (or clicks Keys)
  // the first sitter's arrow keys are released silently. They were told "Keys on" and
  // never "Keys off": their arrow keys just stop moving the pose. One script can only
  // hold one avatar's controls (by design), but the first sitter should be told.
  // Severity: low. Fix: keysOff("Keys off: <name> is using the keys.") in keysStart
  // when keysWho ~= k. Compatibility: none.
  it('a sitter whose arrow keys are taken by another sitter is told', async () => {
    const f = await twoSitters(COUPLE, ['[LS]commands'])
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.say(alice, 1888, 'keys')
    expect(told(f, alice).join('\n')).toContain('Keys on')
    f.say(bob, 1888, 'keys')
    expect(told(f, bob).join('\n')).toContain('Keys on')
    expect(told(f, alice).join('\n')).toMatch(/Keys off/)
  })

  it('commands on the wrong channel, from a non-sitter, empty or malformed do nothing harmful', async () => {
    const f = await twoSitters(COUPLE, ['[LS]commands'])
    const alice = f.avatar('Alice')
    const stranger = f.avatar('Stranger')
    f.sit(alice)
    const dialogs = f.dialogsFor(alice).length
    f.say(alice, 1889, 'menu')
    f.say(alice, 0, 'menu')
    f.say(stranger, 1888, 'menu')
    expect(f.dialogsFor(alice)).toHaveLength(dialogs)
    expect(f.dialogsFor(stranger)).toEqual([])
    f.say(alice, 1888, '')
    f.say(alice, 1888, '   MENU   ')
    expect(f.dialogsFor(alice)).toHaveLength(dialogs + 1)
    f.say(alice, 1888, 'menu|evil|' + stranger.key)
    f.say(alice, 1888, 'x'.repeat(1000))
    expect(f.script('[LS]commands').crashed).toBe(false)
  })

  it('a gesture spamming "next" 40 times steps through the poses and leaves one listen per sitter', async () => {
    const f = await twoSitters(COUPLE, ['[LS]commands'])
    const alice = f.avatar('Alice')
    f.sit(alice)
    for (let i = 0; i < 40; i++) f.say(alice, 1888, 'next')
    // 40 steps through 2 poses: back on the first
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.script('[LS]commands').listens).toHaveLength(1)
    expect(f.script('[LS]commands').crashed).toBe(false)
  })

  it('arrow keys (90018) for an avatar who is not seated move nobody', async () => {
    const f = await twoSitters(COUPLE, ['[LS]commands'])
    const alice = f.avatar('Alice')
    const stranger = f.avatar('Stranger')
    f.sit(alice)
    const before = f.script('[LS]sit').callsOf('llSetLinkPrimitiveParamsFast').length
    f.broadcast(90018, 'fwd', stranger.key)
    expect(f.script('[LS]sit').callsOf('llSetLinkPrimitiveParamsFast').length).toBe(before)
  })
})

describe('LuaSitter2 [LS]commands with two sets in one linkset', () => {
  it('a copy in each set\'s prim listens to that set\'s sitters: "next" plays the next pose of their own set', async () => {
    const f = await twoSets({ set: ['[LS]commands'] })
    const avs = ['Alice', 'Bob', 'Carol', 'Dan'].map((n) => f.avatar(n))
    avs.forEach((av, i) => f.sit(av, i + 2))
    const listeners = (link: number) => f.script('[LS]commands', link).listens.filter((l) => l.active).map((l) => l.key).sort()
    expect(listeners(SET1)).toEqual([avs[0]!.key, avs[1]!.key])
    expect(listeners(SET2)).toEqual([avs[2]!.key, avs[3]!.key])
    for (const av of avs) f.say(av, 1888, 'next')
    expect(avs.map((av) => f.playing(av))).toEqual([['a3'], ['a4'], ['b3'], ['b4']])
  })
})
