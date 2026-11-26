// LuaSitter1 LSselect with real LSsit scripts: [SELECT], the paged seat menu, seat names, SELECT 1, the
// NAK fallback, ◆ lines, reloading.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS1_SCRIPTS } from '../helpers/furniture.js'
import type { Avatar, Furniture } from '../helpers/furniture.js'

const CARD = `SITTER 0|Left
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0.5,0.5><0,0,0>
{Sit2}<0,0.5,0.5><0,0,0>
SITTER 1
POSE Right seat with a very long name|anim2
{Right seat with a very }<0,-0.5,0.5><0,0,0>
SITTER 2|Middle
POSE Lie|anim1
{Lie}<0,0,0.5><0,0,0>`

async function sofa(card = CARD, name = 'LSpos') {
  const f = await buildFurniture({
    sources: LS1_SCRIPTS,
    scripts: ['LSsit', 'LSsit 1', 'LSsit 2', 'LSselect'],
    prims: 3,
    notecards: { [name]: card },
    animations: ['anim1', 'anim2'],
  })
  f.start()
  f.settle(5_000)
  return f
}

const seatMenu = (f: Furniture, av: Avatar) => {
  const d = f.lastDialog(av)
  expect(d.script).toBe('LSselect')
  return d
}

const NAK = '\n\x15\n'

// LSselect
const SCARD = `SITTER 0|Left
POSE Sit1|anim1
{Sit1}<0,0.5,0.5><0,0,0>
SITTER 1
POSE Sit2|anim1
{Sit2}<0,-0.5,0.5><0,0,0>`

describe('LuaSitter1 LSselect seat menu', () => {
  async function selectFurniture(n: number) {
    const placeholders = ['LSsit']
    const lines: string[] = []
    for (let i = 1; i < n; i++) placeholders.push(`LSsit ${i}`)
    for (let i = 0; i < n; i++) lines.push(`SITTER ${i}|Seat${i}`, 'POSE Sit|anim1')
    const f = await buildFurniture({
      sources: LS1_SCRIPTS,
      scripts: ['LSselect'],
      placeholders,
      notecards: { LSpos: lines.join('\n') },
      animations: ['anim1'],
    })
    f.start()
    const avatars: Avatar[] = []
    for (let i = 0; i < n; i++) {
      const av = f.avatar(`Sitter${i}`)
      avatars.push(av)
      f.sendLinked('LSselect', 90070, String(i), av.key)
    }
    return { f, avatars }
  }

  it('is unchanged with up to 12 seats', async () => {
    const { f, avatars } = await selectFurniture(5)
    f.sendLinked('LSselect', 99899, '', avatars[0]!.key)
    const buttons = f.lastDialog(avatars[0]!).buttons
    expect(buttons).toHaveLength(5)
    expect(buttons).not.toContain('[>>]')
  })

  it('is paged with [<<] / [>>] for 14 seats, and every seat is reachable', async () => {
    const { f, avatars } = await selectFurniture(14)
    const me = avatars[0]!
    f.sendLinked('LSselect', 99899, '', me.key)
    const page1 = f.lastDialog(me).buttons
    expect(page1).toHaveLength(12)
    expect(page1).toContain('[>>]')
    f.click(me, '[>>]')
    const page2 = f.lastDialog(me).buttons
    const seen = new Set([...page1, ...page2].filter((b) => b !== ' ' && !b.startsWith('[')))
    expect(seen.size).toBe(14)
  })

  it('swaps to a free seat on the second page', async () => {
    const { f, avatars } = await selectFurniture(14)
    const me = avatars[0]!
    f.sendLinked('LSselect', 90065, '13', avatars[13]!.key)
    f.sendLinked('LSselect', 99899, '', me.key)
    f.click(me, '[>>]')
    f.click(me, 'Seat13')
    expect(f.linked().find((m) => m.num === 90030)).toEqual({ num: 90030, str: '0', id: '13' })
  })
})

