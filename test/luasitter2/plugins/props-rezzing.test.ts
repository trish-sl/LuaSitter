// [LS]plugins props rezzing late or twice, prop channels across resets, other owners' objects, sitter
// numbers out of range, and late 90045 messages after a swap.
import { describe, it, expect } from 'vitest'
import { loadLinkset } from '@rezless/vitest'
import type { Linkset } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, REGION } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { balls, FRAME, lateProp, POSES, propChair, propChannel, propNames, rezLate, talker } from './_helpers.js'

async function plugins(card: string, notecards: Record<string, string> = {}, objects?: Record<string, string[]>) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]plugins'],
    notecards: { LSpos: card, ...notecards },
    animations: ['anim1', 'anim2', 'anim3'],
    objects,
  })
  f.start()
  return f
}

const propEvents = (f: Furniture) => f.linked().filter((m) => m.num === 90500).map((m) => m.str.split('|')[0]!)

/** A link message to one script, as from its own prim, followed by one frame (not a whole second). */
function fire(f: Furniture, script: string, num: number, str: string, id: string) {
  const s = f.script(script)
  s.fire('link_message', { sender_num: s.host.linkNumber, num, str, id })
  f.advance(FRAME)
}

describe('[LS]plugins props rezzing late', () => {
  const card = `${POSES}
PROP Sit2|ball|G1|<0,0,1>|<0,0,0>
PROP3 Sit3|cube|G2|<0,0,1>|<0,0,0>`
  const props = { ball: ['[LS]object'], cube: ['[LS]object'] }

  it('a prop that turns up after its pose changed is removed, and sends no 90500 REZ', async () => {
    const f = await plugins(card, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const hold = rezLate(f, 'Sit2')
    f.click(alice, 'Sit1')
    f.settle(3_000)
    const obj = lateProp(f, hold)
    f.settle(5_000)
    expect(obj.chat.map((c) => c.text)).toContain('REZ|0')
    expect(f.rezzed()).toHaveLength(0)
    expect(propEvents(f)).not.toContain('REZ')
  })

  it('a prop that turns up late while its pose still plays stays, with its 90500 REZ', async () => {
    const f = await plugins(card, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const hold = rezLate(f, 'Sit2')
    f.settle(2_000)
    expect(propNames(f)).toEqual([])
    lateProp(f, hold)
    f.settle(5_000)
    expect(propNames(f)).toEqual(['ball'])
    expect(propEvents(f)).toContain('REZ')
  })

  it('a PROP3 (kept after its pose) that turns up late after a pose change stays', async () => {
    const f = await plugins(card, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const hold = rezLate(f, 'Sit3')
    f.click(alice, 'Sit1')
    f.settle(3_000)
    lateProp(f, hold)
    f.settle(5_000)
    expect(propNames(f)).toEqual(['cube'])
  })

  it('a prop removed, then rezzed again for the same pose, stays', async () => {
    const f = await plugins(card, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.click(alice, 'Sit1')
    f.settle(3_000)
    expect(propNames(f)).toEqual([])
    f.click(alice, 'Sit2')
    f.settle(3_000)
    expect(propNames(f)).toEqual(['ball'])
  })

  it('a removed prop still sends its 90500 DEREZ (said just before it dies)', async () => {
    const f = await plugins(card, {}, props)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    f.click(alice, 'Sit1')
    f.settle(3_000)
    expect(propEvents(f)).toEqual(['REZ', 'DEREZ'])
  })
})

describe('[LS]plugins props rezzing late', () => {
  const POSES = `SITTER 0
  POSE Sit1|anim1
  POSE Sit2|anim2
  {Sit1}<0,0,0.5><0,0,0>
  {Sit2}<0,0,0.5><0,0,0>`

  // FIXED (an earlier fix was partial): `removed` is one flag per prop id and rez_prop cleared
  // it for every new rez, so a first copy that turned up late, after its pose was
  // left and chosen again, was taken as the current prop and stayed next to the second
  // copy. [LS]plugins now keeps the current copy per prop id: of two copies of one id
  // that say REZ, the older one (by rez time) is told REM_INDEX (chat protocol unchanged).
  it('a prop that turns up late after its pose was left and chosen again: one copy stays', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { LSpos: `${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>` },
      animations: ['anim1', 'anim2'],
      objects: { ball: ['[LS]object'] },
    })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    const hold = rezLate(f, 'Sit2')
    f.click(alice, 'Sit1') // REM_INDEX|0 said while the first copy is not there yet
    f.click(alice, 'Sit2') // second copy rezzed (removed[0] cleared)
    f.settle(3_000)
    expect(propNames(f)).toEqual(['ball']) // the first one has not turned up yet
    const first = lateProp(f, hold)
    expect(propNames(f)).toEqual(['ball', 'ball'])
    f.settle(5_000)
    expect(first.chat.map((c) => c.text)).toContain('REZ|0')
    expect(propNames(f)).toEqual(['ball'])
  })

  // The same with a copy that was rezzed in time but whose script starts late (a busy region):
  // that copy is the older one by rez time, and it is the one removed.
  it('a prop whose script starts late after its pose was left and chosen again: the older copy is removed', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { LSpos: `${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>` },
      animations: ['anim1', 'anim2'],
      objects: { ball: ['[LS]object'] },
    })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    // the prop is rezzed on time, but its script starts late (only its scripts are held)
    const hold = f.holdRezzes('ball', 1, { scriptsOnly: true })
    const sit = f.script('[LS]sit')
    sit.fire('link_message', { sender_num: sit.host.linkNumber, num: 90000, str: 'Sit2', id: '' })
    for (let i = 0; i < 200 && f.rezzed().length === 0; i++) f.advance(FRAME)
    const first = f.rezzed()[0]!.allScripts()[0]!
    f.settle(3_000)
    expect(first.chat.map((c) => c.text)).toEqual([])
    f.click(alice, 'Sit1') // REM_INDEX|0 said while the first copy does not listen yet
    f.click(alice, 'Sit2') // second copy rezzed (removed[0] cleared)
    f.settle(3_000)
    expect(propNames(f)).toEqual(['ball', 'ball']) // the first one still waits to start
    expect(hold.held).toBe(1)
    hold.release()
    f.settle(5_000)
    expect(first.chat.map((c) => c.text)).toContain('REZ|0')
    expect(first.host.linkset!.dead).toBe(true)
    expect(propNames(f)).toEqual(['ball'])
  })

  // The same with [LS]plugins in a child prim: the props' OBJECT_REZZER_KEY is that prim (as in
  // Second Life), and [LS]plugins still knows both copies as its own.
  it('[LS]plugins in a child prim: of two copies of a prop, the older one by rez time is removed', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]root'],
      childScripts: { 2: ['[LS]sit', '[LS]plugins'] },
      contentsLink: 2,
      objectsLink: 2,
      prims: 2,
      notecards: { LSpos: `${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>` },
      animations: ['anim1', 'anim2'],
      objects: { ball: ['[LS]object'] },
    })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    const hold = f.holdRezzes('ball', 1, { scriptsOnly: true })
    f.click(alice, 'Sit2') // rezzed on time, its script starts late
    const first = f.rezzed()[0]!
    expect(first.rez?.rezzerKey).toBe(f.prims[1]!.key)
    f.click(alice, 'Sit1')
    f.touch(alice)
    f.click(alice, 'Sit2') // a second copy, whose script starts at once
    f.settle(3_000)
    expect(propNames(f)).toEqual(['ball', 'ball'])
    hold.release()
    f.settle(5_000)
    expect(first.dead).toBe(true)
    expect(propNames(f)).toEqual(['ball'])
    f.stand(alice)
    f.settle(3_000)
    expect(propNames(f)).toEqual([])
  })

  it('REM_ALL when the last sitter stands marks every prop removed: a late REZ after that is removed', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { LSpos: `${POSES}\nPROP3 Sit2|cube|G1|<0,0,1>|<0,0,0>` },
      animations: ['anim1', 'anim2'],
      objects: { cube: ['[LS]object'] },
    })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    const hold = rezLate(f, 'Sit2')
    f.stand(alice)
    f.settle(3_000)
    const obj = lateProp(f, hold)
    f.settle(5_000)
    expect(obj.chat.map((c) => c.text)).toContain('REZ|0')
    expect(f.rezzed()).toHaveLength(0)
  })
})

