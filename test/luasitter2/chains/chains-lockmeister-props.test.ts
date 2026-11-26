// [LS]chains with LockMeister (LMV1 / LMV2, STYLE particles) and with rings in props (PROPS, with
// [LS]LockGuard-object): a prop rezzed again, the prop with the ring going away.
import { describe, it, expect } from 'vitest'
import path from 'node:path'
import { buildFurniture, LS2_SCRIPTS, LS2 } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { build, chains, COMM, key, LG, LG_OBJECT_FILE, link, LM, pose, POSITIONS, printed, said, standUp, unlink } from './_helpers.js'

/** Particle systems set: [link, target key or "" when cleared]. */
function particles(f: Furniture): [number, string][] {
  return chains(f).callsOf('llLinkParticleSystem').map((c) => {
    const rules = c.args[1] as unknown[]
    for (let i = 0; i < rules.length; i += 2) if (rules[i] === 20) return [c.args[0] as number, String(rules[i + 1])]
    return [c.args[0] as number, '']
  })
}

function rulesOf(f: Furniture, n: number): unknown[] {
  return chains(f).callsOf('llLinkParticleSystem')[n]!.args[1] as unknown[]
}

function rule(rules: unknown[], code: number): unknown {
  for (let i = 0; i < rules.length; i += 2) if (rules[i] === code) return rules[i + 1]
  return undefined
}

const lmListening = (f: Furniture) => chains(f).listens.some((l) => l.channel === LM && l.active)

