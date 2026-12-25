// Update and the props (objects): props that are only in the furniture are kept, changed ones are replaced,
// with every mix of LSL and LuaSitter receivers, and when the receiver stops answering.
import { describe, it, expect } from 'vitest'
import { addScript, makeInventoryItem, InventoryType } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { ARCHIVE, CARD, furniture, names, owner, PIN, RECEIVER, senderNear } from './_helpers.js'

const LSL_RECEIVER = ARCHIVE + 'Utilities/Updater/update-receiver.lsl'
const LS_RECEIVER = LS2_SCRIPTS[RECEIVER]!

const newKey = (n: number) => `44444444-0000-0000-0000-0000000001${String(n).padStart(2, '0')}`
const prop = (name: string, key: string) => makeInventoryItem({ name, type: InventoryType.OBJECT, key, creator: OWNER })
const card = () => makeInventoryItem({
  name: 'LSpos', type: InventoryType.NOTECARD, key: newKey(99), notecardLines: ['SITTER 0', 'POSE New|anim1'], creator: OWNER,
})
const keyOf = (f: Furniture, name: string) => f.prims[0]!.inventory.find((i) => i.name === name)?.key
const props = (f: Furniture) => f.prims[0]!.inventory.filter((i) => i.type === InventoryType.OBJECT).map((i) => i.name).sort()
const sent = (told: string[]) => told.filter((t) => t.startsWith('Sending: ')).map((t) => t.replace(/^Sending: (.*) to .*$/, '$1')).sort()

/** Furniture with a receiver made for the test (Luau source). */
async function withStub(source: string) {
  const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [], notecards: { LSpos: CARD }, objects: { ball: [], rope: [] } })
  f.start()
  await addScript(f.prims[0]!, { name: RECEIVER, source: { source, filename: 'stub.luau' } })
  f.settle(1_000)
  return f
}

async function update(f: Furniture, opts: Parameters<typeof senderNear>[1], wait = 30_000) {
  const u = await senderNear(f, opts)
  u.touch()
  u.choose('Update', wait)
  return u
}

describe('Update keeps the props that are only in the furniture', () => {
  for (const lslReceiver of [false, true]) {
    it(`${lslReceiver ? 'LSL' : 'LuaSitter'} receiver in the furniture: the changed prop is replaced, the others are not touched`, async () => {
      const f = await furniture({ objects: { ball: [], chair: [], rope: [] }, lslReceiver })
      const rope = keyOf(f, 'rope')
      const u = await update(f, {
        scripts: { [RECEIVER]: LS_RECEIVER },
        items: [prop('ball', newKey(1)), prop('chair', keyOf(f, 'chair')!)], // no rope in the sender
      })
      expect(u.told()).toContain('Updates complete!')
      expect(props(f)).toEqual(['ball', 'chair', 'rope']) // no "ball 1"
      expect(keyOf(f, 'ball')).toBe(newKey(1))
      expect(keyOf(f, 'rope')).toBe(rope)
      expect(sent(u.told())).toEqual(['ball', RECEIVER])
    })
  }

  it('only a notecard changed: no prop is deleted or sent', async () => {
    const f = await furniture({ objects: { ball: [], rope: [] } })
    const u = await update(f, { scripts: { [RECEIVER]: LS_RECEIVER }, items: [card(), prop('ball', keyOf(f, 'ball')!)] })
    expect(props(f)).toEqual(['ball', 'rope'])
    expect(sent(u.told())).not.toContain('ball')
    expect(f.script(RECEIVER).callsOf('llRemoveInventory')).toEqual([])
  })

  it('no receiver in the sender: the LuaSitter receiver of the furniture replaces the prop', async () => {
    const f = await furniture({ objects: { ball: [], rope: [] } })
    const u = await update(f, { items: [prop('ball', newKey(2))] })
    expect(props(f)).toEqual(['ball', 'rope'])
    expect(keyOf(f, 'ball')).toBe(newKey(2))
    expect(sent(u.told())).toEqual(['ball'])
  })

  it('many props: named in messages that fit in chat, each replaced once', async () => {
    const all: string[] = []
    for (let i = 10; i < 50; i++) all.push(`a prop with a rather long name, number ${i}`)
    const f = await furniture({ objects: Object.fromEntries([...all, 'rope'].map((n) => [n, []])) })
    const u = await update(f, { scripts: { [RECEIVER]: LS_RECEIVER }, items: all.map((n, i) => prop(n, newKey(i + 10))) }, 60_000)
    const asked = u.s.chat.filter((c) => c.channel === PIN && c.text.startsWith('UPDATE_REMOVE|'))
    expect(asked.length).toBeGreaterThan(1)
    for (const c of asked) expect(Buffer.byteLength(c.text)).toBeLessThanOrEqual(1024)
    expect(props(f)).toEqual([...all, 'rope'].sort())
    all.forEach((n, i) => expect(keyOf(f, n)).toBe(newKey(i + 10)))
    expect(u.told()).toContain('Updates complete!')
  })

  it('a receiver under another name: the sender adds its own, and one of the two replaces the prop', async () => {
    const f = await buildFurniture({
      sources: { ...LS2_SCRIPTS, 'LS-update-receiver': LS_RECEIVER }, scripts: ['LS-update-receiver'], notecards: { LSpos: CARD }, objects: { ball: [], rope: [] },
    })
    f.start()
    await update(f, { scripts: { [RECEIVER]: LS_RECEIVER }, items: [prop('ball', newKey(3))] })
    expect(props(f)).toEqual(['ball', 'rope'])
    expect(keyOf(f, 'ball')).toBe(newKey(3))
  })
})

