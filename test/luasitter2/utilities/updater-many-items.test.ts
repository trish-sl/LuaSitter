// Updates with many items: searches and answers split under the 1024-byte chat limit and merged, props
// repeated in every part, with LS-update-sender and with the original LSL sender.
import { describe, it, expect } from 'vitest'
import { loadLinkset, makeInventoryItem, InventoryType } from '@rezless/vitest'
import path from 'node:path'
import { buildFurniture, INERT, LS2_SCRIPTS, OWNER, REGION, REPO } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { ARCHIVE, type Item, names, owner, PIN, RECEIVER } from './_helpers.js'

const LSL_RECEIVER = ARCHIVE + 'Utilities/Updater/update-receiver.lsl'

const enc = new TextEncoder()

const animation = (name: string, key: string) => makeInventoryItem({ name, type: InventoryType.ANIMATION, key, creator: OWNER })

const notecard = (name: string, key: string, lines: string[]) =>
  makeInventoryItem({ name, type: InventoryType.NOTECARD, key, notecardLines: lines, creator: OWNER })

/** A sender object at the furniture: `scripts` by source (the first one is started), and items. */
async function sender(f: Furniture, scripts: Record<string, string | typeof INERT>, items: Item[]) {
  const l = await loadLinkset({
    world: f.world, region: REGION, owner: OWNER, position: { x: 128, y: 128, z: 25 },
    prims: [{
      name: 'Sender',
      scripts: Object.entries(scripts).map(([name, source]) => ({ name, source: typeof source === 'string' ? path.normalize(source) : source })),
      inventory: items,
    }],
  })
  const s = l.scripts[Object.keys(scripts)[0]!]!
  s.start()
  f.settle(1_000)
  const told = () => s.chat.filter((c) => c.channel === 0).map((c) => c.text)
  return { l, s, told }
}

/** Furniture with 30 animations, a prop and an old LSpos; the same animations and prop and a new LSpos for the sender. */
async function bigFurniture(receiver: string) {
  const anims: string[] = []
  for (let i = 10; i < 40; i++) anims.push(`anim number ${i}`)
  const f = await buildFurniture({
    sources: { ...LS2_SCRIPTS, [RECEIVER]: receiver },
    scripts: [RECEIVER],
    animations: anims,
    notecards: { LSpos: 'SITTER 0\nPOSE Old|anim number 10' },
    objects: { ball: [] },
  })
  f.start()
  const ballKey = f.prims[0]!.inventory.find((i) => i.name === 'ball')!.key
  const items = [
    ...anims.map((n) => animation(n, f.itemKey(n))),
    makeInventoryItem({ name: 'ball', type: InventoryType.OBJECT, key: ballKey, creator: OWNER }),
    notecard('LSpos', '44444444-0000-0000-0000-0000000000c1', ['SITTER 0', 'POSE New|anim number 10']),
  ]
  return { f, items }
}

/** A sender object at the furniture (or `dx` m east): the sender script, scripts by source, and items. */
async function senderNear(f: Furniture, opts: { dx?: number; scripts?: Record<string, string | typeof INERT>; items?: Item[] } = {}) {
  const scripts = [{ name: 'LS-update-sender', source: path.normalize(LS2_SCRIPTS['LS-update-sender']!) as string | typeof INERT }]
  for (const [name, source] of Object.entries(opts.scripts ?? {})) {
    scripts.push({ name, source: typeof source === 'string' ? path.normalize(source) : source })
  }
  const l = await loadLinkset({
    world: f.world, region: REGION, owner: OWNER, position: { x: 128 + (opts.dx ?? 0), y: 128, z: 25 },
    prims: [{ name: 'Sender', scripts, inventory: opts.items ?? [] }],
  })
  const s = l.scripts['LS-update-sender']!
  s.start()
  f.settle(1_000)
  const touch = () => {
    l.linkset.touch(1, { avatar: owner })
    f.settle(1_000)
  }
  const choose = (button: string, wait = 1_000) => {
    s.answerDialog(button, { name: owner.name })
    f.settle(wait)
  }
  const told = () => s.chat.filter((c) => c.channel === 0).map((c) => c.text)
  return { l, s, touch, choose, told }
}

