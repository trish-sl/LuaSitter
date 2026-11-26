// Sitting and standing with [LS]sit: poses played on sit, SYNC, seats chosen by gender, sit targets and SET,
// the sit scripts in a child prim, several avatars sitting or standing at once, permission answers, and a
// sit script copy added at run time.
import { describe, it, expect } from 'vitest'
import { addScript } from '@rezless/vitest'
import path from 'node:path'
import { buildFurniture, LS2_SCRIPTS, OWNER, REGION } from '../../helpers/furniture.js'
import type { Avatar, Furniture } from '../../helpers/furniture.js'
import { align, debugChat, FRAME, linked, plugin, poses, problems, sitNow, standNow, wa } from './_helpers.js'

const COUPLE = `SITTER 0|Left
SYNC Cuddle|cud_a
SYNC Talk|talk_a
{Cuddle}<0.0,0.3,0.5><0.0,0.0,0.0>
{Talk}<0.0,0.3,0.5><0.0,0.0,0.0>
SITTER 1|Right
SYNC Cuddle|cud_b
SYNC Talk|talk_b
{Cuddle}<0.0,-0.3,0.5><0.0,0.0,0.0>
{Talk}<0.0,-0.3,0.5><0.0,0.0,0.0>`

async function couple(extra: string[] = [], card = COUPLE) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]sit 1', ...extra],
    prims: 2,
    notecards: { LSpos: card },
    animations: ['cud_a', 'cud_b', 'talk_a', 'talk_b', 'smile'],
  })
  f.start()
  return f
}

async function chair(card: string, opts: { animations?: string[]; scripts?: string[]; placeholders?: string[]; prims?: number; notecards?: Record<string, string> } = {}) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? ['[LS]sit'],
    placeholders: opts.placeholders,
    prims: opts.prims,
    notecards: { LSpos: card, ...(opts.notecards ?? {}) },
    animations: opts.animations ?? ['anim1', 'anim2', 'anim3'],
  })
  f.start()
  return f
}

let genderCounter = 0

/** An avatar with a male (1) or female (0) body shape (OBJECT_BODY_SHAPE_TYPE). */
function gendered(f: Furniture, name: string, male: boolean): Avatar {
  genderCounter += 1
  const key = `00000000-0000-0000-0000-00000000f${genderCounter.toString(16).padStart(3, '0')}`
  f.world.addAvatar({ region: REGION, key, username: `${name.toLowerCase()}.resident`, name: `${name} Resident`, visualParams: { 80: male ? 1 : 0 } })
  return { key, name: `${name} Resident` }
}

const PRIM_TEXT = 26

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

const frames = (f: Furniture, n: number) => f.advance(n * FRAME + 1)

/** n "[LS]sit" copies, one prim each; seat i plays Sit|anim(i+1). */
function seatCard(n: number, head = ''): string {
  const lines: string[] = head ? [head] : []
  for (let i = 0; i < n; i++) lines.push(`SITTER ${i}|Seat${i}`, `POSE Sit|anim${i + 1}`, `{Sit}<${i},0,0.5><0,0,0>`)
  return lines.join('\n')
}

