// LuaSitter2 timing: ordering and concurrency between scripts.
//
// rezless 0.14 models Second Life's frame timing: one event per script per frame
// (1/45 s), events raised by a handler run a frame later at the earliest, timers tick
// on frames, llDialog holds a script 1 s. These tests put user actions (sit, stand,
// pose clicks, [SWAP], DUMP, touches) a few frames apart to hit the windows between
// scripts that talk by link messages, and the timers that replaced llSleep.
//
// Tests marked (BUG: ...) are it.fails: they describe what a user should see and fail
// today; (regression: ...) marks bugs that are fixed now. Each has a comment with the cause,
// whether upstream AVsitter has it, how likely it is in Second Life, a suggested fix and the
// compatibility impact.
//
// Timers checked (LLTimers:once / every in LuaSitter2/**/*.luau), and what happens when
// their context changes before they fire:
//   [LS]sit  stopOldAnimLater 0.2 s (pose change) / 1.0 s (sequence step): standing up
//            or a swap inside the window is handled (pendingStops).
//   [LS]sit  KFM 0.4 s / 0.2 s pause-place-play: a generation counter drops older moves.
//   [LS]sit  animation sequence `every`: cleared on stand, swap and reset.
//   [LS]sit  DUMP `every 0.1`: [LS]adjuster ignores a second DUMP while one runs.
//   [LS]sit  90298 sit-target label 5 s: a second "/5 targets" within 5 s is cleared
//            early by the first timer (cosmetic, not tested).
//   [LS]plugins DUMP queue 0.2 s (queued, nothing lost); sequence 0.5 s PLAY pause and
//            WAIT (stopped on 90065, swap and a chosen pose; see plugins/sequences.test.ts).
//   [LS]faces / [LS]camera / [LS]menu DUMP pumps 0.2 s (queued, in order).
//   [LS]faces expression tick (0.01 s, then every 1 s, restarted by every 90045): same as
//            upstream's llSetTimerEvent(0.01).
//   [LS]camera 0.1 s after another sitter's 90065: re-applies its own camera, harmless
//            when its own sitter left too.
//   [LS]menu [RESET] 1 s and 120 s listen timeout; [LS]root-control, [LS]root-security,
//            [LS]commands, LS-notecard-tools, LS-setup-checker, LS-update-sender menu
//            timeouts: restarted by every new dialog.
//   [LS]root-RLV task queue: wait(1) in find_seat / playpose, timelock `every 1`
//            (coalesced while a task waits), relay search / check timeouts, the 4 s / 2 s
//            Browse / Undress refreshes (slave and channel captured at the click). Events
//            during a wait are queued and run in order, as LSL queued them during llSleep.
//   [LS]object 120 s permission timeout, 10 s watchdog, 1 s before derez; [LS]chains /
//            [LS]LockMeister 10 s LockMeister listen, [LS]chains 30 s prop give-up;
//            [LS]Xcite! TIMER re-send; [LS]helperscript ticks; LS-update-receiver 10 s.
//
// Bugs these tests found, fixed since: 1 pose change + swap (old animation kept), 2 / 2b sit +
// stand or two sits within a frame or two (one avatar animated by two seats), 4 two swaps
// within ~0.25 s (one sitter left without a pose), 3 two DUMPs (read-outs interleave).
//
// Also checked and passing below: touching 0-9 frames after sitting always gives the
// menu; a SYNC pose chosen 0-5 frames before the partner stands up; swaps, stands and
// pose changes 2+ frames after a sit. A random mix of sits, stands, pose messages and
// swaps at 0-60 frame gaps (60 seeds, when these tests were written) found only the causes
// above, plus one case needing plugin SYNC pose messages in the very frame the first avatar
// sits (not pursued: no user action sends that).
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../helpers/furniture.js'
import type { Avatar, Furniture } from '../helpers/furniture.js'
import { FRAME } from './_helpers.js'

