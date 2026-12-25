// LuaSitter1 LSsittarget-add: extra sit targets, start order, 90180 heard early, sitter numbers that change.
//
// Each extra prim holds a copy named "LSsittarget-add", as when a creator drops the script into each prim
// in Second Life (rezless 0.20 allows the same name in several prims): f.script('LSsittarget-add', link).
//
// Tests marked it.fails show a known bug or difference: they describe what should happen and fail
// today; the comment above each one says why.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS1_SCRIPTS, LS1, REPO } from '../helpers/furniture.js'
import type { Furniture } from '../helpers/furniture.js'
import { sources, SOURCES } from './_helpers.js'

const CARD = 'SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>\nSITTER 1\nPOSE Sit1|anim1\n{Sit1}<1,0,0.5><0,0,0>'

// LSsittarget-add
const CARD3 = `SITTER 0
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>
SITTER 1
POSE Sit1|anim1
{Sit1}<1,0,0.5><0,0,0>
SITTER 2
POSE Sit1|anim1
{Sit1}<2,0,0.7><0,0,90>`

describe('LuaSitter1 LSsittarget-add', () => {
  it('gives its prim the sit target of the next sitter, near that sitter\'s first pose', async () => {
    const f = await buildFurniture({
      sources,
      scripts: ['LSsit', 'LSsit 1'],
      childScripts: { 3: ['LSsittarget-add'] },
      prims: 3,
      notecards: { LSpos: CARD },
      animations: ['anim1'],
    })
    f.start()
    f.settle(5_000)
    const target = f.prims[2]!.params.sitTarget
    expect(target.enabled).toBe(true) // a placeholder target until LSsit 1 announces its pose
    // LSsit 1 announces its first pose when it reads the notecard (here: after an edit)
    f.setNotecard('LSpos', CARD)
    f.settle(5_000)
    const offset = f.prims[2]!.params.sitTarget.offset
    expect(offset.x).toBeCloseTo(1, 3)
    expect(offset.z).toBeCloseTo(0.1, 3) // pose z 0.5, minus AVsitter1's 0.4 sit target offset
  })
})

describe('LuaSitter1 LSsittarget-add: more prims', () => {
  it('with two extra prims, the first takes sitter 1\'s sit target and the second sitter 2\'s', async () => {
    const f = await buildFurniture({
      sources,
      scripts: ['LSsit', 'LSsit 1', 'LSsit 2'],
      childScripts: { 3: ['LSsittarget-add'], 4: ['LSsittarget-add'] },
      prims: 4,
      notecards: { LSpos: CARD3 },
      animations: ['anim1'],
    })
    f.start()
    f.settle(5_000)
    f.setNotecard('LSpos', CARD3)
    f.settle(5_000)
    const t3 = f.prims[2]!.params.sitTarget
    const t4 = f.prims[3]!.params.sitTarget
    expect(t3.offset.x).toBeCloseTo(1, 3)
    expect(t3.offset.z).toBeCloseTo(0.1, 3)
    expect(t4.offset.x).toBeCloseTo(2, 3)
    expect(t4.offset.z).toBeCloseTo(0.3, 3) // 0.7 - 0.4
    expect(t4.rotation.z).toBeCloseTo(Math.SQRT1_2, 4) // 90° about z
    expect(t4.rotation.s).toBeCloseTo(Math.SQRT1_2, 4)
  })

  it('in the root prim (sit scripts in a child prim), it takes sitter 1\'s sit target', async () => {
    const f = await buildFurniture({
      sources,
      scripts: ['LSsittarget-add'],
      childScripts: { 2: ['LSsit', 'LSsit 1'] },
      contentsLink: 2,
      prims: 2,
      notecards: { LSpos: CARD3.split('SITTER 2')[0]! },
      animations: ['anim1'],
    })
    f.start()
    f.settle(5_000)
    f.setNotecard('LSpos', CARD3.split('SITTER 2')[0]!)
    f.settle(5_000)
    const t = f.prims[0]!.params.sitTarget
    expect(t.enabled).toBe(true)
    expect(t.offset.x).toBeCloseTo(1, 3)
    expect(t.offset.z).toBeCloseTo(0.1, 3)
  })

  it('ignores 90180 from its own prim and for other sitters; an unreadable pose gives the default target', async () => {
    const f = await buildFurniture({
      sources,
      scripts: ['LSsit', 'LSsit 1'],
      childScripts: { 2: ['LSsittarget-add'] },
      prims: 2,
      notecards: { LSpos: CARD3.split('SITTER 2')[0]! },
      animations: ['anim1'],
    })
    f.start()
    f.settle(5_000)
    const s = f.script('LSsittarget-add')
    const targets = () => s.callsOf('llSitTarget').length
    const before = targets()
    s.fire('link_message', { sender_num: 2, num: 90180, str: '1', id: '<5,0,0>|<0,0,0>' }) // own prim
    s.fire('link_message', { sender_num: 1, num: 90180, str: '2', id: '<5,0,0>|<0,0,0>' }) // sitter 2: not this prim's
    f.settle()
    expect(targets()).toBe(before)
    // an unreadable position counts as ZERO_VECTOR, as an LSL (vector) cast
    s.fire('link_message', { sender_num: 1, num: 90180, str: '1', id: 'junk' })
    f.settle()
    expect(targets()).toBe(before + 1)
    const off = f.prims[1]!.params.sitTarget.offset
    expect([off.x, off.y].map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0])
    expect(off.z).toBeCloseTo(-0.4, 3)
  })
})