const bytes = (s: string) => Buffer.byteLength(s, 'utf8')

/** The receiver's OBJECT_HERE answers to one search said by an object (no avatar chat limit). */
async function answersTo(f: Furniture, items: string[]) {
  const search = 'OBJECT_SEARCH|' + items.join('|')
  await sender(f, { asker: { source: `ll.RegionSay(${PIN}, ${JSON.stringify(search)})`, filename: 'asker.luau' } }, [])
  f.settle(1_000)
  return f.script(RECEIVER).chat.filter((c) => c.channel === PIN && c.text.startsWith('OBJECT_HERE')).map((c) => c.text)
}

/** Item names of one answer. */
const listed = (answer: string) => answer.split('|').slice(1).filter((_, i) => i % 2 === 0)

/** Prop names of `count` objects, each `len` characters. */
function props(count: number, len: number) {
  const objects: Record<string, string[]> = {}
  for (let i = 0; i < count; i++) objects[`prop ${String(i).padStart(2, '0')} `.padEnd(len, 'p')] = []
  return objects
}

const LSL_SENDER = REPO + 'Archive (Original AVSitter Source)/AVsitter2/Utilities/Updater/update-sender.lsl'

let n = 0

describe('Update with many items', () => {
  const LSL_SENDER = ARCHIVE + 'Utilities/Updater/update-sender.lsl'

  it('LS-update-sender asks in parts whose answers fit, and merges the answers of the original LSL receiver', async () => {
    const { f, items } = await bigFurniture(LSL_RECEIVER)
    const u = await sender(f, { 'LS-update-sender': LS2_SCRIPTS['LS-update-sender']!, [RECEIVER]: LS2_SCRIPTS[RECEIVER]! }, items)
    u.l.linkset.touch(1, { avatar: owner })
    f.settle(1_000)
    u.s.answerDialog('Update', { name: owner.name })
    f.settle(20_000)
    const searches = new Set(u.s.chat.filter((c) => c.channel === PIN && c.text.startsWith('OBJECT_SEARCH')).map((c) => c.text))
    expect(searches.size).toBeGreaterThan(1)
    const answers = f.script(RECEIVER).chat.filter((c) => c.channel === PIN && c.text.startsWith('OBJECT_HERE')).map((c) => c.text)
    expect(new Set(answers).size).toBeGreaterThan(1) // the LSL receiver answers each search
    for (const a of answers) expect(enc.encode(a).length).toBeLessThanOrEqual(1024)
    // one prim, processed once: only the new LSpos (and the receiver, which drops the objects, and the prop again)
    expect(u.told()).toContain('Found 1 prims...')
    const sent = u.told().filter((t) => t.startsWith('Sending: ')).map((t) => t.replace(/ to .*$/, ''))
    expect(sent.sort()).toEqual(['Sending: LSpos', `Sending: ${RECEIVER}`, 'Sending: ball'].sort())
    expect(names(f)).toContain('ball')
  })

  it('LS-update-receiver splits an answer that does not fit; the original LSL sender then keeps the prop', async () => {
    const { f, items } = await bigFurniture(LS2_SCRIPTS[RECEIVER]!)
    const u = await sender(f, { 'update-sender': LSL_SENDER, [RECEIVER]: LS2_SCRIPTS[RECEIVER]! }, items)
    u.l.linkset.touch(1, { avatar: owner })
    f.settle(20_000)
    // the LSL sender asks once; the answer (32 items with their keys) is split
    const answers = f.script(RECEIVER).chat.filter((c) => c.channel === PIN && c.text.startsWith('OBJECT_HERE')).map((c) => c.text)
    expect(answers.length).toBeGreaterThan(1)
    for (const a of answers) {
      expect(enc.encode(a).length).toBeLessThanOrEqual(1024)
      expect(a).toContain(`|ball|`) // every part repeats the objects
    }
    expect(answers.filter((a) => a.includes('|LSpos|'))).toHaveLength(1)
    // the LSL sender takes each part for another prim; LSpos is sent once and the prop is still there
    expect(u.told().filter((t) => t.startsWith('Sending: LSpos'))).toHaveLength(1)
    expect(u.told().filter((t) => t.startsWith('Sending: anim'))).toEqual([])
    expect(names(f)).toContain('ball')
  })

  it('an answer that fits is one message, as before', async () => {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], animations: ['anim1'], notecards: { LSpos: 'SITTER 0' } })
    f.start()
    f.say(owner, PIN, 'OBJECT_SEARCH|LSpos|anim1|missing')
    f.settle(1_000)
    expect(f.script(RECEIVER).chat.filter((c) => c.channel === PIN).map((c) => c.text))
      .toEqual([`OBJECT_HERE|LSpos|${f.itemKey('LSpos')}|anim1|${f.itemKey('anim1')}`])
  })

  it('too many objects to repeat in every part: the answer is split like the other items', async () => {
    const objects: Record<string, string[]> = {}
    for (let i = 10; i < 40; i++) objects[`a prop object number ${i}`] = []
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], objects })
    f.start()
    // asked by an object (an avatar's chat line is shorter)
    const search = 'OBJECT_SEARCH|' + Object.keys(objects).join('|')
    await sender(f, { asker: { source: `ll.RegionSay(${PIN}, ${JSON.stringify(search)})`, filename: 'asker.luau' } }, [])
    f.settle(1_000)
    const answers = f.script(RECEIVER).chat.filter((c) => c.channel === PIN).map((c) => c.text)
    expect(answers.length).toBeGreaterThan(1)
    for (const a of answers) expect(enc.encode(a).length).toBeLessThanOrEqual(1024)
    const listed = answers.flatMap((a) => a.split('|').slice(1).filter((_, i) => i % 2 === 0))
    expect(listed.sort()).toEqual(Object.keys(objects).sort())
  })
})

