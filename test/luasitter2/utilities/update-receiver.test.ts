// LS-update-receiver: removing itself, other owners, admin owners, long script lists, two receivers
// hearing each other.
import { describe, it, expect } from 'vitest'
import { loadLinkset, InventoryType, addScript } from '@rezless/vitest'
import path from 'node:path'
import { buildFurniture, INERT, LS2_SCRIPTS, OWNER, REGION } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'
import { CARD, owner, PIN, RECEIVER } from './_helpers.js'

const ADMIN = 'd0a3c64c-4650-4562-925a-d33821815da4' // admin_avatars of LS-update-receiver

describe('LS-update-receiver', () => {
  async function receiver(opts: { placeholders?: string[]; objects?: Record<string, string[]>; startParam?: number } = {}) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: [RECEIVER],
      placeholders: opts.placeholders,
      notecards: { LSpos: CARD },
      objects: opts.objects,
    })
    if (opts.startParam !== undefined) f.script(RECEIVER).mock('llGetStartParameter', () => opts.startParam!)
    f.start()
    return f
  }
  const removed = (f: Furniture) => f.script(RECEIVER).callsOf('llRemoveInventory').map((c) => String(c.args[0]))

  it('removes itself (and its PIN and name label) when rezzed with a start parameter, not with 0', async () => {
    const f = await receiver()
    const root = f.prims[0]!
    expect(root.remoteScriptAccessPin).toBe(PIN)
    f.script(RECEIVER).fire('on_rez', { start_param: 0 })
    f.settle()
    expect(removed(f)).toEqual([])
    root.appearance.text = { text: 'Furniture', color: { x: 1, y: 1, z: 0 }, alpha: 1 }
    f.script(RECEIVER).fire('on_rez', { start_param: 7 })
    f.settle()
    expect(removed(f)).toEqual([RECEIVER])
    expect(root.remoteScriptAccessPin).toBe(0)
    expect(root.appearance.text?.text ?? '').toBe('')
  })

  it('removes itself when the furniture changes owner (sold)', async () => {
    const f = await receiver()
    f.script(RECEIVER).fire('changed', { changes: 0x80 }) // CHANGED_OWNER
    f.settle()
    expect(removed(f)).toEqual([RECEIVER])
  })

  it('does not answer a search from someone else\'s object or avatar', async () => {
    const f = await receiver()
    const alice = f.avatar('Alice')
    f.say(alice, PIN, 'OBJECT_SEARCH|LSpos')
    expect(f.script(RECEIVER).chat.filter((c) => c.channel === PIN)).toEqual([])
    f.say(owner, PIN, 'OBJECT_SEARCH|LSpos|missing item')
    expect(f.script(RECEIVER).chat.filter((c) => c.channel === PIN).map((c) => c.text))
      .toEqual([`OBJECT_HERE|LSpos|${f.itemKey('LSpos')}`])
  })

  it('splits a long list of scripts into answers that fit in chat', async () => {
    const names: string[] = []
    for (let i = 0; i < 40; i++) names.push(`A plugin with a long name number ${i}`)
    const f = await receiver({ placeholders: names })
    f.say(owner, PIN, 'MIGRATE_SEARCH')
    const answers = f.script(RECEIVER).chat.filter((c) => c.channel === PIN).map((c) => c.text)
    expect(answers.length).toBeGreaterThan(1)
    for (const a of answers) {
      expect(a.length).toBeLessThanOrEqual(1000)
      expect(a.startsWith(`MIGRATE_HERE|${f.prims[0]!.key}|Furniture (link 0)`)).toBe(true)
    }
    const listed = answers.flatMap((a) => a.split('|').slice(3)).sort()
    expect(listed).toEqual([...names].sort())
  })

  it('loaded with start parameter -1, drops the objects of the prim (the sender resends the ones still needed)', async () => {
    const f = await receiver({ objects: { ball: [], chair: [] }, startParam: -1 })
    expect(f.prims[0]!.inventory.filter((i) => i.type === InventoryType.OBJECT)).toEqual([])
    const said = f.script(RECEIVER).chat.filter((c) => c.channel === 0).map((c) => c.text).sort()
    expect(said).toEqual(['Removing :ball', 'Removing :chair'])
  })
})