describe('LuaSitter1 LSsittarget-add scripts started one after the other', () => {
  const sources = { ...LS1_SCRIPTS, 'LSsittarget-add': LS1 + 'LSsittarget-add.luau' }

  it('each announcement is answered once (no endless 90190 replies)', async () => {
    const f = await buildFurniture({
      sources,
      scripts: ['LSsit'],
      childScripts: { 2: ['LSsittarget-add'], 3: ['LSsittarget-add'], 4: ['LSsittarget-add'] },
      prims: 4,
      notecards: { LSpos: 'SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>' },
      animations: ['anim1'],
    })
    f.script('LSsit').start()
    f.settle(3_000)
    for (const link of [2, 3, 4]) {
      f.script('LSsittarget-add', link).start()
      f.settle(1_000)
    }
    f.settle(3_000)
    const msgs = f.linked().filter((m) => m.num === 90190)
    // 3 announcements; the 2nd is answered by 1 prim, the 3rd by 2
    expect(msgs.filter((m) => m.id === '').length).toBe(3)
    expect(msgs.filter((m) => m.id === 'reply').length).toBe(3)
  })
})

describe('LuaSitter1 LSsittarget-add', () => {
  async function threeSeats() {
    return buildFurniture({
      sources,
      scripts: ['LSsit', 'LSsit 1', 'LSsit 2'],
      childScripts: { 3: ['LSsittarget-add'], 4: ['LSsittarget-add'] },
      prims: 4,
      notecards: { LSpos: CARD3 },
      animations: ['anim1'],
    })
  }

  // FIXED (bug in upstream AVsitter1 too): each LSsittarget-add learnt the others only from the
  // 90190 they send when they start (LSsittarget-add.luau:52-57 and 86-89; Sittarget-Add.lsl
  // the same). One added later never hears of the ones already running. Added in link
  // order (prim 3, then prim 4: the natural way), prim 4 only knows itself, takes index 0
  // and so the sit target of sitter 1, like prim 3: two prims with sitter 1's sit target,
  // none with sitter 2's. Severity: low (LSsit moves each avatar to its pose after the
  // sit; only where the avatar lands first differs). Fix: answer a new 90190 with one's
  // own (e.g. a reply flag), or re-announce on CHANGED_LINK / inventory change. Keeps
  // the 90190 / 90180 protocol (only LSsittarget-add listens to 90190).
  it('scripts added in link order take sitter 1 and sitter 2', async () => {
    const f = await threeSeats()
    for (const s of ['LSsit', 'LSsit 1', 'LSsit 2']) f.script(s).start()
    f.settle(5_000)
    f.script('LSsittarget-add', 3).start() // prim 3 first
    f.settle(1_000)
    f.script('LSsittarget-add', 4).start() // then prim 4
    f.settle(1_000)
    f.setNotecard('LSpos', CARD3) // the sit scripts read it again and send 90180
    f.settle(5_000)
    expect(f.prims[2]!.params.sitTarget.offset.x).toBeCloseTo(1, 3)
    expect(f.prims[3]!.params.sitTarget.offset.x).toBeCloseTo(2, 3)
  })

  it('scripts added in reverse link order work', async () => {
    const f = await threeSeats()
    for (const s of ['LSsit', 'LSsit 1', 'LSsit 2']) f.script(s).start()
    f.settle(5_000)
    f.script('LSsittarget-add', 4).start() // prim 4 first
    f.settle(1_000)
    f.script('LSsittarget-add', 3).start()
    f.settle(1_000)
    f.setNotecard('LSpos', CARD3)
    f.settle(5_000)
    expect(f.prims[2]!.params.sitTarget.offset.x).toBeCloseTo(1, 3)
    expect(f.prims[3]!.params.sitTarget.offset.x).toBeCloseTo(2, 3)
  })
})

