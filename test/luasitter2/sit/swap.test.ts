// [SWAP] and link messages 90030 / 90032: seats exchanged, old animations stopped (also within the
// delayed stop of a pose change or a sequence step), swaps racing sits, stands and the 90070.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../../helpers/furniture.js'
import type { Avatar, Furniture } from '../../helpers/furniture.js'
import { align, FRAME, linked, plugin, poses, problems, sitNow, standNow, wa } from './_helpers.js'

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

const frames = (f: Furniture, n: number) => f.advance(n * FRAME + 1)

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

describe('[LS]sit: swapping', () => {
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

  it('both sitters press [SWAP] at once: each ends in one seat with one pose, and the menu still works', async () => {
    for (const gap of [0, 1, 5]) {
      const f = await furniture(2)
      const alice = f.avatar('Alice')
      const bob = f.avatar('Bob')
      f.sit(alice)
      f.sit(bob)
      f.script('[LS]sit').answerDialog('[SWAP]', { name: alice.name })
      if (gap) f.advance(gap * FRAME)
      f.script('[LS]sit 1').answerDialog('[SWAP]', { name: bob.name })
      f.settle(3_000)
      expect([...poses(f, alice), ...poses(f, bob)].sort()).toEqual(['hug_0', 'hug_1'])
      expect(poses(f, alice)).toHaveLength(1)
      const before = f.dialogsFor(alice).length
      f.touch(alice)
      expect(f.dialogsFor(alice).length).toBe(before + 1)
    }
  })

  it('after [SWAP] the menu comes from the new seat and names it', async () => {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.click(alice, '[SWAP]')
    const menu = f.lastDialog(alice)
    expect(menu.script).toBe('[LS]sit 1')
    expect(menu.message).toContain('[Seat1]')
    f.click(alice, 'Relax')
    expect(poses(f, alice)).toEqual(['relax_1'])
    expect(poses(f, bob)).toEqual(['hug_0'])
  })

  it('the partner stands up in the frame of the swap: the one left keeps a pose and the next sitter gets the free seat', async () => {
    const f = await furniture(2)
    const [alice, bob, carol] = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n)) as [Avatar, Avatar, Avatar]
    f.sit(alice)
    f.sit(bob)
    f.script('[LS]sit').answerDialog('[SWAP]', { name: alice.name })
    f.world.standAvatar(wa(f, bob))
    f.settle(3_000)
    expect(poses(f, alice)).toEqual(['hug_1'])
    expect(poses(f, bob)).toEqual([])
    f.sit(carol)
    expect(poses(f, carol)).toEqual(['hug_0'])
  })

  // FIXED (was a bug, also in AVsitter [AV]sitA, same code): a swap (90030) makes each sit script ask
  // the other avatar for animation permission (swapSitters, [LS]sit.luau:1527). When that
  // avatar stands up before answering, Second Life shows them the permission dialog,
  // since they are no longer seated. If they accept, run_time_permissions
  // ([LS]sit.luau:1944-1994) takes them on as the sitter without checking that they still
  // sit on the object: their pose plays while they stand elsewhere, 90070 tells every
  // plugin that seat is taken, and they get the pose menu.
  // Fix: in run_time_permissions, ignore a key that is not one of the seated avatars
  // (the links after llGetNumberOfPrims' prims).
  it('the avatar who swapped stands up and later accepts the permission dialog: no pose is played on them', async () => {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    plugin(f, 90030, '0', '1')
    f.world.standAvatar(wa(f, alice))
    f.settle(3_000)
    expect(poses(f, bob)).toEqual(['hug_0'])
    expect(poses(f, alice)).toEqual([])
    // rezless waits for an answer from an avatar who is not seated, as the viewer's dialog does
    f.script('[LS]sit 1').grantPermissions()
    f.settle(3_000)
    expect(poses(f, alice)).toEqual([])
  })

  it('an expression overlay (90001) of a seat moves with the swap and stops when the sitters stand', async () => {
    const c = 'SITTER 0\nSYNC Hug|hug_0\nANIM Hug|smile|5\n{Hug}<0,0,0.5><0,0,0>\nSITTER 1\nSYNC Hug|hug_1\n{Hug}<1,0,0.5><0,0,0>'
    const f = await furniture(2, { card: c, extra: ['[LS]faces'], animations: ['smile'] })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(2_000)
    expect(f.playing(alice)).toContain('smile')
    f.broadcast(90030, '0', '1')
    f.settle(3_000)
    expect(f.playing(alice)).not.toContain('smile')
    expect(f.playing(bob)).toContain('smile')
    f.stand(alice)
    f.stand(bob)
    f.settle(3_000)
    expect(f.playing(alice)).toEqual([])
    expect(f.playing(bob)).toEqual([])
  })
})