/** n sitters, each with SYNC Hug (hug_N), POSE Relax (relax_N) and POSE Lie (lie_N). */
function card(n: number): string {
  const lines: string[] = []
  for (let i = 0; i < n; i++) {
    lines.push(`SITTER ${i}|Seat${i}`, `SYNC Hug|hug_${i}`, `POSE Relax|relax_${i}`, `POSE Lie|lie_${i}`,
      `{Hug}<${i},0,0.5><0,0,0>`, `{Relax}<${i},0,0.5><0,0,90>`, `{Lie}<${i},0,0.5><0,0,90>`)
  }
  return lines.join('\n')
}
function anims(n: number): string[] {
  const a: string[] = []
  for (let i = 0; i < n; i++) a.push(`hug_${i}`, `relax_${i}`, `lie_${i}`)
  return a
}
interface Opts { card?: string; extra?: string[]; animations?: string[] }
/** Furniture with n "[LS]sit" copies and one prim per sitter. */
async function furniture(n: number, opts: Opts = {}): Promise<Furniture> {
  const scripts = ['[LS]sit']
  for (let i = 1; i < n; i++) scripts.push(`[LS]sit ${i}`)
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: [...scripts, ...(opts.extra ?? [])],
    prims: n,
    notecards: { LSpos: opts.card ?? card(n) },
    animations: [...anims(n), ...(opts.animations ?? [])],
  })
  f.start()
  return f
}
const wa = (f: Furniture, av: Avatar) => f.world.avatars.find((a) => a.key === av.key)!
/** A link message to every script, as if from a plugin in the root prim, without letting time pass. */
const plugin = (f: Furniture, num: number, str: string, id: string) => f.linkset.deliverLinkMessage(1, -1, num, str, id)
/** Seat an avatar on a prim (link number) without letting time pass. */
const sitNow = (f: Furniture, av: Avatar, link: number) => f.world.sitAvatar(wa(f, av), f.prims[link - 1]!)
const standNow = (f: Furniture, av: Avatar) => f.world.standAvatar(wa(f, av))
/** Let n frames pass, plus 1 ms so the next action falls inside frame n, not on its edge. */
const frames = (f: Furniture, n: number) => f.advance(n * FRAME + 1)
/** Move the clock to 1 ms after the next frame boundary, so the tests do not depend on where the helpers left it. */
const align = (f: Furniture) => {
  const now = f.linkset.clock.now
  f.advance(Math.ceil(now / FRAME) * FRAME + 1 - now)
}

/**
 * What users see: every seated avatar plays exactly one pose animation, avatars who are
 * not seated play none, and no two seated avatars play the same seat's pose (suffix _N).
 */
function problems(f: Furniture, avs: Avatar[]): string[] {
  const out: string[] = []
  const seats: string[] = []
  const seated = f.linkset.sitters().map((w) => w.key)
  for (const av of avs) {
    const p = f.playing(av)
    if (seated.includes(av.key)) {
      if (p.length !== 1) out.push(`${av.name} is seated and plays ${p.join(', ') || 'nothing'}`)
      if (p[0]) seats.push(p[0].slice(-1))
    } else if (p.length) {
      out.push(`${av.name} stood up and still plays ${p.join(', ')}`)
    }
  }
  if (new Set(seats).size !== seats.length) out.push('two avatars play the same seat\'s pose')
  return out
}