// Update
describe('LS-update-sender Update with many items', () => {
  // FIXED (upstream bug): the sender asked for all its items in ONE chat message,
  // "OBJECT_SEARCH|item|item|...", cut at 1024 bytes, so with many items those whose
  // names fell after the cut were never updated. It now asks in several messages, each
  // small enough that its answer fits in one chat message.
  it('updates an item listed after 1024 bytes of item names (the OBJECT_SEARCH is split)', async () => {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], notecards: { LSpos: 'SITTER 0\nPOSE Old|anim1' } })
    f.start()
    const anims: Item[] = []
    for (let i = 10; i < 50; i++) anims.push(animation(`A long animation name number ${i}`, `55555555-0000-0000-0000-0000000000${i}`))
    // "LSpos" sorts after the animations ("A long ...")
    const u = await senderNear(f, { items: [...anims, notecard('LSpos', '44444444-0000-0000-0000-0000000000b1', ['SITTER 0', 'POSE New|anim1'])] })
    const searches = () => u.s.chat.filter((c) => c.channel === PIN && c.text.startsWith('OBJECT_SEARCH')).map((c) => c.text)
    u.touch()
    u.choose('Update', 15_000)
    expect(new Set(searches()).size).toBeGreaterThan(1) // several requests...
    for (const t of searches()) expect(new TextEncoder().encode(t).length).toBeLessThanOrEqual(1024)
    expect(u.told().some((t) => t.startsWith('Sending: LSpos to '))).toBe(true) // ...so LSpos is sent
  })

  // FIXED (upstream bug): the receiver answered with every item found as ONE message
  // "OBJECT_HERE|name|key|...", cut at 1024 bytes with ~25 matching items. Now
  // LS-update-sender asks in searches whose answers fit, LS-update-receiver splits an
  // answer that does not fit (with the LSL sender: see below), and
  // LS-update-sender merges the answers of one prim.
  it('updates an item whose answer comes after 1024 bytes (no OBJECT_HERE answer is cut)', async () => {
    const anims: string[] = []
    for (let i = 10; i < 40; i++) anims.push(`a${i}`)
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], animations: anims, notecards: { LSpos: 'SITTER 0\nPOSE Old|a10' } })
    f.start()
    // the same 30 animations (same keys) and a newer LSpos: the answer lists 31 items with
    // their keys, about 1300 bytes, and LSpos comes after the animations
    const same = anims.map((n) => animation(n, f.itemKey(n)))
    const u = await senderNear(f, { items: [...same, notecard('LSpos', '44444444-0000-0000-0000-0000000000b2', ['SITTER 0', 'POSE New|a10'])] })
    u.touch()
    u.choose('Update', 15_000)
    const answers = f.script(RECEIVER).chat.filter((c) => c.channel === PIN && c.text.startsWith('OBJECT_HERE')).map((c) => c.text)
    for (const a of answers) expect(new TextEncoder().encode(a).length).toBeLessThanOrEqual(1024)
    expect(answers.some((a) => a.includes('|LSpos|'))).toBe(true)
    expect(u.told().filter((t) => t.startsWith('Sending: LSpos to '))).toHaveLength(1)
    // nothing unchanged is sent again
    expect(u.told().filter((t) => t.startsWith('Sending: a'))).toEqual([])
  })

  it('the original LSL sender updates furniture carrying the LuaSitter receiver', async () => {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], notecards: { LSpos: 'SITTER 0\nPOSE Old|anim1' }, placeholders: ['[LS]select'] })
    f.start()
    const l = await loadLinkset({
      world: f.world, region: REGION, owner: OWNER, position: { x: 128, y: 128, z: 25 },
      prims: [{
        name: 'Sender',
        scripts: [
          { name: 'update-sender', source: path.normalize(ARCHIVE + 'Utilities/Updater/update-sender.lsl') },
          { name: '[LS]select', source: INERT },
          { name: RECEIVER, source: path.normalize(LS2_SCRIPTS[RECEIVER]!) },
        ],
      }],
    })
    const s = l.scripts['update-sender']!
    s.start()
    f.settle(1_000)
    l.linkset.touch(1, { avatar: owner })
    f.settle(20_000)
    const told = s.chat.filter((c) => c.channel === 0).map((c) => c.text)
    expect(told.some((t) => t.startsWith('Sending: [LS]select'))).toBe(true)
    expect(f.prims[0]!.inventory.find((i) => i.name === '[LS]select')!.script!.running).toBe(true)
  })
})