describe('LuaSitter2 sitting', () => {
  it('two sitters each play their side of a SYNC pose', async () => {
    const f = await couple()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    expect(f.playing(alice)).toEqual(['cud_a'])
    expect(f.playing(bob)).toEqual(['cud_b'])
  })

  it('a SYNC pose chosen by one sitter changes both', async () => {
    const f = await couple()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.click(alice, 'Talk')
    expect(f.playing(alice)).toEqual(['talk_a'])
    expect(f.playing(bob)).toEqual(['talk_b'])
  })

  it('[SWAP] swaps the two sitters', async () => {
    const f = await couple()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.click(alice, '[SWAP]')
    expect(f.playing(alice)).toEqual(['cud_b'])
    expect(f.playing(bob)).toEqual(['cud_a'])
  })

  it('link message 90032 swaps sitters and gives them the menu back', async () => {
    const f = await couple()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const before = f.dialogsFor(bob).length
    f.broadcast(90032, '0', '1')
    expect(f.playing(alice)).toEqual(['cud_b'])
    expect(f.playing(bob)).toEqual(['cud_a'])
    expect(f.dialogsFor(bob).length).toBeGreaterThan(before)
  })

  it('a sitter without a sit-target prim (WARN 0): no script error, both sitters animate and can change pose', async () => {
    // regression: a sitter without a sit-target prim made set_sittarget read a missing link
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1'],
      prims: 2,
      notecards: { LSpos: `WARN 0\n${COUPLE}` },
      animations: ['cud_a', 'cud_b', 'talk_a', 'talk_b'],
    })
    // description "-1": this prim gets no sit target, so sitter 1 has none
    f.prims[1]!.description = '-1'
    f.start()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.touch(alice)
    f.click(alice, 'Talk')
    for (const s of Object.values(f.scripts)) {
      expect(s.chat.filter((c) => c.channel === 2147483647).map((c) => c.text)).toEqual([])
    }
    expect(f.playing(alice)).toEqual(['talk_a'])
    expect(f.playing(bob)).toEqual(['talk_b'])
  })

  it('standing up stops the animation and frees the seat', async () => {
    const f = await couple()
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['cud_a'])
    f.stand(alice)
    expect(f.playing(alice)).toEqual([])
    expect(f.linked().some((m) => m.num === 90065 && m.id === alice.key)).toBe(true)
  })
})

describe('LuaSitter2 [LS]sit: gender', () => {
  const CARD = `SITTER 0
POSE Sit|anim1
POSE ManSit|anim2|M
POSE LadySit|anim3|F
{Sit}<0,0,0.5><0,0,0>
{ManSit}<0,0,0.5><0,0,0>
{LadySit}<0,0,0.5><0,0,0>`

  it('a POSE marked M or F is the first pose for a male or female sitter', async () => {
    const f = await chair(CARD)
    const him = gendered(f, 'Him', true)
    f.sit(him)
    expect(f.playing(him)).toEqual(['anim2'])
    f.stand(him)
    const her = gendered(f, 'Her', false)
    f.sit(her)
    expect(f.playing(her)).toEqual(['anim3'])
  })

  it('by default (SET -1) seats each sitter on the seat of their gender, whatever the order they sit in', async () => {
    const f = await chair(`
SITTER 0|Him|M
POSE Sit|anim1
{Sit}<0,0.3,0.5><0,0,0>
SITTER 1|Her|F
POSE Sit|anim2
{Sit}<0,-0.3,0.5><0,0,0>`, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 2 })
    const her = gendered(f, 'Her', false)
    const him = gendered(f, 'Him', true)
    f.sit(her) // sits first, but the F seat is sitter 1
    expect(f.playing(her)).toEqual(['anim2'])
    expect(f.linked()).toContainEqual({ num: 90060, str: '1', id: her.key })
    f.sit(him)
    expect(f.playing(him)).toEqual(['anim1'])
    expect(f.linked()).toContainEqual({ num: 90060, str: '0', id: him.key })
  })

  it('by default (SET -1), without a seat of their gender: the first free seat with no gender', async () => {
    const f = await chair(`
SITTER 0|Her|F
POSE Sit|anim1
{Sit}<0,0.3,0.5><0,0,0>
SITTER 1|Anyone
POSE Sit|anim2
{Sit}<0,-0.3,0.5><0,0,0>`, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 2 })
    const him = gendered(f, 'Him', true)
    f.sit(him)
    expect(f.playing(him)).toEqual(['anim2'])
  })
})

