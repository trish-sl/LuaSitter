// Avatars kept in their seats when [LS]sit scripts reset (one or all, after a notecard save) and the seat
// records in linkset data that make it possible.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../../helpers/furniture.js'
import type { Avatar, Furniture } from '../../helpers/furniture.js'
import { debugChat, plugin, poses, problems, wa } from './_helpers.js'

/** n sitters, each with SYNC Hug (hug_N) first, then POSE Relax (relax_N). */
function card(n: number): string {
  const lines: string[] = []
  for (let i = 0; i < n; i++) {
    lines.push(`SITTER ${i}|Seat${i}`, `SYNC Hug|hug_${i}`, `POSE Relax|relax_${i}`,
      `{Hug}<${i},0,0.5><0,0,0>`, `{Relax}<${i},0,0.5><0,0,90>`)
  }
  return lines.join('\n')
}

function anims(n: number): string[] {
  const a: string[] = []
  for (let i = 0; i < n; i++) a.push(`hug_${i}`, `relax_${i}`)
  return a
}

let n = 0

interface Opts { scripts?: string[]; prims?: number; descs?: string[]; seed?: [string, string][]; extra?: string[] }

async function build(card: string, opts: Opts = {}): Promise<Furniture> {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: [...(opts.scripts ?? ['[LS]sit']), ...(opts.extra ?? [])],
    prims: opts.prims ?? 1,
    notecards: { LSpos: card },
    animations: ['anim1', 'anim2', 'anim3', 'anim4', 'anim5', 'anim6'],
  })
  opts.descs?.forEach((d, i) => { f.prims[i]!.description = d })
  if (opts.seed) f.script('[LS]sit').seedLinksetData(opts.seed.map(([k, v]) => [k, { value: v }]))
  f.start()
  return f
}

/** n "[LS]sit" copies, one prim each; seat i plays Sit|anim(i+1). */
function seatCard(n: number, head = ''): string {
  const lines: string[] = head ? [head] : []
  for (let i = 0; i < n; i++) lines.push(`SITTER ${i}|Seat${i}`, `POSE Sit|anim${i + 1}`, `{Sit}<${i},0,0.5><0,0,0>`)
  return lines.join('\n')
}

function seats(n: number, opts: Opts & { head?: string } = {}): Promise<Furniture> {
  const scripts = ['[LS]sit']
  for (let i = 1; i < n; i++) scripts.push(`[LS]sit ${i}`)
  return build(seatCard(n, opts.head), { scripts, prims: n, ...opts })
}

/** LuaSitter's seat records in linkset data. */
const records = (f: Furniture) => Object.fromEntries([...f.script('[LS]sit').linksetData].filter(([k]) => k.startsWith('LSsit:')).map(([k, v]) => [k, v.value]))