// ---------------------------------------------------------------------------
describe('timing: a pose change and a swap close together', () => {
  // FIXED: [LS]sit keeps the animations waiting for their delayed stop in
  // pendingStops and stops them at once in end_sitter() / release_sitter().
  // Was BUG 1 (LuaSitter only: introduced by replacing llSleep with a timer, and by merging
  // sitA and sitB). [LS]sit stops the previous animation 0.2 s after a pose change (1.0 s
  // after a step of an animation sequence) with a timer, stopOldAnimLater
  // ([LS]sit.luau:411-421), which only stops it while ll.GetPermissionsKey() is still the
  // old sitter. A swap (90030 / 90032, swapSitters at [LS]sit.luau:1624) inside that
  // window calls end_sitter(false) (line 745), which stops only the CURRENT animation, then
  // asks the other avatar for the permission. When the timer fires the permission belongs
  // to the new sitter, so the old animation is never stopped: the avatar who moved keeps
  // the old seat's previous pose layered under the new seat's pose until they stand up -
  // and after (the new seat's script does not know that animation).
  // Upstream [AV]sitA slept (llSleep 0.2 / 1.0) before llStopAnimation, so the 90030
  // waited in its queue and the old animation was always stopped first.
  // Likelihood in SL: two sitters, one picks a pose while the other presses [SWAP] (or a
  // plugin swaps: [LS]root-RLV roles, [LS]commands "swap"). From the menus the window is
  // about 1 s, not 0.2 s: the pose click re-shows the menu, llDialog holds [LS]sit 1 s, and
  // a 90030 queued meanwhile runs before the overdue timer (rezless runs the queued link
  // message first; Second Life's order of a timer that came due during a forced delay may
  // differ, so in-world the menu window may be only the 0.2 s). With an animation sequence
  // (POSE Walk|a|2|b|2) every swap within 1 s of a step leaves one stuck: half of all swaps
  // with 2 s steps. Severity: medium.
  // Fix: keep the old animations waiting for their stop in a list, and in end_sitter()
  // (and release_sitter()) stop them at once - swapSitters calls end_sitter(false) before
  // ll.RequestPermissions(other), so the permission is still the old sitter's.
  // Compatibility: none (no notecard or link message change).
  for (const gap of [0, 2, 5, 8]) {
    it(`a pose change, then a swap ${gap} frame(s) later: the avatar who moved plays only the new seat's pose (regression: old pose kept)`, async () => {
      const f = await furniture(2)
      const alice = f.avatar('Alice')
      const bob = f.avatar('Bob')
      f.sit(alice)
      f.sit(bob)
      align(f)
      plugin(f, 90000, 'Relax', '0') // Alice: Hug -> Relax (hug_0 is stopped 0.2 s later)
      frames(f, gap)
      plugin(f, 90030, '0', '1')
      f.settle(3_000)
      expect(f.playing(alice)).toEqual(['hug_1'])
      expect(f.playing(bob)).toEqual(['relax_0'])
    })
  }

  it('a pose change, then a swap 10 frames later (after the 0.2 s stop): each avatar plays one pose', async () => {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    align(f)
    plugin(f, 90000, 'Relax', '0')
    frames(f, 10)
    plugin(f, 90030, '0', '1')
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['hug_1'])
    expect(f.playing(bob)).toEqual(['relax_0'])
  })

  // Same cause, from the menus: Alice clicks a pose, Bob clicks [SWAP] 0.5 s later.
  it('Alice clicks a pose, Bob clicks [SWAP] 0.5 s later: Alice plays only her new seat\'s pose (regression: old pose kept)', async () => {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    align(f)
    f.script('[LS]sit').answerDialog('Relax', { name: alice.name })
    f.advance(500)
    f.script('[LS]sit 1').answerDialog('[SWAP]', { name: bob.name })
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['hug_1'])
    expect(f.playing(bob)).toEqual(['relax_0'])
  })

  it('Alice clicks a pose, Bob clicks [SWAP] 2 s later: each avatar plays one pose', async () => {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    align(f)
    f.script('[LS]sit').answerDialog('Relax', { name: alice.name })
    f.advance(2_000)
    f.script('[LS]sit 1').answerDialog('[SWAP]', { name: bob.name })
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['hug_1'])
    expect(f.playing(bob)).toEqual(['relax_0'])
  })

  // Same cause, with the 1 s window after each step of an animation sequence.
  const SEQ = 'SITTER 0|S0\nPOSE Walk|walk_a|2|walk_b|2\n{Walk}<0,0,0.5><0,0,0>\nSITTER 1|S1\nPOSE Stand|stand_1\n{Stand}<1,0,0.5><0,0,0>'
  async function stepThenSwap(ms: number) {
    const f = await furniture(2, { card: SEQ, animations: ['walk_a', 'walk_b', 'stand_1'] })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice) // walk_a, then walk_b 2 s after sitting (walk_a stops 1 s after that)
    f.sit(bob)
    let n = 0
    align(f)
    while (!f.playing(alice).includes('walk_b') && n++ < 300) f.advance(FRAME)
    f.advance(ms)
    plugin(f, 90030, '0', '1')
    f.settle(3_000)
    return { f, alice, bob }
  }
  it('a swap 0.3 s after a step of an animation sequence: the avatar who moved plays only the new seat\'s pose (regression: sequence animation kept)', async () => {
    const { f, alice } = await stepThenSwap(300)
    expect(f.playing(alice)).toEqual(['stand_1'])
  })
  it('a swap 1.5 s after a step of an animation sequence: the avatar who moved plays only the new seat\'s pose', async () => {
    const { f, alice, bob } = await stepThenSwap(1_500)
    expect(f.playing(alice)).toEqual(['stand_1'])
    expect(f.playing(bob).length).toBeGreaterThan(0)
    expect(f.playing(bob).every((a) => a.startsWith('walk_'))).toBe(true)
  })
})