describe('LuaSitter2 [LS]chains LockMeister', () => {
  const CARD = `STYLE lockmeister|size 0.2 0.3 life 2 gravity 0.5 color 1 0 0 texture abc
CHAIN arms|*|rcuff,ring1,lcuff,ring2
CHAIN cross|*|rcuff,ring1`

  it('asks the cuffs, draws from the ring prim with the STYLE settings on LMV1, then moves to the LMV2 point', async () => {
    const f = await build(CARD)
    const a = f.avatar('Alice')
    f.sit(a)
    expect(said(f, LM)).toEqual([`${a.key}rcuff`, `${a.key}lcuff`])
    expect(said(f, LG)).toEqual([])
    f.say(a, LM, `${a.key}rcuff ok`)
    expect(particles(f)).toEqual([[2, a.key]])
    const r = rulesOf(f, 0)
    const scale = rule(r, 5) as { x: number; y: number; z: number } // PSYS_PART_START_SCALE
    expect([scale.x, scale.y, scale.z].map((v) => Math.round(v * 1000) / 1000)).toEqual([0.2, 0.3, 0])
    expect(rule(r, 1)).toEqual({ x: 1, y: 0, z: 0 }) // PSYS_PART_START_COLOR
    expect(rule(r, 7)).toBe(2) // PSYS_PART_MAX_AGE
    expect(rule(r, 12)).toBe('abc') // PSYS_SRC_TEXTURE
    expect(rule(r, 8)).toEqual({ x: 0, y: 0, z: -0.5 }) // PSYS_SRC_ACCEL
    expect(said(f, LM).at(-1)).toBe(`${a.key}|LMV2|RequestPoint|rcuff`)
    const t1 = '00000000-0000-0000-0000-0000000c0ff1'
    f.say(a, LM, `${a.key}|LMV2|ReplyPoint|rcuff|${t1}`)
    expect(particles(f).at(-1)).toEqual([2, t1])
    expect(lmListening(f)).toBe(true) // lcuff has not answered
    f.say(a, LM, `${a.key}|LMV2|ReplyPoint|lcuff|00000000-0000-0000-0000-0000000c0ff2`)
    expect(lmListening(f)).toBe(false) // every cuff answered LMV2
  })

  it('ignores wrong answers: another avatar\'s cuff, another target, a cuff not asked, repeats, bad LMV2', async () => {
    const f = await build(CARD)
    const a = f.avatar('Alice')
    const b = f.avatar('Bob')
    pose(f, 0, 'arms', a)
    f.say(b, LM, `${a.key}rcuff ok`)
    f.say(a, LM, `${b.key}rcuff ok`)
    f.say(a, LM, `${a.key}nose ok`)
    f.say(a, LM, `${a.key}|LMV2|ReplyPoint|rcuff|not-a-key`)
    f.say(a, LM, `${a.key}|LMV1|ReplyPoint|rcuff|00000000-0000-0000-0000-0000000c0ff1`)
    f.say(a, LM, `${a.key}|LMV2|ReplyPoint|nose|00000000-0000-0000-0000-0000000c0ff1`)
    expect(particles(f)).toEqual([])
    f.say(a, LM, `${a.key}lcuff ok`)
    f.say(a, LM, `${a.key}lcuff ok`)
    expect(particles(f)).toEqual([[3, a.key]])
  })

  it('a new pose clears the chains and asks again; stand clears; off clears and on asks again', async () => {
    const f = await build(CARD)
    const a = f.avatar('Alice')
    pose(f, 0, 'arms', a)
    f.say(a, LM, `${a.key}rcuff ok`)
    pose(f, 0, 'cross', a)
    expect(particles(f).slice(1).sort()).toEqual([[2, ''], [3, '']])
    f.say(a, LM, `${a.key}rcuff ok`)
    let n = particles(f).length
    f.sendLinked('[LS]chains', 90241, '', a.key)
    expect(particles(f).slice(n)).toEqual([[2, '']])
    const asked = said(f, LM).length
    f.sendLinked('[LS]chains', 90240, '', a.key)
    expect(said(f, LM).slice(asked)).toEqual([`${a.key}rcuff`])
    f.say(a, LM, `${a.key}rcuff ok`)
    n = particles(f).length
    standUp(f, 0, a)
    expect(particles(f).slice(n)).toEqual([[2, '']])
    expect(lmListening(f)).toBe(false)
  })

  it('two sitters on the same ring prim: the last pose takes it, and the first sitter no longer clears it', async () => {
    const f = await build(CARD)
    const [a, b] = [f.avatar('Alice'), f.avatar('Bob')]
    pose(f, 0, 'arms', a)
    f.say(a, LM, `${a.key}rcuff ok`)
    f.say(a, LM, `${a.key}lcuff ok`)
    pose(f, 1, 'cross', b) // ring1 too
    expect(particles(f).slice(2)).toEqual([[2, '']]) // Alice's chain on ring1 is removed
    f.say(b, LM, `${b.key}rcuff ok`)
    expect(particles(f).at(-1)).toEqual([2, b.key])
    f.say(a, LM, `${a.key}|LMV2|ReplyPoint|rcuff|00000000-0000-0000-0000-0000000c0ff1`) // ring1 is Bob's now
    const n = particles(f).length
    standUp(f, 0, a)
    expect(particles(f).slice(n)).toEqual([[3, '']]) // only ring2
  })

  it('stops listening 10 s after the last answer', async () => {
    const f = await build(CARD)
    const a = f.avatar('Alice')
    pose(f, 0, 'arms', a)
    f.settle(6_000)
    f.say(a, LM, `${a.key}rcuff ok`)
    f.settle(7_000)
    expect(lmListening(f)).toBe(true)
    f.settle(4_000)
    expect(lmListening(f)).toBe(false)
  })

  it('a LockMeister pose with "none" clears the chains and does not ask', async () => {
    const f = await build(`${CARD}
CHAIN free|*|none|lockmeister`)
    const a = f.avatar('Alice')
    pose(f, 0, 'cross', a)
    f.say(a, LM, `${a.key}rcuff ok`)
    pose(f, 0, 'free', a)
    expect(particles(f)).toEqual([[2, a.key], [2, '']])
    expect(said(f, LM)).toHaveLength(2) // rcuff, and its LMV2 request
    expect(lmListening(f)).toBe(false)
  })

  it('a pose whose rings are all missing does not listen', async () => {
    const f = await build('STYLE lockmeister\nCHAIN *|*|rcuff,nowhere')
    const a = f.avatar('Alice')
    pose(f, 0, 'arms', a)
    expect(said(f, LM)).toEqual([])
    expect(lmListening(f)).toBe(false)
  })

  it('the 4th CHAIN field chooses the protocol of one line; switching pose switches protocol', async () => {
    const f = await build(`STYLE lockguard|life 1
STYLE lockmeister|life 2
CHAIN arms|*|rcuff,ring1|lockmeister
CHAIN cross|*|rightwrist,ring1`)
    const a = f.avatar('Alice')
    pose(f, 0, 'arms', a)
    expect(said(f, LM)).toEqual([`${a.key}rcuff`])
    expect(said(f, LG)).toEqual([])
    f.say(a, LM, `${a.key}rcuff ok`)
    pose(f, 0, 'cross', a)
    expect(particles(f).at(-1)).toEqual([2, ''])
    expect(said(f, LG)).toEqual([link(a, 'rightwrist', key(f, 2), 'life 1')])
    pose(f, 0, 'arms', a)
    expect(said(f, LG).at(-1)).toBe(unlink(a, 'rightwrist'))
  })

  it('the first STYLE line sets the default protocol', async () => {
    const f = await build(`STYLE lockmeister
STYLE lockguard|life 1
CHAIN *|*|rcuff,ring1|
CHAIN cross|*|rightwrist,ring1|lockguard`)
    const a = f.avatar('Alice')
    pose(f, 0, 'arms', a)
    expect(said(f, LM)).toEqual([`${a.key}rcuff`])
    pose(f, 0, 'cross', a)
    expect(said(f, LG)).toEqual([link(a, 'rightwrist', key(f, 2), 'life 1')])
  })
})

