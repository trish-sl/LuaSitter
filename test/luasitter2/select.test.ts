// [LS]select: seat names, choosing a seat, SELECT 0 / 1 / 2, TEXT and ◆ lines, AVpos and the NAK fallback,
// reloading, paging past 11 sitters, and sitters learnt from 90045.
//
// Tests marked it.fails show a known bug or difference: they describe what should happen and fail
// today; the comment above each one says why.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../helpers/furniture.js'
import type { Avatar, Furniture } from '../helpers/furniture.js'
import { DEBUG_CHANNEL, NAK, seatsCard, twoSitters } from './_helpers.js'

async function seats(card: string, opts: { sitters?: number; name?: string; extra?: Record<string, string>; nak?: boolean } = {}) {
  const n = opts.sitters ?? 3
  const placeholders = ['[LS]sit']
  for (let i = 1; i < n; i++) placeholders.push(`[LS]sit ${i}`)
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]select'],
    placeholders,
    notecards: { [opts.name ?? 'LSpos']: card, ...(opts.extra ?? {}) },
    animations: ['anim1'],
  })
  if (opts.nak) f.script('[LS]select').mock('llGetNotecardLineSync', () => NAK)
  f.start()
  f.settle(3_000)
  return f
}

/** Sitter `i` is seated (as [LS]sit tells the plugins with 90070). */
function seat(f: Furniture, i: number, av: Avatar) {
  f.sendLinked('[LS]select', 90070, String(i), av.key)
}

function seatMenu(f: Furniture, av: Avatar) {
  f.sendLinked('[LS]select', 90009, '', av.key)
  const d = f.lastDialog(av)
  expect(d.script).toBe('[LS]select')
  return d
}

const seatButtons = (d: { buttons: string[] }) => d.buttons.filter((b) => b !== ' ' && b !== '[ADJUST]')

/** An avatar says a text on the seat menu's channel (an old dialog's button, or a forged answer). */
function answer(f: Furniture, av: Avatar, text: string) {
  const select = f.script('[LS]select')
  const channel = select.listens.find((l) => l.channel < 0)!.channel
  select.deliverChat({ channel, name: av.name, key: av.key, message: text })
  f.settle()
}

/** [LS]select with n seats; the extra "[LS]sit N" copies are placeholders. */
async function selectFurniture(n: number): Promise<{ f: Furniture; avatars: Avatar[] }> {
  const placeholders = ['[LS]sit']
  for (let i = 1; i < n; i++) placeholders.push(`[LS]sit ${i}`)
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]select'],
    placeholders,
    notecards: { LSpos: seatsCard(n) },
    animations: ['anim1'],
  })
  f.start()
  const avatars: Avatar[] = []
  for (let i = 0; i < n; i++) {
    const av = f.avatar(`Sitter${i}`)
    avatars.push(av)
    f.sendLinked('[LS]select', 90070, String(i), av.key) // sitter i is seated
  }
  return { f, avatars }
}

interface Opts { scripts?: string[]; prims?: number; animations?: string[]; placeholders?: string[]; objects?: Record<string, string[]> }

async function build(card: string, opts: Opts = {}): Promise<Furniture> {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? ['[LS]sit'],
    prims: opts.prims ?? 1,
    notecards: { LSpos: card },
    animations: opts.animations ?? ['anim1', 'anim2', 'anim3', 'anim4', 'anim5', 'anim6'],
    placeholders: opts.placeholders,
    objects: opts.objects,
  })
  f.start()
  return f
}

const bytes = (s: string) => Buffer.byteLength(s, 'utf8')

/** llDialog errors on DEBUG_CHANNEL of a script ("llDialog: button labels must be ..."). */
const dialogErrors = (f: Furniture, script: string) =>
  f.script(script).chat.filter((c) => c.channel === DEBUG_CHANNEL && c.text.includes('llDialog')).map((c) => c.text)