describe('Update with an LSL receiver in the sender', () => {
  it('a prop changed: replaces every prop as AVsitter does, and says so', async () => {
    const f = await furniture({ objects: { ball: [], chair: [], rope: [] } })
    const u = await update(f, {
      scripts: { [RECEIVER]: LSL_RECEIVER }, items: [prop('ball', newKey(4)), prop('chair', keyOf(f, 'chair')!)],
    })
    expect(props(f)).toEqual(['ball', 'chair'])
    expect(keyOf(f, 'ball')).toBe(newKey(4))
    expect(u.told().some((t) => t.includes('it deletes every prop of'))).toBe(true)
    expect(u.told()).toContain('Updates complete!')
  })

  it('no prop changed: the props are kept', async () => {
    const f = await furniture({ objects: { ball: [], rope: [] } })
    await update(f, { scripts: { [RECEIVER]: LSL_RECEIVER }, items: [card(), prop('ball', keyOf(f, 'ball')!)] })
    expect(props(f)).toEqual(['ball', 'rope'])
  })

  it('LSL receiver in the furniture and none in the sender: the props are not touched, and it says what to do', async () => {
    const f = await furniture({ objects: { ball: [], rope: [] }, lslReceiver: true })
    const ball = keyOf(f, 'ball')
    const u = await update(f, { items: [prop('ball', newKey(5))] })
    expect(props(f)).toEqual(['ball', 'rope'])
    expect(keyOf(f, 'ball')).toBe(ball)
    expect(u.told().some((t) => t.includes('were not updated: put the LuaSitter'))).toBe(true)
    expect(u.told()).toContain('Updates complete!')
  })
})

describe('Update when the receiver stops answering', () => {
  const stub = (onProbe: string) => `
    ll.Listen(${PIN}, "", NULL_KEY, "")
    LLEvents:on("listen", function(_c, _n, _id, msg)
      if string.find(msg, "UPDATE_PROBE", 1, true) then
        ${onProbe}
      elseif string.find(msg, "OBJECT_SEARCH", 1, true) == 1 then
        ll.RegionSay(${PIN}, "OBJECT_HERE|ball|" .. tostring(ll.GetInventoryKey("ball")))
      end
    end)`

  it('before the props are deleted: nothing is changed, and the run ends', async () => {
    const f = await withStub(stub(''))
    const ball = keyOf(f, 'ball')
    const u = await update(f, { items: [prop('ball', newKey(6))] }, 60_000)
    expect(props(f)).toEqual(['ball', 'rope'])
    expect(keyOf(f, 'ball')).toBe(ball)
    expect(u.told().some((t) => t.startsWith('No answer from '))).toBe(true)
    expect(u.told()).toContain('Updates complete!')
  })

  it('after it was asked to delete them: the new prop is given anyway, so none is lost', async () => {
    const f = await withStub(stub(`ll.RegionSay(${PIN}, "UPDATE_HERE|" .. tostring(ll.GetKey()) .. "|x")`))
    const u = await update(f, { items: [prop('ball', newKey(7))] }, 60_000)
    expect(f.prims[0]!.inventory.map((i) => i.key)).toContain(newKey(7))
    expect(props(f)).toContain('rope')
    expect(u.told()).toContain('Updates complete!')
  })
})

describe('LS-update-receiver: UPDATE_REMOVE', () => {
  it('deletes only the objects named, only for its own id and prim, and only for its owner', async () => {
    const f = await furniture({ objects: { ball: [], rope: [] } })
    const said = () => f.script(RECEIVER).chat.filter((c) => c.channel === PIN).map((c) => c.text)
    f.say(owner, PIN, `OBJECT_SEARCH|${RECEIVER}|UPDATE_PROBE`)
    const [cmd, prim, id] = said().at(-1)!.split('|')
    expect([cmd, prim]).toEqual(['UPDATE_HERE', f.prims[0]!.key])
    const all = props(f)
    f.say(owner, PIN, `UPDATE_REMOVE|${prim}|another|ball`)
    f.say(owner, PIN, `UPDATE_REMOVE|${OWNER}|${id}|ball`)
    f.say(f.avatar('Alice'), PIN, `UPDATE_REMOVE|${prim}|${id}|ball`)
    expect(props(f)).toEqual(all)
    f.say(owner, PIN, `UPDATE_REMOVE|${prim}|${id}|ball|LSpos|missing`)
    expect(props(f)).toEqual(['rope'])
    expect(names(f)).toContain('LSpos') // not an object
    expect(said().at(-1)).toBe(`UPDATE_REMOVED|${prim}|${id}`)
  })
})
