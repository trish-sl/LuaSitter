// The remote updater: LS-update-sender and LS-update-receiver in two objects, the sender's menus and range,
// what it sends, REMOVE / KEEP.
import { describe, it, expect } from 'vitest'
import { loadLinkset, makeInventoryItem, InventoryType } from '@rezless/vitest'
import path from 'node:path'
import { buildFurniture, LS2_SCRIPTS, OWNER, REGION, INERT } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { CARD, furniture, owner, PIN, RECEIVER } from './_helpers.js'

/** A sender object `dx` m east of the furniture: the sender script, plus scripts (by source) and items. */
async function senderNear(f: Furniture, opts: { dx?: number; scripts?: Record<string, string | typeof INERT>; items?: ReturnType<typeof makeInventoryItem>[] } = {}) {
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

const newCard = (key: string) => makeInventoryItem({
  name: 'LSpos', type: InventoryType.NOTECARD, key, notecardLines: ['SITTER 0', 'POSE New|anim1'], creator: OWNER,
})

describe('LuaSitter2 remote updater', () => {
  it('the sender sends a newer notecard and the receiver script to the furniture', async () => {
    // the furniture to update: receiver + an old LSpos
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['update receiver (auto removing)'],
      notecards: { LSpos: 'SITTER 0\nPOSE Old|anim1' },
    })
    f.start()
    const oldKey = f.itemKey('LSpos')

    // the sender object, at the same place: the sender script, a newer LSpos and the receiver script (not running)
    const newCard = makeInventoryItem({
      name: 'LSpos', type: InventoryType.NOTECARD, key: '44444444-0000-0000-0000-000000000001',
      notecardLines: ['SITTER 0', 'POSE New|anim1'], creator: OWNER,
    })
    const sender = await loadLinkset({
      world: f.world, region: REGION, owner: OWNER, position: { x: 128, y: 128, z: 25 },
      prims: [{
        name: 'Sender',
        scripts: [
          { name: 'LS-update-sender', source: path.normalize(LS2_SCRIPTS['LS-update-sender']!) },
          { name: 'update receiver (auto removing)', source: path.normalize(LS2_SCRIPTS['update receiver (auto removing)']!) },
        ],
        inventory: [newCard],
      }],
    })
    sender.scripts['LS-update-sender']!.start()
    f.settle(1_000)
    sender.linkset.touch(1, { avatar: { key: OWNER, name: 'Owner Resident' } })
    f.settle(1_000)
    sender.scripts['LS-update-sender']!.answerDialog('Update', { name: 'Owner Resident' }) // the Update / Migrate menu
    f.settle(15_000)

    const told = sender.scripts['LS-update-sender']!.chat.map((c) => c.text)
    expect(told).toContain('Found 1 prims...')
    expect(told.some((t) => t.startsWith('Sending: LSpos to '))).toBe(true)
    expect(told.some((t) => t.startsWith('Sending: update receiver (auto removing) to '))).toBe(true)
    expect(told).toContain('Updates complete!')
    // The new notecard arrives next to the old one as "LSpos 1": giving an item to a prim
    // that already has one with that name adds a numbered copy (as in Second Life). The
    // updater (like upstream) only replaces scripts and objects in place. LuaSitter does
    // not read "LSpos 1" (per-sitter notecards are "LSpos sitter N"), and LS-setup-checker
    // reports it as a duplicate.
    const items = f.prims[0]!.inventory.map((i) => [i.name, i.key])
    expect(items).toContainEqual(['LSpos', oldKey])
    expect(items).toContainEqual(['LSpos 1', newCard.key])
  })

  /** Furniture with a receiver at 128,128,25, and a sender `dx` metres east of it (touched, menu open). */
  async function apart(dx: number) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['update receiver (auto removing)'],
      notecards: { LSpos: 'SITTER 0\nPOSE Old|anim1' },
    })
    f.start()
    const s = await loadLinkset({
      world: f.world, region: REGION, owner: OWNER, position: { x: 128 + dx, y: 128, z: 25 },
      prims: [{
        name: 'Sender',
        scripts: [{ name: 'LS-update-sender', source: path.normalize(LS2_SCRIPTS['LS-update-sender']!) }],
        inventory: [makeInventoryItem({
          name: 'LSpos', type: InventoryType.NOTECARD, key: '44444444-0000-0000-0000-000000000002',
          notecardLines: ['SITTER 0', 'POSE New|anim1'], creator: OWNER,
        })],
      }],
    })
    const sender = s.scripts['LS-update-sender']!
    sender.start()
    f.settle(1_000)
    const touch = () => {
      s.linkset.touch(1, { avatar: { key: OWNER, name: 'Owner Resident' } })
      f.settle(1_000)
    }
    const choose = (button: string, wait = 1_000) => {
      sender.answerDialog(button, { name: 'Owner Resident' })
      f.settle(wait)
    }
    const told = () => sender.chat.filter((c) => c.channel === 0).map((c) => c.text)
    const searches = () => sender.chat.filter((c) => c.channel === -29752 && c.text.startsWith('OBJECT_SEARCH'))
    touch()
    return { f, sender, touch, choose, told, searches }
  }

  it('by default shouts the search and finds furniture up to 100 m away (upstream: half the sender size)', async () => {
    const u = await apart(50)
    u.choose('Update', 15_000)
    expect(u.searches().at(-1)!.type).toBe('shout')
    expect(u.told()).toContain('listening... (range: Shout 100 m)')
    expect(u.told()).toContain('Found 1 prims...')
    expect(u.told()).toContain('Updates complete!')
  })

  it('Range > Prim size keeps the upstream rule, and the choice survives the reset after a run', async () => {
    const u = await apart(50)
    u.choose('Range')
    expect(u.sender.dialogs.at(-1)!.buttons).toEqual(['10 m', '20 m', 'Shout 100 m', 'Region', 'Prim size'])
    u.choose('Prim size') // back to the main menu
    expect(u.sender.dialogs.at(-1)!.message).toContain('Now: prim size (')
    u.choose('Update', 15_000)
    expect(u.searches().at(-1)!.type).toBe('say')
    expect(u.told()).toContain('Found 0 prims...')
    // the script reset after the run; the range is kept
    u.touch()
    expect(u.sender.dialogs.at(-1)!.message).toContain('Now: prim size (')
  })

  it('Range > 20 m does not reach furniture 50 m away', async () => {
    const u = await apart(50)
    u.choose('Range')
    u.choose('20 m')
    u.choose('Update', 15_000)
    expect(u.searches().at(-1)!.type).toBe('say')
    expect(u.told()).toContain('Found 0 prims...')
  })

  it('Range > Region searches the whole region and asks before updating', async () => {
    const u = await apart(120)
    u.choose('Range')
    u.choose('Region')
    u.choose('Update', 15_000)
    expect(u.searches().at(-1)!.type).toBe('regionSay')
    expect(u.told()).toContain('Found 1 prims...')
    expect(u.sender.dialogs.at(-1)!.buttons).toEqual(['UPDATE', 'CANCEL'])
    expect(u.told().some((t) => t.startsWith('Sending: '))).toBe(false)
    u.choose('CANCEL')
    expect(u.told()).toContain('Update cancelled. Nothing was changed.')
    expect(u.f.prims[0]!.inventory.map((i) => i.name)).not.toContain('LSpos 1')

    // again, and UPDATE
    u.touch()
    u.choose('Update', 15_000)
    u.choose('UPDATE', 5_000)
    expect(u.told().some((t) => t.startsWith('Sending: LSpos to '))).toBe(true)
    expect(u.told()).toContain('Updates complete!')
  })

  const RECEIVER = 'update receiver (auto removing)'
  const LABEL = (text: string) => ({ text, color: { x: 1, y: 1, z: 0 }, alpha: 1 })

  it('does not label the furniture with its name (upstream did, every 10 s)', async () => {
    const u = await apart(0)
    u.f.settle(25_000)
    expect(u.f.prims[0]!.appearance.text?.text ?? '').toBe('')
  })

  it('after an update, REMOVE deletes the receiver and clears an old name label', async () => {
    const u = await apart(0)
    const root = u.f.prims[0]!
    root.appearance.text = LABEL('Furniture') // left by an upstream receiver
    u.choose('Update', 15_000)
    expect(u.told()).toContain('Updates complete!')
    expect(u.sender.dialogs.at(-1)!.buttons).toEqual(['REMOVE', 'KEEP'])
    u.choose('REMOVE', 6_000)
    expect(u.told()).toContain('Removed 1 update receiver(s).')
    expect(root.inventory.map((i) => i.name)).not.toContain(RECEIVER)
    expect(root.remoteScriptAccessPin).toBe(0)
    expect(root.appearance.text?.text ?? '').toBe('')
  })

  it('REMOVE keeps hover text that is not the name label', async () => {
    const u = await apart(0)
    const root = u.f.prims[0]!
    root.appearance.text = LABEL('Sit here!')
    u.choose('Update', 15_000)
    u.choose('REMOVE', 6_000)
    expect(root.inventory.map((i) => i.name)).not.toContain(RECEIVER)
    expect(root.appearance.text?.text).toBe('Sit here!')
  })

  it('KEEP leaves the receiver for the next update', async () => {
    const u = await apart(0)
    u.choose('Update', 15_000)
    u.choose('KEEP')
    expect(u.told()).toContain('Update receivers kept.')
    expect(u.f.prims[0]!.inventory.map((i) => i.name)).toContain(RECEIVER)
  })

  it('reports completion when no furniture answers (upstream looped forever)', async () => {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['LS-update-sender'] })
    f.start()
    f.touch({ key: OWNER, name: 'Owner Resident' })
    f.click({ key: OWNER, name: 'Owner Resident' }, 'Update')
    f.settle(20_000)
    const sender = f.script('LS-update-sender')
    const told = sender.chat.map((c) => c.text)
    expect(told).toContain('No answer yet, asking again...')
    expect(sender.chat.filter((c) => c.channel === -29752).length).toBe(3) // asked at 0, 5 and 10 s
    expect(told).toContain('Found 0 prims...')
    expect(told).toContain('Updates complete!')
  })

  it('asks again, and finds furniture that did not hear the first question', async () => {
    // apart() with the furniture's receiver started only after the first search
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: [RECEIVER],
      notecards: { LSpos: 'SITTER 0\nPOSE Old|anim1' },
    })
    const l = await loadLinkset({
      world: f.world, region: REGION, owner: OWNER, position: { x: 128, y: 128, z: 25 },
      prims: [{
        name: 'Sender',
        scripts: [{ name: 'LS-update-sender', source: path.normalize(LS2_SCRIPTS['LS-update-sender']!) }],
        inventory: [makeInventoryItem({
          name: 'LSpos', type: InventoryType.NOTECARD, key: '44444444-0000-0000-0000-000000000004',
          notecardLines: ['SITTER 0', 'POSE New|anim1'], creator: OWNER,
        })],
      }],
    })
    const sender = l.scripts['LS-update-sender']!
    sender.start()
    f.settle(1_000)
    l.linkset.touch(1, { avatar: { key: OWNER, name: 'Owner Resident' } })
    f.settle(1_000)
    sender.answerDialog('Update', { name: 'Owner Resident' })
    f.settle(2_000)
    f.start() // the receiver starts listening now
    f.settle(20_000)
    const told = sender.chat.filter((c) => c.channel === 0).map((c) => c.text)
    expect(told).toContain('No answer yet, asking again...')
    expect(told).toContain('Found 1 prims...') // counted once, although asked again
    expect(told.some((t) => t.startsWith('Sending: LSpos to '))).toBe(true)
  })
})