// LS-update-receiver repeats the objects (props) in every part of a split OBJECT_HERE answer while
// they leave room for the longest other item, so the original LSL update-sender (which takes each
// part for another prim and, when it reloads the receiver with start parameter -1, resends only the
// props of that part) keeps every prop. Edge cases: the exact boundary, objects that cannot be
// repeated, a changed prop, and LS-update-sender with repeated objects (merged, each item sent once).
describe('util: split OBJECT_HERE answers repeat the props', () => {
  it('many props: every part lists every prop, fits in 1024 bytes, and every other item is listed once', async () => {
    const objects = props(14, 23)
    const anims: string[] = []
    for (let i = 10; i < 30; i++) anims.push(`anim number ${i}`)
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], objects, animations: anims })
    f.start()
    const answers = await answersTo(f, [...Object.keys(objects), ...anims])
    expect(answers.length).toBeGreaterThan(1)
    for (const a of answers) {
      expect(bytes(a)).toBeLessThanOrEqual(1024)
      for (const o of Object.keys(objects)) expect(listed(a)).toContain(o)
    }
    const others = answers.flatMap((a) => listed(a).filter((n) => !(n in objects)))
    expect(others.sort()).toEqual([...anims].sort())
  })

  // OBJECT_HERE (11) + per prop "|name|key" (1 + 50 + 1 + 36 = 88) * 11 = 979; the longest other
  // item "|name|key" is 1 + n + 1 + 36: n = 7 makes 979 + 45 = 1024 (props repeated), n = 8 is 1025
  for (const [n, repeated] of [[7, true], [8, false]] as const) {
    it(`props + longest other item = ${979 + 38 + n} bytes: props ${repeated ? 'repeated in every part' : 'split as the other items'}`, async () => {
      const objects = props(11, 50)
      const anims: string[] = []
      for (let i = 0; i < 10; i++) anims.push(`a${i}`.padEnd(i === 0 ? n : 3, 'x'))
      const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], objects, animations: anims })
      f.start()
      const answers = await answersTo(f, [...Object.keys(objects), ...anims])
      expect(answers.length).toBeGreaterThan(1)
      for (const a of answers) expect(bytes(a)).toBeLessThanOrEqual(1024)
      const all = answers.flatMap(listed)
      for (const o of Object.keys(objects)) expect(all.filter((x) => x === o)).toHaveLength(repeated ? answers.length : 1)
      for (const a of anims) expect(all.filter((x) => x === a)).toHaveLength(1)
    })
  }

  it('props that alone do not fit in one message: split, each item listed once, every message within 1024 bytes', async () => {
    const objects = props(13, 63)
    const anims = ['anim one', 'anim two']
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], objects, animations: anims })
    f.start()
    const answers = await answersTo(f, [...Object.keys(objects), ...anims])
    expect(answers.length).toBe(2)
    for (const a of answers) expect(bytes(a)).toBeLessThanOrEqual(1024)
    const all = answers.flatMap(listed)
    expect([...all].sort()).toEqual([...Object.keys(objects), ...anims].sort())
  })

  it('an answer that fits is still one message, as upstream', async () => {
    const objects = props(3, 20)
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], objects, animations: ['a1', 'a2'] })
    f.start()
    const answers = await answersTo(f, [...Object.keys(objects), 'a1', 'a2', 'not here'])
    expect(answers).toHaveLength(1)
    expect([...listed(answers[0]!)].sort()).toEqual([...Object.keys(objects), 'a1', 'a2'].sort())
  })
})