describe('[LS]sit: [SWAP] when both seats play the same animation', () => {
  async function build(card: string, opts: { scripts?: string[]; prims?: number; animations?: string[]; descs?: string[]; memoryLimit?: boolean } = {}) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: opts.scripts ?? ['[LS]sit'],
      prims: opts.prims ?? 1,
      notecards: { LSpos: card },
      animations: opts.animations ?? ['anim1', 'anim2', 'anim3'],
    })
    opts.descs?.forEach((d, i) => { f.prims[i]!.description = d })
    if (opts.memoryLimit) {
      // SLua's 128 KiB limit, as robustness.test.ts sets it (rezless only measures by default)
      for (const s of Object.values(f.scripts)) {
        const e = (s as any).slua
        e.memoryLimit = 131072
        e.x.rz_set_memory_limit(e.s, 131072)
      }
    }
    f.start()
    return f
  }

  const COUPLE = 'SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0.3,0.5><0,0,0>\nSITTER 1\nPOSE Sit1|anim1\n{Sit1}<0,-0.3,0.5><0,0,0>'
  // The script that handles the menu answer queues more link messages, so it handles the
  // swap later than the other one: Alice's [SWAP] makes "[LS]sit 1" the late one (as in
  // menu-dialogs.test.ts), Bob's makes "[LS]sit" the late one.
  for (const who of ['Alice', 'Bob']) {
    it(`both stay animated when ${who} presses [SWAP]`, async () => {
      const f = await build(COUPLE, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 2 })
      const alice = f.avatar('Alice')
      const bob = f.avatar('Bob')
      f.sit(alice)
      f.sit(bob)
      f.click(who === 'Alice' ? alice : bob, '[SWAP]')
      f.settle(3_000)
      expect(f.playing(alice)).toEqual(['anim1'])
      expect(f.playing(bob)).toEqual(['anim1'])
      f.click(alice, '[SWAP]') // and back
      f.settle(3_000)
      expect(f.playing(alice)).toEqual(['anim1'])
      expect(f.playing(bob)).toEqual(['anim1'])
    })
  }
})