describe('LuaSitter1 LSsittarget-add', () => {
  const sources = {
    ...LS1_SCRIPTS,
    'LSsittarget-add': LS1 + 'LSsittarget-add.luau',
    'Sittarget-Add': REPO + 'Archive (Original AVSitter Source)/AVsitter1/Sittarget-Add.lsl',
  }

  const CARD3 = [0, 1, 2].map((i) => `SITTER ${i}\nPOSE Sit|anim1\n{Sit}<${i},0,0.5><0,0,0>`).join('\n')
  async function threeSeats(add: [string, string]) {
    const f = await buildFurniture({
      sources,
      scripts: ['LSsit', 'LSsit 1', 'LSsit 2'],
      childScripts: { 3: [add[0]], 4: [add[1]] },
      prims: 4,
      notecards: { LSpos: CARD3 },
      animations: ['anim1'],
    })
    return f
  }

  // FIXED (LuaSitter only, low): when every script starts at once (Reset Scripts on the
  // object, or a fresh install with the scripts running), the LSsit copies read LSpos with
  // GetNotecardLineSync in their first event and send 90180 before the LSsittarget-add
  // scripts have heard each other's 90190, so the 90180 was ignored and the placeholder sit
  // target <0,0,0.01> stayed until the notecard was read again. LSsittarget-add now
  // remembers the last 90180 of each sitter and applies it again when the list of prims
  // changes.
  it('all scripts started at once: prim 3 takes sitter 1, prim 4 sitter 2 (BUG: 90180 arrives before the 90190 announcements)', async () => {
    const f = await threeSeats(['LSsittarget-add', 'LSsittarget-add'])
    f.start()
    f.settle(5_000)
    // the sit scripts read LSpos at once (GetNotecardLineSync) and send 90180 before the
    // LSsittarget-add scripts have announced themselves
    const order = f.linked().filter((m) => m.num === 90180 || m.num === 90190).map((m) => m.num)
    expect(order.indexOf(90180)).toBeLessThan(order.indexOf(90190))
    expect(f.prims[2]!.params.sitTarget.offset.x).toBeCloseTo(1, 3)
    expect(f.prims[3]!.params.sitTarget.offset.x).toBeCloseTo(2, 3)
  })

  it('one script reset later: after the notecard is read again both prims are right (no duplicate entry)', async () => {
    const f = await threeSeats(['LSsittarget-add', 'LSsittarget-add'])
    f.start()
    f.settle(5_000)
    f.script('LSsittarget-add', 3).reset()
    f.settle(1_000)
    f.setNotecard('LSpos', CARD3)
    f.settle(5_000)
    expect(f.prims[2]!.params.sitTarget.offset.x).toBeCloseTo(1, 3)
    expect(f.prims[3]!.params.sitTarget.offset.x).toBeCloseTo(2, 3)
  })

  // KNOWN LIMIT (pre-existing, upstream Sittarget-Add.lsl too; documented in the
  // LSsittarget-add header, not fixed): a LuaSitter copy relies on the other prims answering
  // its announcement. An original LSL Sittarget-Add never answers, so a LuaSitter copy started
  // after it (link order) only knows itself, takes index 0 and so sitter 1's sit target, like
  // the LSL prim. The header says to replace every Sittarget-Add, or reset the LSL copies
  // after the Lua ones. Severity: low (mixing LSL and LuaSitter copies in one object is
  // unlikely; LSsit moves the avatar to its pose after sitting). Compatibility: none.
  it.fails('an LSL Sittarget-Add started first, a LuaSitter copy after it: prim 4 takes sitter 2 (BUG: it takes sitter 1)', async () => {
    const f = await threeSeats(['Sittarget-Add', 'LSsittarget-add'])
    for (const s of ['LSsit', 'LSsit 1', 'LSsit 2']) f.script(s).start()
    f.settle(5_000)
    f.script('Sittarget-Add').start()
    f.settle(1_000)
    f.script('LSsittarget-add', 4).start()
    f.settle(1_000)
    f.setNotecard('LSpos', CARD3)
    f.settle(5_000)
    expect(f.prims[2]!.params.sitTarget.offset.x).toBeCloseTo(1, 3)
    expect(f.prims[3]!.params.sitTarget.offset.x).toBeCloseTo(2, 3)
  })
})