describe('util: updates with many props', () => {
  function setup(changedProp: boolean) {
    const objects = props(14, 23)
    const anims: string[] = []
    for (let i = 10; i < 20; i++) anims.push(`anim number ${i}`)
    return { objects, anims, changed: Object.keys(objects)[changedProp ? 13 : 0]! }
  }
  async function run(senderName: 'update-sender' | 'LS-update-sender', changedProp: boolean) {
    const { objects, anims, changed } = setup(changedProp)
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], objects, animations: anims, notecards: { LSpos: 'SITTER 0' } })
    f.start()
    const inv = f.prims[0]!.inventory
    const items = [
      ...inv.filter((i) => i.type === InventoryType.OBJECT).map((i) => makeInventoryItem({
        name: i.name, type: InventoryType.OBJECT, creator: OWNER,
        key: changedProp && i.name === changed ? '44444444-0000-0000-0000-0000000000e9' : i.key,
      })),
      ...anims.map((n) => makeInventoryItem({ name: n, type: InventoryType.ANIMATION, key: f.itemKey(n), creator: OWNER })),
      makeInventoryItem({ name: 'LSpos', type: InventoryType.NOTECARD, key: '44444444-0000-0000-0000-0000000000e1', notecardLines: ['SITTER 1'], creator: OWNER }),
    ]
    const src = senderName === 'update-sender' ? LSL_SENDER : LS2_SCRIPTS['LS-update-sender']!
    const u = await sender(f, { [senderName]: src, [RECEIVER]: LS2_SCRIPTS[RECEIVER]! }, items)
    u.l.linkset.touch(1, { avatar: owner })
    f.settle(1_000)
    if (senderName === 'LS-update-sender') u.s.answerDialog('Update', { name: owner.name })
    f.settle(30_000)
    return { f, u, objects, changed }
  }

  it('LSL sender, the LSpos and one prop changed: every prop kept once, the changed prop is the new one', async () => {
    const { f, objects, changed } = await run('update-sender', true)
    for (const o of Object.keys(objects)) expect(names(f).filter((n) => n === o)).toHaveLength(1)
    expect(f.prims[0]!.inventory.find((i) => i.name === changed)!.key).toBe('44444444-0000-0000-0000-0000000000e9')
    expect(names(f).filter((n) => /^prop .* \d+$/.test(n) && !(n in objects))).toEqual([]) // no "name 1" copies
  })

  it('LS-update-sender with repeated props in the answers: one prim, each prop kept once, the LSpos sent once', async () => {
    const { f, u, objects } = await run('LS-update-sender', false)
    expect(u.told()).toContain('Found 1 prims...')
    for (const o of Object.keys(objects)) expect(names(f).filter((n) => n === o)).toHaveLength(1)
    expect(u.told().filter((t) => t.startsWith('Sending: LSpos'))).toHaveLength(1)
  })
})