describe('LuaSitter2 [LS]chains PROPS', () => {
  const LSPOS = `${POSITIONS}\nPROP arms|ring1|G1|<0,0,1>|<0,0,0>`

  it('rings of a prop rezzed by [LS]plugins ([LS]LockGuard-object inside) get the chains', async () => {
    const f = await build('PROPS 1\nCHAIN arms|*|rightwrist,ring1,leftwrist,ringX', {
      plugins: true,
      lspos: LSPOS,
      props: { ring1: ['[LS]object', '[LS]LockGuard-object'] },
    })
    expect(printed(f)).toEqual([]) // with PROPS, LockGuard rings are not checked against the linkset
    const a = f.avatar('Alice')
    f.sit(a)
    f.settle(3_000)
    const prop = f.rezzed().find((l) => l.prims[0]!.name === 'ring1')!
    expect(prop).toBeDefined()
    expect(chains(f).chat.filter((c) => c.channel === COMM).map((c) => [c.text, c.to])).toEqual([['INFORM', prop.prims[0]!.key]])
    // first the linked prim ring1 (the prop had not answered yet), then the prop's ring1
    expect(said(f).filter((t) => t.includes(' link ')).at(-1)).toBe(link(a, 'rightwrist', prop.prims[0]!.key))
    expect(chains(f).listens.some((l) => l.channel === COMM && l.active)).toBe(false)
    // DEREZ forgets the prop: the next pose uses the linked prim again
    f.sendLinked('[LS]chains', 90500, `DEREZ|0|arms|ring1|G1|${prop.prims[0]!.key}`, a.key)
    pose(f, 0, 'arms', a)
    expect(said(f).at(-1)).toBe(link(a, 'rightwrist', key(f, 2)))
  })

  it('without PROPS, 90500 is ignored; the props listen gives up after 30 s', async () => {
    const g = await build('CHAIN arms|*|a,ring1')
    g.sendLinked('[LS]chains', 90500, 'REZ|0|arms|ring1|G1|00000000-0000-0000-0000-0000000aaaa1', '')
    expect(chains(g).chat.filter((c) => c.channel === COMM)).toEqual([])
    const f = await build('PROPS 1\nCHAIN arms|*|a,ring1')
    f.sendLinked('[LS]chains', 90500, 'REZ|0|arms|ring1|G1|00000000-0000-0000-0000-0000000aaaa1', '')
    f.sendLinked('[LS]chains', 90500, 'REZ|0|arms|ring1|G1|not-a-key', '')
    expect(chains(f).chat.filter((c) => c.channel === COMM)).toHaveLength(1)
    expect(chains(f).listens.some((l) => l.channel === COMM && l.active)).toBe(true)
    f.settle(31_000)
    expect(chains(f).listens.some((l) => l.channel === COMM && l.active)).toBe(false)
  })

  it('rings of the sitter\'s own prop win over another sitter\'s prop', async () => {
    const f = await build('PROPS 1\nCHAIN *|*|a,ringP')
    const s = chains(f)
    const [p0, p1] = ['00000000-0000-0000-0000-0000000aaaa0', '00000000-0000-0000-0000-0000000aaaa1']
    const [k0, k1] = ['00000000-0000-0000-0000-0000000bbbb0', '00000000-0000-0000-0000-0000000bbbb1']
    f.sendLinked('[LS]chains', 90500, `REZ|0|x|prop0|G|${p0}`, '')
    f.sendLinked('[LS]chains', 90500, `REZ|1|x|prop1|G|${p1}`, '')
    f.linkset.deliverChat({ channel: COMM, name: 'prop1', key: p1, message: 'NOISE' }) // not an answer
    f.linkset.deliverChat({ channel: COMM, name: 'prop0', key: p0, message: `ATTACHPOINTS|ringP|${k0}` })
    f.linkset.deliverChat({ channel: COMM, name: 'prop1', key: p1, message: `ATTACHPOINTS|ringP|${k1}` })
    f.settle()
    const b = f.avatar('Bob')
    pose(f, 1, 'arms', b)
    expect(said(f).at(-1)).toBe(link(b, 'a', k1))
    const a = f.avatar('Alice')
    pose(f, 0, 'arms', a)
    expect(said(f).at(-1)).toBe(link(a, 'a', k0))
    expect(s.listens.some((l) => l.channel === COMM && l.active)).toBe(false)
    // a sitter with no prop of their own uses any prop
    const c = f.avatar('Carol')
    pose(f, 2, 'arms', c)
    expect(said(f).at(-1)).toMatch(new RegExp(`^lockguard ${c.key} a link 00000000-0000-0000-0000-0000000bbbb[01] `))
  })
})