describe('LS-update-receiver: admin owners and migration messages', () => {
  const owner: Avatar = { key: OWNER, name: 'Owner Resident' }

  async function receiver() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: [RECEIVER],
      notecards: { LSpos: 'SITTER 0\nPOSE Old|anim1' },
    })
    f.start()
    return f
  }
  const r = (f: Furniture) => f.script(RECEIVER)
  const removed = (f: Furniture) => r(f).callsOf('llRemoveInventory').map((c) => String(c.args[0]))
  const onPin = (f: Furniture) => r(f).chat.filter((c) => c.channel === PIN).map((c) => c.text)

  it('tells an admin owner it removes itself when rezzed with a start parameter', async () => {
    const f = await receiver()
    // the owner is one of the updater's admins (rezless: mock llGetOwner for the admin key)
    r(f).mock('llGetOwner', () => ADMIN)
    r(f).fire('on_rez', { start_param: 3 })
    f.settle()
    expect(r(f).callsOf('llRegionSayTo').map((c) => String(c.args[2]))).toContain(`Removing :${RECEIVER}`)
    expect(removed(f)).toEqual([RECEIVER])
  })

  it('stays when the furniture passes to an admin', async () => {
    const f = await receiver()
    r(f).mock('llGetOwner', () => ADMIN)
    r(f).fire('changed', { changes: 0x80 }) // CHANGED_OWNER
    f.settle()
    expect(removed(f)).toEqual([])
    expect(f.prims[0]!.remoteScriptAccessPin).toBe(PIN)
  })

  it('RECEIVER_REMOVE for other prims leaves it in place', async () => {
    const f = await receiver()
    f.say(owner, PIN, 'RECEIVER_REMOVE|11111111-2222-3333-4444-555555555555')
    expect(removed(f)).toEqual([])
    expect(onPin(f)).toEqual([])
  })

  it('MIGRATE_START skips empty names and only starts LuaSitter scripts', async () => {
    const f = await receiver()
    const me = f.prims[0]!.key
    // a copy number ("[LS]sit 1") is known by its base name; "Other" is not a LuaSitter script
    for (const name of ['[LS]sit 1', 'Other']) {
      await addScript(f.prims[0]!, { source: INERT, name, language: 'slua' }, { running: false })
    }
    f.settle()
    f.say(owner, PIN, `MIGRATE_START|${me}||[LS]sit 1||Other|`)
    f.say(owner, PIN, `MIGRATE_GO|${me}`)
    expect(onPin(f)).toContain(`MIGRATE_DONE|${me}|ok|0|1`)
    expect(r(f).callsOf('llSetScriptState').map((c) => String(c.args[0]))).toEqual(['[LS]sit 1'])
  })
})