describe('LS-update-receiver answers at the chat limit', () => {
  const bytes = (s: string) => enc.encode(s).length

  /** The receiver's answers to a search said by an object (no avatar chat limit). */
  async function answersTo(f: Furniture, items: string[]) {
    const search = 'OBJECT_SEARCH|' + items.join('|')
    await sender(f, { asker: { source: `ll.RegionSay(${PIN}, ${JSON.stringify(search)})`, filename: 'asker.luau' } }, [])
    f.settle(1_000)
    return f.script(RECEIVER).chat.filter((c) => c.channel === PIN).map((c) => c.text)
  }

  /** Item names listed in the answers. */
  const listed = (answers: string[]) => answers.flatMap((a) => a.split('|').slice(1).filter((_, i) => i % 2 === 0))

  // OBJECT_HERE (11 bytes) + n * (1 + name + 1 + 36): 12 items of 45-byte names = 1007 bytes;
  // the last name is lengthened to reach exactly 1024, then 1025
  for (const extra of [17, 18]) {
    it(`an answer of ${1007 + extra} bytes: every item listed, each message within 1024 bytes`, async () => {
      const anims: string[] = []
      for (let i = 0; i < 12; i++) anims.push(`a${String(i).padStart(2, '0')}`.padEnd(45 + (i === 11 ? extra : 0), 'x'))
      const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], animations: anims })
      f.start()
      const answers = await answersTo(f, anims)
      expect(answers.length).toBe(extra === 17 ? 1 : 2)
      for (const a of answers) expect(bytes(a)).toBeLessThanOrEqual(1024)
      expect(listed(answers).sort()).toEqual([...anims].sort())
    })
  }

  // (Second Life inventory names are printable ASCII, at most 63 characters: rezless strips
  // other characters too, so Unicode item names cannot happen here.)
  it('LS-update-sender with 30 items of 63-character names: every message fits, one prim, only the changed item and the receiver sent', async () => {
    const anims: string[] = []
    for (let i = 10; i < 40; i++) anims.push(`anim ${i} `.padEnd(63, 'x'))
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], animations: anims, notecards: { LSpos: 'SITTER 0' } })
    f.start()
    const items = [
      ...anims.map((n) => makeInventoryItem({ name: n, type: InventoryType.ANIMATION, key: f.itemKey(n), creator: OWNER })),
      makeInventoryItem({ name: 'LSpos', type: InventoryType.NOTECARD, key: '44444444-0000-0000-0000-0000000000d1', notecardLines: ['SITTER 1'], creator: OWNER }),
    ]
    const u = await sender(f, { 'LS-update-sender': LS2_SCRIPTS['LS-update-sender']!, [RECEIVER]: LS2_SCRIPTS[RECEIVER]! }, items)
    u.l.linkset.touch(1, { avatar: owner })
    f.settle(1_000)
    u.s.answerDialog('Update', { name: owner.name })
    f.settle(20_000)
    for (const c of u.s.chat.filter((c) => c.channel === PIN)) expect(bytes(c.text)).toBeLessThanOrEqual(1024)
    const answers = f.script(RECEIVER).chat.filter((c) => c.channel === PIN && c.text.startsWith('OBJECT_HERE')).map((c) => c.text)
    for (const a of answers) expect(bytes(a)).toBeLessThanOrEqual(1024)
    expect(u.told()).toContain('Found 1 prims...')
    expect(u.told().filter((t) => t.startsWith('Sending: ')).map((t) => t.replace(/ to .*$/, '')).sort()).toEqual(['Sending: LSpos', `Sending: ${RECEIVER}`].sort())
  })

  it('LS-update-sender merges the answers of a prim with many props (objects split too) and keeps every prop', async () => {
    const objects: Record<string, string[]> = {}
    for (let i = 10; i < 24; i++) objects[`a prop object number ${i}`] = []
    const anims: string[] = []
    for (let i = 10; i < 30; i++) anims.push(`anim number ${i}`)
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], objects, animations: anims, notecards: { LSpos: 'SITTER 0' } })
    f.start()
    const inv = f.prims[0]!.inventory
    const items = [
      ...inv.filter((i) => i.type === InventoryType.OBJECT).map((i) => makeInventoryItem({ name: i.name, type: InventoryType.OBJECT, key: i.key, creator: OWNER })),
      ...anims.map((n) => makeInventoryItem({ name: n, type: InventoryType.ANIMATION, key: f.itemKey(n), creator: OWNER })),
      makeInventoryItem({ name: 'LSpos', type: InventoryType.NOTECARD, key: '44444444-0000-0000-0000-0000000000d2', notecardLines: ['SITTER 1'], creator: OWNER }),
    ]
    const u = await sender(f, { 'LS-update-sender': LS2_SCRIPTS['LS-update-sender']!, [RECEIVER]: LS2_SCRIPTS[RECEIVER]! }, items)
    u.l.linkset.touch(1, { avatar: owner })
    f.settle(1_000)
    u.s.answerDialog('Update', { name: owner.name })
    f.settle(30_000)
    expect(u.told()).toContain('Found 1 prims...')
    for (const o of Object.keys(objects)) expect(names(f)).toContain(o)
  })
})

