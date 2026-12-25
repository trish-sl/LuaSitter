// LuaSitter1 LSsit: notecard names and the NAK fallback, sitting, poses, two sitters (SYNC, [SWAP]),
// personal adjust, pose changes within the 0.5 s animation change.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS1_SCRIPTS } from '../../helpers/furniture.js'
import type { Avatar, Furniture, FurnitureOptions } from '../../helpers/furniture.js'

const NAK = '\n\x15\n'

const card = (pose1: string, pose2: string) => `SITTER 0
POSE ${pose1}|anim1
POSE ${pose2}|anim2
{${pose1}}<0.0,0.0,0.5><0.0,0.0,0.0>
{${pose2}}<0.0,0.0,0.6><0.0,0.0,90.0>`

async function oneSitter(notecards: Record<string, string>, nak = false) {
  const f = await buildFurniture({
    sources: LS1_SCRIPTS,
    scripts: ['LSsit'],
    notecards,
    animations: ['anim1', 'anim2'],
  })
  if (nak) for (const s of Object.values(f.scripts)) s.mock('llGetNotecardLineSync', () => NAK)
  f.start()
  f.settle(5_000)
  return f
}

const COUPLE = `SITTER 0
TOMENU SITS
MENU SITS
POSE Sit1|anim1
SYNC Cuddle|cud_a
BUTTON Press Me!|99
{Sit1}<0,0.3,0.5><0,0,0>
{Cuddle}<0,0.3,0.5><0,0,0>
SITTER 1
TOMENU SITS
MENU SITS
POSE Sit1|anim2
SYNC Cuddle|cud_b
{Sit1}<0,-0.3,0.5><0,0,0>
{Cuddle}<0,-0.3,0.5><0,0,0>`

async function couple(card = COUPLE, extra: string[] = [], objects?: Record<string, string[]>) {
  const f = await buildFurniture({
    sources: LS1_SCRIPTS,
    scripts: ['LSsit', 'LSsit 1', ...extra],
    prims: 2,
    notecards: { LSpos: card },
    animations: ['anim1', 'anim2', 'cud_a', 'cud_b'],
    objects,
  })
  f.start()
  f.settle(5_000)
  return f
}

/** Open the menu by touch and go into the SITS submenu. */
function sitsMenu(f: Furniture, av: { key: string; name: string }) {
  f.touch(av)
  if (!f.lastDialog(av).buttons.includes('Cuddle')) f.click(av, 'SITS*')
}