describe('LS-update-sender: menus', () => {
  it('Cancel closes the menu; a touch opens it again', async () => {
    const f = await furniture()
    const u = await senderNear(f, { items: [newCard('44444444-0000-0000-0000-0000000000a1')] })
    u.touch()
    u.choose('Cancel')
    expect(u.s.listens.filter((l) => l.channel !== PIN)).toEqual([])
    const before = u.s.dialogs.length
    u.touch()
    expect(u.s.dialogs.length).toBe(before + 1)
    expect(u.s.dialogs.at(-1)!.buttons).toEqual(['Update', 'Migrate', 'Range', 'Cancel'])
  })

  it('the menus stop listening after 2 minutes', async () => {
    const f = await furniture()
    const u = await senderNear(f, { items: [newCard('44444444-0000-0000-0000-0000000000a2')] })
    u.touch()
    u.choose('Range')
    f.settle(121_000)
    expect(u.s.listens.filter((l) => l.channel !== PIN)).toEqual([])
    u.touch() // idle again: the main menu
    f.settle(121_000)
    expect(u.s.listens.filter((l) => l.channel !== PIN)).toEqual([])
    expect(u.told()).toEqual([])
  })

  it('ignores touches while it is updating', async () => {
    const f = await furniture()
    const u = await senderNear(f, { items: [newCard('44444444-0000-0000-0000-0000000000a3')] })
    u.touch()
    u.choose('Update', 2_000) // collecting the answers
    const before = u.s.dialogs.length
    u.touch()
    expect(u.s.dialogs.length).toBe(before)
    f.settle(15_000)
    expect(u.told()).toContain('Updates complete!')
  })

  it('Range > 10 m does not reach furniture 15 m away', async () => {
    const f = await furniture()
    const u = await senderNear(f, { dx: 15, items: [newCard('44444444-0000-0000-0000-0000000000a4')] })
    u.touch()
    u.choose('Range')
    u.choose('10 m')
    expect(u.s.dialogs.at(-1)!.message).toContain('Now: 10 m.')
    u.choose('Update', 16_000)
    expect(u.told()).toContain('listening... (range: 10 m)')
    expect(u.told()).toContain('Found 0 prims...')
  })

  it('Region range: no answer to UPDATE / CANCEL in 2 minutes cancels the update', async () => {
    const f = await furniture()
    const u = await senderNear(f, { dx: 120, items: [newCard('44444444-0000-0000-0000-0000000000a5')] })
    u.touch()
    u.choose('Range')
    u.choose('Region')
    u.choose('Update', 15_000)
    expect(u.s.dialogs.at(-1)!.buttons).toEqual(['UPDATE', 'CANCEL'])
    f.settle(121_000)
    expect(u.told()).toContain('Update cancelled (no answer).')
    expect(f.prims[0]!.inventory.map((i) => i.name)).not.toContain('LSpos 1')
  })

  it('no answer to REMOVE / KEEP in 2 minutes keeps the receivers', async () => {
    const f = await furniture()
    const u = await senderNear(f, { items: [newCard('44444444-0000-0000-0000-0000000000a6')] })
    u.touch()
    u.choose('Update', 15_000)
    expect(u.s.dialogs.at(-1)!.buttons).toEqual(['REMOVE', 'KEEP'])
    f.settle(121_000)
    expect(u.told()).toContain('Update receivers kept.')
    expect(f.prims[0]!.inventory.map((i) => i.name)).toContain(RECEIVER)
  })
})