describe('[LS]sit: scripts reset while avatars sit', () => {
  interface Opts {
    card?: string
    extra?: string[]
    prims?: number
    notecards?: Record<string, string>
    /** Prim descriptions by link - 1 (set before the scripts start). */
    descs?: string[]
    animations?: string[]
  }

  /** Furniture with n "[LS]sit" copies, one prim per sitter, and the LShipfix animation. */
  async function furniture(n: number, opts: Opts = {}): Promise<Furniture> {
    const scripts = ['[LS]sit']
    for (let i = 1; i < n; i++) scripts.push(`[LS]sit ${i}`)
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: [...scripts, ...(opts.extra ?? [])],
      prims: opts.prims ?? n,
      notecards: { LSpos: opts.card ?? card(n), ...(opts.notecards ?? {}) },
      animations: [...anims(n), 'LShipfix', ...(opts.animations ?? [])],
    })
    opts.descs?.forEach((d, i) => { f.prims[i]!.description = d })
    f.start()
    return f
  }

  // AVsitter-compatible (same in [AV]adjuster): with [LS]adjuster in the furniture, any
  // inventory change unseats everyone ([LS]adjuster.luau:736-739), so nobody is left
  // seated on sit scripts that reset.
  it('with [LS]adjuster, saving the notecard unseats everyone', async () => {
    const f = await furniture(2, { extra: ['[LS]adjuster'] })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.setNotecard('LSpos', card(2) + '\n')
    f.settle(3_000)
    expect(f.seated).toEqual([])
    expect(poses(f, alice)).toEqual([])
    expect(poses(f, bob)).toEqual([])
  })

  // FIXED (was a bug, also in AVsitter: [AV]sitA starts AVhipfix and end_sitter does not stop it): on
  // that inventory change every [LS]sit copy runs end_sitter ([LS]sit.luau:684-692) and
  // resets. end_sitter stops only the pose animation; the hip fix (and overlays, 90001)
  // started for the sitter keep playing. [LS]adjuster's stop_all_anims sends 90002 for
  // each animation, but the sit scripts have already reset (MY_SITTER is "") and ignore
  // it. So a creator who saves the notecard while seated walks away with LShipfix /
  // AVhipfix still playing. Fix: end_sitter stops the hip fix and the overlays too, as
  // release_sitter does since the overlay FIX.
  it('with [LS]adjuster and a hip fix animation, saving the notecard unseats everyone with nothing left playing', async () => {
    const f = await furniture(2, { extra: ['[LS]adjuster'] })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    expect(f.playing(alice)).toEqual(['hug_0', 'LShipfix'])
    f.setNotecard('LSpos', card(2) + '\n')
    f.settle(3_000)
    expect(f.seated).toEqual([])
    expect(f.playing(alice)).toEqual([])
    expect(f.playing(bob)).toEqual([])
  })

  // FIXED (was a bug, also in AVsitter [AV]sitA: state_entry does not look for seated avatars either):
  // without [LS]adjuster (a finished product), saving the pose notecard, adding or removing
  // a sit script, or the owner's "Reset Scripts" resets every [LS]sit copy
  // (changed(CHANGED_INVENTORY), [LS]sit.luau:1927-1941). start() ([LS]sit.luau:1999)
  // never looks at the avatars already seated: they are left in the default sit
  // animation, and touching gives them no menu (90005 is for MY_SITTER, now ""), until
  // someone else sits or stands (the next CHANGED_LINK takes them on as new sitters).
  // Fix: after loading, run the CHANGED_LINK seating code once.
  it('without [LS]adjuster, sitters seated while the notecard is saved get their pose and menu back', async () => {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.setNotecard('LSpos', card(2) + '\n') // same poses, one more line
    f.settle(3_000)
    expect(f.seated.map((a) => a.name)).toEqual(['Alice Resident', 'Bob Resident'])
    expect(poses(f, alice)).toEqual(['hug_0'])
    expect(poses(f, bob)).toEqual(['hug_1'])
    const before = f.dialogsFor(alice).length
    f.touch(alice)
    expect(f.dialogsFor(alice).length).toBe(before + 1)
  })

  it('without [LS]adjuster, after the notecard is saved, the next stand or sit takes the seated avatars on again', async () => {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.setNotecard('LSpos', card(2) + '\n')
    f.settle(3_000)
    f.stand(bob)
    f.settle(2_000)
    expect(poses(f, alice)).toEqual(['hug_0'])
  })

  // FIXED (was a bug, same cause; upstream also): end_sitter ([LS]sit.luau:684-692), run before the
  // reset, stops only the pose animation, not the hip fix or the overlays (90001) that
  // release_sitter stops since the LuaSitter overlay FIX. After the reset no script
  // knows the avatar, so standing up later stops nothing: the hip fix keeps playing.
  // Fix: stop the hip fix and overlays in end_sitter too (or pick seated avatars up).
  it('without [LS]adjuster, a sitter who stands up after the notecard was saved plays nothing', async () => {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.setNotecard('LSpos', card(2) + '\n')
    f.settle(3_000)
    f.stand(bob)
    f.settle(2_000)
    expect(f.playing(bob)).toEqual([])
  })

  // Same root cause, one script: the owner resets "[LS]sit 1" (or saves "LSpos sitter 1",
  // which resets only that copy). It forgets Bob, so when Bob stands up nothing stops his pose.
  it('a sit script reset while its avatar sits: standing up later stops the pose', async () => {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.script('[LS]sit 1').reset()
    f.settle(3_000)
    f.stand(bob)
    f.settle(2_000)
    expect(f.playing(bob)).toEqual([])
    expect(poses(f, alice)).toEqual(['hug_0'])
  })
})