describe('[LS]sit: stopOldAnimLater and swaps', () => {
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

  const SEQ = 'SITTER 0\nPOSE Walk|hug_0|2|relax_0|2\n{Walk}<0,0,0.5><0,0,0>\nSITTER 1\nPOSE Sit|hug_1\n{Sit}<1,0,0.5><0,0,0>'

  // FIXED: pendingStops, stopped in end_sitter() / release_sitter().
  // Was BUG (LuaSitter regression, not covered by an earlier fix; [LS]sit.luau:411-422): the delayed
  // stop of the previous animation (0.2 s after a pose change, 1 s after a sequence step)
  // only runs while ll.GetPermissionsKey() is still the avatar it was started for. A
  // [SWAP] inside that window gives the script the other avatar's permission, and the
  // other seat's end_sitter stops only its CURRENT animation, so the old one is never
  // stopped: the avatar who moved keeps playing the previous step of the sequence in their
  // new seat, for good. With 2 s steps the window is open half the time.
  // Upstream could not hit it (llSleep held the script until the stop was done).
  // Severity: medium (two animations mixed until the avatar stands up).
  // Suggested fix: on a swap (end_sitter(false) / swapSitters), stop the pending old
  // animation(s) at once while the permission is still the leaving avatar's (keep the
  // pending names in a list and stop them in end_sitter).
  it('[SWAP] within 1 s of a sequence step: the avatar who moved plays only the new seat\'s pose (regression: the old step kept playing)', async () => {
    const f = await build(SEQ, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 2 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob) // Alice sat 2 s ago: hug_0 -> relax_0 now
    f.settle(500) // relax_0 started, hug_0 stops 1 s later
    expect(poses(f, alice).sort()).toEqual(['hug_0', 'relax_0'])
    f.broadcast(90030, '0', '1')
    f.settle(4_000)
    expect(poses(f, alice)).toEqual(['hug_1'])
  })

  // Same cause, with the 0.2 s window of a pose change.
  it('[SWAP] 0.1 s after a pose change: the avatar who moved does not keep the old pose', async () => {
    const card = 'SITTER 0\nPOSE Sit|anim1\nPOSE Relax|anim2\nSITTER 1\nPOSE Sit|anim3'
    const f = await build(card, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 2 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const sit = f.script('[LS]sit')
    sit.fire('link_message', { sender_num: sit.host.linkNumber, num: 90000, str: 'Relax', id: '0' })
    f.advance(2 * FRAME + 50)
    expect(poses(f, alice).sort()).toEqual(['anim1', 'anim2'])
    f.linkset.deliverLinkMessage(1, -1, 90030, '0', '1')
    f.settle(3_000)
    expect(poses(f, alice)).toEqual(['anim3'])
    expect(poses(f, bob)).toEqual(['anim2'])
  })

  it('a rapid A -> B -> A pose change leaves only A playing', async () => {
    const f = await build('SITTER 0\nPOSE A|anim1\nPOSE B|anim2')
    const alice = f.avatar('Alice')
    f.sit(alice)
    const sit = f.script('[LS]sit')
    sit.fire('link_message', { sender_num: sit.host.linkNumber, num: 90000, str: 'B', id: '0' })
    f.advance(3 * FRAME)
    sit.fire('link_message', { sender_num: sit.host.linkNumber, num: 90000, str: 'A', id: '0' })
    f.settle(2_000)
    expect(poses(f, alice)).toEqual(['anim1'])
  })

  it('three sitters on the same animation: a swap of two leaves all three animated', async () => {
    const card = [0, 1, 2].map((i) => `SITTER ${i}\nPOSE Sit|anim1\n{Sit}<${i},0,0.5><0,0,0>`).join('\n')
    const f = await build(card, { scripts: ['[LS]sit', '[LS]sit 1', '[LS]sit 2'], prims: 3 })
    const avs = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n))
    for (const av of avs) f.sit(av)
    f.broadcast(90030, '0', '2')
    f.settle(3_000)
    expect(avs.map((av) => poses(f, av))).toEqual([['anim1'], ['anim1'], ['anim1']])
    f.broadcast(90030, '1', '2')
    f.settle(3_000)
    expect(avs.map((av) => poses(f, av))).toEqual([['anim1'], ['anim1'], ['anim1']])
  })
})