const CARD = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,90>`

async function chair(card = CARD, opts: Partial<FurnitureOptions> = {}) {
  const f = await buildFurniture({
    sources: LS1_SCRIPTS,
    scripts: ['LSsit'],
    notecards: { LSpos: card },
    animations: ['anim1', 'anim2'],
    ...opts,
  })
  f.start()
  f.settle(5_000)
  return f
}

/** Where LSsit last put the avatar: [rotation, position] of its sitter link. */
function placed(f: Furniture, script = 'LSsit') {
  const rules = f.script(script).callsOf('llSetLinkPrimitiveParamsFast').at(-1)!.args[1] as unknown[]
  return { rot: rules[1] as { x: number; y: number; z: number; s: number }, pos: rules[3] as { x: number; y: number; z: number } }
}

const round = (v: { x: number; y: number; z: number }) => [v.x, v.y, v.z].map((n) => Math.round(n * 1000) / 1000)

function adjust(f: Furniture, av: Avatar) {
  f.touch(av)
  f.click(av, '[ADJUST]')
}

describe('LuaSitter1 LSsit', () => {
  it('reads AVpos, animates the sitter and shows the pose menu', async () => {
    const f = await oneSitter({ AVpos: card('Sit1', 'Sit2') })
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    f.touch(alice)
    const buttons = f.lastDialog(alice).buttons
    expect(buttons).toContain('Sit1')
    expect(buttons).toContain('Sit2')
  })

  it('reads LSpos, and prefers it over AVpos', async () => {
    const f = await oneSitter({ AVpos: card('Old1', 'Old2'), LSpos: card('New1', 'New2') })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    const buttons = f.lastDialog(alice).buttons
    expect(buttons).toContain('New1')
    expect(buttons).not.toContain('Old1')
  })

  it('falls back to the dataserver reader when the fast reader answers NAK', async () => {
    const f = await oneSitter({ AVpos: card('Sit1', 'Sit2') }, true)
    expect(f.script('LSsit').callsOf('llGetNotecardLine').length).toBeGreaterThan(0)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('choosing a pose plays its animation', async () => {
    const f = await oneSitter({ LSpos: card('Sit1', 'Sit2') })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(f.playing(alice)).toEqual(['anim2'])
  })

  it('standing up stops the animation', async () => {
    const f = await oneSitter({ LSpos: card('Sit1', 'Sit2') })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.stand(alice)
    expect(f.playing(alice)).toEqual([])
  })
})

describe('LuaSitter1 two sitters', () => {
  it('each sitter plays the first pose of their section', async () => {
    const f = await couple()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.playing(bob)).toEqual(['anim2'])
  })

  it('TOMENU opens the submenu, and a SYNC pose plays for both sitters', async () => {
    const f = await couple()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toContain('SITS*')
    f.click(alice, 'SITS*')
    f.click(alice, 'Cuddle')
    expect(f.playing(alice)).toEqual(['cud_a'])
    expect(f.playing(bob)).toEqual(['cud_b'])
  })

  it('[SWAP] in a SYNC exchanges the two sitters', async () => {
    const f = await couple()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    sitsMenu(f, alice)
    f.click(alice, 'Cuddle')
    sitsMenu(f, alice)
    f.click(alice, '[SWAP]')
    // each LSsit gives its new sitter the menu (llDialog: 1 s) before it plays the SYNC
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['cud_b'])
    expect(f.playing(bob)).toEqual(['cud_a'])
  })

  it('a swap within 0.5 s of a pose change still stops the previous animation', async () => {
    // regression: the old animation was stopped on a 0.5 s timer that the swap made skip
    const f = await couple(COUPLE.replace('POSE Sit1|anim1', 'POSE Sit1|anim1\nPOSE Sit2|cud_a'))
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    expect(f.playing(alice)).toEqual(['anim1'])
    const sit0 = f.script('LSsit')
    sit0.fire('link_message', { sender_num: 1, num: 90000, str: 'Sit2', id: '' })
    f.advance(100)
    expect(f.playing(alice)).toContain('cud_a')
    for (const s of [f.script('LSsit'), f.script('LSsit 1')]) {
      s.fire('link_message', { sender_num: 1, num: 90030, str: '0', id: '1' })
    }
    f.settle(3_000)
    expect(f.playing(alice)).not.toContain('anim1')
    expect(f.playing(alice)).not.toContain('cud_a')
  })

  it('a BUTTON sends its link message with its name and the sitter', async () => {
    const f = await couple()
    const alice = f.avatar('Alice')
    f.sit(alice)
    sitsMenu(f, alice)
    f.click(alice, 'Press Me!')
    expect(f.linked()).toContainEqual({ num: 99, str: 'Press Me!', id: alice.key })
  })

  it('ETYPE 1: leaving a SYNC sends the partner back to their first pose', async () => {
    const f = await couple('ETYPE 1\n' + COUPLE)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    sitsMenu(f, alice)
    f.click(alice, 'Cuddle')
    expect(f.playing(bob)).toEqual(['cud_b'])
    sitsMenu(f, alice)
    f.click(alice, 'Sit1')
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.playing(bob)).toEqual(['anim2'])
  })
})

describe('LuaSitter1 LSsit personal adjust', () => {
  it('[ADJUST] shows the personal adjust menu, and Z+ / X- move the sitter by the step', async () => {
    const f = await chair()
    const alice = f.avatar('Alice')
    f.sit(alice)
    adjust(f, alice)
    expect(f.lastDialog(alice).message).toBe('\nPersonal Adjust:')
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['[BACK]', '[SAVE]', '[DEFAULT]', 'POS', ' - ', '0.05m', 'X+', 'Z-']))
    f.click(alice, 'Z+')
    expect(round(placed(f).pos)).toEqual([0, 0, 0.55])
    f.click(alice, 'X-')
    expect(round(placed(f).pos)).toEqual([-0.05, 0, 0.55])
  })

  it('the step button cycles 0.05 m, 0.25 m, 0.01 m', async () => {
    const f = await chair()
    const alice = f.avatar('Alice')
    f.sit(alice)
    adjust(f, alice)
    f.click(alice, '0.05m')
    expect(f.lastDialog(alice).buttons).toContain('0.25m')
    f.click(alice, 'Y+')
    expect(round(placed(f).pos)).toEqual([0, 0.25, 0.5])
    f.click(alice, '0.25m')
    f.click(alice, '0.01m')
    expect(f.lastDialog(alice).buttons).toContain('0.05m')
  })

  it('POS switches to ROT: the buttons then turn the sitter in degrees', async () => {
    const f = await chair()
    const alice = f.avatar('Alice')
    f.sit(alice)
    adjust(f, alice)
    f.click(alice, 'POS')
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['ROT', '5°']))
    f.click(alice, '5°')
    expect(f.lastDialog(alice).buttons).toContain('25°')
    f.click(alice, 'Z+')
    const r = placed(f).rot
    expect(2 * Math.atan2(r.z, r.s) * 180 / Math.PI).toBeCloseTo(25, 0) // turned 25° around Z
    f.click(alice, 'ROT')
    expect(f.lastDialog(alice).buttons).toContain('POS')
  })

  it('[SAVE] remembers the adjustment for this pose and avatar; [DEFAULT] goes back to the notecard', async () => {
    const f = await chair()
    const alice = f.avatar('Alice')
    f.sit(alice)
    adjust(f, alice)
    f.click(alice, 'Z+')
    f.click(alice, '[SAVE]')
    f.settle(3_000)
    expect(f.script('LSsit').callsOf('llInstantMessage').map((c) => String(c.args[1]))).toContain('Saved')
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(round(placed(f).pos)).toEqual([0, 0, 0.6])
    f.touch(alice)
    f.click(alice, 'Sit1')
    expect(round(placed(f).pos)).toEqual([0, 0, 0.55]) // the saved adjustment
    adjust(f, alice)
    f.click(alice, '[DEFAULT]')
    expect(round(placed(f).pos)).toEqual([0, 0, 0.5])
    f.click(alice, '[SAVE]') // saving the default forgets the adjustment
    f.settle(3_000)
    f.touch(alice)
    f.click(alice, 'Sit2')
    f.touch(alice)
    f.click(alice, 'Sit1')
    expect(round(placed(f).pos)).toEqual([0, 0, 0.5])
  })

  it('another avatar does not get someone else\'s saved adjustment', async () => {
    const f = await chair()
    const alice = f.avatar('Alice')
    f.sit(alice)
    adjust(f, alice)
    f.click(alice, 'Z+')
    f.click(alice, '[SAVE]')
    f.settle(3_000)
    f.stand(alice)
    const bob = f.avatar('Bob')
    f.sit(bob)
    expect(round(placed(f).pos)).toEqual([0, 0, 0.5])
  })

  it('[BACK] in the adjust menu returns to the pose menu', async () => {
    const f = await chair()
    const alice = f.avatar('Alice')
    f.sit(alice)
    adjust(f, alice)
    f.click(alice, '[BACK]')
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['Sit1', 'Sit2', '[ADJUST]']))
  })
})

// LSsit
describe('LuaSitter1 LSsit: poses, seats and limits', () => {
  const CARD = `SITTER 0