describe('[LS]sit: avatars seated when the scripts reset are taken on again', () => {
  async function build(card: string, opts: { scripts?: string[]; prims?: number; animations?: string[]; descs?: string[]; memoryLimit?: boolean } = {}) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: opts.scripts ?? ['[LS]sit'],
      prims: opts.prims ?? 1,
      notecards: { LSpos: card },
      animations: opts.animations ?? ['anim1', 'anim2', 'anim3'],
      ...(opts.memoryLimit !== undefined ? { memoryLimit: opts.memoryLimit } : {}),
    })
    opts.descs?.forEach((d, i) => { f.prims[i]!.description = d })
    f.start()
    return f
  }

  const card3 = [0, 1, 2].map((i) => `SITTER ${i}\nPOSE Sit|anim${i + 1}\n{Sit}<${i},0,0.5><0,0,0>`).join('\n')

  it('three sitters (SET -1) keep their own seats after the notecard is saved', async () => {
    const f = await build(card3, { scripts: ['[LS]sit', '[LS]sit 1', '[LS]sit 2'], prims: 3 })
    const avs = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n))
    for (const av of avs) f.sit(av)
    expect(avs.map((av) => f.playing(av))).toEqual([['anim1'], ['anim2'], ['anim3']])
    f.setNotecard('LSpos', card3 + '\n')
    f.settle(3_000)
    expect(avs.map((av) => f.playing(av))).toEqual([['anim1'], ['anim2'], ['anim3']])
    f.stand(avs[1]!)
    f.settle(2_000)
    expect(f.playing(avs[1]!)).toEqual([])
    expect(f.playing(avs[0]!)).toEqual(['anim1'])
  })

  it('sitters on sit targets (SET 0) get their pose back after the notecard is saved', async () => {
    const card = 'SET 0\n' + [0, 1].map((i) => `SITTER ${i}\nPOSE Sit|anim${i + 1}\n{Sit}<${i},0,0.5><0,0,0>`).join('\n')
    const f = await build(card, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 2, descs: ['0-1', '0-0'] })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const before = [f.playing(alice), f.playing(bob)]
    expect(before.flat().sort()).toEqual(['anim1', 'anim2'])
    f.setNotecard('LSpos', card + '\n')
    f.settle(3_000)
    expect([f.playing(alice), f.playing(bob)]).toEqual(before)
  })
})