describe('LuaSitter2 [LS]sit: sit targets', () => {
  const COUPLE = `SITTER 0
POSE Sit|anim1
{Sit}<0,0.3,0.5><0,0,0>
SITTER 1
POSE Sit|anim2
{Sit}<0,-0.3,0.5><0,0,0>`

  it('with SET 0, prim descriptions "0-SITTER" choose which prim holds each sitter\'s sit target', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1'],
      prims: 3,
      notecards: { LSpos: `SET 0\n${COUPLE}` },
      animations: ['anim1', 'anim2'],
    })
    f.prims[1]!.description = 'seat#0-1' // link 2: sitter 1 (after "#")
    f.prims[2]!.description = '0-0' // link 3: sitter 0
    f.start()
    const target = (script: string) => f.script(script).callsOf('llLinkSitTarget').at(-1)!.args[0]
    expect(target('[LS]sit')).toBe(3)
    expect(target('[LS]sit 1')).toBe(2)
    const alice = f.avatar('Alice')
    f.sit(alice, 3)
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('90298 (/5 targets) shows "SET-SITTER" over each sit target prim for 5 seconds', async () => {
    const f = await chair(COUPLE, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 2, animations: ['anim1', 'anim2'] })
    f.broadcast(90298, '', '')
    const texts = (script: string) => f.script(script).callsOf('llSetLinkPrimitiveParamsFast')
      .filter((c) => (c.args[1] as unknown[])[0] === PRIM_TEXT)
      .map((c) => [c.args[0], (c.args[1] as unknown[])[1]])
    // SET is -1 by default
    expect(texts('[LS]sit')).toEqual([[1, '-1-0']])
    expect(texts('[LS]sit 1')).toEqual([[2, '-1-1']])
    f.settle(5_000)
    expect(texts('[LS]sit').at(-1)).toEqual([1, ''])
  })

  it('90011 sets the camera of the sit prim', async () => {
    const f = await chair(COUPLE, { animations: ['anim1', 'anim2'] })
    f.sendLinked('[LS]sit', 90011, '<0,0,2>', '<1,0,0>')
    const call = f.script('[LS]sit').callsOf('llSetLinkCamera').at(-1)!
    expect(JSON.stringify(call.args.slice(1))).toBe(JSON.stringify([{ x: 0, y: 0, z: 2 }, { x: 1, y: 0, z: 0 }]))
  })

  it('warns the owner when there are fewer prims than sitters, unless WARN 0', async () => {
    const owner = { key: OWNER, name: 'Owner Resident' }
    const warning = "There aren't enough prims for required SitTargets."
    const f = await chair(COUPLE, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 1, animations: ['anim1', 'anim2'] })
    expect(f.dialogsFor(owner).some((d) => d.message.includes(warning))).toBe(true)
    // when someone sits, the owner is warned again instead of the sitter getting the menu (as AVsitter)
    const alice = f.avatar('Alice')
    const before = f.dialogsFor(owner).length
    f.sit(alice)
    expect(f.dialogsFor(owner).length).toBeGreaterThan(before)
    expect(f.dialogsFor(alice)).toEqual([])

    const quiet = await chair(`WARN 0\n${COUPLE}`, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 1, animations: ['anim1', 'anim2'] })
    expect(quiet.dialogsFor(owner).some((d) => d.message.includes(warning))).toBe(false)
  })
})

describe('LuaSitter2 [LS]root (sit scripts in a child prim)', () => {
  const card = (...poses: string[]) =>
    ['SITTER 0', ...poses.map((p, i) => `POSE ${p}|anim${i + 1}`), ...poses.map((p, i) => `{${p}}<0,0,${0.5 + i * 0.1}><0,0,0>`)].join('\n')

  async function childSetup() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]root'],
      childScripts: { 2: ['[LS]sit'] },
      contentsLink: 2,
      prims: 2,
      notecards: { LSpos: card('Sit1', 'Sit2') + '\nMTYPE 1' },
      animations: ['anim1', 'anim2'],
    })
    f.start()
    return f
  }

  it('sitting on the child prim animates the sitter', async () => {
    const f = await childSetup()
    const alice = f.avatar('Alice')
    f.sit(alice, 2)
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('touching the root prim opens the menu of the child prim', async () => {
    const f = await childSetup()
    const alice = f.avatar('Alice')
    f.sit(alice, 2)
    f.touch(alice, 1)
    expect(f.lastDialog(alice).buttons).toContain('Sit2')
  })
})