describe('LuaSitter1: LSsittarget-add and a 90180 heard early', () => {
  const CARD3 = [0, 1, 2].map((i) => `SITTER ${i}\nPOSE Sit|anim1\n{Sit}<${i},0,0.5><0,0,0>`).join('\n')
  async function started(sitters: number, prims: Record<number, string[]>, nprims: number) {
    const f = await buildFurniture({
      sources: SOURCES.ls,
      scripts: ['LSsit', ...Array.from({ length: sitters - 1 }, (_, i) => `LSsit ${i + 1}`)],
      childScripts: prims,
      prims: nprims,
      notecards: { LSpos: CARD3 },
      animations: ['anim1'],
    })
    f.start()
    f.settle(5_000)
    return f
  }

  it('started together, then the notecard edited: the prims follow the new positions', async () => {
    const f = await started(3, { 3: ['LSsittarget-add'], 4: ['LSsittarget-add'] }, 4)
    expect(f.prims[2]!.params.sitTarget.offset.x).toBeCloseTo(1, 3)
    expect(f.prims[3]!.params.sitTarget.offset.x).toBeCloseTo(2, 3)
    f.setNotecard('LSpos', CARD3.replace('<1,0,0.5>', '<1.5,0,0.5>').replace('<2,0,0.5>', '<2.5,0,0.5>'))
    f.settle(5_000)
    expect(f.prims[2]!.params.sitTarget.offset.x).toBeCloseTo(1.5, 3)
    expect(f.prims[3]!.params.sitTarget.offset.x).toBeCloseTo(2.5, 3)
  })

  it('a prim beyond the last sitter keeps its placeholder sit target', async () => {
    const f = await started(2, { 3: ['LSsittarget-add'], 4: ['LSsittarget-add'] }, 4)
    expect(f.prims[2]!.params.sitTarget.offset.x).toBeCloseTo(1, 3)
    expect(f.prims[3]!.params.sitTarget.offset.x).toBeCloseTo(0, 3)
    expect(f.prims[3]!.params.sitTarget.offset.z).toBeCloseTo(0.01, 3)
  })

  it('a copy reset later announces itself again: no prim moves to another sitter', async () => {
    const f = await started(3, { 3: ['LSsittarget-add'], 4: ['LSsittarget-add'] }, 4)
    f.script('LSsittarget-add', 4).reset()
    f.settle(2_000)
    // the other prim, answering the new announcement, keeps its own sitter
    expect(f.prims[2]!.params.sitTarget.offset.x).toBeCloseTo(1, 3)
    f.script('LSsit 2').reset()
    f.settle(3_000)
    expect(f.prims[2]!.params.sitTarget.offset.x).toBeCloseTo(1, 3)
    expect(f.prims[3]!.params.sitTarget.offset.x).toBeCloseTo(2, 3)
  })
})

