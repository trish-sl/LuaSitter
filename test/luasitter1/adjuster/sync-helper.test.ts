// LuaSitter1 [HELPER] from a SYNC pose (two sitters, the 2 s fallback, one sitter) and [HELPER] unseating
// the owner like a stand.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS1_SCRIPTS, LS1, OWNER, REPO } from '../../helpers/furniture.js'
import type { Avatar, Furniture, FurnitureOptions } from '../../helpers/furniture.js'
import { helper, helpers, owner } from './_helpers.js'

const sources = {
  ...LS1_SCRIPTS,
  'LShelper-script': LS1 + 'LShelper-script.luau',
  'LSsittarget-add': LS1 + 'LSsittarget-add.luau',
}

const CARD = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.5><0,0,0>`

// SYNC + [HELPER]
const SYNC_CARD = `SITTER 0
POSE Sit1|anim1
SYNC Hug|anim1
{Sit1}<0,0,0.5><0,0,0>
{Hug}<0,0,0.5><0,0,0>
SITTER 1
POSE Sit1|anim1
SYNC Hug|anim2
{Sit1}<1,0,0.5><0,0,0>
{Hug}<1,0,0.5><0,0,0>`

async function workshop(opts: Partial<FurnitureOptions> = {}) {
  const f = await buildFurniture({
    sources,
    scripts: ['LSsit', 'LSsit 1', 'LSadjuster'],
    prims: 2,
    notecards: { LSpos: SYNC_CARD },
    animations: ['anim1', 'anim2'],
    objects: { LShelper: ['LShelper-script'] },
    ...opts,
  })
  f.start()
  f.settle(5_000)
  return f
}

const AV1 = REPO + 'Archive (Original AVSitter Source)/AVsitter1/'

type Kind = 'av' | 'ls'

const SOURCES: Record<Kind, Record<string, string>> = {
  av: {
    AVsit: AV1 + 'AVsit.lsl', AVselect: AV1 + 'AVselect.lsl', AVplus: AV1 + 'AVplus.lsl',
    AVadjuster: AV1 + 'AVadjuster.lsl', Helper: AV1 + 'Helper.lsl', 'Sittarget-Add': AV1 + 'Sittarget-Add.lsl',
  },
  ls: { ...LS1_SCRIPTS, 'LShelper-script': LS1 + 'LShelper-script.luau', 'LSsittarget-add': LS1 + 'LSsittarget-add.luau' },
}

const N: Record<Kind, Record<string, string>> = {
  av: { sit: 'AVsit', select: 'AVselect', plus: 'AVplus', adjuster: 'AVadjuster', helper: 'AVhelper', helperscript: 'Helper' },
  ls: { sit: 'LSsit', select: 'LSselect', plus: 'LSplus', adjuster: 'LSadjuster', helper: 'LShelper', helperscript: 'LShelper-script' },
}

const nm = (k: Kind, s: string) => s.replace(/^\w+/, (w) => N[k][w] ?? w)

async function build(kind: Kind, card: string, use: string[], opts: { helper?: boolean, anims?: string[] } = {}) {
  const f = await buildFurniture({
    sources: SOURCES[kind],
    scripts: use.map((s) => nm(kind, s)),
    prims: 2,
    notecards: { AVpos: card },
    animations: opts.anims ?? ['anim1', 'anim2', 'anim3'],
    ...(opts.helper ? { objects: { [N[kind].helper!]: [N[kind].helperscript!] } } : {}),
  })
  f.start()
  f.settle(10_000)
  return f
}

const ANIMS = ['anim1', 'anim2', 'anim3']

describe('LuaSitter1 SYNC + [HELPER]', () => {
  it('two avatars in a SYNC: both are unseated, and each sitter gets its helper at its pose', async () => {
    const f = await workshop()
    const alice = f.avatar('Alice')
    f.sit(owner)
    f.sit(alice)
    f.touch(owner)
    f.click(owner, 'Hug')
    f.settle(2_000)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    expect(f.seated).toEqual([])
    expect(helpers(f)).toEqual(['LShelper 0', 'LShelper 1'])
    expect(helper(f, 0).prims[0]!.params.position).toEqual({ x: 128, y: 128, z: 25.5 })
    expect(helper(f, 1).prims[0]!.params.position).toEqual({ x: 129, y: 128, z: 25.5 })
  })

  it('2 s fallback: when a sit script does not answer, the sitters are still unseated', async () => {
    const f = await workshop()
    f.sit(owner)
    f.touch(owner)
    f.click(owner, 'Hug')
    f.settle(2_000)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    // "LSsit 1" is busy (for example re-reading the notecard): it sends no 90130 answer (its other
    // link messages still go out)
    const quiet = f.script('LSsit 1')
    quiet.mock('llMessageLinked', (ctx, args) => (args[1] === 90130 ? undefined : ctx.callOriginal()))
    f.click(owner, '[HELPER]') // 1 s passes
    expect(f.seated.map((a) => a.key)).toEqual([OWNER]) // waiting for the poses
    f.settle(1_500)
    expect(f.seated).toEqual([])
    expect(f.script('LSadjuster').callsOf('llUnSit').map((c) => String(c.args[0]))).toEqual([OWNER])
    // as upstream, the helpers wait for every sit script's answer
    f.settle(3_000)
    expect(helpers(f)).toEqual([])
  })

  it('one sitter (one LSsit) in a one-prim object: unseated at once, and the 2 s timer does not unseat it again', async () => {
    const f = await workshop({ scripts: ['LSsit', 'LSadjuster'], prims: 1, notecards: { LSpos: CARD } })
    f.sit(owner)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]') // 1 s passes
    expect(f.seated).toEqual([])
    expect(helpers(f)).toEqual(['LShelper 0'])
    // the avatar sits on the furniture again before the 2 s fallback timer runs
    f.sit(owner)
    f.settle(3_000)
    expect(f.seated.map((a) => a.key)).toEqual([OWNER])
    expect(f.script('LSadjuster').callsOf('llUnSit').length).toBe(1)
  })
})

describe('LuaSitter1: [HELPER] from a SYNC keeps the SYNC', () => {
  // ---------------------------------------------------------------------------
  // [HELPER] from a SYNC, then someone sits on a helper
  // ---------------------------------------------------------------------------
  const SYNC_CARD = `SITTER 0