describe('LS-update-sender: what it sends', () => {
  it('sends nothing to furniture whose items are the same as the sender\'s', async () => {
    const f = await furniture()
    const same = makeInventoryItem({
      name: 'LSpos', type: InventoryType.NOTECARD, key: f.itemKey('LSpos'), notecardLines: CARD.split('\n'), creator: OWNER,
    })
    const u = await senderNear(f, { items: [same] })
    u.touch()
    u.choose('Update', 15_000)
    expect(u.told()).toContain('Found 1 prims...')
    expect(u.told().some((t) => t.startsWith('Sending: '))).toBe(false)
    expect(u.s.callsOf('llRemoteLoadScriptPin')).toEqual([])
    expect(u.told()).toContain('Updates complete!')
  })

  it('loads the scripts of a [BOX] object not running (the receiver still runs)', async () => {
    const f = await furniture({ name: 'Bench [BOX]', placeholders: ['[LS]select'] })
    const u = await senderNear(f, { scripts: { '[LS]select': INERT, [RECEIVER]: LS2_SCRIPTS[RECEIVER]! } })
    u.touch()
    u.choose('Update', 15_000)
    const loads = u.s.callsOf('llRemoteLoadScriptPin').map((c) => [c.args[1], Number(c.args[3])])
    expect(loads).toContainEqual(['[LS]select', 0])
    expect(loads).toContainEqual([RECEIVER, 1])
    expect(f.prims[0]!.inventory.find((i) => i.name === '[LS]select')!.script!.running).toBe(false)
  })

  it('resends the props when it sends a new receiver (which drops the objects)', async () => {
    const f = await furniture({ objects: { ball: [] } })
    const ballKey = f.prims[0]!.inventory.find((i) => i.name === 'ball')!.key
    const ball = makeInventoryItem({ name: 'ball', type: InventoryType.OBJECT, key: ballKey, creator: OWNER })
    const u = await senderNear(f, { scripts: { [RECEIVER]: LS2_SCRIPTS[RECEIVER]! }, items: [ball] })
    u.touch()
    u.choose('Update', 15_000)
    expect(u.told().some((t) => t.startsWith(`Sending: ${RECEIVER} to `))).toBe(true)
    expect(u.told().some((t) => t.startsWith('Sending: ball to '))).toBe(true)
    expect(f.prims[0]!.inventory.map((i) => i.name)).toContain('ball')
  })
})