describe('LuaSitter1: LSsittarget-add when its sitter number changes', () => {
  const card = (n: number) => Array.from({ length: n }, (_, i) => `SITTER ${i}\nPOSE Sit|anim1\n{Sit}<${i},0,0.5><0,0,0>`).join('\n')
  async function seats(sitters: number) {
    const f = await buildFurniture({
      sources: SOURCES.ls,
      scripts: ['LSsit', ...Array.from({ length: sitters - 1 }, (_, i) => `LSsit ${i + 1}`)],
      childScripts: { 3: ['LSsittarget-add'], 4: ['LSsittarget-add'] },
      prims: 4,
      notecards: { LSpos: card(sitters) },
      animations: ['anim1'],
    })
    for (const s of ['LSsit', ...Array.from({ length: sitters - 1 }, (_, i) => `LSsit ${i + 1}`)]) f.script(s).start()
    f.settle(5_000)
    // prim 4 is added first: it is sitter 1 and takes sitter 1's sit target
    f.script('LSsittarget-add', 4).start()
    f.settle(1_000)
    f.setNotecard('LSpos', card(sitters))
    f.settle(5_000)
    expect(f.prims[3]!.params.sitTarget.offset.x).toBeCloseTo(1, 3)
    return f
  }
  const target = (f: Furniture, link: number) => f.prims[link - 1]!.params.sitTarget.offset

  it('two sitters: prim 3 added later makes prim 4 sitter 2, which does not exist; prim 4 goes back to the placeholder', async () => {
    const f = await seats(2)
    f.script('LSsittarget-add', 3).start()
    f.settle(1_000)
    expect(target(f, 4).x).toBeCloseTo(0, 3)
    expect(target(f, 4).z).toBeCloseTo(0.01, 3)
    // read again: prim 3 takes sitter 1's sit target, prim 4 keeps the placeholder
    f.setNotecard('LSpos', card(2))
    f.settle(5_000)
    expect(target(f, 3).x).toBeCloseTo(1, 3)
    expect(target(f, 4).x).toBeCloseTo(0, 3)
    expect(target(f, 4).z).toBeCloseTo(0.01, 3)
  })

  it('three sitters: prim 4 takes the remembered sit target of sitter 2 at once', async () => {
    const f = await seats(3)
    f.script('LSsittarget-add', 3).start()
    f.settle(1_000)
    expect(target(f, 4).x).toBeCloseTo(2, 3)
  })

  it('a copy reset takes its sit target again at once (LSsit answers its announcement)', async () => {
    const f = await seats(2)
    f.script('LSsittarget-add', 4).reset()
    f.settle(1_000)
    f.setNotecard('LSpos', card(2))
    f.settle(5_000)
    expect(target(f, 4).x).toBeCloseTo(1, 3)
    f.script('LSsittarget-add', 4).reset()
    f.settle(1_000)
    // FIX: AVsitter1's Sittarget-Add kept the placeholder until the next notecard read;
    // LSsit now answers the reset copy's 90190 announcement with its 90180
    expect(target(f, 4).x).toBeCloseTo(1, 3)
  })
})