// The "[LS]sit N" scripts are placeholders: the tests send [LS]select the link messages [LS]sit
// would send (90070 sat, 90065 stood, 90055 pose, 90009 menu).
describe('LuaSitter2 [LS]select: seat names', () => {
  it('names a seat after its SITTER name, its only pose, or "Sitter N" when it has several poses', async () => {
    const f = await seats(`SITTER 0|Left
POSE Relax|anim1
SITTER 1
POSE Lounging on the sofa with a very long name|anim1
SITTER 2
POSE Sit|anim1
POSE Lean|anim1`)
    const alice = f.avatar('Alice')
    seat(f, 0, alice)
    const d = seatMenu(f, alice)
    // a single pose name is cut to 23 characters
    expect(seatButtons(d).sort()).toEqual(['Left', 'Lounging on the sofa wi', 'Sitter 2'].sort())
    expect(d.message).toContain('[Left]') // the menu names the sitter's own seat
  })

  it('keeps "Sitter N" when the only pose has the name of another seat', async () => {
    const f = await seats(`SITTER 0
POSE Relax|anim1
SITTER 1
POSE Relax|anim1`, { sitters: 2 })
    const alice = f.avatar('Alice')
    seat(f, 0, alice)
    expect(seatButtons(seatMenu(f, alice)).sort()).toEqual(['Relax', 'Sitter 1'])
  })

  it('reads lines written with the ◆ prefix and shows TEXT above the seats', async () => {
    const f = await seats(`◆TEXT Pick a seat\\nany seat
◆SITTER 0|Left
◆POSE Sit|anim1
◆SITTER 1|Right
◆POSE Sit|anim1`, { sitters: 2 })
    const alice = f.avatar('Alice')
    seat(f, 1, alice)
    const d = seatMenu(f, alice)
    expect(seatButtons(d).sort()).toEqual(['Left', 'Right'])
    expect(d.message).toContain('Pick a seat\nany seat\n[Right]')
  })

  it('reads AVpos when there is no LSpos', async () => {
    const f = await seats(`SITTER 0|Front\nPOSE Sit|anim1\nSITTER 1|Back\nPOSE Sit|anim1`, { sitters: 2, name: 'AVpos' })
    const alice = f.avatar('Alice')
    seat(f, 0, alice)
    expect(seatButtons(seatMenu(f, alice)).sort()).toEqual(['Back', 'Front'])
  })

  it('falls back to the dataserver reader when the fast reader answers NAK', async () => {
    const f = await seats(`SITTER 0|Front\nPOSE Sit|anim1\nSITTER 1|Back\nPOSE Sit|anim1`, { sitters: 2, nak: true })
    expect(f.script('[LS]select').callsOf('llGetNotecardLine').length).toBeGreaterThan(0)
    const alice = f.avatar('Alice')
    seat(f, 0, alice)
    expect(seatButtons(seatMenu(f, alice)).sort()).toEqual(['Back', 'Front'])
  })

  it('names a seat from its own "LSpos sitter N" notecard, ignoring that section of LSpos', async () => {
    const f = await seats(`SITTER 0|Left
POSE Sit|anim1
SITTER 1|FromMain
POSE Sit|anim1
SITTER 2|Right
POSE Sit|anim1`, {
      // lines before any SITTER line belong to sitter 1; other sections are ignored
      extra: { 'LSpos sitter 1': `TEXT not shown\nPOSE OwnPose|anim1\nSITTER 2|Ignored\nPOSE Other|anim1` },
    })
    const alice = f.avatar('Alice')
    seat(f, 0, alice)
    const d = seatMenu(f, alice)
    expect(seatButtons(d).sort()).toEqual(['Left', 'OwnPose', 'Right'])
    expect(d.message).not.toContain('not shown')
  })
})