describe('[LS]sit: several avatars sitting and standing at once', () => {
  for (const gap of [0, 1, 2]) {
    it(`three avatars sitting ${gap} frame(s) apart (SET -1) each get a different seat and its pose`, async () => {
      const f = await furniture(3)
      const avs = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n))
      avs.forEach((av, i) => {
        f.world.sitAvatar(wa(f, av), f.prims[i]!)
        if (gap) f.advance(gap * FRAME)
      })
      f.settle(3_000)
      expect(avs.map((av) => poses(f, av)).flat().sort()).toEqual(['hug_0', 'hug_1', 'hug_2'])
      expect(debugChat(f)).toEqual([])
    })
  }

  // FIXED (was a bug, also in AVsitter [AV]sitA, same code): in changed(CHANGED_LINK) with SET -1,
  // [LS]sit.luau:1823-1862 gives seats to the new avatars BEFORE the loop at 1863-1872
  // releases the seats of the avatars who left. When one avatar stands up and another
  // sits before the sit scripts handle the change (same frame here; in Second Life also
  // when the scripts lag behind), the newcomer finds every seat still taken and gets no
  // pose; only the stand is handled. Carol stays in the default sit until someone else
  // sits or stands. One frame apart works (next test).
  // Fix: run the release loop first (or count seats of avatars no longer linked as free).
  it('one avatar stands up and another sits in the same frame (SET -1): the newcomer gets the free seat', async () => {
    const f = await furniture(2)
    const [alice, bob, carol] = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n)) as [Avatar, Avatar, Avatar]
    f.sit(alice)
    f.sit(bob)
    f.world.standAvatar(wa(f, alice))
    f.world.sitAvatar(wa(f, carol), f.prims[0]!)
    f.settle(3_000)
    expect(poses(f, alice)).toEqual([])
    expect(poses(f, bob)).toEqual(['hug_1'])
    expect(poses(f, carol)).toEqual(['hug_0'])
  })

  it('one avatar stands up and another sits one frame later (SET -1): the newcomer gets the free seat', async () => {
    const f = await furniture(2)
    const [alice, bob, carol] = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n)) as [Avatar, Avatar, Avatar]
    f.sit(alice)
    f.sit(bob)
    f.world.standAvatar(wa(f, alice))
    f.advance(FRAME)
    f.world.sitAvatar(wa(f, carol), f.prims[0]!)
    f.settle(3_000)
    expect(poses(f, alice)).toEqual([])
    expect(poses(f, carol)).toEqual(['hug_0'])
  })

  // FIXED (was a bug, also in AVsitter [AV]sitA, same code): with sit targets (SET 0 and prim
  // descriptions), changed(CHANGED_LINK) at [LS]sit.luau:1874-1894 only releases a seat
  // when llAvatarOnLinkSitTarget gives NULL_KEY, and only takes a newcomer on an empty
  // seat. When Alice stands and Carol takes the same sit target before the scripts
  // handle the change, the seat reads as "still Alice": Alice is never released (her
  // animation keeps playing after she stood up, no 90065) and Carol gets no pose.
  // Fix: when SITTERS[s] ~= "" and the avatar on the target is a different key, release
  // the old sitter and take the new one on.
  it('SET 0: one avatar stands up and another takes the same sit target in the same frame', async () => {
    const f = await furniture(2, { card: 'SET 0\n' + card(2), descs: ['0-0', '0-1'] })
    const [alice, bob, carol] = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n)) as [Avatar, Avatar, Avatar]
    f.sit(alice)
    f.sit(bob)
    expect(poses(f, alice)).toEqual(['hug_0'])
    f.world.standAvatar(wa(f, alice))
    f.world.sitAvatar(wa(f, carol), f.prims[0]!)
    f.settle(3_000)
    expect(poses(f, alice)).toEqual([])
    expect(poses(f, carol)).toEqual(['hug_0'])
  })
})