// ---------------------------------------------------------------------------
describe('timing: sits, stands and swaps a few frames apart (SET -1)', () => {
  // FIXED: [LS]sit keeps the seats it gave out (COMING) until their 90070
  // arrives or the avatar leaves, and counts them as taken in later passes.
  // Was BUG 2 (LuaSitter only: a side effect of the FIX that frees seats before giving new
  // ones, [LS]sit.luau:1946-1958). Each sit script learns who sits in the OTHER seats only
  // from 90070, sent once the permission is granted (run_time_permissions,
  // [LS]sit.luau:2094-2120): two to three frames after the CHANGED_LINK. seatAvatars
  // ([LS]sit.luau:1934) takes every linked avatar not in SITTERS for a newcomer
  // (`if not table.find(SITTERS, k)`, line 1971). When Bob sits and Alice stands up before
  // Bob's 90070 has reached [LS]sit (seat 0), the CHANGED_LINK of Alice's stand frees seat
  // 0 and then gives the "new" Bob seat 0 as well: both scripts animate Bob (hug_0 and
  // hug_1), seat 0 gives him its menu and reports him with 90060 / 90070, and the next
  // avatar to sit gets no pose. Upstream [AV]sitA gave seats to new avatars BEFORE freeing
  // the seats of those who left, so Alice's seat still counted as taken and every copy put
  // Bob in seat 1.
  // Likelihood in SL: one avatar sits as another stands up, inside ~2 frames here; in-world
  // the window is the 90070 round trip, which grows with script lag on a busy region.
  // Low to medium. Severity: medium (one avatar animated by two seats, the next one none).
  // Fix: remember the seats handed out by seatAvatars until their 90070 arrives (or the
  // avatar is no longer linked), e.g. a PENDING list cleared in the 90070 handler, and
  // count those avatars as seated and those seats as taken in later passes.
  // Compatibility: none.
  it('Bob sits, Alice stands up one frame later: Bob plays only seat 1\'s pose (regression: both seats take Bob)', async () => {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.settle(1_000) // the menu shown on sitting holds [LS]sit 1 s (llDialog): let it finish
    align(f)
    sitNow(f, bob, 2)
    frames(f, 1)
    standNow(f, alice)
    f.settle(3_000)
    expect(problems(f, [alice, bob])).toEqual([])
    expect(f.playing(bob)).toEqual(['hug_1'])
  })

  for (const gap of [2, 5, 23]) {
    it(`Bob sits, Alice stands up ${gap} frames later: Bob keeps seat 1, a newcomer gets seat 0`, async () => {
      const f = await furniture(2)
      const [alice, bob, carol] = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n)) as [Avatar, Avatar, Avatar]
      f.sit(alice)
    f.settle(1_000) // the menu shown on sitting holds [LS]sit 1 s (llDialog): let it finish
      align(f)
      sitNow(f, bob, 2)
      frames(f, gap)
      standNow(f, alice)
      f.settle(3_000)
      sitNow(f, carol, 1)
      f.settle(3_000)
      expect(problems(f, [alice, bob, carol])).toEqual([])
      expect(f.playing(bob)).toEqual(['hug_1'])
      expect(f.playing(carol)).toEqual(['hug_0'])
    })
  }

  // FIXED with bug 2 (COMING kept across passes). Was BUG 2b (same cause; AVsitter had no fix at all for avatars seated in the same frame).
  // The earlier FIX for two avatars seated in the same frame counts the seats given out
  // within ONE CHANGED_LINK. When the two sits come as two CHANGED_LINK events (rezless:
  // two sits 1 ms apart inside one frame; in SL also when a lagging script handles both
  // changes late), the second pass sees both avatars as new again with stale SITTERS.
  // Avatars are walked newest first, so the second pass gives Carol seat 0 and Bob seat 1,
  // while the first pass gave Bob seat 0: Bob ends up animated by both seats and Carol by
  // none. (Two sits at the very same instant are one CHANGED_LINK and work.)
  // Likelihood: low. Fix: as for bug 2 (pending seats kept across passes).
  it('two avatars sitting in the same frame, as two separate changes, each get a seat (regression: one gets both)', async () => {
    const f = await furniture(2)
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    align(f)
    sitNow(f, bob, 1)
    f.advance(1) // same frame, but a second CHANGED_LINK
    sitNow(f, carol, 2)
    f.settle(3_000)
    expect(problems(f, [bob, carol])).toEqual([])
  })

  it('two avatars sitting one frame apart each get a seat', async () => {
    const f = await furniture(2)
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    align(f)
    sitNow(f, bob, 1)
    frames(f, 1)
    sitNow(f, carol, 2)
    f.settle(3_000)
    expect(problems(f, [bob, carol])).toEqual([])
    expect(f.playing(bob)).toEqual(['hug_0'])
    expect(f.playing(carol)).toEqual(['hug_1'])
  })

  // FIXED with bug 2 (the swap takes the newcomer from COMING). Was: same cause: a swap
  // (a plugin's 90030 here; in SL the other sitter's [SWAP]) in the frame after someone sat. The newcomer's 90070 has not arrived; the swap clears both
  // seats in every copy and nobody asks the newcomer for the permission again: Bob stays in
  // the default sit with no pose. Likelihood: very low (one frame).
  it('a swap in the frame after a second avatar sat: both keep a pose (regression: the newcomer gets none)', async () => {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.settle(1_000) // the menu shown on sitting holds [LS]sit 1 s (llDialog): let it finish
    align(f)
    sitNow(f, bob, 2)
    frames(f, 1)
    plugin(f, 90030, '0', '1')
    f.settle(3_000)
    expect(problems(f, [alice, bob])).toEqual([])
  })

  it('a swap 5 frames after a second avatar sat: both keep a pose, in swapped seats', async () => {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.settle(1_000) // the menu shown on sitting holds [LS]sit 1 s (llDialog): let it finish
    align(f)
    sitNow(f, bob, 2)
    frames(f, 5)
    plugin(f, 90030, '0', '1')
    f.settle(3_000)
    expect(problems(f, [alice, bob])).toEqual([])
    expect(f.playing(alice)).toEqual(['hug_1'])
    expect(f.playing(bob)).toEqual(['hug_0'])
  })

  it('a SYNC pose chosen, then the partner stands 0-5 frames later: the one left keeps the SYNC pose', async () => {
    for (const gap of [0, 1, 2, 5]) {
      const f = await furniture(2)
      const alice = f.avatar('Alice')
      const bob = f.avatar('Bob')
      f.sit(alice)
      f.sit(bob)
      align(f)
      plugin(f, 90000, 'Relax', '0')
      f.settle(2_000)
      align(f)
      plugin(f, 90000, 'Hug', '')
      frames(f, gap)
      standNow(f, bob)
      f.settle(3_000)
      expect(problems(f, [alice, bob])).toEqual([])
      expect(f.playing(alice)).toEqual(['hug_0'])
    }
  })

  /** Alice in seat 0 and Bob in seat 1, then two swap messages `gap` frames apart (or a swap and a stand). */
  async function twoSwaps(gap: number, second: () => [string, string] | 'stand') {
    const f = await furniture(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    align(f)
    plugin(f, 90030, '0', '1')
    frames(f, gap)
    const s = second()
    if (s === 'stand') standNow(f, alice)
    else plugin(f, 90030, s[0], s[1])
    f.settle(3_000)
    return { f, alice, bob }
  }

  // FIXED: a swap puts each avatar in COMING for its new seat, and a second
  // swap uses those keys while the seat's 90070 is outstanding.
  // Was BUG 4 (also in AVsitter: [AV]sitA's 90030 handler is the same code). A swap
  // (swapSitters, [LS]sit.luau:1624) clears both seats in SITTERS and asks each avatar for
  // the permission of its new seat; the seats are filled again only by the 90070 each
  // script sends once the permission is granted (two to three frames, longer with lag:
  // the menu on a swap holds a script 1 s in llDialog). A second swap of the same seats
  // before that finds both seats empty: `other` is "" (line 1628), so nobody is asked for
  // a permission, but the sit targets are swapped back. Alice is left in the default sit
  // with no pose and no menu until she stands up and sits again.
  // Likelihood in SL: two swap messages within ~0.25 s: [LS]root-RLV moving two sitters
  // who answered the role question together (find_seat sends 90030), two sitters choosing
  // seats from the [LS]select menu at once, a "swap" chat command (gesture) repeated
  // quickly with [LS]commands, or a plugin's 90030 next to a [SWAP] click. (Two sitters
  // both clicking [SWAP] in their menus is safe: the second click comes to a script whose
  // sitter has changed and is ignored, checked below.) Severity: medium-low.
  // Fix: keep the keys of a swap in progress (swapKey / swapPartner already exist) and use
  // them for `other` while the seat's 90070 has not arrived; or queue a swap while one is
  // pending and run it on the 90070. Compatibility: none.
  for (const gap of [1, 5, 12]) {
    it(`two swaps ${gap} frame(s) apart: both avatars keep a pose (regression: Alice is left without one)`, async () => {
      const { f, alice, bob } = await twoSwaps(gap, () => ['1', '0'])
      expect(problems(f, [alice, bob])).toEqual([])
    })
  }

  it('two swaps in the same frame, or 23 frames apart: both avatars keep a pose', async () => {
    for (const gap of [0, 23]) {
      const { f, alice, bob } = await twoSwaps(gap, () => ['0', '1'])
      expect(problems(f, [alice, bob]), `${gap} frames apart`).toEqual([])
    }
  })

  it('both sitters click [SWAP] 1-12 frames apart: each ends in one seat with one pose', async () => {
    for (const gap of [1, 3, 5, 12]) {
      const f = await furniture(2)
      const alice = f.avatar('Alice')
      const bob = f.avatar('Bob')
      f.sit(alice)
      f.sit(bob)
      align(f)
      f.script('[LS]sit').answerDialog('[SWAP]', { name: alice.name })
      frames(f, gap)
      f.script('[LS]sit 1').answerDialog('[SWAP]', { name: bob.name })
      f.settle(3_000)
      expect(problems(f, [alice, bob]), `${gap} frames apart`).toEqual([])
    }
  })

  it('a sitter stands up 0-23 frames after a swap: the other keeps a pose', async () => {
    for (const gap of [0, 1, 2, 3, 9, 23]) {
      const { f, alice, bob } = await twoSwaps(gap, () => 'stand')
      expect(problems(f, [alice, bob]), `${gap} frames after the swap`).toEqual([])
      expect(f.playing(bob)).toEqual(['hug_0'])
    }
  })
})

