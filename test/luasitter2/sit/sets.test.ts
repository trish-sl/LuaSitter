// Several sets of sit scripts in one linkset (AVsitter's "Multiple Setups"): a couples setup in prim 2 and
// another in prim 4, each with its own "[LS]sit" / "[LS]sit 1" and LSpos (SET 1 and SET 2), sit targets
// given by prim descriptions. Each set must seat, pose, swap, reload and record only its own sitters.
//
// rezless 0.20 lets a linkset hold the same script name in different prims, as Second Life does, so
// both sets use the real names ("[LS]sit" in prim 2 and in prim 4): read them with f.script(name, link).
import { describe, it, expect } from 'vitest'
import { setCard, twoSets, SET1, SET2 } from '../_helpers.js'
import { debugChat, poses, owner } from './_helpers.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'

/** Seat four avatars: Alice and Bob in set 1 (links 2, 3), Carol and Dan in set 2 (links 4, 5). */
function seatAll(f: Furniture): Avatar[] {
  const avs = ['Alice', 'Bob', 'Carol', 'Dan'].map((n) => f.avatar(n))
  avs.forEach((av, i) => f.sit(av, i + 2))
  f.settle(2_000)
  return avs
}

const playingAll = (f: Furniture, avs: Avatar[]) => avs.map((av) => poses(f, av))
const seatRecords = (f: Furniture) =>
  Object.fromEntries([...f.linkset.linksetData].filter(([k]) => k.startsWith('LSsit:')).map(([k, v]) => [k, v.value]))

describe('LuaSitter2: two sets of sit scripts in one linkset', () => {
  it('each set places its own sit targets and seats its own avatars: poses, menus and seat records of its prim', async () => {
    const f = await twoSets()
    // SET 1 places its sit targets on links 2 and 3, SET 2 on links 4 and 5 (by prim description)
    expect(f.prims.map((p) => p.params.sitTarget.enabled)).toEqual([false, true, true, true, true])
    const [alice, bob, carol, dan] = seatAll(f)
    expect(playingAll(f, [alice!, bob!, carol!, dan!])).toEqual([['a1'], ['a2'], ['b1'], ['b2']])
    // each avatar's menu comes from the set it sits in
    expect([alice, bob, carol, dan].map((av) => { const d = f.lastDialog(av!); return [d.script, d.link] })).toEqual([
      ['[LS]sit', SET1], ['[LS]sit 1', SET1], ['[LS]sit', SET2], ['[LS]sit 1', SET2],
    ])
    // the seat records name the prim of the set ("LSsit:<link>:<sitter>")
    expect(seatRecords(f)).toEqual({
      [`LSsit:${SET1}:0`]: alice!.key, [`LSsit:${SET1}:1`]: bob!.key,
      [`LSsit:${SET2}:0`]: carol!.key, [`LSsit:${SET2}:1`]: dan!.key,
    })
    // a pose chosen in one set changes only that sitter
    f.click(carol!, 'Other')
    expect(playingAll(f, [alice!, bob!, carol!, dan!])).toEqual([['a1'], ['a2'], ['b3'], ['b2']])
    expect(f.allScripts().filter((s) => s.crashed)).toEqual([])
    expect(debugChat(f)).toEqual([])
  })

  it('a sitter of one set standing up frees only that seat: the other set keeps its sitters, and the next avatar gets the freed seat', async () => {
    const f = await twoSets()
    const [alice, bob, carol, dan] = seatAll(f)
    const menus = [carol!, dan!].map((av) => f.dialogsFor(av).length)
    f.stand(alice!)
    expect(playingAll(f, [alice!, bob!, carol!, dan!])).toEqual([[], ['a2'], ['b1'], ['b2']])
    expect([carol!, dan!].map((av) => f.dialogsFor(av).length)).toEqual(menus) // set 2 did not react
    expect(seatRecords(f)).not.toHaveProperty(`LSsit:${SET1}:0`)
    expect(seatRecords(f)).toHaveProperty(`LSsit:${SET2}:0`, carol!.key)
    const eve = f.avatar('Eve')
    f.sit(eve, SET1)
    expect(poses(f, eve)).toEqual(['a1'])
    expect(f.lastDialog(eve)).toMatchObject({ script: '[LS]sit', link: SET1 })
    // set 2's 90065 (its own sitter 0 leaving) does not free set 1's sitter 0
    f.stand(carol!)
    expect(playingAll(f, [eve, bob!, carol!, dan!])).toEqual([['a1'], ['a2'], [], ['b2']])
    f.click(eve, 'Other')
    expect(poses(f, eve)).toEqual(['a3']) // set 1's sitter 0 still answers Eve
  })

  it('[SWAP] in one set swaps only its two sitters', async () => {
    const f = await twoSets()
    const [alice, bob, carol, dan] = seatAll(f)
    f.click(alice!, '[SWAP]')
    f.settle(2_000)
    expect(playingAll(f, [alice!, bob!, carol!, dan!])).toEqual([['a2'], ['a1'], ['b1'], ['b2']])
    expect(seatRecords(f)).toMatchObject({ [`LSsit:${SET1}:0`]: bob!.key, [`LSsit:${SET1}:1`]: alice!.key, [`LSsit:${SET2}:0`]: carol!.key })
  })

  it('saving one set\'s notecard: its sitters get their poses and menus back, the other set is not touched', async () => {
    const f = await twoSets()
    const [alice, bob, carol, dan] = seatAll(f)
    const menus = [alice!, bob!, carol!, dan!].map((av) => f.dialogsFor(av).length)
    const reads = f.script('[LS]sit', SET2).callsOf('llGetNotecardLineSync').length
    f.setNotecard('LSpos', setCard(1, 'a').replace('{Sit}<0,0,0.5>', '{Sit}<0,0,0.7>'), SET1)
    f.settle(3_000)
    expect(f.linkset.sitters().map((w) => w.key)).toEqual([alice, bob, carol, dan].map((av) => av!.key))
    expect(playingAll(f, [alice!, bob!, carol!, dan!])).toEqual([['a1'], ['a2'], ['b1'], ['b2']])
    expect([alice!, bob!, carol!, dan!].map((av, i) => f.dialogsFor(av).length - menus[i]!)).toEqual([1, 1, 0, 0])
    // set 2's scripts did not reset (they would have read their notecard again)
    expect(f.script('[LS]sit', SET2).callsOf('llGetNotecardLineSync').length).toBe(reads)
    expect(f.allScripts().filter((s) => s.crashed)).toEqual([])
  })

  // FIXED (upstream bug, also in AVsitter2: [AV]select.lsl sends 90030 to LINK_SET, so changing seats
  // in one set swapped the sitters of every set). [LS]select now sends 90030 to LINK_THIS, as
  // LINK_MESSAGES.md documents; [LS]sit still accepts 90030 from any prim (plugins may target it).
  it('[LS]select: changing seats in one set leaves the other set\'s sitters where they are', async () => {
    const f = await twoSets({ set: ['[LS]select'], cards: [setCard(1, 'a', 'SELECT 1\n'), setCard(2, 'b', 'SELECT 1\n')] })
    const [alice, bob, carol, dan] = seatAll(f)
    expect(f.lastDialog(alice!)).toMatchObject({ script: '[LS]select', link: SET1 })
    f.click(alice!, 'Sitter 1')
    f.settle(2_000)
    expect(poses(f, alice!)).toEqual(['a2']) // the swap in set 1
    expect(poses(f, bob!)).toEqual(['a1'])
    expect(playingAll(f, [carol!, dan!])).toEqual([['b1'], ['b2']]) // set 2 untouched
  })

  // FIXED (upstream bug, also in AVsitter2 [AV]sitB.lsl): "Harder >>" / "<< Softer" from a sitter of
  // one set changed the speed of every set. [LS]sit now changes its speed only for a 90100 / 90101
  // from its own prim, as it already did for 90045 and 90065.
  it('Harder >> in one set changes only that set\'s speed', async () => {
    const card = (set: number, a: string) => `SET ${set}
SITTER 0
TOMENU Dances
MENU Dances|V
POSE Slow|${a}1
{Slow}<0,0,0.5><0,0,0>
SITTER 1
MENU Dances|V
POSE Slow|${a}2
{Slow}<0.5,0,0.5><0,0,0>`
    const f = await twoSets({ cards: [card(1, 'a'), card(2, 'b')], variants: ['1+', '2+'] })
    const [alice, , carol] = seatAll(f)
    f.click(alice!, 'Dances*')
    f.click(alice!, 'Slow')
    f.click(alice!, 'Harder >>')
    f.settle(1_000)
    expect(poses(f, alice!)).toEqual(['a1+'])
    expect(poses(f, carol!)).toEqual(['b1'])
  })
})