// Two pieces of furniture with receivers near each other during an update: each ignores the other's
// answers (OBJECT_HERE, MIGRATE_HERE, MIGRATE_DONE, RECEIVER_REMOVED).
describe('LS-update-receiver: two receivers hear each other', () => {
  /** Furniture A (the harness) and B (another linkset 3 m away), each with a receiver, and a talker. */
  async function twoReceivers() {
    const a = await buildFurniture({ sources: LS2_SCRIPTS, scripts: [RECEIVER], notecards: { LSpos: 'SITTER 0\nPOSE Old|anim1' } })
    a.start()
    const b = await loadLinkset({
      world: a.world, region: REGION, owner: OWNER, position: { x: 131, y: 128, z: 25 },
      prims: [{ name: 'Furniture B', scripts: [{ name: RECEIVER, source: path.normalize(LS2_SCRIPTS[RECEIVER]!) }] }],
    })
    b.scripts[RECEIVER]!.start()
    // an update sender of the same owner, reduced to what it says
    const t = await loadLinkset({
      world: a.world, region: REGION, owner: OWNER, position: { x: 129, y: 128, z: 25 },
      prims: [{ name: 'Sender', scripts: [{ name: 'talk', language: 'slua', source: { source: 'LLEvents:on("link_message", function(_s, num, str, _id) ll.RegionSay(num, str) end)', filename: 'talk.luau' } }] }],
    })
    const ts = t.scripts['talk']!
    ts.start()
    a.settle(1_000)
    const say = (text: string) => {
      ts.fire('link_message', { sender_num: 0, num: PIN, str: text, id: '' })
      a.settle(2_000)
    }
    const ra = a.script(RECEIVER)
    const rb = b.scripts[RECEIVER]!
    const keyA = a.prims[0]!.key
    const keyB = b.prims[0]!.key
    return { a, b, ra, rb, keyA, keyB, say }
  }
  type Rig = Awaited<ReturnType<typeof twoReceivers>>
  const onPin = (s: Rig['ra']) => s.chat.filter((c) => c.channel === PIN).map((c) => c.text)
  const untouched = (s: Rig['ra']) => {
    expect(s.callsOf('llRemoveInventory')).toEqual([])
    expect(s.callsOf('llSetScriptState')).toEqual([])
  }

  it('OBJECT_SEARCH and MIGRATE_SEARCH: each answers once, not to the other\'s answer', async () => {
    const r = await twoReceivers()
    r.say('OBJECT_SEARCH|LSpos|' + RECEIVER)
    r.say('MIGRATE_SEARCH')
    const lsposA = r.a.itemKey('LSpos')
    const recvA = r.a.prims[0]!.inventory.find((i) => i.name === RECEIVER)!.key
    const recvB = r.b.prims[0]!.inventory.find((i) => i.name === RECEIVER)!.key
    expect(onPin(r.ra)).toEqual([
      `OBJECT_HERE|LSpos|${lsposA}|${RECEIVER}|${recvA}`,
      `MIGRATE_HERE|${r.keyA}|Furniture (link 0)`,
    ])
    expect(onPin(r.rb)).toEqual([
      `OBJECT_HERE|${RECEIVER}|${recvB}`,
      `MIGRATE_HERE|${r.keyB}|Furniture B (link 0)`,
    ])
    untouched(r.ra)
    untouched(r.rb)
  })

  it('MIGRATE_GO and RECEIVER_REMOVE for A: B ignores A\'s MIGRATE_DONE and RECEIVER_REMOVED', async () => {
    const r = await twoReceivers()
    r.say(`MIGRATE_GO|${r.keyA}`)
    r.say(`RECEIVER_REMOVE|${r.keyA}`)
    expect(onPin(r.ra)).toEqual([`MIGRATE_DONE|${r.keyA}|ok|0|0`, `RECEIVER_REMOVED|${r.keyA}`])
    expect(r.ra.callsOf('llRemoveInventory').map((c) => String(c.args[0]))).toEqual([RECEIVER])
    expect(onPin(r.rb)).toEqual([])
    untouched(r.rb)
    expect(r.b.prims[0]!.inventory.map((i) => i.name)).toContain(RECEIVER)
    expect(r.b.prims[0]!.remoteScriptAccessPin).toBe(PIN)
  })

  it('answers naming B\'s own key (as another receiver would say them) leave B\'s migration plan empty', async () => {
    const r = await twoReceivers()
    // every answer a receiver says, with B's key where a receiver puts its own
    r.say(`OBJECT_HERE|LSpos|${r.keyB}`)
    r.say(`MIGRATE_HERE|${r.keyB}|Furniture B (link 0)|[AV]sitA|[LS]sit`)
    r.say(`MIGRATE_DONE|${r.keyB}|missing|[LS]sit`)
    r.say(`MIGRATE_DONE|${r.keyB}|ok|1|1`)
    r.say(`RECEIVER_REMOVED|${r.keyB}`)
    expect(onPin(r.rb)).toEqual([])
    untouched(r.rb)
    // nothing was taken for a MIGRATE_REMOVE / START / EXPECT list: B migrates nothing
    r.say(`MIGRATE_GO|${r.keyB}`)
    expect(onPin(r.rb)).toEqual([`MIGRATE_DONE|${r.keyB}|ok|0|0`])
    untouched(r.rb)
    // and A answered none of it either
    expect(onPin(r.ra)).toEqual([])
    untouched(r.ra)
  })
})