describe('[LS]sit: standing up while the animation changes', () => {
  // FIXED (was a bug, LuaSitter only): stopOldAnimLater ([LS]sit.luau:360-367) replaced upstream's
  // llSleep(0.2) / llSleep(1.0) before llStopAnimation(old) with a timer, and the timer
  // skips the stop when MY_SITTER changed (`who == MY_SITTER`). When the sitter stands up
  // inside that window, release_sitter stops only the NEW animation and clears MY_SITTER,
  // so the OLD one is never stopped: the avatar walks away still playing it.
  // Upstream could not hit this: the sleep held the script, so the old animation was
  // stopped before changed() ran. Fix: in the timer, stop the old animation when it is
  // not current OR the sitter changed, as long as ll.GetPermissionsKey() is still `who`.
  it('standing up 0.1 s after choosing another pose stops both animations', async () => {
    const f = await furniture(1, { card: 'SITTER 0\nPOSE Sit|hug_0\nPOSE Relax|relax_0\n{Sit}<0,0,0.5><0,0,0>\n{Relax}<0,0,0.5><0,0,0>' })
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(poses(f, alice)).toEqual(['hug_0'])
    const sit = f.script('[LS]sit')
    sit.fire('link_message', { sender_num: sit.host.linkNumber, num: 90000, str: 'Relax', id: '0' })
    f.advance(2 * FRAME + 50)
    expect(poses(f, alice)).toEqual(['hug_0', 'relax_0']) // the new pose started, the old one stops 0.2 s later
    f.world.standAvatar(wa(f, alice))
    f.settle(3_000)
    expect(f.playing(alice)).toEqual([])
  })

  it('standing up 0.3 s after choosing another pose stops it (the old one was already stopped)', async () => {
    const f = await furniture(1, { card: 'SITTER 0\nPOSE Sit|hug_0\nPOSE Relax|relax_0\n{Sit}<0,0,0.5><0,0,0>\n{Relax}<0,0,0.5><0,0,0>' })
    const alice = f.avatar('Alice')
    f.sit(alice)
    plugin(f, 90000, 'Relax', '0')
    f.advance(500)
    expect(poses(f, alice)).toEqual(['relax_0'])
    f.world.standAvatar(wa(f, alice))
    f.settle(3_000)
    expect(f.playing(alice)).toEqual([])
  })

  // Same cause as above, with a 1 s window at every step of an animation sequence
  // (onSequenceTimer, [LS]sit.luau:596): with 2 s steps, standing up at a random time
  // leaves the previous animation of the sequence playing about half the time.
  it('standing up within 1 s of a sequence step stops every animation', async () => {
    const f = await furniture(1, { card: 'SITTER 0\nPOSE Walk|hug_0|2|relax_0|2\n{Walk}<0,0,0.5><0,0,0>' })
    const alice = f.avatar('Alice')
    f.sit(alice) // hug_0 starts; relax_0 2 s later, hug_0 stops 1 s after that
    f.settle(1_500)
    expect(poses(f, alice)).toEqual(['hug_0', 'relax_0'])
    f.stand(alice)
    f.settle(3_000)
    expect(f.playing(alice)).toEqual([])
  })
})