describe('LuaSitter2 [LS]select: choosing a seat', () => {
  const CARD = `SITTER 0|Left
POSE Sit|anim1
SITTER 1|Middle
POSE Sit|anim1
SITTER 2|Right
POSE Sit|anim1`

  const swaps = (f: Furniture) => f.linked().filter((m) => m.num === 90030)

  it('SELECT 0: a sitter in a SYNC pose is not marked ⊘, and choosing that seat swaps', async () => {
    const f = await seats(CARD)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    seat(f, 0, alice)
    seat(f, 1, bob)
    f.sendLinked('[LS]select', 90055, '1', 'P:Sit|anim1|<0,0,0>|<0,0,0>|0|0') // a solo pose
    expect(seatMenu(f, alice).buttons).toContain('⊘Bob ')
    f.sendLinked('[LS]select', 90055, '1', 'Cuddle|anim1|<0,0,0>|<0,0,0>|0|0') // a SYNC pose
    const d = seatMenu(f, alice)
    expect(d.buttons).not.toContain('⊘Bob ')
    f.click(alice, 'Middle')
    expect(swaps(f)).toEqual([{ num: 90030, str: '0', id: '1' }])
  })

  it('SELECT 0: choosing a seat taken by a solo pose shows the menu again instead of swapping', async () => {
    const f = await seats(CARD)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    seat(f, 0, alice)
    seat(f, 1, bob)
    // the sitter's name is shown, but the seat name may still come back from an old dialog
    const before = f.dialogsFor(alice).length
    f.sendLinked('[LS]select', 90009, '', alice.key)
    answer(f, alice, 'Middle')
    expect(f.dialogsFor(alice).length).toBe(before + 2)
    expect(swaps(f)).toEqual([])
  })

  it('SELECT 2: occupied seats are marked ⊘ even in a SYNC pose, and cannot be chosen', async () => {
    const f = await seats(`SELECT 2\n${CARD}`)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    seat(f, 0, alice)
    seat(f, 1, bob)
    f.sendLinked('[LS]select', 90055, '1', 'Cuddle|anim1|<0,0,0>|<0,0,0>|0|0')
    const d = seatMenu(f, alice)
    expect(seatButtons(d).sort()).toEqual(['Left', 'Right', '⊘Bob '])
    const before = f.dialogsFor(alice).length
    f.click(alice, '⊘Bob ')
    expect(f.dialogsFor(alice).length).toBe(before + 1) // the menu again
    expect(swaps(f)).toEqual([])
  })

  it('a seat freed by 90030 / 90065 can be chosen; a sitter who stood up is not marked', async () => {
    const f = await seats(CARD)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    seat(f, 0, alice)
    seat(f, 1, bob)
    f.sendLinked('[LS]select', 90065, '1', bob.key) // Bob stood up
    expect(seatButtons(seatMenu(f, alice)).sort()).toEqual(['Left', 'Middle', 'Right'])
  })

  it('[ADJUST] asks [LS]sit for the adjust menu (90101)', async () => {
    const f = await seats(CARD)
    const alice = f.avatar('Alice')
    seat(f, 2, alice)
    seatMenu(f, alice)
    f.click(alice, '[ADJUST]')
    expect(f.linked()).toContainEqual({ num: 90101, str: `X|[ADJUST]|${alice.key}`, id: alice.key })
  })

  it('the blank filler button shows the menu again', async () => {
    const f = await seats(CARD) // 3 seats + [ADJUST] + 2 blanks
    const alice = f.avatar('Alice')
    seat(f, 0, alice)
    const d = seatMenu(f, alice)
    expect(d.buttons).toContain(' ')
    const before = f.dialogsFor(alice).length
    f.click(alice, ' ')
    expect(f.dialogsFor(alice).length).toBe(before + 1)
    expect(f.linked().filter((m) => m.num === 90030 || m.num === 90005)).toEqual([])
  })

  it('ignores the menu answers of an avatar who is not seated, and link messages from other prims', async () => {
    const f = await seats(CARD)
    const alice = f.avatar('Alice')
    const eve = f.avatar('Eve')
    seat(f, 0, alice)
    seatMenu(f, alice)
    answer(f, eve, 'Right') // Eve is not seated
    expect(swaps(f)).toEqual([])
    // 90009 from another link number: no menu
    const select = f.script('[LS]select')
    const before = f.dialogsFor(alice).length
    select.fire('link_message', { sender_num: select.host.linkNumber + 5, num: 90009, str: '', id: alice.key })
    f.settle()
    expect(f.dialogsFor(alice).length).toBe(before)
  })
})

