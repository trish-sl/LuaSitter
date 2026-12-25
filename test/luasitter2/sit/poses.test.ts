// Poses and animations of [LS]sit: sequences in a POSE line, speed variants, the hip fix, overlays
// (90001 / 90002), DFLT, keyframed motion (KFM), and poses with an empty name.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { linked, type Opts } from './_helpers.js'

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

const KFM_COMMAND = 0

const KFM_CMD_PLAY = 0

const KFM_CMD_PAUSE = 2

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

describe('LuaSitter2 [LS]sit: animations', () => {
  it('a POSE with an animation sequence plays each animation for its time, then starts over', async () => {
    const f = await chair('SITTER 0\nPOSE Walk|anim1|2|anim2|3\n{Walk}<0,0,0.5><0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    // anim2 starts 2 s after anim1, which stops 1 s later
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    // 3 s later anim1 again
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('Softer / Harder play the "-" and "+" variants of the animation, and the menu says so', async () => {
    const f = await chair('SITTER 0\nTOMENU Dances\nMENU Dances|V\nPOSE Slow|anim1\n{Slow}<0,0,0.5><0,0,0>', {
      animations: ['anim1', 'anim1+', 'anim1-'],
    })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Dances*')
    f.click(alice, 'Slow')
    const menu = f.lastDialog(alice)
    expect(menu.buttons).toEqual(expect.arrayContaining(['<< Softer', 'Harder >>', 'Slow']))
    expect(menu.buttons).toContain(' ') // a V menu is padded, so the buttons don't move
    f.click(alice, 'Harder >>')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim1+'])
    expect(f.lastDialog(alice).message).toContain('[Slow, Hard]')
    f.click(alice, '<< Softer')
    f.click(alice, '<< Softer')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim1-'])
    expect(f.lastDialog(alice).message).toContain('[Slow, Soft]')
    f.click(alice, '<< Softer') // already the softest
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim1-'])
  })

  it('plays the hip fix animation LShipfix, else AVhipfix, when a sitter sits', async () => {
    const card = 'SITTER 0\nPOSE Sit|anim1\n{Sit}<0,0,0.5><0,0,0>'
    const ls = await chair(card, { animations: ['anim1', 'LShipfix', 'AVhipfix'] })
    const alice = ls.avatar('Alice')
    ls.sit(alice)
    expect(ls.playing(alice).sort()).toEqual(['LShipfix', 'anim1'])

    const av = await chair(card, { animations: ['anim1', 'AVhipfix'] })
    const bob = av.avatar('Bob')
    av.sit(bob)
    expect(av.playing(bob).sort()).toEqual(['AVhipfix', 'anim1'])
  })

  it('90075 animates an avatar for an old-style helper, 90076 stops it', async () => {
    const f = await chair('SITTER 0\nPOSE Sit|anim1\n{Sit}<0,0,0.5><0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.sendLinked('[LS]sit', 90076, '0', '')
    expect(f.playing(alice)).toEqual([])
    expect(f.linked()).toContainEqual({ num: 90065, str: '0', id: alice.key })
    f.sendLinked('[LS]sit', 90075, '0', alice.key)
    expect(f.script('[LS]sit').permissionRequests.at(-1)!.agent).toBe(alice.key)
  })
})

describe('LuaSitter2 [LS]sit: DFLT and keyframed motion', () => {
  const CARD = (settings: string) => `${settings}
SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,0>`

  it('by default the next sitter gets the first pose; with DFLT 0, the last pose', async () => {
    const keep = await chair(CARD('DFLT 0'))
    const alice = keep.avatar('Alice')
    const bob = keep.avatar('Bob')
    keep.sit(alice)
    keep.click(alice, 'Sit2')
    keep.stand(alice)
    keep.sit(bob)
    expect(keep.playing(bob)).toEqual(['anim2'])

    const dflt = await chair(CARD(''))
    const carol = dflt.avatar('Carol')
    const dave = dflt.avatar('Dave')
    dflt.sit(carol)
    dflt.click(carol, 'Sit2')
    dflt.stand(carol)
    dflt.sit(dave)
    expect(dflt.playing(dave)).toEqual(['anim1'])
  })

  it('KFM 1 pauses the keyframed motion while the sitter is moved, then plays it again', async () => {
    const f = await chair(CARD('KFM 1'))
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(1_000)
    const kfm = f.script('[LS]sit').callsOf('llSetKeyframedMotion').map((c) => (c.args[1] as number[])[1])
    expect(kfm.length).toBeGreaterThanOrEqual(2)
    expect(kfm.at(-2)).toBe(KFM_CMD_PAUSE)
    expect(kfm.at(-1)).toBe(KFM_CMD_PLAY)
    expect((f.script('[LS]sit').callsOf('llSetKeyframedMotion').at(-1)!.args[1] as number[])[0]).toBe(KFM_COMMAND)
  })

  it('KFM 2 waits 0.4 s before pausing the motion', async () => {
    const f = await chair(CARD('KFM 2'))
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(1_000)
    const calls = () => f.script('[LS]sit').callsOf('llSetKeyframedMotion').length
    const before = calls()
    f.sendLinked('[LS]sit', 90057, '0', '<0,0,0.7>|<0,0,0>') // the helper moved
    // sendLinked settles 1 s: the pause (after 0.4 s) and the play (0.2 s later) have run
    expect(calls()).toBe(before + 2)
  })
})

describe('[LS]sit: overlays and labels of other menus', () => {
  it('90001 of the same overlay twice then one 90002 stops it, and standing stops nothing else', async () => {
    const f = await build('SITTER 0\nPOSE Sit|anim1', { animations: ['anim1', 'anim2', 'smile'] })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.broadcast(90001, 'smile', alice.key)
    f.broadcast(90001, 'smile', alice.key)
    expect(f.playing(alice)).toContain('smile')
    f.broadcast(90002, 'smile', alice.key)
    expect(f.playing(alice)).toEqual(['anim1'])
    f.broadcast(90001, 'anim2', alice.key)
    f.stand(alice)
    f.settle(2_000)
    expect(f.playing(alice)).toEqual([])
  })

  it('an overlay name with "|" or spaces from an LSL plugin is stopped on standing', async () => {
    const f = await build('SITTER 0\nPOSE Sit|anim1', { animations: ['anim1', 'my smile|x'] })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.broadcast(90001, 'my smile|x', alice.key)
    expect(f.playing(alice)).toContain('my smile|x')
    f.stand(alice)
    f.settle(2_000)
    expect(f.playing(alice)).toEqual([])
  })

  it('a BUTTON "+" with a long Unicode label keeps the menu open and sends the message', async () => {
    const label = 'Беспроводная зарядка'
    const f = await build(`SITTER 0\nPOSE Sit|anim1\nBUTTON ${label}|90500+`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const short = f.lastDialog(alice).buttons.find((x) => label.startsWith(x) && x.length > 3)!
    const before = f.dialogsFor(alice).length
    f.click(alice, short)
    expect(f.linked()).toContainEqual(expect.objectContaining({ num: 90500, str: label }))
    expect(f.dialogsFor(alice).length).toBe(before + 1)
  })
})

// An empty pose name ("POSE |anim") is "" in 90000 / 90045, and the menu still works.
describe('[LS]sit: an empty pose name', () => {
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

  it('"POSE |anim": 90045 names the pose "", the menu still shows "P:" and clicking it plays the pose', async () => {
    const f = await build('SITTER 0\nPOSE |anim1\nPOSE Sit1|anim2')
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(linked(f, 90045).at(-1)!.str.split('|')[1]).toBe('')
    expect(f.lastDialog(alice).buttons).toContain('P:')
    f.click(alice, 'Sit1')
    expect(f.playing(alice)).toEqual(['anim2'])
    f.click(alice, 'P:')
    expect(f.playing(alice)).toEqual(['anim1'])
  })
})

// The empty-name pose ("P:") chosen from the menu is "" for this sitter only.
describe('[LS]sit: the empty-name pose chosen from the menu', () => {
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

  it('"P:" plays "" for this sitter only (90000 "" with the seat number, as 90045 names it)', async () => {
    const card = 'SITTER 0\nPOSE Sit|anim1\nPOSE |anim2\nSITTER 1\nPOSE Sit|anim3\nPOSE |anim4'
    const f = await build(card, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 2 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const n00 = linked(f, 90000).length
    const n50 = linked(f, 90050).length
    f.click(alice, 'P:')
    expect(linked(f, 90000).slice(n00)).toEqual([{ num: 90000, str: '', id: '0' }])
    expect(linked(f, 90050).slice(n50)).toEqual([{ num: 90050, str: '0||-1', id: alice.key }])
    expect([f.playing(alice), f.playing(bob)]).toEqual([['anim2'], ['anim3']])
    expect(linked(f, 90045).at(-1)!.str.split('|').slice(0, 2)).toEqual(['0', ''])
  })
})

describe('LuaSitter2 [LS]sit: poses that play a built-in one-shot animation', () => {
  // Built-in gestures such as dance1 (3 s) and backflip (1.3 s) end by themselves in Second Life and leave
  // the avatar's animation list (rezless 0.21 models their measured lengths). [LS]sit plays them once, as
  // AVsitter does; stopping one that has ended (pose change, stand) is harmless.
  const CARD = 'SITTER 0\nPOSE Sit|anim1\nPOSE Dance|dance1\nPOSE Flip|backflip\n{Sit}<0,0,0.5><0,0,0>\n{Dance}<0,0,0.5><0,0,0>\n{Flip}<0,0,0.5><0,0,0>'

  it('dance1 plays about 3 s and is then gone; the next pose and a stand work as usual, without errors', async () => {
    const f = await chair(CARD)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Dance')
    expect(f.playingBuiltIn(alice)).toContain('dance1')
    expect(f.playing(alice)).toEqual([]) // anim1 stopped
    f.settle(2_500) // the click let 1 s pass already
    expect(f.playingBuiltIn(alice)).not.toContain('dance1')
    f.click(alice, 'Sit')
    expect(f.playing(alice)).toEqual(['anim1'])
    f.click(alice, 'Flip')
    expect(f.playingBuiltIn(alice)).not.toContain('backflip') // 1.3 s: over by the time the click returns
    expect(f.script('[LS]sit').callsOf('llStartAnimation').map((c) => String(c.args[0]))).toContain('backflip')
    f.stand(alice)
    expect(f.playing(alice)).toEqual([])
    expect(f.script('[LS]sit').chat.filter((c) => c.channel === 2147483647)).toEqual([])
  })

  it('choosing the same one-shot pose again plays it again in full', async () => {
    const f = await chair(CARD)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Dance')
    f.settle(3_000)
    expect(f.playingBuiltIn(alice)).not.toContain('dance1')
    f.click(alice, 'Dance') // the pose it is in
    expect(f.playingBuiltIn(alice)).toContain('dance1')
  })
})

describe('[LS]sit: an animation sequence and the other seats', () => {
  it('a sequence goes on when another sitter stands up (FIX)', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: ['[LS]sit', '[LS]sit 1'], prims: 2, animations: ['anim1', 'anim2', 'anim3'],
      notecards: { LSpos: 'SITTER 0\nPOSE Seq|anim1|3|anim2|3\n{Seq}<0,0,0.5><0,0,0>\nSITTER 1\nPOSE Sit|anim3\n{Sit}<1,0,0.5><0,0,0>' },
    })
    f.start()
    const [alice, bob] = [f.avatar('Alice'), f.avatar('Bob')]
    f.sit(alice)
    f.sit(bob)
    f.stand(bob)
    const played = new Set<string>()
    for (let i = 0; i < 12; i++) {
      f.settle(1_000)
      f.playing(alice).forEach((a) => played.add(a))
    }
    expect([...played].sort()).toEqual(['anim1', 'anim2'])
  })
})