describe('LuaSitter1 LSselect seat menu', () => {
  it('a new sitter gets the seat menu, named after SITTER lines or first poses', async () => {
    const f = await sofa()
    const alice = f.avatar('Alice')
    f.sit(alice)
    const d = seatMenu(f, alice)
    expect(d.message).toContain('\nLeft') // her seat
    expect(d.buttons).toEqual(expect.arrayContaining(['Left', 'Right seat with a very ', 'Middle', '[ADJUST]']))
  })

  it('the pose menu has [SELECT] instead of [SWAP], which opens the seat menu', async () => {
    const f = await sofa()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toContain('[SELECT]')
    expect(f.lastDialog(alice).buttons).not.toContain('[SWAP]')
    f.click(alice, '[SELECT]')
    expect(seatMenu(f, alice).buttons).toContain('Middle')
  })

  it('choosing a free seat moves the sitter there', async () => {
    const f = await sofa()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Middle')
    expect(f.linked()).toContainEqual({ num: 90030, str: '0', id: '2' })
    f.settle(2_000)
    expect(f.script('LSsit 2').permissionRequests.at(-1)!.agent).toBe(alice.key)
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('a seat taken by someone else shows their name and cannot be chosen', async () => {
    const f = await sofa()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const d = seatMenu(f, bob)
    expect(d.buttons).toContain('⊘Alice ')
    expect(d.buttons).not.toContain('Left')
    const swaps = f.linked().filter((m) => m.num === 90030).length
    f.click(bob, '⊘Alice ')
    expect(seatMenu(f, bob).buttons).toContain('⊘Alice ') // the menu again, nothing else
    expect(f.linked().filter((m) => m.num === 90030)).toHaveLength(swaps)
  })

  it('SELECT 1: a taken seat keeps its name and choosing it swaps the two sitters', async () => {
    const f = await sofa('SELECT 1\n' + CARD)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const d = seatMenu(f, bob)
    expect(d.buttons).toContain('Left')
    expect(d.buttons.some((b) => b.startsWith('⊘'))).toBe(false)
    f.click(bob, 'Left')
    expect(f.linked()).toContainEqual({ num: 90030, str: '1', id: '0' })
  })

  it('choosing your own seat shows the seat menu again', async () => {
    const f = await sofa()
    const alice = f.avatar('Alice')
    f.sit(alice)
    const before = f.dialogsFor(alice).length
    f.click(alice, 'Left')
    expect(f.dialogsFor(alice).length).toBe(before + 1)
    expect(f.linked().filter((m) => m.num === 90030)).toHaveLength(0)
  })

  it('[ADJUST] in the seat menu opens the personal adjust menu', async () => {
    const f = await sofa()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    expect(f.lastDialog(alice).message).toBe('\nPersonal Adjust:')
  })

  it('in a seat with only one pose, touching opens the seat menu instead of the pose menu', async () => {
    const f = await sofa()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Middle') // a seat with one pose
    f.settle(2_000)
    f.touch(alice)
    const d = seatMenu(f, alice)
    expect(d.message).toContain('\nMiddle')
    expect(d.buttons).not.toContain('Lie')
  })

  it('a seat is free again when its sitter stands up', async () => {
    const f = await sofa()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.stand(alice)
    f.touch(bob) // Bob's seat has one pose: the seat menu
    expect(seatMenu(f, bob).buttons).toContain('Left')
    expect(seatMenu(f, bob).buttons).not.toContain('⊘Alice ')
  })

  it('reads AVpos when there is no LSpos', async () => {
    const f = await sofa(CARD, 'AVpos')
    expect(f.printed('LSselect')).toContain('LSselect:Reading AVpos')
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(seatMenu(f, alice).buttons).toContain('Middle')
  })

  it('editing the notecard unseats everyone and reads it again', async () => {
    const f = await sofa()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.setNotecard('LSpos', CARD.replace('SITTER 2|Middle', 'SITTER 2|Centre'))
    f.settle(3_000)
    expect(f.script('LSselect').callsOf('llUnSit').map((c) => String(c.args[0]))).toContain(alice.key)
    expect(f.printed('LSselect').filter((l) => l === 'LSselect:Ready')).toHaveLength(2)
  })
})

describe('LuaSitter1 LSselect: notecard lines and edge cases', () => {
  async function sofa(notecards: Record<string, string> | null, opts: { nak?: boolean; seats?: number } = {}) {
    const n = opts.seats ?? 2
    const f = await buildFurniture({
      sources: LS1_SCRIPTS,
      scripts: ['LSselect'],
      placeholders: ['LSsit', ...Array.from({ length: n - 1 }, (_, i) => `LSsit ${i + 1}`)],
      notecards: notecards ?? {},
      animations: ['anim1'],
    })
    if (opts.nak) f.script('LSselect').mock('llGetNotecardLineSync', () => NAK)
    f.start()
    f.settle(3_000)
    return f
  }
  const sel = (f: Furniture) => f.script('LSselect')
  /** Seat avatars by link message, as LSsit does (90070). */
  function seat(f: Furniture, ...avs: Avatar[]) {
    avs.forEach((av, i) => f.sendLinked('LSselect', 90070, String(i), av.key))
  }
  function seatMenu(f: Furniture, av: Avatar) {
    f.sendLinked('LSselect', 99899, '', av.key)
    const d = f.lastDialog(av)
    expect(d.script).toBe('LSselect')
    return d.buttons
  }

  it('reads the notecard with the dataserver when the sync reader answers NAK', async () => {
    const f = await sofa({ LSpos: SCARD }, { nak: true })
    expect(f.printed('LSselect')).toContain('LSselect:Ready')
    // an answer to another query is ignored
    sel(f).fire('dataserver', { queryid: '00000000-0000-0000-0000-00000000beef', data: 'SITTER 1|Bogus' })
    f.settle()
    const alice = f.avatar('Alice')
    seat(f, alice)
    expect(seatMenu(f, alice)).toEqual(['Left', 'Sit2'])
  })

  it('reads DUMP lines (◆) and casts numbers like LSL, hex included', async () => {
    const f = await sofa({ LSpos: '◆SELECT 0x1\n◆SITTER 0|Left\n◆SITTER 1|Right' })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    seat(f, alice, bob)
    // SELECT 1: Alice's seat keeps its name for Bob
    expect(seatMenu(f, bob)).toEqual(['Left', 'Right'])
  })

  it('a seat name already used, or a SITTER number without a sit script, is ignored', async () => {
    const card = `SITTER 0|Seat
POSE Sit1|anim1
SITTER 1|Seat
POSE Seat|anim1
POSE Second|anim1
SITTER 5|Far
POSE Far|anim1`
    const f = await sofa({ LSpos: card })
    const alice = f.avatar('Alice')
    seat(f, alice)
    // sitter 1: the name "Seat" is taken, and so is its first pose's, so its second pose
    // names it; SITTER 5 has no LSsit 5
    expect(seatMenu(f, alice)).toEqual(['Seat', 'Second'])
  })

  it('without a notecard the seats are called "SITTER N"', async () => {
    const f = await sofa(null)
    expect(f.printed('LSselect')).toEqual(['LSselect:Reading LSpos'])
    const alice = f.avatar('Alice')
    seat(f, alice)
    expect(seatMenu(f, alice)).toEqual(['SITTER 0', 'SITTER 1'])
  })

  it('90075 frees a seat; 90045 / 90065 for an avatar not seated change nothing', async () => {
    const f = await sofa({ LSpos: SCARD })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    seat(f, alice, bob)
    f.sendLinked('LSselect', 90045, 'S:Hug|x', f.avatar('Carol').key)
    f.sendLinked('LSselect', 90065, '', f.avatar('Carol').key)
    expect(seatMenu(f, bob)).toEqual(['⊘Alice ', 'Sit2'])
    f.sendLinked('LSselect', 90075, '0', '')
    expect(seatMenu(f, bob)).toEqual(['Left', 'Sit2'])
  })

  it('the blank filler button of a paged seat menu shows the same page again', async () => {
    const lines: string[] = []
    for (let i = 0; i < 13; i++) lines.push(`SITTER ${i}|Seat${i}`, 'POSE Sit|anim1')
    const f = await sofa({ LSpos: lines.join('\n') }, { seats: 13 })
    const me = f.avatar('Me')
    seat(f, me)
    seatMenu(f, me)
    f.click(me, '[>>]') // page 2: Seat10..Seat12 and fillers
    const page = f.lastDialog(me).buttons
    expect(page).toContain(' ')
    expect(page).toContain('Seat12')
    f.click(me, ' ')
    expect(f.lastDialog(me).buttons).toEqual(page)
    expect(f.linked().filter((m) => m.num === 90030)).toHaveLength(0)
  })

  it('an inventory change that is not the notecard does not reload; a link change keeps the menu open while someone sits', async () => {
    const f = await sofa({ LSpos: SCARD })
    f.setItem('anim2', 'animation')
    expect(f.printed('LSselect').filter((l) => l === 'LSselect:Reading LSpos')).toHaveLength(1)
    const alice = f.avatar('Alice')
    seat(f, alice)
    seatMenu(f, alice)
    const listen = () => sel(f).listens.find((l) => l.channel === f.lastDialog(alice).channel)!
    expect(listen().active).toBe(true)
    // the last link is an avatar: the listen stays open
    sel(f).mock('llGetAgentSize', () => ({ x: 0.5, y: 0.5, z: 1.8 }))
    sel(f).fire('changed', { changes: 0x20 }) // CHANGED_LINK
    f.settle()
    expect(listen().active).toBe(true)
    sel(f).mock('llGetAgentSize', () => ({ x: 0, y: 0, z: 0 }))
    sel(f).fire('changed', { changes: 0x20 })
    f.settle()
    expect(listen().active).toBe(false)
  })
})