POSE A|anim1
POSE B|anim2
POSE C|anim3
{A}<0,0,0.5><0,0,0>
{B}<0,0,0.5><0,0,0>
{C}<0,0,0.5><0,0,0>`

  async function chair(card: string, opts: { scripts?: string[]; prims?: number; memory?: number } = {}) {
    const f = await buildFurniture({
      sources: LS1_SCRIPTS,
      scripts: opts.scripts ?? ['LSsit'],
      prims: opts.prims ?? 1,
      notecards: { LSpos: card },
      animations: ['anim1', 'anim2', 'anim3'],
    })
    if (opts.memory !== undefined) f.script('LSsit').mock('llGetFreeMemory', () => opts.memory!)
    f.start()
    f.settle(5_000)
    return f
  }
  const stopped = (f: Furniture, script = 'LSsit') => f.script(script).callsOf('llStopAnimation').map((c) => String(c.args[0]))
  const placedZ = (f: Furniture) => {
    const rules = f.script('LSsit').callsOf('llSetLinkPrimitiveParamsFast').at(-1)!.args[1] as unknown[]
    return Math.round((rules[3] as { z: number }).z * 1000) / 1000
  }

  it('a third pose within 0.5 s stops the first one at once', async () => {
    const f = await chair(CARD)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    const s = f.script('LSsit')
    s.fire('link_message', { sender_num: 0, num: 90000, str: 'B', id: '' })
    f.advance(100)
    expect(stopped(f)).not.toContain('anim1')
    s.fire('link_message', { sender_num: 0, num: 90000, str: 'C', id: '' })
    f.advance(100)
    expect(stopped(f)).toContain('anim1') // A stopped with no wait
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim3'])
  })

  it('going back to a pose within 0.5 s keeps its animation playing', async () => {
    const f = await chair(CARD)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const s = f.script('LSsit')
    s.fire('link_message', { sender_num: 0, num: 90000, str: 'B', id: '' })
    f.advance(100)
    s.fire('link_message', { sender_num: 0, num: 90000, str: 'A', id: '' })
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(stopped(f)).not.toContain('anim1')
  })

  it('MTYPE 2 with two LOOP marks: a section ending at a LOOP mark goes back to its start', async () => {
    const f = await chair(`MTYPE 2