describe('LuaSitter2 [LS]select: reloading and listening', () => {
  it('reloads the seat names when LSpos is edited, not when another item changes', async () => {
    const f = await seats(`SITTER 0|Left\nPOSE Sit|anim1\nSITTER 1|Right\nPOSE Sit|anim1`, { sitters: 2 })
    const alice = f.avatar('Alice')
    seat(f, 0, alice)
    f.setItem('extra anim', 'animation')
    // not reset: it still knows Alice is seated
    expect(seatButtons(seatMenu(f, alice)).sort()).toEqual(['Left', 'Right'])
    f.setNotecard('LSpos', `SITTER 0|Port\nPOSE Sit|anim1\nSITTER 1|Starboard\nPOSE Sit|anim1`)
    seat(f, 0, alice) // after a reset, [LS]sit tells it again
    expect(seatButtons(seatMenu(f, alice)).sort()).toEqual(['Port', 'Starboard'])
  })

  it('stops listening to the seat menu when the last sitter stands up', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]select'],
      placeholders: ['[LS]sit', '[LS]sit 1'],
      prims: 2,
      notecards: { LSpos: `SITTER 0|Left\nPOSE Sit|anim1\nSITTER 1|Right\nPOSE Sit|anim1` },
      animations: ['anim1'],
    })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    seat(f, 0, alice)
    seatMenu(f, alice)
    const select = f.script('[LS]select')
    const menuListen = () => select.listens.find((l) => l.channel < 0)!
    expect(menuListen().active).toBe(true)
    f.stand(alice) // CHANGED_LINK, and the last link is a prim again
    expect(menuListen().active).toBe(false)
  })
})

describe('LuaSitter2 [LS]select: more answers and notecard lines', () => {
  const CARD = `SITTER 0|Left\nPOSE Sit|anim1\nSITTER 1|Right\nPOSE Sit|anim1`

  it('ignores a text from a sitter that is no seat or menu button', async () => {
    const f = await seats(CARD, { sitters: 2 })
    const alice = f.avatar('Alice')
    seat(f, 0, alice)
    seatMenu(f, alice)
    const before = f.dialogsFor(alice).length
    const sent = f.linked().length
    answer(f, alice, 'Somewhere')
    expect(f.dialogsFor(alice)).toHaveLength(before)
    expect(f.linked()).toHaveLength(sent)
  })

  it('choosing your own seat asks [LS]sit for the pose menu (90005) instead of swapping', async () => {
    const f = await seats(CARD, { sitters: 2 })
    const alice = f.avatar('Alice')
    seat(f, 1, alice)
    seatMenu(f, alice)
    f.click(alice, 'Right')
    expect(f.linked()).toContainEqual({ num: 90005, str: '', id: alice.key })
    expect(f.linked().some((m) => m.num === 90030)).toBe(false)
  })

  it('[HELPER] from an old seat menu is passed on to [LS]sit (90101)', async () => {
    const f = await seats(CARD, { sitters: 2 })
    const alice = f.avatar('Alice')
    seat(f, 0, alice)
    seatMenu(f, alice)
    answer(f, alice, '[HELPER]')
    expect(f.linked()).toContainEqual({ num: 90101, str: `X|[HELPER]|${alice.key}`, id: alice.key })
  })

  it('a sitter number sent in hex (as LSL integer casts read it) seats the right sitter', async () => {
    const f = await seats(`SELECT 2\n${CARD}`, { sitters: 2 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    seat(f, 0, alice)
    f.sendLinked('[LS]select', 90070, '0x1', bob.key)
    expect(seatButtons(seatMenu(f, alice)).sort()).toEqual(['Left', '⊘Bob '])
  })

  it('SELECT and TEXT in a per-sitter "LSpos sitter N" notecard are ignored', async () => {
    const f = await seats(CARD, {
      sitters: 2,
      extra: { 'LSpos sitter 1': `SELECT 2\nTEXT Not here\nSITTER 1|Own\nPOSE Sit|anim1` },
    })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    seat(f, 0, alice)
    seat(f, 1, bob)
    // SELECT 0 (the default) still applies: a SYNC pose is not marked ⊘
    f.sendLinked('[LS]select', 90055, '1', 'Cuddle|anim1|<0,0,0>|<0,0,0>|0|0')
    const d = seatMenu(f, alice)
    expect(seatButtons(d).sort()).toEqual(['Left', 'Own'])
    expect(d.message).not.toContain('Not here')
  })

  it('ignores dataserver answers to other queries while reading with the NAK fallback', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]select'],
      placeholders: ['[LS]sit', '[LS]sit 1'],
      notecards: { LSpos: CARD },
      animations: ['anim1'],
    })
    const s = f.script('[LS]select')
    s.mock('llGetNotecardLineSync', () => NAK)
    f.start()
    s.fire('dataserver', { queryid: '77777777-0000-0000-0000-000000000001', data: 'TEXT Wrong answer' })
    f.settle(3_000)
    const alice = f.avatar('Alice')
    seat(f, 0, alice)
    const d = seatMenu(f, alice)
    expect(seatButtons(d).sort()).toEqual(['Left', 'Right']) // no line skipped
    expect(d.message).not.toContain('Wrong answer')
  })

  it('a sitter who stood up and sat again gets a paged menu that works from an old dialog', async () => {
    const lines: string[] = []
    for (let i = 0; i < 15; i++) lines.push(`SITTER ${i}|Seat${i}`, 'POSE Sit|anim1')
    const f = await seats(lines.join('\n'), { sitters: 15 })
    const alice = f.avatar('Alice')
    seat(f, 0, alice)
    seatMenu(f, alice)
    const page1 = f.lastDialog(alice).buttons
    f.click(alice, '[>>]')
    const page2 = f.lastDialog(alice).buttons
    expect(page2).not.toEqual(page1)
    // Alice stands up (90065 forgets her page) and sits again
    f.sendLinked('[LS]select', 90065, '0', alice.key)
    seat(f, 0, alice)
    answer(f, alice, '[>>]') // from the old dialog: counts from the first page
    expect(f.lastDialog(alice).buttons).toEqual(page2)
    f.sendLinked('[LS]select', 90065, '0', alice.key)
    seat(f, 0, alice)
    answer(f, alice, ' ') // a blank button: the first page
    expect(f.lastDialog(alice).buttons).toEqual(page1)
  })
})