// Old animations waiting for their delayed stop are stopped on a swap or a stand (pendingStops).
describe('[LS]sit: old animations stopped on a swap or a stand', () => {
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

  /** n "[LS]sit" copies, one prim each; seat i plays Sit|anim(i+1) and Relax|anim(i+4). */
  function seats(n: number, extra: string[] = []): Promise<Furniture> {
    const lines: string[] = []
    for (let i = 0; i < n; i++) lines.push(`SITTER ${i}|Seat${i}`, `POSE Sit|anim${i + 1}`, `POSE Relax|anim${i + 4}`, `{Sit}<${i},0,0.5><0,0,0>`)
    const scripts = ['[LS]sit']
    for (let i = 1; i < n; i++) scripts.push(`[LS]sit ${i}`)
    return build(lines.join('\n'), { scripts: [...scripts, ...extra], prims: n })
  }

  it('a pose change, then a swap to an EMPTY seat within the 0.2 s: the avatar plays only the new seat\'s pose', async () => {
    const f = await seats(2)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(1_000)
    align(f)
    plugin(f, 90000, 'Relax', '0') // anim1 -> anim4, anim1 stopped 0.2 s later
    frames(f, 2)
    plugin(f, 90030, '0', '1')
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['anim2'])
  })

  it('three pose changes a frame apart, then a swap: none of the old poses is left', async () => {
    const card = 'SITTER 0\nPOSE A|anim1\nPOSE B|anim2\nPOSE C|anim3\nSITTER 1\nPOSE S|anim6'
    const f = await build(card, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 2 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    align(f)
    plugin(f, 90000, 'B', '0')
    frames(f, 1)
    plugin(f, 90000, 'C', '0')
    frames(f, 1)
    plugin(f, 90000, 'A', '0')
    frames(f, 1)
    plugin(f, 90030, '0', '1')
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['anim6'])
    expect(f.playing(bob)).toEqual(['anim1'])
  })

  it('a pose changed back to the one still waiting for its stop keeps playing (the stop is skipped)', async () => {
    const f = await seats(1)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(1_000)
    align(f)
    plugin(f, 90000, 'Relax', '')
    frames(f, 2)
    plugin(f, 90000, 'Sit', '')
    f.settle(2_000)
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('standing up 2 frames after a pose change: nothing keeps playing, and the next sitter gets one pose', async () => {
    const f = await seats(1)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.settle(1_000)
    align(f)
    plugin(f, 90000, 'Relax', '')
    frames(f, 2)
    standNow(f, alice)
    f.settle(2_000)
    expect(f.playing(alice)).toEqual([])
    f.sit(bob)
    f.settle(2_000)
    expect(problems(f, [alice, bob])).toEqual([])
  })
})

// Pending delayed stops are records (animation, avatar): an old timer cannot take the entry of
// the next sitter's stop of the same animation.
describe('[LS]sit: delayed stops are records of their own', () => {
  it('a stand within 1 s of a sequence step, then the next sitter changes pose: the next sitter\'s old pose is stopped', async () => {
    const card = 'SITTER 0\nPOSE Walk|anim1|2|anim2|2\nPOSE Relax|anim3'
    const f = await build(card)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    let n = 0
    while (!f.playing(alice).includes('anim2') && n++ < 200) frames(f, 1) // the step: anim1 stops 1 s later (Alice's timer)
    expect(f.playing(alice).sort()).toEqual(['anim1', 'anim2'])
    frames(f, 1)
    standNow(f, alice) // stopPending clears the list; Alice's timer is still armed
    frames(f, 1)
    sitNow(f, bob, 1)
    n = 0
    while (f.playing(bob).length === 0 && n++ < 30) frames(f, 1)
    expect(f.playing(bob)).toEqual(['anim1'])
    f.advance(350) // ~0.8 s after the step: Bob's stop of anim1 is due after Alice's timer
    plugin(f, 90000, 'Relax', '') // anim1 -> anim3 for Bob
    f.settle(3_000)
    expect(f.playing(alice)).toEqual([])
    expect(f.playing(bob)).toEqual(['anim3'])
  })
})

// SET >= 0: a CHANGED_LINK while a swap waits for its 90070 does not take the swapped avatars on
// again.
describe('[LS]sit: SET >= 0, a CHANGED_LINK while a swap waits for its 90070', () => {
  it('a third avatar sits on another prim in the frame of a swap: the swapped sitters are not asked again', async () => {
    const f = await build(seatCard(2, 'SET 0'), { scripts: ['[LS]sit', '[LS]sit 1'], prims: 3, descs: ['0-0', '0-1', ''] })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    f.sit(alice, 1)
    f.sit(bob, 2)
    const n60 = linked(f, 90060).length
    const n70 = linked(f, 90070).length
    align(f)
    plugin(f, 90030, '0', '1')
    sitNow(f, carol, 3)
    f.settle(3_000)
    expect(linked(f, 90060).slice(n60)).toEqual([])
    expect(linked(f, 90070).length - n70).toBe(2)
    expect([f.playing(alice), f.playing(bob), f.playing(carol)]).toEqual([['anim2'], ['anim1'], []])
  })
})
