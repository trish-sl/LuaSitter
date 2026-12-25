// [LS]faces and the seats: swaps, sitters learnt from 90045 (also late ones after a swap), "[AV]sitA N"
// copies, a [LS]camera copy per sitter, sit scripts reset.
import { describe, it, expect } from 'vitest'
import { addScript } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, INERT } from '../helpers/furniture.js'
import type { Furniture, Avatar } from '../helpers/furniture.js'
import { CARD, expressions, FRAME, furniture, setCard, twoSets } from './_helpers.js'

const POSES = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
POSE Sit3|anim3
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.5><0,0,0>
{Sit3}<0,0,0.5><0,0,0>`

/** A link message to one script, as from its own prim, followed by one frame (not a whole second). */
function fire(f: Furniture, script: string, num: number, str: string, id: string) {
  const s = f.script(script)
  s.fire('link_message', { sender_num: s.host.linkNumber, num, str, id })
  f.advance(FRAME)
}

describe('LuaSitter2 [LS]faces: seats', () => {
  const TWO = `SITTER 0\nSYNC S|sit1\n{S}<0,0.3,0.5><0,0,0>\nSITTER 1\nSYNC S|sit2\nANIM S|grin|2\n{S}<0,-0.3,0.5><0,0,0>`

  it('after [SWAP] the expressions follow the seat', async () => {
    const f = await furniture(TWO)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(500)
    expect(expressions(f, bob)).toContain('+grin')
    expect(expressions(f, alice)).not.toContain('+grin')
    f.click(alice, '[SWAP]')
    f.settle(3_000)
    expect(expressions(f, alice)).toContain('+grin')
  })
})

describe('[LS]faces: seats', () => {
  const TWO = `SITTER 0\nSYNC S|sit1\nANIM S|smile|2\n{S}<0,0.3,0.5><0,0,0>\nSITTER 1\nSYNC S|sit2\nANIM S|grin|2\n{S}<0,-0.3,0.5><0,0,0>`

  async function seated() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]faces'],
      prims: 2,
      notecards: { LSpos: TWO },
      animations: ['sit1', 'sit2', 'smile', 'grin'],
    })
    f.start()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(500)
    return { f, alice, bob }
  }
  const sentFor = (f: Furniture, av: Avatar, from: number, num = 90001) =>
    f.script('[LS]faces').linkedMessages.slice(from).filter((m) => m.num === num && String(m.id) === av.key).map((m) => m.str)

  it('a swap (90030) stops the expressions of both seats\' avatars at once, also when no pose follows (FIX)', async () => {
    const { f, alice, bob } = await seated()
    const mark = f.script('[LS]faces').linkedMessages.length
    // only [LS]faces hears this swap: no 90070 / 90045 follow
    f.sendLinked('[LS]faces', 90030, '0', '1')
    expect(sentFor(f, alice, mark, 90002)).toEqual(['smile'])
    expect(sentFor(f, bob, mark, 90002)).toEqual(['grin'])
    const after = f.script('[LS]faces').linkedMessages.length
    f.settle(5_000)
    expect(sentFor(f, alice, after)).toEqual([])
    expect(sentFor(f, bob, after)).toEqual([])
  })

  it('90032 (swap and give the menu) does the same, and the expressions follow the seats', async () => {
    const { f, alice, bob } = await seated()
    f.broadcast(90032, '0', '1')
    f.settle(3_000)
    const mark = f.script('[LS]faces').linkedMessages.length
    f.settle(4_000)
    expect(new Set(sentFor(f, alice, mark))).toEqual(new Set(['grin']))
    expect(new Set(sentFor(f, bob, mark))).toEqual(new Set(['smile']))
  })

  it('sitter numbers without a sit script are ignored (90070, 90045, 90172, 90030)', async () => {
    const { f, alice } = await seated()
    const mark = f.script('[LS]faces').linkedMessages.length
    f.sendLinked('[LS]faces', 90070, '2', alice.key)
    f.sendLinked('[LS]faces', 90045, '2|S', alice.key)
    f.sendLinked('[LS]faces', 90172, '2', 'smile')
    f.sendLinked('[LS]faces', 90030, '2', '3000')
    f.sendLinked('[LS]faces', 90070, '-1', alice.key)
    expect(f.script('[LS]faces').chat.filter((c) => c.type !== 'ownerSay')).toEqual([]) // no "FACE added"
    expect(sentFor(f, alice, mark, 90002)).toEqual([]) // alice's expressions go on
    f.settle(3_000)
    expect(sentFor(f, alice, mark)).toContain('smile')
  })
})

// [LS]faces learns the sitter of a 90045 (a reset while avatars sit).
describe('[LS]faces: sitters learnt from 90045', () => {
  const CARD = `${POSES}\nANIM Sit1|smile|2\nANIM Sit2|grin|2`
  const exprs = (f: Furniture, key: string, from = 0) =>
    f.linked().slice(from).filter((m) => m.num === 90001 && m.id === key).map((m) => m.str)

  async function seated() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: ['[LS]sit', '[LS]faces'], notecards: { LSpos: CARD },
      animations: ['anim1', 'anim2', 'anim3', 'smile', 'grin'],
    })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(1_000)
    return { f, alice }
  }

  it('after [LS]faces is reset while Alice sits, her next pose plays its expression', async () => {
    const { f, alice } = await seated()
    f.script('[LS]faces').reset()
    f.settle(2_000)
    const mark = f.linked().length
    f.click(alice, 'Sit2')
    f.settle(1_000)
    expect(exprs(f, alice.key, mark)).toContain('grin')
  })

  it('a 90045 naming an avatar who does not sit here plays nothing', async () => {
    const { f, alice } = await seated()
    const bob = f.avatar('Bob')
    f.script('[LS]faces').reset()
    f.settle(2_000)
    const mark = f.linked().length
    f.sendLinked('[LS]faces', 90045, '0|Sit2', bob.key)
    f.settle(1_000)
    expect(exprs(f, bob.key, mark)).toEqual([])
    // Alice is still learnt from her own 90045
    f.click(alice, 'Sit1')
    f.settle(1_000)
    expect(exprs(f, alice.key, mark)).toContain('smile')
  })
})

// [LS]faces and [LS]plugins learn the sitter of a 90045 only for an avatar in no seat, on a seat
// not waiting for its 90070 after a swap: a late 90045 from the old seat (sent before that seat
// handled the 90030) does not move the avatar back there.
describe('[LS]faces: a late 90045 from the old seat after a swap', () => {
  // seat 0 smiles, seat 1 grins
  const CARD = `SITTER 0
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>
ANIM Sit1|smile|2
SITTER 1
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>
ANIM Sit1|grin|2`
  const exprs = (f: Furniture, key: string, from: number) =>
    f.linked().slice(from).filter((m) => m.num === 90001 && m.id === key).map((m) => m.str)

  async function twoSeated() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: ['[LS]sit', '[LS]sit 1', '[LS]faces'], prims: 2, notecards: { LSpos: CARD },
      animations: ['anim1', 'smile', 'grin'],
    })
    f.start()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(2_000)
    // Alice on seat 0, Bob on seat 1
    expect(exprs(f, alice.key, 0)).toContain('smile')
    expect(exprs(f, bob.key, 0)).toContain('grin')
    return { f, alice, bob }
  }

  it('90030 0/1, 90070 1 Alice, 90045 1 Alice, stale 90045 0 Alice, 90070 0 Bob: Alice keeps seat 1\'s expressions', async () => {
    const { f, alice, bob } = await twoSeated()
    const mark = f.linked().length
    fire(f, '[LS]faces', 90030, '0', '1')
    fire(f, '[LS]faces', 90070, '1', alice.key)
    fire(f, '[LS]faces', 90045, '1|Sit1|anim1', alice.key)
    fire(f, '[LS]faces', 90045, '0|Sit1|anim1', alice.key) // stale: seat 0 sent it before the swap
    fire(f, '[LS]faces', 90070, '0', bob.key)
    fire(f, '[LS]faces', 90045, '0|Sit1|anim1', bob.key)
    f.settle(1_000)
    expect(exprs(f, alice.key, mark)).toContain('grin')
    expect(exprs(f, alice.key, mark)).not.toContain('smile')
    expect(exprs(f, bob.key, mark)).toContain('smile')
    // Alice is still seat 1's sitter: her next pose there plays its expression
    const again = f.linked().length
    fire(f, '[LS]faces', 90045, '1|Sit1|anim1', alice.key)
    f.settle(1_000)
    expect(exprs(f, alice.key, again)).toContain('grin')
  })

  it('a stale 90045 before any 90070 of the swap is not learnt for the waiting seat', async () => {
    const { f, alice, bob } = await twoSeated()
    const mark = f.linked().length
    fire(f, '[LS]faces', 90030, '0', '1')
    fire(f, '[LS]faces', 90045, '0|Sit1|anim1', alice.key) // Alice is in no seat now, but seat 0 waits
    expect(exprs(f, alice.key, mark)).toEqual([])
    fire(f, '[LS]faces', 90070, '0', bob.key)
    fire(f, '[LS]faces', 90070, '1', alice.key)
    fire(f, '[LS]faces', 90045, '0|Sit1|anim1', bob.key)
    fire(f, '[LS]faces', 90045, '1|Sit1|anim1', alice.key)
    f.settle(1_000)
    expect(exprs(f, alice.key, mark)).toContain('grin')
    expect(exprs(f, alice.key, mark)).not.toContain('smile')
    expect(exprs(f, bob.key, mark)).toContain('smile')
    expect(exprs(f, bob.key, mark)).not.toContain('grin')
  })

  it('a seat whose 90070 never comes after a swap learns from 90045 again after 5 s', async () => {
    const { f, alice } = await twoSeated()
    // reset [LS]faces: it knows nobody; then a swap whose 90070s it never gets
    f.script('[LS]faces').reset()
    f.settle(2_000)
    fire(f, '[LS]faces', 90030, '0', '1')
    const mark = f.linked().length
    fire(f, '[LS]faces', 90045, '0|Sit1|anim1', alice.key)
    expect(exprs(f, alice.key, mark)).toEqual([])
    f.settle(6_000)
    const later = f.linked().length
    fire(f, '[LS]faces', 90045, '0|Sit1|anim1', alice.key)
    f.settle(1_000)
    expect(exprs(f, alice.key, later)).toContain('smile')
  })
})

// [LS]faces counts the LSL "[AV]sitA N" copies of a mixed setup (no "[LS]sit").
describe('[LS]faces: "[AV]sitA N" copies count as seats when there is no "[LS]sit"', () => {
  it('sitter 1\'s expressions play with "[AV]sitA" and "[AV]sitA 1"', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: ['[LS]faces'],
      notecards: { LSpos: 'SITTER 0\nPOSE Sit1|anim1\nANIM Sit1|smile|2\nSITTER 1\nPOSE Sit1|anim1\nANIM Sit1|grin|2' },
      animations: ['anim1', 'smile', 'grin'],
    })
    f.start()
    // inert stand-ins for the LSL sit scripts, dropped in as the owner does
    await addScript(f.prims[0]!, { source: INERT, name: '[AV]sitA', language: 'slua' })
    await addScript(f.prims[0]!, { source: INERT, name: '[AV]sitA 1', language: 'slua' })
    f.settle(2_000)
    const bob = f.avatar('Bob')
    const mark = f.linked().length
    f.broadcast(90070, '1', bob.key)
    f.broadcast(90045, '1|Sit1|anim1', bob.key)
    f.settle(1_000)
    expect(f.linked().slice(mark).filter((m) => m.num === 90001 && m.id === bob.key).map((m) => m.str)).toContain('grin')
  })
})

// [LS]faces / [LS]camera
describe('[LS]faces with a [LS]camera copy per sitter', () => {
  const TWO = `SITTER 0\nSYNC S|sit1\n{S}<0,0.3,0.5><0,0,0>\nSITTER 1\nSYNC S|sit2\nANIM S|grin|2\n{S}<0,-0.3,0.5><0,0,0>`

  async function seated(copies: string[]) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', ...copies],
      prims: 2,
      notecards: { LSpos: TWO },
      animations: ['sit1', 'sit2', 'grin'],
    })
    f.start()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(500)
    return { f, alice, bob }
  }
  /** 90001 expressions (started) for an avatar, after `from` link messages. */
  const grins = (f: Furniture, av: Avatar, from: number) =>
    f.linked().slice(from).filter((m) => m.num === 90001 && m.id === av.key && m.str === 'grin').length

  it('with [LS]faces alone, after [SWAP] the expressions of seat 1 stop on the avatar who left it', async () => {
    const { f, alice, bob } = await seated(['[LS]faces'])
    f.click(alice, '[SWAP]')
    f.settle(2_000)
    const mark = f.linked().length
    f.settle(6_000)
    expect(grins(f, alice, mark)).toBeGreaterThan(0)
    expect(grins(f, bob, mark)).toBe(0)
  })

  // FIXED (was LuaSitter only, low-medium): with a faces script copy per
  // sitter, a swap left the expressions of the old seat playing
  // on the avatar who left it (copy 1 only cleared its seat list on 90030/90032). Faces
  // are one script again ([LS]faces, as upstream [AV]faces), cameras one copy per sitter
  // ([LS]camera N), and [LS]faces stops the expressions of both seats' avatars on a swap.
  it('with a camera copy per sitter, after [SWAP] the expressions of seat 1 stop on the avatar who left it', async () => {
    const { f, alice, bob } = await seated(['[LS]faces', '[LS]camera', '[LS]camera 1'])
    expect(grins(f, bob, 0)).toBeGreaterThan(0)
    f.click(alice, '[SWAP]')
    f.settle(2_000)
    const mark = f.linked().length
    f.settle(6_000)
    expect(grins(f, alice, mark)).toBeGreaterThan(0)
    expect(grins(f, bob, mark)).toBe(0)
  })

  it('a sitter standing stops their expressions', async () => {
    const { f, bob } = await seated(['[LS]faces', '[LS]camera', '[LS]camera 1'])
    f.stand(bob)
    const mark = f.linked().length
    f.settle(6_000)
    expect(grins(f, bob, mark)).toBe(0)
  })
})

describe('[LS]faces with the sit scripts', () => {
  // seat 0 holds "smile" ("-": played once and held), seat 1 holds "grin"
  const TWO = 'SITTER 0\nSYNC S|sit1\nANIM S|smile|-\n{S}<0,0.3,0.5><0,0,0>\nSITTER 1\nSYNC S|sit2\nANIM S|grin|-\n{S}<0,-0.3,0.5><0,0,0>'
  async function seated(scripts: string[] = []) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]faces', ...scripts],
      prims: 2,
      notecards: { LSpos: TWO },
      animations: ['sit1', 'sit2', 'smile', 'grin'],
    })
    f.start()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(2_000)
    return { f, alice, bob }
  }

  it('held expressions follow the seats on a [SWAP] and stop when the sitters stand', async () => {
    const { f, alice, bob } = await seated()
    expect(f.playing(alice).sort()).toEqual(['sit1', 'smile'])
    expect(f.playing(bob).sort()).toEqual(['grin', 'sit2'])
    f.click(alice, '[SWAP]')
    f.settle(3_000)
    expect(f.playing(alice).sort()).toEqual(['grin', 'sit2'])
    expect(f.playing(bob).sort()).toEqual(['sit1', 'smile'])
    f.stand(alice)
    f.stand(bob)
    f.settle(2_000)
    expect(f.playing(alice)).toEqual([])
    expect(f.playing(bob)).toEqual([])
  })
})

describe('LuaSitter2 [LS]faces with two sets in one linkset', () => {
  it('each set\'s [LS]faces plays the expressions of its own notecard on its own sitters only', async () => {
    const card = (set: number, a: string) => setCard(set, a).replace('SITTER 1', `ANIM Sit|${a}face|2\nSITTER 1`)
    const f = await twoSets({ set: ['[LS]faces'], cards: [card(1, 'a'), card(2, 'b')], variants: ['face'] })
    const avs = ['Alice', 'Bob', 'Carol', 'Dan'].map((n) => f.avatar(n))
    avs.forEach((av, i) => f.sit(av, i + 2))
    f.settle(3_000)
    // sitter 0 of each set has an ANIM line for Sit; the expression is its own set's animation
    const started = (av: Avatar) => [...new Set(expressions(f, av).filter((e) => e.startsWith('+')))]
    expect(avs.map(started)).toEqual([['+aface'], [], ['+bface'], []])
    expect(f.playing(avs[0]!)).toContain('aface')
    expect(f.playing(avs[2]!)).toContain('bface')
    // a stand in set 1 stops set 1's expression only
    f.stand(avs[0]!)
    f.settle(2_000)
    expect(f.playing(avs[0]!)).toEqual([])
    expect(f.playing(avs[2]!)).toContain('bface')
  })
})