// Of two copies of one prop id that say REZ, the older one is removed.
describe('[LS]plugins: one copy of a prop id', () => {
  const CARD = `${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>\nPROP Sit2|cube|G2|<1,0,1>|<0,0,0>`

  it('the older copy turning up first after the prop was rezzed again: the newer one stays', async () => {
    const f = await propChair(`${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const firstHold = rezLate(f, 'Sit2')
    f.click(alice, 'Sit1')
    f.settle(FRAME * 3)
    const secondHold = rezLate(f, 'Sit2')
    f.settle(1_000)
    const first = lateProp(f, firstHold) // the older copy says REZ first: taken as the current one for now
    f.settle(2_000)
    const second = lateProp(f, secondHold) // the newer copy says REZ: the older one is removed
    f.settle(3_000)
    expect(first.host.linkset!.dead).toBe(true)
    expect(second.host.linkset!.dead).toBe(false)
    expect(balls(f.world)).toHaveLength(1)
  })

  it('choosing the same pose again and again leaves one copy of each prop; props of other ids stay', async () => {
    const f = await propChair(CARD, { objects: { ball: ['[LS]object'], cube: ['[LS]object'] } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    for (let i = 0; i < 3; i++) {
      f.click(alice, 'Sit2')
      f.settle(1_000)
    }
    f.settle(3_000)
    const names = f.world.linksets.filter((l) => !l.dead && l !== f.linkset).map((l) => l.prims[0]!.name).sort()
    expect(names).toEqual(['ball', 'cube'])
  })

  it('a REZ from an object this furniture did not rez is not taken for its prop', async () => {
    const f = await propChair(`${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    const say = await talker(f)
    say(propChannel(f), 'REZ|0')
    expect(balls(f.world)).toHaveLength(1)
    f.click(alice, 'Sit1')
    f.settle(2_000)
    expect(balls(f.world)).toHaveLength(0)
  })
})

// [LS]plugins keeps its prop channel across resets (derived from the prim's key).
describe('[LS]plugins: the prop channel stays across resets', () => {
  const CARD = `${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`

  it('the channel is the same after a reset, and different in a copy of the furniture', async () => {
    const f = await propChair(CARD)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    const before = propChannel(f)
    expect(before).toBeLessThanOrEqual(-1000)
    expect(before).toBeGreaterThanOrEqual(-9999)
    // the channel travels in the start parameter, as upstream
    const ball = balls(f.world)[0]!
    expect(Math.trunc(ball.allScripts()[0]!.startParameter / 100000)).toBe(before)
    f.script('[LS]plugins').reset()
    f.settle(2_000)
    f.click(alice, 'Sit1')
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(propChannel(f)).toBe(before)
    expect(balls(f.world)).toHaveLength(1)

    const copy = f.linkset.duplicate({ x: 30, y: 0, z: 0 }, { startScripts: false }) as Linkset
    copy.startAll()
    copy.advanceTime(3_000)
    const plugins = copy.allScripts().find((s) => s.scriptName === '[LS]plugins')!
    plugins.fire('link_message', { sender_num: plugins.host.linkNumber, num: 90200, str: 'Sit2', id: '' }) // rezzes the ball
    copy.advanceTime(2_000)
    expect(plugins.listens[0]!.channel).not.toBe(before)
  })

  it('a prop out during a reset of [LS]plugins is removed by the next pose change', async () => {
    const f = await propChair(CARD)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    f.script('[LS]plugins').reset()
    f.settle(2_000)
    f.click(alice, 'Sit1')
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(balls(f.world)).toHaveLength(1) // the old one went, the new one is out
  })
})

describe('props channel from another owner\'s object', () => {
  const STRANGER = '00000000-0000-0000-0000-0000000000b2'
  async function setup() {
    const f = await plugins('SITTER 0\nPOSE Sit|anim1\nPOSE Ball|anim1\nPROP Ball|ball|G1|<0,0,1>|<0,0,0>\n{Sit}<0,0,0.5><0,0,0>', {}, { ball: ['[LS]object'] })
    const a = f.avatar('A')
    f.sit(a)
    f.click(a, 'Ball')
    f.settle(3_000)
    const channel = f.script('[LS]plugins').listens[0]!.channel
    const l = await loadLinkset({
      world: f.world, region: REGION, owner: STRANGER, position: { x: 129, y: 128, z: 25 },
      prims: [{ name: 'Spoofer', scripts: [{ name: 'spoof', language: 'slua', source: { source: 'LLEvents:on("link_message", function(_s, num, str, _id) ll.Say(num, str) end)', filename: 'spoof.luau' } }] }],
    })
    const s = l.scripts['spoof']!
    s.start()
    const say = (text: string) => {
      s.fire('link_message', { sender_num: 0, num: channel, str: text, id: '' })
      f.settle(1_000)
    }
    return { f, a, say }
  }

  it('DEREZ from another owner\'s object (still there) sends no 90500 event', async () => {
    const { f, say } = await setup()
    const before = propEvents(f).length
    say('DEREZ|0')
    expect(propEvents(f).length).toBe(before)
  })

  it('ATTACHED / DETACHED are still passed on (worn props belong to the wearer)', async () => {
    const { f, say } = await setup()
    say('DETACHED|0')
    expect(propEvents(f)).toContain('DETACHED')
  })
})

describe('[LS]plugins sitters', () => {
  it('a reset while seated: the sitter is learnt again from 90045, and a 90045 for a sitter number above 255 is ignored', async () => {
    const f = await plugins(`${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`, {}, { ball: ['[LS]object'] })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.broadcast(90045, `300|Sit2|anim2|0|${alice.key}||0`, alice.key)
    f.settle(2_000)
    expect(f.rezzed()).toHaveLength(0)
    // a reset while seated: [LS]sit sends no new 90070
    f.setNotecard('[LS]sequence_settings', 'SEQUENCE Scene\nPLAY Sit3\nWAIT 5')
    f.settle(2_000)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(propNames(f)).toEqual(['ball'])
  })

  it('sequences and favourites keep working after huge sitter numbers and keys in number fields', async () => {
    const f = await plugins(`${POSES}\nBUTTON Add|90401\nBUTTON Favs|90403`, { '[LS]sequence_settings': 'SEQUENCE Scene\nSAY hello /0\nWAIT 5' })
    const alice = f.avatar('Alice')
    f.sit(alice)
    const key = '12345678-1234-4234-8234-123456789abc'
    for (const num of [90060, 90070, 90030, 90032, 90065, 90045]) {
      f.broadcast(num, key, key)
      f.broadcast(num, '256', '3000')
    }
    f.settle(1_000)
    expect(f.script('[LS]plugins').crashed).toBe(false)
    f.click(alice, 'Sit2')
    f.click(alice, 'Add')
    f.click(alice, 'Favs')
    expect(f.lastDialog(alice).buttons).toContain('Sit2')
    f.broadcast(90000, 'Scene', '')
    expect(f.script('[LS]plugins').chat.filter((c) => c.channel === 0).map((c) => c.text)).toContain('hello Alice')
  })
})

// [LS]plugins learns the sitter of a 90045 only for an avatar in no seat, on a seat not waiting
// for its 90070 after a swap: a late 90045 from the old seat does not move the avatar back there.
describe('[LS]plugins: a late 90045 from the old seat after a swap', () => {
  // only seat 0's pose has a prop
  const CARD = `SITTER 0
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>
PROP Sit1|ball|G1|<0,0,1>|<0,0,0>
SITTER 1
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>`
  const balls = (f: Furniture) => f.rezzed().filter((l) => !l.dead && l.prims[0]!.name === 'ball')

  it('the stale 90045 does not rez seat 0\'s prop for Alice; Bob\'s pose there does', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: ['[LS]sit', '[LS]sit 1', '[LS]plugins'], prims: 2, notecards: { LSpos: CARD },
      animations: ['anim1'], objects: { ball: ['[LS]object'] },
    })
    f.start()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(3_000)
    expect(balls(f)).toHaveLength(1) // Alice's, seat 0
    const plugins = f.script('[LS]plugins')
    const rezzes = () => plugins.callsOf('llRezAtRoot').length + plugins.callsOf('llRezObject').length + plugins.callsOf('llRezObjectWithParams').length
    fire(f, '[LS]plugins', 90030, '0', '1')
    f.settle(2_000) // the prop is removed
    expect(balls(f)).toHaveLength(0)
    const before = rezzes()
    fire(f, '[LS]plugins', 90070, '1', alice.key)
    fire(f, '[LS]plugins', 90045, '1|Sit1|anim1', alice.key)
    fire(f, '[LS]plugins', 90045, '0|Sit1|anim1', alice.key) // stale: seat 0 sent it before the swap
    f.settle(2_000)
    expect(rezzes()).toBe(before)
    expect(balls(f)).toHaveLength(0)
    fire(f, '[LS]plugins', 90070, '0', bob.key)
    fire(f, '[LS]plugins', 90045, '0|Sit1|anim1', bob.key)
    f.settle(3_000)
    expect(balls(f)).toHaveLength(1)
  })
})