// Seats given out but not confirmed by 90070 yet (COMING): sits, stands and swaps close together;
// 90045 lists the coming avatar of a swapped seat.
describe('[LS]sit: sits, stands and swaps before the 90070', () => {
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

  it('an avatar who sits and stands again before its 90070 frees the seat for the next one', async () => {
    const f = await seats(2)
    const [alice, bob, carol] = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n)) as [Avatar, Avatar, Avatar]
    f.sit(alice)
    f.settle(1_000)
    align(f)
    sitNow(f, bob, 2)
    frames(f, 1)
    standNow(f, bob)
    f.settle(2_000)
    sitNow(f, carol, 2)
    f.settle(3_000)
    expect(problems(f, [alice, bob, carol])).toEqual([])
    expect(f.playing(carol)).toEqual(['anim2'])
  })

  it('three seats: two sit and one stands, each a frame apart: everyone seated has one pose of their own', async () => {
    const f = await seats(3)
    const [alice, bob, carol] = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n)) as [Avatar, Avatar, Avatar]
    f.sit(alice)
    f.settle(1_000)
    align(f)
    sitNow(f, bob, 2)
    frames(f, 1)
    sitNow(f, carol, 3)
    frames(f, 1)
    standNow(f, alice)
    f.settle(3_000)
    expect(problems(f, [alice, bob, carol])).toEqual([])
    const dave = f.avatar('Dave')
    sitNow(f, dave, 1)
    f.settle(3_000)
    expect(problems(f, [alice, bob, carol, dave])).toEqual([]) // Dave takes the seat left free
  })

  it('three seats: swaps of two different pairs a frame apart leave everyone with one pose', async () => {
    const f = await seats(3)
    const [alice, bob, carol] = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n)) as [Avatar, Avatar, Avatar]
    f.sit(alice)
    f.sit(bob)
    f.sit(carol)
    f.settle(2_000)
    align(f)
    plugin(f, 90030, '0', '1')
    frames(f, 1)
    plugin(f, 90030, '1', '2')
    f.settle(3_000)
    expect(problems(f, [alice, bob, carol])).toEqual([])
    // Alice went 0 -> 1 -> 2, Bob to 0, Carol to 1
    expect(f.playing(alice)).toEqual(['anim3'])
    expect(f.playing(bob)).toEqual(['anim1'])
    expect(f.playing(carol)).toEqual(['anim2'])
  })

  it('a swap, then a stand of the other sitter before the 90070: the one left keeps a pose, the seat is free again', async () => {
    const f = await seats(2)
    const [alice, bob, carol] = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n)) as [Avatar, Avatar, Avatar]
    f.sit(alice)
    f.sit(bob)
    f.settle(2_000)
    align(f)
    plugin(f, 90030, '0', '1')
    standNow(f, bob)
    f.settle(3_000)
    expect(problems(f, [alice, bob])).toEqual([])
    expect(f.playing(alice)).toEqual(['anim2'])
    sitNow(f, carol, 1)
    f.settle(3_000)
    expect(problems(f, [alice, bob, carol])).toEqual([])
    expect(f.playing(carol)).toEqual(['anim1'])
  })

  it('SET 0: a swap, then a stand before the 90070, then everyone leaves: the sit targets go back, the next sitter gets seat 0', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1'],
      prims: 2,
      notecards: { LSpos: 'SET 0\nSITTER 0\nPOSE Sit|anim1\nSITTER 1\nPOSE Sit|anim2' },
      animations: ['anim1', 'anim2'],
    })
    f.prims[0]!.description = '0-0'
    f.prims[1]!.description = '0-1'
    f.start()
    const [alice, bob, carol] = ['Alice', 'Bob', 'Carol'].map((n) => f.avatar(n)) as [Avatar, Avatar, Avatar]
    f.sit(alice, 1)
    f.sit(bob, 2)
    f.settle(2_000)
    align(f)
    plugin(f, 90030, '0', '1')
    standNow(f, bob)
    f.settle(3_000)
    expect(problems(f, [alice, bob])).toEqual([])
    f.stand(alice)
    f.settle(2_000)
    f.sit(carol, 1)
    f.settle(2_000)
    expect(f.playing(carol)).toEqual(['anim1'])
  })

  it('90045 after a swap lists both sitters in field 4, in both seats\' messages', async () => {
    const f = await seats(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(2_000)
    const before = linked(f, 90045).length
    plugin(f, 90030, '0', '1')
    f.settle(3_000)
    const after = linked(f, 90045).slice(before)
    expect(after.length).toBe(2)
    for (const m of after) expect(m.str.split('|')[4]).toBe(`${bob.key}@${alice.key}`)
  })
})