POSE Sit1|anim1
SYNC Hug|anim2
{Sit1}<0,0,0.5><0,0,0>
{Hug}<0,0,0.6><0,0,0>
SITTER 1
POSE Sit1|anim1
SYNC Hug|anim3
{Sit1}<1,0,0.5><0,0,0>
{Hug}<1,0,0.6><0,0,0>`

  const helperNames = (f: Furniture) => f.rezzed().map((l) => l.prims[0]!.name).sort()
  const helperObj = (f: Furniture, k: Kind, n: number) =>
    f.rezzed().find((l) => l.prims[0]!.name === `${N[k].helper} ${n}`)!
  /** Owner and Alice sit, pick Hug, [ADJUST] > [HELPER]. */
  async function inHelperMode(k: Kind, card = SYNC_CARD) {
    const f = await build(k, SYNC_CARD, ['sit', 'sit 1', 'adjuster'], { helper: true })
    const alice = f.avatar('Alice')
    f.sit(owner)
    f.sit(alice)
    f.settle(2_000)
    f.touch(owner)
    f.click(owner, 'Hug')
    f.settle(2_000)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    return { f, alice }
  }
  function sitOnHelper(f: Furniture, k: Kind, av: Avatar, n: number) {
    const wa = f.world.avatars.find((a) => a.key === av.key)!
    if (!f.world.sitAvatar(wa, helperObj(f, k, n).prims[0]!)) throw new Error('refused')
    f.settle(2_000)
    f.script(nm(k, n === 0 ? 'sit' : `sit ${n}`)).grantPermissions()
    f.settle(3_000)
  }

  it('the owner sits on helper 0: Hug plays on the owner and both helpers stay', async () => {
    const { f } = await inHelperMode('ls')
    expect(f.seated).toEqual([])
    expect(helperNames(f)).toEqual(['LShelper 0', 'LShelper 1'])
    sitOnHelper(f, 'ls', owner, 0)
    expect(f.playing(owner)).toEqual(['anim2'])
    expect(helperNames(f)).toEqual(['LShelper 0', 'LShelper 1'])
    // the helpers stay at the SYNC's positions
    expect(helperObj(f, 'ls', 0).prims[0]!.params.position.z).toBeCloseTo(25.6, 3)
    expect(helperObj(f, 'ls', 1).prims[0]!.params.position.x).toBeCloseTo(129, 3)
  })

  it('both sit on their helpers: each plays its part of the SYNC', async () => {
    const { f, alice } = await inHelperMode('ls')
    sitOnHelper(f, 'ls', owner, 0)
    sitOnHelper(f, 'ls', alice, 1)
    expect(f.playing(owner)).toEqual(['anim2'])
    expect(f.playing(alice)).toEqual(['anim3'])
    expect(helperNames(f)).toEqual(['LShelper 0', 'LShelper 1'])
  })

  it('the unseated avatars stop their pose and get 90065, as a normal stand', async () => {
    const { f, alice } = await inHelperMode('ls')
    expect(f.playing(owner)).toEqual([])
    expect(f.playing(alice)).toEqual([])
    expect(f.linked().filter((m) => m.num === 90065).map((m) => m.id).sort()).toEqual([OWNER, alice.key].sort())
  })

  it('after helper mode ends (someone sits on the furniture), a later stand goes back to the first pose as before', async () => {
    const { f, alice } = await inHelperMode('ls')
    f.sit(alice) // sitting on the furniture ends helper mode
    f.settle(3_000)
    f.stand(alice)
    f.settle(2_000)
    f.sit(alice)
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('[HELPER] from a POSE: as AVsitter1 (one helper, the pose on the helper)', async () => {
    const run = async (k: Kind) => {
      const f = await build(k, SYNC_CARD, ['sit', 'sit 1', 'adjuster'], { helper: true })
      f.sit(owner)
      f.settle(2_000)
      f.touch(owner)
      f.click(owner, '[ADJUST]')
      f.click(owner, '[HELPER]')
      f.settle(3_000)
      const names = f.rezzed().map((l) => l.prims[0]!.name.replace(/^(AV|LS)/, '')).sort()
      sitOnHelper(f, k, owner, 0)
      return { names, playing: f.playing(owner), after: f.rezzed().map((l) => l.prims[0]!.name.replace(/^(AV|LS)/, '')).sort() }
    }
    const av = await run('av')
    const ls = await run('ls')
    expect(ls).toEqual(av)
    expect(ls).toEqual({ names: ['helper 0'], playing: ['anim1'], after: ['helper 0'] })
  })
})

describe('LuaSitter1: [HELPER] unseats the owner like a stand', () => {
  const CARD = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
TOMENU Sub
MENU Sub
POSE Sit3|anim3
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,90>
{Sit3}<0,0,0.7><0,0,0>
SITTER 1
POSE Sit1|anim1
POSE Sit2|anim2
TOMENU Sub
MENU Sub
POSE Sit3|anim3
{Sit1}<1,0,0.5><0,0,0>
{Sit2}<1,0,0.6><0,0,90>
{Sit3}<1,0,0.7><0,0,0>`

  async function build(kind: Kind, card: string, use: string[], opts: { helper?: boolean } = {}) {
    const f = await buildFurniture({
      sources: SOURCES[kind],
      scripts: use.map((s) => nm(kind, s)),
      prims: 2,
      notecards: { AVpos: card },
      animations: ANIMS,
      ...(opts.helper ? { objects: { [N[kind].helper!]: [N[kind].helperscript!] } } : {}),
    })
    f.start()
    f.settle(10_000)
    return f
  }

  /** Runs the same actions in both builds and returns what each returned. */
  async function both<T>(card: string, use: string[], act: (f: Furniture, k: Kind) => T, opts: { helper?: boolean } = {}) {
    const av = act(await build('av', card, use, opts), 'av')
    const ls = act(await build('ls', card, use, opts), 'ls')
    return { av, ls }
  }

  const helperObj = (f: Furniture, n: number) => f.rezzed().find((l) => new RegExp(`helper ${n}$`).test(l.prims[0]!.name))!
  function toHelper(f: Furniture, k: Kind) {
    f.sit(owner)
    f.settle(2_000)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    const afterUnsit = { playing: f.playing(owner), stands: f.linked().filter((m) => m.num === 90065 && m.id === OWNER).length }
    const wa = f.world.avatars.find((a) => a.key === OWNER)!
    if (!f.world.sitAvatar(wa, helperObj(f, 0).prims[0]!)) throw new Error('refused')
    f.settle(2_000)
    f.script(N[k].sit!).grantPermissions()
    f.settle(2_000)
    return afterUnsit
  }

  it('the owner stops the pose, 90065 is sent once; on the helper the pose plays again (as AVsitter1)', async () => {
    const t = await both('MTYPE 1\n' + CARD, ['sit', 'sit 1', 'adjuster'], (f, k) => {
      const afterUnsit = toHelper(f, k)
      return { afterUnsit, onHelper: f.playing(owner), stands: f.linked().filter((m) => m.num === 90065 && m.id === OWNER).length }
    }, { helper: true })
    expect(t.ls).toEqual(t.av)
    expect(t.ls.afterUnsit).toEqual({ playing: [], stands: 1 })
    expect(t.ls.onHelper).toEqual(['anim1'])
    expect(t.ls.stands).toBe(1)
  })

  it('someone else sits on the furniture while the owner is on the helper: the owner is not treated as standing (as AVsitter1)', async () => {
    const t = await both('MTYPE 1\n' + CARD, ['sit', 'sit 1', 'adjuster'], (f, k) => {
      toHelper(f, k)
      const before = f.linked().filter((m) => m.num === 90065).length
      const alice = f.avatar('Alice')
      f.sit(alice)
      f.settle(3_000)
      return { owner: f.playing(owner), stands: f.linked().filter((m) => m.num === 90065).length - before }
    }, { helper: true })
    expect(t.ls).toEqual(t.av)
    expect(t.ls.stands).toBe(0)
  })
})