describe('[LS]sit: avatars taken on after a reset', () => {
  async function build(card: string, opts: { scripts?: string[]; prims?: number; animations?: string[] } = {}) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: opts.scripts ?? ['[LS]sit'],
      prims: opts.prims ?? 1,
      notecards: { LSpos: card },
      animations: opts.animations ?? ['anim1', 'anim2', 'anim3', 'hug_0', 'relax_0', 'hug_1', 'LShipfix'],
    })
    f.start()
    return f
  }

  it('more avatars than seats (SET -1): the seats are filled, the extra avatar gets nothing, no error', async () => {
    const card = [0, 1].map((i) => `SITTER ${i}\nPOSE Sit|anim${i + 1}\n{Sit}<${i},0,0.5><0,0,0>`).join('\n')
    const f = await build(card, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 3 })
    const avs = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n))
    for (const av of avs) f.sit(av)
    expect(avs.map((av) => poses(f, av))).toEqual([['anim1'], ['anim2'], []])
    f.setNotecard('LSpos', card + '\n')
    f.settle(3_000)
    expect(avs.map((av) => poses(f, av))).toEqual([['anim1'], ['anim2'], []])
    expect(debugChat(f)).toEqual([])
    f.stand(avs[0]!)
    f.settle(2_000)
    expect(poses(f, avs[2]!)).toEqual(['anim1'])
  })

  it('an avatar standing up while the scripts load again is not taken on', async () => {
    const card = [0, 1].map((i) => `SITTER ${i}\nPOSE Sit|anim${i + 1}`).join('\n')
    const f = await build(card, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 2 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.setNotecard('LSpos', card + '\n') // settles 2 s
    f.world.standAvatar(wa(f, alice))
    f.settle(3_000)
    expect(f.playing(alice)).toEqual([])
    expect(poses(f, bob)).toEqual(['anim2'])
  })

  // FIXED: [LS]select also learns the sitter from 90045 (still open when every
  // sitter was adopted before [LS]select's reset: see select.test.ts).
  // Was BUG (an earlier fix was partial with [LS]select; [LS]select.luau:325-328 + 290-293): [LS]select
  // learns who sits only from 90070. Saving the notecard resets [LS]select and the sit
  // scripts together; the sit scripts read the card at once (GetNotecardLineSync) and adopt
  // the seated avatars (90070) before [LS]select's reset has run, and llResetScript drops
  // the 90070 still queued for it. [LS]select then has no sitter: the 90009 sent on touch
  // (and after a pose) is ignored, so the seated avatar gets NO menu at all until they
  // stand up and sit again. In rezless [LS]select's reset comes 4 frames after the sit
  // scripts'; in Second Life the order depends on scheduling, so it can go either way.
  // Severity: medium (no menu after every notecard save while seated, with [LS]select).
  // Suggested fix: [LS]select also learns the sitter from 90045 (str field 0 = sitter
  // number, id = avatar), as [LS]plugins does; or the sit scripts send 90070
  // again a little later when adopting.
  it('with [LS]select, an avatar seated when the notecard is saved still gets the seat menu (regression: no menu at all)', async () => {
    const card = 'SITTER 0|Left\nPOSE Sit|anim1\nSITTER 1|Right\nPOSE Sit|anim2'
    const f = await build(card, { scripts: ['[LS]sit', '[LS]sit 1', '[LS]select'], prims: 2 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.setNotecard('LSpos', card + '\n')
    f.settle(3_000)
    expect(poses(f, alice)).toEqual(['anim1'])
    const before = f.dialogsFor(alice).length
    f.touch(alice)
    expect(f.dialogsFor(alice).length).toBe(before + 1)
    expect(f.lastDialog(alice).script).toBe('[LS]select')
    f.click(alice, 'Right')
    f.settle(2_000)
    expect(poses(f, alice)).toEqual(['anim2'])
  })
})

// A sit script that resets alone (its "LSpos sitter N" saved, Reset of one script) takes back its
// OWN seat's avatar: each copy records its sitter in linkset data ("LSsit:<link>:<seat>"); on a
// full reset everyone keeps their seat too (after a stand and a sit, a swap, SET >= 0 swapped sit
// targets).
describe('[LS]sit: a sit script that resets alone takes back its own sitter', () => {
  it('(A) 3 seats: Alice stands, Dave takes seat 0, "LSpos sitter 2" saved: Carol keeps anim3, Dave anim1', async () => {
    const f = await seats(3)
    const [alice, bob, carol, dave] = ['Alice', 'Bob', 'Carol', 'Dave'].map((n) => f.avatar(n)) as [Avatar, Avatar, Avatar, Avatar]
    f.sit(alice)
    f.sit(bob)
    f.sit(carol)
    f.stand(alice)
    f.sit(dave)
    expect([f.playing(dave), f.playing(bob), f.playing(carol)]).toEqual([['anim1'], ['anim2'], ['anim3']])
    f.setNotecard('LSpos sitter 2', 'SITTER 2|Seat2\nPOSE Sit|anim3')
    f.settle(3_000)
    expect([f.playing(dave), f.playing(bob), f.playing(carol)]).toEqual([['anim1'], ['anim2'], ['anim3']])
    expect(problems(f, [alice, bob, carol, dave])).toEqual([])
    // the reset copy knows the other seats: a stand and a new sit go to the right seat
    f.stand(bob)
    const eve = f.avatar('Eve')
    f.sit(eve)
    expect([f.playing(dave), f.playing(eve), f.playing(carol)]).toEqual([['anim1'], ['anim2'], ['anim3']])
    expect(problems(f, [alice, bob, carol, dave, eve])).toEqual([])
  })

  it('(B) 2 seats swapped with 90030, "LSpos sitter 1" saved: Alice keeps anim2, Bob anim1', async () => {
    const f = await seats(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    plugin(f, 90030, '0', '1')
    f.settle(2_000)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim2'], ['anim1']])
    f.setNotecard('LSpos sitter 1', 'SITTER 1|Seat1\nPOSE Sit|anim2')
    f.settle(3_000)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim2'], ['anim1']])
    // and a swap back still works with the reset copy
    plugin(f, 90030, '0', '1')
    f.settle(2_000)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim1'], ['anim2']])
  })

  it('(B) seat 0 reset alone (Reset of "[LS]sit") after a swap: both keep their seats', async () => {
    const f = await seats(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    plugin(f, 90030, '0', '1')
    f.settle(2_000)
    f.script('[LS]sit').reset()
    f.settle(3_000)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim2'], ['anim1']])
  })

  it('SET 0 (sit targets) swapped, "LSpos sitter 1" saved: both keep their seats and a stand frees the right one', async () => {
    const f = await seats(2, { head: 'SET 0', descs: ['0-0', '0-1'] })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice, 1)
    f.sit(bob, 2)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim1'], ['anim2']])
    plugin(f, 90030, '0', '1')
    f.settle(2_000)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim2'], ['anim1']])
    f.setNotecard('LSpos sitter 1', 'SITTER 1|Seat1\nPOSE Sit|anim2')
    f.settle(3_000)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim2'], ['anim1']])
    f.stand(alice) // seat 1 is free; Carol sits on Alice's prim and gets seat 1
    const carol = f.avatar('Carol')
    f.sit(carol, 1)
    expect([f.playing(carol), f.playing(bob)]).toEqual([['anim2'], ['anim1']])
    expect(problems(f, [alice, bob, carol])).toEqual([])
  })

  it('a full notecard save after a swap and after a stand + sit keeps everyone in their seat (SET -1)', async () => {
    const f = await seats(3)
    const [alice, bob, carol, dave] = ['Alice', 'Bob', 'Carol', 'Dave'].map((n) => f.avatar(n)) as [Avatar, Avatar, Avatar, Avatar]
    f.sit(alice)
    f.sit(bob)
    f.sit(carol)
    plugin(f, 90030, '1', '2') // Bob <-> Carol
    f.settle(2_000)
    f.stand(alice)
    f.sit(dave)
    const before = [f.playing(dave), f.playing(bob), f.playing(carol)]
    expect(before).toEqual([['anim1'], ['anim3'], ['anim2']])
    f.setNotecard('LSpos', seatCard(3) + '\n')
    f.settle(3_000)
    expect([f.playing(dave), f.playing(bob), f.playing(carol)]).toEqual(before)
    expect(problems(f, [alice, bob, carol, dave])).toEqual([])
  })

  it('a full notecard save after a swap keeps everyone in their seat (SET 0)', async () => {
    const f = await seats(2, { head: 'SET 0', descs: ['0-0', '0-1'] })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice, 1)
    f.sit(bob, 2)
    plugin(f, 90030, '0', '1')
    f.settle(2_000)
    f.setNotecard('LSpos', seatCard(2, 'SET 0') + '\n')
    f.settle(3_000)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim2'], ['anim1']])
    plugin(f, 90030, '0', '1') // and back
    f.settle(2_000)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim1'], ['anim2']])
  })

  it('without records (furniture set up before this version) the avatars are taken on as before', async () => {
    const f = await seats(3)
    const avs = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n))
    for (const av of avs) f.sit(av)
    for (const k of Object.keys(records(f))) f.script('[LS]sit').seedLinksetData([[k, { value: '' }]])
    f.setNotecard('LSpos', seatCard(3) + '\n')
    f.settle(3_000)
    expect(avs.map((av) => f.playing(av))).toEqual([['anim1'], ['anim2'], ['anim3']])
  })
})