describe('LuaSitter2 [LS]select', () => {
  const SEATS = `SITTER 0|Left
POSE Sit|anim1
POSE Lean|anim1
{Sit}<0,0.5,0.5><0,0,0>
{Lean}<0,0.5,0.5><0,0,0>
SITTER 1|Middle
POSE Sit|anim2
POSE Lean|anim2
{Sit}<0,0,0.5><0,0,0>
{Lean}<0,0,0.5><0,0,0>
SITTER 2|Right
POSE Sit|anim3
POSE Lean|anim3
{Sit}<0,-0.5,0.5><0,0,0>
{Lean}<0,-0.5,0.5><0,0,0>`

  async function bench(settings = '') {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]sit 2', '[LS]select'],
      prims: 3,
      notecards: { LSpos: settings + SEATS },
      animations: ['anim1', 'anim2', 'anim3'],
    })
    f.start()
    return f
  }

  it('choosing a free seat moves the sitter there', async () => {
    const f = await bench()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.broadcast(90009, '', alice.key)
    expect(f.lastDialog(alice).script).toBe('[LS]select')
    f.click(alice, 'Right')
    expect(f.playing(alice)).toEqual(['anim3'])
  })

  it('choosing your own seat shows the pose menu instead of swapping (AVsitter PR #158)', async () => {
    const f = await bench()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.broadcast(90009, '', alice.key)
    const before = f.linked().filter((m) => m.num === 90030).length
    f.click(alice, 'Left')
    expect(f.linked().filter((m) => m.num === 90030)).toHaveLength(before)
    expect(f.lastDialog(alice).script).toBe('[LS]sit')
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('SELECT 0 (default): a seat taken by a solo pose is marked ⊘ and cannot be swapped into', async () => {
    const f = await bench()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.broadcast(90009, '', alice.key)
    const taken = f.lastDialog(alice).buttons.find((b) => b.startsWith('⊘'))
    expect(taken).toBeDefined()
    f.click(alice, taken!)
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.playing(bob)).toEqual(['anim2'])
  })

  it('SELECT 1: occupied seats are not marked, and choosing one swaps the two sitters', async () => {
    const f = await bench(`SELECT 1
`)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.broadcast(90009, '', alice.key)
    const buttons = f.lastDialog(alice).buttons
    expect(buttons.some((b) => b.startsWith('⊘'))).toBe(false)
    f.click(alice, 'Middle')
    expect(f.playing(alice)).toEqual(['anim2'])
    expect(f.playing(bob)).toEqual(['anim1'])
  })
})