describe('the original LSL sender with a split OBJECT_HERE', () => {
  // FIXED: LS-update-receiver repeated the objects in every part only while they took <= 512
  // bytes (CHAT_MAX // 2); with more props (here 14, ~840 bytes) they were split like the other
  // items, and the original LSL sender (which takes each part for another prim and resends only
  // the props listed in the part it reloads the receiver from, start parameter -1 deleting all
  // objects) deleted the props of the other part. The objects are now repeated in every part
  // while they leave room for the longest other item. Remaining limit (documented): when the
  // objects alone do not fit in one message, the LSL sender can still delete some.
  it('many props split over two parts: an Update with the LSL sender keeps every prop', async () => {
    const objects: Record<string, string[]> = {}
    for (let i = 10; i < 24; i++) objects[`a prop object number ${i}`] = []
    const anims: string[] = []
    for (let i = 10; i < 20; i++) anims.push(`anim number ${i}`)
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], objects, animations: anims, notecards: { LSpos: 'SITTER 0' } })
    f.start()
    const inv = f.prims[0]!.inventory
    const items = [
      ...inv.filter((i) => i.type === InventoryType.OBJECT).map((i) => makeInventoryItem({ name: i.name, type: InventoryType.OBJECT, key: i.key, creator: OWNER })),
      ...anims.map((n) => makeInventoryItem({ name: n, type: InventoryType.ANIMATION, key: f.itemKey(n), creator: OWNER })),
      makeInventoryItem({ name: 'LSpos', type: InventoryType.NOTECARD, key: '44444444-0000-0000-0000-0000000000d3', notecardLines: ['SITTER 1'], creator: OWNER }),
    ]
    const u = await sender(f, { 'update-sender': LSL_SENDER, [RECEIVER]: LS2_SCRIPTS[RECEIVER]! }, items)
    u.l.linkset.touch(1, { avatar: owner })
    f.settle(25_000)
    const answers = f.script(RECEIVER).chat.filter((c) => c.channel === PIN && c.text.startsWith('OBJECT_HERE')).map((c) => c.text)
    expect(answers.length).toBeGreaterThan(1) // split
    expect(u.told().filter((t) => t.startsWith('Sending: LSpos'))).toHaveLength(1)
    for (const o of Object.keys(objects)) expect(names(f)).toContain(o)
  })
})