SITTER 0
POSE A|anim1
LOOP
POSE B|anim2
POSE C|anim3
LOOP
POSE D|anim1
{A}<0,0,0.5><0,0,0>
{B}<0,0,0.5><0,0,0>
{C}<0,0,0.5><0,0,0>
{D}<0,0,0.5><0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const pose = () => f.linked().filter((m) => m.num === 90045).at(-1)!.str.split('|')[0]
    f.sendLinked('LSsit', 90000, 'B', '')
    f.touch(alice)
    expect(pose()).toBe('C')
    f.touch(alice) // the second LOOP mark: back to the first pose after the first one
    expect(pose()).toBe('B')
  })

  it('[PAGE-] from the first page goes to the last, also when the last page is full', async () => {
    const poses = Array.from({ length: 18 }, (_, i) => `P${i + 1}`)
    const card = 'SITTER 0\n' + poses.map((p) => `POSE ${p}|anim1`).join('\n')
    const f = await chair(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toContain('P9') // 9 per page: 2 full pages
    f.click(alice, '[PAGE-]')
    const last = f.lastDialog(alice).buttons
    expect(last).toEqual(expect.arrayContaining(['P10', 'P18']))
    expect(last).not.toContain('P9')
  })

  it('a first pose at x = 0.35 m moves the sit target 1 mm (a sit target at x 0.35 is ignored in-world)', async () => {
    const f = await chair('SITTER 0\nPOSE A|anim1\n{A}<0.35,0,0.5><0,0,0>')
    const off = f.prims[0]!.params.sitTarget.offset
    expect(off.x).toBeCloseTo(0.351, 4)
    expect(off.z).toBeCloseTo(0.15, 4)
  })

  it('alone in a SYNC pose, [SWAP] moves to the next seat', async () => {
    const card = 'SITTER 0\nPOSE A|anim1\nSYNC Hug|anim2\nSITTER 1\nPOSE A|anim1\nSYNC Hug|anim3'
    const f = await chair(card, { scripts: ['LSsit', 'LSsit 1'], prims: 2 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Hug')
    f.touch(alice)
    f.click(alice, '[SWAP]')
    expect(f.linked()).toContainEqual({ num: 90030, str: '0', id: '1' })
  })

  it('three seats: [SWAP] in a SYNC goes to the next sitter, skipping empty seats; from a POSE to the next free seat', async () => {
    const card = [0, 1, 2].map((i) => `SITTER ${i}\nPOSE A|anim1\nSYNC Hug|anim2`).join('\n')
    const f = await chair(card, { scripts: ['LSsit', 'LSsit 1', 'LSsit 2'], prims: 3 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    f.sit(alice)
    f.sit(bob)
    // from a POSE: seat 1 is taken, seat 2 is free
    f.touch(alice)
    f.click(alice, '[SWAP]')
    expect(f.linked()).toContainEqual({ num: 90030, str: '0', id: '2' })
    f.settle(2_000)
    // now Alice is in seat 2 and Bob in seat 1; Carol takes seat 0, Bob leaves
    f.sit(carol)
    f.stand(bob)
    f.settle(2_000)
    f.touch(carol)
    f.click(carol, 'Hug')
    f.touch(carol)
    const swaps = f.linked().filter((m) => m.num === 90030).length
    f.click(carol, '[SWAP]')
    // seat 1 is empty: the swap partner is Alice in seat 2
    expect(f.linked().filter((m) => m.num === 90030).slice(swaps)).toEqual([{ num: 90030, str: '0', id: '2' }])
  })

  it('89999 hands the menu of a sitter to another avatar, whose choices pose the sitter', async () => {
    const f = await chair(CARD)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.broadcast(89999, bob.key, alice.key)
    const d = f.lastDialog(bob)
    expect(d.script).toBe('LSsit')
    expect(d.buttons).toEqual(expect.arrayContaining(['A', 'B', 'C']))
    f.click(bob, 'B')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim2'])
  })

  it('a pose added with 90170 goes before the submenus, into the menu shown, and plays', async () => {
    const f = await chair(`SITTER 0
POSE A|anim1
TOMENU More
MENU More
POSE B|anim2
{A}<0,0,0.5><0,0,0>
{B}<0,0,0.5><0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.sendLinked('LSsit', 90170, '0', 'New|anim3')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim3'])
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['A', 'More*', 'New']))
    f.click(alice, 'More*')
    expect(f.lastDialog(alice).buttons).not.toContain('New')
  })

  it('remembers at most 10 personal adjustments when memory is low: the oldest is forgotten', async () => {
    const poses = Array.from({ length: 11 }, (_, i) => `P${i + 1}`)
    const card = 'SITTER 0\n' + poses.map((p) => `POSE ${p}|anim1`).join('\n') + '\n' + poses.map((p) => `{${p}}<0,0,0.5><0,0,0>`).join('\n')
    const f = await chair(card, { memory: 0 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    for (const p of poses) {
      f.touch(alice)
      f.click(alice, p)
      f.click(alice, '[ADJUST]')
      f.click(alice, 'Z+')
      f.click(alice, '[SAVE]')
    }
    f.touch(alice)
    f.click(alice, 'P2')
    expect(placedZ(f)).toBe(0.55) // kept
    f.click(alice, 'P1')
    expect(placedZ(f)).toBe(0.5) // the oldest, forgotten
  })
})

describe('LuaSitter1: one LSsit per seat (AVsitter1\'s "1 AVsit script per seat")', () => {
  // Each seat prim holds its own "LSsit" (the same name in every prim, as in Second Life; rezless 0.20)
  // and its own LSpos with SITTER 0.
  const seat = (a: string) => `SITTER 0\nPOSE Sit|${a}1\nPOSE Other|${a}2\n{Sit}<0,0,0.5><0,0,0>\n{Other}<0,0,0.6><0,0,0>`
  async function lounge() {
    const f = await buildFurniture({
      sources: LS1_SCRIPTS,
      scripts: [],
      prims: 3,
      childScripts: { 2: ['LSsit'], 3: ['LSsit'] },
      primContents: { 2: { notecards: { LSpos: seat('a') }, animations: ['a1', 'a2'] }, 3: { notecards: { LSpos: seat('b') }, animations: ['b1', 'b2'] } },
    })
    f.start()
    f.settle(5_000)
    return f
  }

  it('each seat gets its own sit target, poses and menu; a pose change or a stand in one seat leaves the other alone', async () => {
    const f = await lounge()
    expect(f.prims.map((p) => p.params.sitTarget.enabled)).toEqual([false, true, true])
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice, 2)
    f.sit(bob, 3)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['a1'], ['b1']])
    expect([f.lastDialog(alice), f.lastDialog(bob)].map((d) => [d.script, d.link])).toEqual([['LSsit', 2], ['LSsit', 3]])
    f.click(alice, 'Other')
    expect([f.playing(alice), f.playing(bob)]).toEqual([['a2'], ['b1']])
    f.stand(alice)
    expect([f.playing(alice), f.playing(bob)]).toEqual([[], ['b1']])
    f.click(bob, 'Other')
    expect(f.playing(bob)).toEqual(['b2'])
    const carol = f.avatar('Carol')
    f.sit(carol, 2)
    expect([f.playing(carol), f.playing(bob)]).toEqual([['a1'], ['b2']])
    expect(f.allScripts().filter((s) => s.crashed)).toEqual([])
  })
})

describe('LSsit: several avatars at once', () => {
  const CARD2 = 'SITTER 0\nPOSE A|anim1\nSITTER 1\nPOSE B|anim2'
  async function bench() {
    const f = await buildFurniture({ sources: LS1_SCRIPTS, scripts: ['LSsit', 'LSsit 1'], prims: 3, notecards: { LSpos: CARD2 }, animations: ['anim1', 'anim2', 'anim3'] })
    f.start()
    f.settle(5_000)
    return f
  }
  const wa = (f: Furniture, a: Avatar) => f.world.avatars.find((x) => x.key === a.key)!
  const sitNow = (f: Furniture, a: Avatar, link: number) => f.world.sitAvatar(wa(f, a), f.prims[link - 1]!)

  for (const frames of [0, 1, 2, 5]) {
    it(`two avatars who sit ${frames} frames apart each get a pose (FIX)`, async () => {
      const f = await bench()
      const [a, b] = [f.avatar('Alice'), f.avatar('Bob')]
      sitNow(f, a, 1)
      if (frames) f.advance(frames * 1000 / 45 + 0.1)
      sitNow(f, b, 2)
      f.settle(4_000)
      expect([f.playing(a), f.playing(b)]).toEqual([['anim1'], ['anim2']])
    })
  }

  it('an avatar who sits in the frame another stands up gets the free seat (FIX)', async () => {
    const f = await bench()
    const [a, b, c] = [f.avatar('Alice'), f.avatar('Bob'), f.avatar('Carol')]
    f.sit(a, 1)
    f.sit(b, 2)
    f.settle(3_000)
    f.world.standAvatar(wa(f, a))
    sitNow(f, c, 1)
    f.settle(4_000)
    expect([f.playing(a), f.playing(b), f.playing(c)]).toEqual([[], ['anim2'], ['anim1']])
  })
})

describe('LSsit: a submenu added before the current pose ([NEW])', () => {
  it('[SAVE] still writes the position of the current pose (FIX)', async () => {
    const f = await buildFurniture({
      sources: LS1_SCRIPTS, scripts: ['LSsit'], animations: ['anim1', 'anim2'],
      notecards: { LSpos: 'SITTER 0\nTOMENU ONE\nTOMENU TWO\nMENU ONE\nPOSE P1|anim1\nMENU TWO\nPOSE P2|anim2' },
    })
    f.start()
    f.settle(5_000)
    const a = f.avatar('Alice')
    f.sit(a)
    f.sendLinked('LSsit', 90000, 'P2', a.key)
    f.sendLinked('LSsit', 90170, '0', 'T:NEW*|')
    f.sendLinked('LSsit', 90170, '0', 'M:NEW*|')
    f.sendLinked('LSsit', 90090, '0', '<1.00000, 2.00000, 3.00000>|<0.00000, 0.00000, 0.00000>')
    f.sendLinked('LSsit', 90020, '0', '')
    f.settle(12_000)
    const dump = f.script('LSsit').chat.map((c) => c.text).join('\n')
    expect(dump).toMatch(/\{P2\}<1\.0*, ?2\.0*, ?3\.0*>/)
    expect(dump).not.toMatch(/\{P1\}<1\.0*, ?2/)
  })
})

describe('LSsit and LSselect: button labels over 24 bytes', () => {
  const labels = (f: Furniture, a: Avatar, start: string) => {
    const { buttons } = f.lastDialog(a)
    expect(buttons.every((b) => Buffer.byteLength(b) <= 24)).toBe(true)
    return buttons.filter((b) => b.startsWith(start))
  }

  it('non-Latin pose names are shortened on the button, and each button plays its pose (FIX)', async () => {
    const f = await buildFurniture({
      sources: LS1_SCRIPTS, scripts: ['LSsit'], animations: ['anim1', 'anim2'],
      notecards: { LSpos: 'SITTER 0\nPOSE すわるポーズいちばん一|anim1\nPOSE すわるポーズいちばん二|anim2' },
    })
    f.start()
    f.settle(5_000)
    const a = f.avatar('Alice')
    f.sit(a)
    const played: string[] = []
    for (const i of [1, 0]) {
      f.touch(a)
      const found = labels(f, a, 'すわ').sort()
      expect(new Set(found).size).toBe(2)
      f.click(a, found[i]!)
      f.settle(2_000)
      played.push(...f.playing(a))
    }
    expect(played.sort()).toEqual(['anim1', 'anim2'])
  })

  it('long seat names are shortened in the seat menu, and each button takes its seat (FIX)', async () => {
    const f = await buildFurniture({
      sources: LS1_SCRIPTS, scripts: ['LSsit', 'LSsit 1', 'LSselect'], prims: 2, animations: ['anim1', 'anim2'],
      notecards: { LSpos: 'SITTER 0|The left side of the big bed\nPOSE A|anim1\nPOSE C|anim1\nSITTER 1|The left side of the big bath\nPOSE B|anim2\nPOSE D|anim2' },
    })
    f.start()
    f.settle(5_000)
    const a = f.avatar('Alice')
    f.sit(a, 1)
    f.sendLinked('LSselect', 90009, '', a.key) // the seat menu
    expect(f.dialogsFor(a).at(-1)?.script).toBe('LSselect')
    const found = labels(f, a, 'The left')
    expect(new Set(found).size).toBe(2)
    f.click(a, found.find((b) => b.endsWith('1'))!) // the second seat: made unique with a number
    f.settle(2_000)
    expect(f.playing(a)).toEqual(['anim2'])
  })
})