describe('LuaSitter2 [LS]select seat menu', () => {
  it('is unchanged with up to 11 seats', async () => {
    const { f, avatars } = await selectFurniture(4)
    f.sendLinked('[LS]select', 90009, '', avatars[0]!.key)
    const d = f.lastDialog(avatars[0]!)
    expect(d.buttons).not.toContain('[>>]')
    expect(d.buttons).toContain('[ADJUST]')
    expect(d.buttons.filter((b) => b.startsWith('Seat') || b.startsWith('⊘'))).toHaveLength(4)
  })

  it('is paged with [<<] / [>>] for 15 seats, and every seat is reachable', async () => {
    const { f, avatars } = await selectFurniture(15)
    const me = avatars[0]!
    f.sendLinked('[LS]select', 90009, '', me.key)
    const page1 = f.lastDialog(me).buttons
    expect(page1).toHaveLength(12)
    expect(page1).toContain('[<<]')
    expect(page1).toContain('[>>]')
    expect(page1).toContain('[ADJUST]')
    f.click(me, '[>>]')
    const page2 = f.lastDialog(me).buttons
    expect(page2).toContain('[ADJUST]')
    // seats are named Seat0..Seat14; my own seat is shown by name, others by sitter name (⊘...)
    const seen = new Set([...page1, ...page2].filter((b) => b !== ' ' && !b.startsWith('[')))
    expect(seen.size).toBe(15)
    f.click(me, '[>>]')
    expect(f.lastDialog(me).buttons).toEqual(page1) // pages wrap around
    f.click(me, '[<<]')
    expect(f.lastDialog(me).buttons).toEqual(page2)
  })

  it('swaps to a free seat on the second page', async () => {
    const { f, avatars } = await selectFurniture(15)
    const me = avatars[0]!
    f.sendLinked('[LS]select', 90065, '14', avatars[14]!.key) // sitter 14 stood up: Seat14 is free
    f.sendLinked('[LS]select', 90009, '', me.key)
    f.click(me, '[>>]')
    f.click(me, 'Seat14')
    const swap = f.linked().find((m) => m.num === 90030)
    expect(swap).toEqual({ num: 90030, str: '0', id: '14' })
  })
})

describe('LuaSitter2 with 13 sitters (end to end)', () => {
  it('seats and animates 13 sitters, and the seat menu is paged', async () => {
    const n = 13
    const scripts = ['[LS]sit', '[LS]select']
    for (let i = 1; i < n; i++) scripts.push(`[LS]sit ${i}`)
    const anims: string[] = []
    const lines: string[] = []
    for (let i = 0; i < n; i++) {
      anims.push(`pose${i}`)
      lines.push(`SITTER ${i}|Seat${i}`, `POSE Sit|pose${i}`, `{Sit}<0,0,0.5><0,0,0>`)
    }
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts,
      prims: n,
      notecards: { LSpos: lines.join('\n') },
      animations: anims,
    })
    f.start()
    const avatars: Avatar[] = []
    for (let i = 0; i < n; i++) {
      const av = f.avatar(`Guest${i}`)
      avatars.push(av)
      f.sit(av)
    }
    // each sit sends link messages that every script handles one per frame, and the seat
    // menus [LS]select shows meanwhile take 1 s each (llDialog): let them all run
    f.settle(20_000)
    const played = avatars.map((av) => f.playing(av)).flat().sort()
    expect(played).toEqual([...anims].sort())
    const last = avatars[n - 1]!
    f.broadcast(90009, '', last.key)
    const menu = f.lastDialog(last)
    expect(menu.script).toBe('[LS]select')
    expect(menu.buttons).toContain('[>>]')
  })
})