describe('helper mode and plugins with several sets', () => {
  it('"/5 helper" with an [LS]adjuster in each set gives [NEW] and [SAVE] in the menus (FIX)', async () => {
    const f = await twoSets({ set: ['[LS]adjuster'], objects: { '[LS]helper': ['[LS]helperscript'] } })
    f.sit(owner, SET1)
    f.sit(f.avatar('Alice'), SET2)
    f.say(owner, 5, 'helper')
    f.settle(3_000)
    f.touch(owner, SET1)

    expect(f.lastDialog(owner).buttons).toEqual(expect.arrayContaining(['[NEW]', '[SAVE]']))
  })

  it('favourites: each set keeps its own sitters (FIX)', async () => {
    const f = await twoSets({ set: ['[LS]plugins'] })
    const [alice, bob] = [f.avatar('Alice'), f.avatar('Bob')]
    f.sit(alice, SET1)
    f.sit(bob, SET2)
    f.broadcast(90401, '', alice.key)
    f.settle(2_000)
    f.broadcast(90403, '', alice.key)
    f.settle(2_000)
    expect(f.lastDialog(alice)).toMatchObject({ script: '[LS]plugins', link: SET1 })
    expect(f.lastDialog(alice).buttons).toContain('Sit')
    expect([SET1, SET2].flatMap((l) => f.script('[LS]plugins', l).chat.map((c) => c.text)).filter((t) => t.includes('No favs'))).toEqual([])
  })

  it('[FACES] opens the adjust menu once (FIX)', async () => {
    const card = (set: number, a: string) => setCard(set, a).replace('SITTER 1', 'ANIM Sit|smile|5\nSITTER 1')
    const f = await twoSets({ set: ['[LS]faces'], cards: [card(1, 'a'), card(2, 'b')], variants: [] })
    f.sit(owner, SET1)
    f.sit(f.avatar('Alice'), SET2)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    const n = f.dialogsFor(owner).length
    f.click(owner, '[FACES]')
    f.settle(2_000)
    expect(f.dialogsFor(owner).length - n).toBe(1)
  })
})