// [LS]chains with PROPS 1
describe('[LS]chains PROPS', () => {
  const LG = -9119
  const LG_OBJECT_FILE = path.normalize(LS2 + 'Plugins/LScontrol/LockGuard/[LS]LockGuard-object.luau')
  const LSPOS = `SITTER 0
POSE arms|anim1
POSE cross|anim2
{arms}<0,0,0.5><0,0,0>
{cross}<0,0,0.5><0,0,0>
PROP arms|ring1|G1|<0,0,1>|<0,0,0>`

  async function build(card: string) {
    const f = await buildFurniture({
      sources: { ...LS2_SCRIPTS, '[LS]LockGuard-object': LG_OBJECT_FILE },
      scripts: ['[LS]sit', '[LS]plugins', '[LS]chains'],
      prims: 2,
      primNames: { 2: 'ring1' },
      notecards: { LSpos: LSPOS, '[LS]chains_settings': card },
      animations: ['anim1', 'anim2'],
      objects: { ring1: ['[LS]object', '[LS]LockGuard-object'] },
    })
    f.start()
    return f
  }
  const links = (f: Furniture) => f.script('[LS]chains').chat.filter((c) => c.channel === LG && c.text.includes(' link ')).map((c) => c.text)

  it('a prop removed and rezzed again: its ring gets the chain again', async () => {
    const f = await build('PROPS 1\nCHAIN arms|*|rightwrist,ring1')
    const a = f.avatar('Alice')
    f.sit(a)
    f.settle(3_000)
    const first = f.rezzed()[0]!.prims[0]!.key
    expect(links(f).at(-1)).toContain(first)
    f.click(a, 'cross')
    f.settle(3_000)
    expect(f.rezzed()).toHaveLength(0)
    f.click(a, 'arms')
    f.settle(3_000)
    const second = f.rezzed()[0]!.prims[0]!.key
    expect(second).not.toBe(first)
    expect(links(f).at(-1)).toContain(second)
  })

  // BUG (LuaSitter only, low): docs/luasitter/chains.md says a sitter's chains use a
  // ring of a prop first, then a linked prim. When the pose changes to one without the
  // prop but with the same chain (here CHAIN *|*), [LS]chains handles the 90045 while
  // the prop is still known (its DEREZ comes later), links the cuff to the prop's ring
  // again (lgRing, [LS]chains.luau:174-195), and on DEREZ only forgets the prop
  // (onProp, lines 476-478) without linking the waiting cuffs again. The cuff stays
  // linked to a prim that no longer exists, instead of the linked ring prim, until the
  // next pose. Fix: on DEREZ, re-apply the seats whose rings came from that prop.
  it('when the prop with the ring goes, the chain moves to the linked ring prim (BUG: stays on the removed prop)', async () => {
    const f = await build('PROPS 1\nCHAIN *|*|rightwrist,ring1')
    const a = f.avatar('Alice')
    f.sit(a)
    f.settle(3_000)
    const propKey = f.rezzed()[0]!.prims[0]!.key
    expect(links(f).at(-1)).toContain(propKey)
    f.click(a, 'cross')
    f.settle(3_000)
    expect(f.rezzed()).toHaveLength(0)
    expect(links(f).at(-1)).toContain(f.prims[1]!.key)
  })
})

describe('[LS]chains PROPS, the prop with the ring goes', () => {
  const LG = -9119
  const LG_OBJECT_FILE = path.normalize(LS2 + 'Plugins/LScontrol/LockGuard/[LS]LockGuard-object.luau')
  it('without another ring, the cuff is unlinked', async () => {
    const f = await buildFurniture({
      sources: { ...LS2_SCRIPTS, '[LS]LockGuard-object': LG_OBJECT_FILE },
      scripts: ['[LS]sit', '[LS]plugins', '[LS]chains'],
      notecards: {
        LSpos: 'SITTER 0\nPOSE arms|anim1\nPOSE cross|anim2\n{arms}<0,0,0.5><0,0,0>\n{cross}<0,0,0.5><0,0,0>\nPROP arms|ring1|G1|<0,0,1>|<0,0,0>',
        '[LS]chains_settings': 'PROPS 1\nCHAIN *|*|rightwrist,ring1',
      },
      animations: ['anim1', 'anim2'],
      objects: { ring1: ['[LS]object', '[LS]LockGuard-object'] },
    })
    f.start()
    const a = f.avatar('Alice')
    f.sit(a)
    f.settle(3_000)
    const lg = () => f.script('[LS]chains').chat.filter((c) => c.channel === LG).map((c) => c.text)
    expect(lg().at(-1)).toContain(f.rezzed()[0]!.prims[0]!.key)
    f.click(a, 'cross')
    f.settle(3_000)
    expect(f.rezzed()).toHaveLength(0)
    expect(lg().at(-1)).toBe(`lockguard ${a.key} rightwrist unlink`)
  })
})