// [LS]select learns the sitters from 90045 (the notecard saved while avatars sit).
describe('[LS]select: sitters learnt from 90045', () => {
  const card = 'SITTER 0|Left\nPOSE Sit|anim1\nSITTER 1|Right\nPOSE Sit|anim2'

  /** Alice and Bob seated, then the notecard saved: every script resets. */
  async function saved() {
    const f = await build(card, { scripts: ['[LS]sit', '[LS]sit 1', '[LS]select'], prims: 2 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.setNotecard('LSpos', card + '\n')
    f.settle(3_000)
    return { f, alice, bob }
  }
  function seatMenuOnTouch(f: Furniture, av: Avatar) {
    const before = f.dialogsFor(av).length
    f.touch(av)
    expect(f.dialogsFor(av).length, av.name).toBe(before + 1)
    expect(f.lastDialog(av).script).toBe('[LS]select')
  }

  // The sit scripts adopt the seated avatars as soon as they have read the card. A sitter
  // adopted after [LS]select's own reset is learnt from that adoption (90070 / 90045, the
  // see sit/resets.test.ts); one adopted before it, from their next 90045 (any pose played).
  it('two sitters seated when the notecard is saved: the seat menu works for both once they played a pose', async () => {
    const { f, alice, bob } = await saved()
    f.broadcast(90000, 'Sit', '0') // a pose played again (a pose button, a plugin, a sequence)
    f.broadcast(90000, 'Sit', '1')
    f.settle()
    seatMenuOnTouch(f, alice)
    expect(f.lastDialog(alice).buttons).toContain('⊘Bob ')
    seatMenuOnTouch(f, bob)
    expect(f.lastDialog(bob).buttons).toContain('⊘Alice ')
  })

  // OPEN (not fixed yet): when every seated avatar was adopted before [LS]select's
  // reset ran (rezless: [LS]select resets a few frames after the sit scripts, so with two
  // sitters both are), [LS]select learns nobody until a pose is played. A seat with a single
  // pose sends its sitter's touch straight to [LS]select (90009): no menu at all.
  // A full fix needs a way to ask the sit scripts who sits (a new link message, e.g.
  // [LS]select asks at start and each [LS]sit copy answers with its seat and avatar);
  // re-sending 90070 or 90045 is not an option (other scripts act on them).
  it.fails('two sitters seated when the notecard is saved: both get the seat menu at once (OPEN: nobody known)', async () => {
    const { f, alice, bob } = await saved()
    seatMenuOnTouch(f, alice)
    seatMenuOnTouch(f, bob)
  })

  it('a 90045 from another prim, or without an avatar key, is not taken for a sitter', async () => {
    const f = await build(card, { scripts: ['[LS]sit', '[LS]sit 1', '[LS]select'], prims: 2 })
    const sel = f.script('[LS]select')
    const carol = f.avatar('Carol')
    sel.fire('link_message', { sender_num: 2, num: 90045, str: '0|Sit|anim1|-1|||0', id: carol.key })
    sel.fire('link_message', { sender_num: sel.host.linkNumber, num: 90045, str: '1|Sit|anim2|-1|||0', id: '' })
    f.settle()
    f.sendLinked('[LS]select', 90009, '', carol.key)
    f.settle()
    expect(f.dialogsFor(carol)).toEqual([])
  })
})

// [LS]select seat names
describe('[LS]select seat menu names', () => {
  // FIXED (was a bug, upstream: AVsitter2 [AV]select.lsl:210-215 keeps the SITTER name uncut too):
  // [LS]select.luau:355 uses the name of a SITTER line ("SITTER 0|<name>") as a seat
  // button without cutting it (pose names are cut to 23 characters, line 369). A seat
  // name longer than 24 bytes ("SITTER 0|The left side of the sofa") makes llDialog
  // refuse the seat menu: [SWAP]/seat choice is gone for every sitter, and with
  // [LS]select a sitter's first menu after sitting (90009) never shows.
  // Severity: medium (descriptive seat names are natural to write).
  // Fix: cut the button text to 24 bytes (whole characters). Compatibility: none.
  it('a long SITTER name still gives the seat menu', async () => {
    const f = await twoSitters(`SITTER 0|The left side of the sofa
POSE Sit1|anim1
POSE Sit2|anim2
SITTER 1|Right
POSE Sit1|anim1
POSE Sit2|anim2`, ['[LS]select'])
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.broadcast(90009, '', alice.key)
    expect(dialogErrors(f, '[LS]select')).toEqual([])
    const d = f.lastDialog(alice)
    expect(d.script).toBe('[LS]select')
    for (const b of d.buttons) expect(bytes(b)).toBeLessThanOrEqual(24)
  })
})