// ---------------------------------------------------------------------------
describe('timing: touching the furniture right after sitting', () => {
  for (const extra of [[], ['[LS]root-security'], ['[LS]select', '[LS]root-security']]) {
    it(`a touch 0-9 frames after sitting gives the menu${extra.length ? ' (with ' + extra.join(', ') + ')' : ''}`, async () => {
      for (const gap of [0, 1, 2, 5, 9]) {
        const f = await furniture(2, { extra })
        const alice = f.avatar('Alice')
        align(f)
        sitNow(f, alice, 1)
        frames(f, gap)
        f.linkset.touch(1, { avatar: { key: alice.key, name: alice.name } })
        f.settle(4_000)
        // MTYPE 0: one menu on sitting, one for the touch
        expect(f.dialogsFor(alice).length, `touch ${gap} frames after sitting`).toBeGreaterThanOrEqual(2)
        expect(f.playing(alice)).toEqual(['hug_0'])
      }
    })
  }
})

// ---------------------------------------------------------------------------
describe('timing: two DUMPs close together', () => {
  /** The owner's read-out from [LS]adjuster (the ◆ lines). */
  const readout = (f: Furniture) => f.script('[LS]adjuster').chat
    .filter((c) => c.channel === 0 && c.text.startsWith('◆')).map((c) => c.text)
  const mk = () => furniture(2, { extra: ['[LS]adjuster', '[LS]plugins', '[LS]faces'] })
  /** [DUMP] from the menu of sitter 0 (90100 "0|[DUMP]|..." to every script). */
  const dumpReq = (f: Furniture) => plugin(f, 90100, '0|[DUMP]|', OWNER)
  /** The copies between "COPY BELOW" and "COPY ABOVE" (a cut copy ends at the next "COPY BELOW"). */
  function copies(lines: string[]): string[][] {
    const out: string[][] = []
    let cur: string[] | null = null
    for (const l of lines) {
      if (l.includes('COPY BELOW')) {
        if (cur) out.push(cur)
        cur = []
      } else if (l.includes('COPY ABOVE')) {
        if (cur) out.push(cur)
        cur = null
      } else if (cur) {
        cur.push(l)
      }
    }
    if (cur) out.push(cur)
    return out
  }
  async function single(): Promise<string[]> {
    const f = await mk()
    dumpReq(f)
    f.settle(20_000)
    const c = copies(readout(f))
    expect(c).toHaveLength(1)
    expect(c[0]!.length).toBeGreaterThan(10)
    return c[0]!
  }

  it('a second DUMP 0.5 s after the first: the last copy is complete', async () => {
    const one = await single()
    const f = await mk()
    dumpReq(f)
    f.advance(500)
    dumpReq(f)
    f.settle(20_000)
    expect(copies(readout(f)).at(-1)).toEqual(one)
  })

  // FIXED: [LS]adjuster ignores a [DUMP] while a chain runs (until "COPY
  // ABOVE", or 10 s without a line). Was BUG 3 (low; upstream interleaves the same way). A DUMP is a chain: [LS]adjuster asks
  // [LS]sit (90020), then each plugin and the next sitter in turn, on each 90021. The
  // scripts send their lines on timers (0.1 s in [LS]sit, 0.2 s in the plugins). A second
  // DUMP while the first chain is in a plugin starts a second chain at [LS]sit at once, so
  // both chains feed [LS]adjuster at the same time and the read-out interleaves: the copy
  // the owner pastes into the notecard has the first chain's "COPY ABOVE" and plugin lines
  // in the middle. (A second DUMP while [LS]sit itself is still dumping instead cuts the
  // first copy short - dump() at [LS]sit.luau:1053 cancels its timer and never sends that
  // chain's 90021 - which is harmless: the second copy is complete, test above.)
  // Upstream: [AV]sitA's llSleep held the second 90020 until its own dump ended, but the
  // plugins (with their own llSleep) then dumped in parallel with it: same interleaving.
  // Likelihood: low (the owner clicks [DUMP] again a second or two later, or two sitters'
  // helper-mode menus are used). Severity: a wrong notecard pasted.
  // Fix: [LS]adjuster ignores a [DUMP] while a chain runs (a flag set on the request,
  // cleared after "COPY ABOVE", with a timeout in case a script never answers).
  // Compatibility: none.
  it('a second DUMP 1.5 s after the first: no copy mixes lines of both (regression: the read-outs interleaved)', async () => {
    const one = await single()
    const f = await mk()
    dumpReq(f)
    f.advance(1_500)
    dumpReq(f)
    f.settle(20_000)
    const c = copies(readout(f))
    expect(c.at(-1)).toEqual(one)
    for (const copy of c) expect(copy).toEqual(one.slice(0, copy.length))
  })

  it('a second DUMP after the first has finished: two complete copies', async () => {
    const one = await single()
    const f = await mk()
    dumpReq(f)
    f.settle(10_000)
    dumpReq(f)
    f.settle(20_000)
    expect(copies(readout(f))).toEqual([one, one])
  })
})