// Permission events: the swap state is cleared when the avatar left before answering, helperKey
// is cleared by 90076 / release, and a second event for a sitter already taken on is ignored.
describe('[LS]sit: permission answers', () => {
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

  function seats(n: number, opts: Opts & { head?: string } = {}): Promise<Furniture> {
    const scripts = ['[LS]sit']
    for (let i = 1; i < n; i++) scripts.push(`[LS]sit ${i}`)
    return build(seatCard(n, opts.head), { scripts, prims: n, ...opts })
  }

  it('after 90075 / 90076 (old helper), that avatar is not animated when she answers a swap after standing up', async () => {
    const f = await seats(2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    const s1 = f.script('[LS]sit 1')
    plugin(f, 90075, '1', alice.key) // Alice on an old-method helper for seat 1
    f.settle(500)
    s1.grantPermissions()
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    plugin(f, 90076, '1', alice.key)
    f.settle(1_000)
    expect(f.playing(alice)).toEqual([])
    f.sit(alice)
    f.sit(bob)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim1'], ['anim2']])
    plugin(f, 90030, '0', '1')
    standNow(f, alice) // before seat 1 asks her: the request waits for her answer
    f.settle(1_000)
    s1.grantPermissions()
    f.settle(2_000)
    expect(f.playing(alice)).toEqual([])
    expect(problems(f, [alice, bob])).toEqual([])
  })

  it('a swap partner who stood up before answering: the swap is forgotten, her next sit is an ordinary one', async () => {
    const f = await seats(2, { head: 'MTYPE 0' })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    plugin(f, 90030, '0', '1')
    standNow(f, bob)
    f.settle(1_000)
    f.script('[LS]sit').grantPermissions() // Bob answers seat 0's request while standing
    f.settle(2_000)
    expect(f.playing(bob)).toEqual([])
    const before = linked(f, 90005).length
    f.sit(bob) // seat 0 is free (Alice moved to seat 1)
    f.settle(1_000)
    expect(problems(f, [alice, bob])).toEqual([])
    const menus = linked(f, 90005).slice(before).filter((m) => m.id.endsWith(bob.key))
    expect(menus.map((m) => m.str)).toEqual(['-1']) // a new sitter's menu (not the 0 of a swap)
  })

  it('two swaps of the same seats a frame apart: one take-on per seat and avatar, no 90000 from a second answer', async () => {
    const f = await seats(2, { head: 'MTYPE 0' })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const n70 = linked(f, 90070).length
    const n00 = linked(f, 90000).length
    const n05 = linked(f, 90005).length
    align(f)
    plugin(f, 90030, '0', '1')
    frames(f, 1)
    plugin(f, 90030, '0', '1')
    f.settle(3_000)
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim1'], ['anim2']])
    const takes = linked(f, 90070).slice(n70).map((m) => `${m.str}:${m.id}`)
    expect(new Set(takes).size).toBe(takes.length)
    expect(linked(f, 90000).slice(n00)).toEqual([])
    expect(linked(f, 90005).length - n05).toBe(takes.length)
  })
})

describe('LuaSitter2: a sit script copy added at run time (rezless 0.14)', () => {
  async function chair(card: string, opts: { scripts?: string[]; prims?: number; objects?: Record<string, string[]>; animations?: string[]; notecards?: Record<string, string>; beforeStart?: (f: Furniture) => void } = {}) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: opts.scripts ?? ['[LS]sit'],
      prims: opts.prims,
      notecards: { LSpos: card, ...(opts.notecards ?? {}) },
      animations: opts.animations ?? ['anim1', 'anim2', 'anim3'],
      objects: opts.objects,
    })
    opts.beforeStart?.(f)
    f.start()
    return f
  }

  it('[LS]sit, [LS]plugins and [LS]faces take the new sitter on', async () => {
    const card = `SITTER 0
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>
SITTER 1
POSE Lie1|anim2
{Lie1}<1,0,0.5><0,0,0>
PROP Lie1|ball|G1|<1,0,1>|<0,0,0>
ANIM Lie1|smile|5`
    const f = await chair(card, {
      scripts: ['[LS]sit', '[LS]plugins', '[LS]faces'],
      prims: 2,
      objects: { ball: ['[LS]object'] },
    })
    // the owner drops the second sit script in: the others hear of it and count it
    // (nobody seated: a reset [LS]sit does not look for avatars already seated)
    const sit1 = await addScript(f.prims[0]!, { source: path.normalize(LS2_SCRIPTS['[LS]sit']!), name: '[LS]sit 1' })
    f.settle(5_000)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob, 2)
    f.settle(3_000)
    // Bob is sitter 1, taken by the new script
    expect(sit1.callsOf('llRequestPermissions').map((c) => String(c.args[0]))).toEqual([bob.key])
    expect(f.playing(bob)).toContain('anim2')
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['ball'])
    expect(f.linked()).toContainEqual({ num: 90001, str: 'smile', id: bob.key })
  })
})