// The seat records in linkset data ("LSsit:<link>:<seat>") are kept tidy.
describe('[LS]sit: seat records in linkset data', () => {
  it('written when a sitter is taken on, moved by a swap, deleted when the seat empties', async () => {
    const f = await seats(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    expect(records(f)).toEqual({ 'LSsit:1:0': alice.key })
    f.sit(bob)
    expect(records(f)).toEqual({ 'LSsit:1:0': alice.key, 'LSsit:1:1': bob.key })
    plugin(f, 90030, '0', '1')
    f.settle(2_000)
    expect(records(f)).toEqual({ 'LSsit:1:0': bob.key, 'LSsit:1:1': alice.key })
    f.stand(bob)
    expect(records(f)).toEqual({ 'LSsit:1:1': alice.key })
    plugin(f, 90030, '1', '0') // Alice to the empty seat 0
    f.settle(2_000)
    expect(records(f)).toEqual({ 'LSsit:1:0': alice.key })
    f.stand(alice)
    expect(records(f)).toEqual({})
  })

  it('stale records (avatars not seated, e.g. after a take and rez) are ignored and cleaned; other keys are left alone', async () => {
    const f = await seats(2, {
      seed: [['LSsit:1:0', '00000000-0000-0000-0000-00000000beef'], ['LSsit:1:1', '00000000-0000-0000-0000-00000000cafe'], ['creator:data', 'keep me']],
    })
    expect(records(f)).toEqual({}) // cleaned on start
    expect(f.script('[LS]sit').linksetData.get('creator:data')?.value).toBe('keep me')
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(records(f)).toEqual({ 'LSsit:1:0': alice.key })
  })

  it('a creator\'s own linkset data in the furniture, protected or not, is left alone through sits, swaps, stands and resets', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1'],
      prims: 2,
      notecards: { LSpos: seatCard(2) },
      animations: ['anim1', 'anim2'],
      // in the furniture before any script runs, as the creator left it (with stale seat records)
      linksetData: {
        'LSsit:1:0': '00000000-0000-0000-0000-00000000beef',
        'creator:serial': 'A-0001',
        'creator:secret': { value: 'hidden', password: 'pw' },
      },
    })
    f.start()
    const lsd = () => f.script('[LS]sit').linksetData
    const creatorData = () => [lsd().get('creator:serial'), lsd().get('creator:secret')].map((e) => e && { value: e.value, password: e.password })
    const kept = [{ value: 'A-0001', password: '' }, { value: 'hidden', password: 'pw' }]
    expect(records(f)).toEqual({}) // the stale record is cleaned on start
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    plugin(f, 90030, '0', '1')
    f.settle(2_000)
    for (const s of ['[LS]sit', '[LS]sit 1']) f.script(s).reset()
    f.settle(3_000)
    expect([f.playing(bob), f.playing(alice)]).toEqual([['anim1'], ['anim2']]) // kept their seats over the reset
    f.stand(alice)
    f.stand(bob)
    expect(records(f)).toEqual({})
    expect(creatorData()).toEqual(kept)
  })

  it('an avatar recorded for two seats (a stale duplicate) keeps the lower seat; the other seat is given as before', async () => {
    const f = await seats(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    // seat 1's record names Alice too (a stale duplicate): seat 0 keeps her, Bob stays in seat 1
    f.script('[LS]sit').seedLinksetData([['LSsit:1:1', { value: alice.key }]])
    f.setNotecard('LSpos', seatCard(2) + '\n')
    f.settle(3_000)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim1'], ['anim2']])
    expect(records(f)).toEqual({ 'LSsit:1:0': alice.key, 'LSsit:1:1': bob.key })
  })

  it('a single-prim furniture: one record, deleted on standing', async () => {
    const f = await build('SITTER 0\nPOSE Sit|anim1')
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(records(f)).toEqual({ 'LSsit:1:0': alice.key }) // link 1 while she is linked (0 when nobody sits)
    f.stand(alice)
    expect(records(f)).toEqual({})
  })

  it('removing a sit script deletes the record of its seat; the others are taken back', async () => {
    const f = await seats(3)
    const avs = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n))
    for (const av of avs) f.sit(av)
    f.prims[0]!.removeInventory('[LS]sit 2')
    f.settle(3_000)
    expect(records(f)).toEqual({ 'LSsit:1:0': avs[0]!.key, 'LSsit:1:1': avs[1]!.key })
    expect([f.playing(avs[0]!), f.playing(avs[1]!)]).toEqual([['anim1'], ['anim2']])
  })
})
