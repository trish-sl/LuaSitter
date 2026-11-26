// The updater's Migrate mode: AVsitter furniture (with the original LSL receiver) switched to LuaSitter,
// the plan, APPLY, CANCEL, REMOVE, [BOX] targets, and everything that can stop it early or go wrong.
import { describe, it, expect } from 'vitest'
import { loadLinkset, makeInventoryItem, InventoryType, addScript } from '@rezless/vitest'
import type { Script } from '@rezless/vitest'
import path from 'node:path'
import { buildFurniture, INERT, LS2_SCRIPTS, OWNER, REGION, REPO } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { ARCHIVE, furniture, type Item, names, owner, PERM_MODIFY, PIN, RECEIVER } from './_helpers.js'

const LSL_RECEIVER = REPO + 'Archive (Original AVSitter Source)/AVsitter2/Utilities/Updater/update-receiver.lsl'

const OLD_SCRIPTS = ['[AV]sitA', '[AV]sitB', '[AV]sitA 1', '[AV]sitB 1', '[AV]prop', '[AV]faces', '[AV]camera 1', 'My plugin']

/** Old AVsitter furniture: inert stand-ins for the [AV] scripts, the LSL receiver, an AVpos and a prop. */
async function oldFurniture(): Promise<Furniture> {
  const f = await buildFurniture({
    sources: { ...LS2_SCRIPTS, [RECEIVER]: LSL_RECEIVER },
    scripts: [RECEIVER],
    placeholders: OLD_SCRIPTS,
    notecards: { AVpos: 'SITTER 0\nPOSE Sit|anim1\n{Sit}<0,0,0.5><0,0,0>\nSITTER 1\nPOSE Sit|anim1\n{Sit}<1,0,0.5><0,0,0>' },
    animations: ['anim1'],
    objects: { ball: [] },
  })
  for (const name of OLD_SCRIPTS) f.script(name).start()
  f.script(RECEIVER).start()
  f.settle(1_000)
  return f
}

/** The sender object, at the same place, holding the LuaSitter receiver and the scripts to send (not running). */
async function sender(f: Furniture, scripts: string[]): Promise<Script> {
  const all = ['LS-update-sender', RECEIVER, ...scripts]
  const s = await loadLinkset({
    world: f.world, region: REGION, owner: OWNER, position: { x: 128, y: 128, z: 25 },
    prims: [{
      name: 'Sender',
      scripts: all.map((name) => {
        const file = LS2_SCRIPTS[name.replace(/ \d+$/, '')]
        return { name, source: file ? path.normalize(file) : INERT }
      }),
    }],
  })
  const script = s.scripts['LS-update-sender']!
  script.start()
  f.settle(1_000)
  s.linkset.touch(1, { avatar: owner })
  f.settle(1_000)
  return script
}

const told = (s: Script) => s.chat.filter((c) => c.channel === 0).map((c) => c.text)

const scriptsOf = (f: Furniture) => f.prims[0]!.inventory.filter((i) => i.type === 10).map((i) => i.name).sort()

const NEEDED = ['[LS]sit', '[LS]sit 1', '[LS]plugins', '[LS]faces', '[LS]camera 1']

/** Choose Migrate and wait for the plan. */
function plan(f: Furniture, s: Script) {
  s.answerDialog('Migrate', { name: owner.name })
  f.settle(25_000)
}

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

describe('LuaSitter2 updater: Migrate', () => {
  it('shows the plan first and changes nothing before APPLY', async () => {
    const f = await oldFurniture()
    const s = await sender(f, NEEDED)
    expect(s.dialogs.at(-1)!.buttons).toEqual(['Update', 'Migrate', 'Range', 'Cancel'])
    plan(f, s)
    const text = told(s).join('\n')
    expect(text).toContain(`Sending: ${RECEIVER} to Furniture`) // the LSL receiver is replaced first
    const removeLine = told(s).find((t) => t.startsWith('  remove: '))!
    expect(removeLine.slice(10).split(', ').sort()).toEqual(OLD_SCRIPTS.filter((n) => n !== 'My plugin').sort())
    expect(text).toMatch(/ {2}add: \[LS\]camera 1, \[LS\]faces, \[LS\]plugins, \[LS\]sit, \[LS\]sit 1/)
    expect(text).toContain('  keep: My plugin')
    expect(s.dialogs.at(-1)!.buttons).toEqual(['APPLY', 'CANCEL'])
    // nothing removed yet; the objects (props) are still there
    expect(scriptsOf(f)).toEqual([...OLD_SCRIPTS, RECEIVER].sort())
    expect(f.prims[0]!.inventory.some((i) => i.name === 'ball')).toBe(true)
  })

  it('APPLY replaces the AVsitter scripts with running LuaSitter scripts, keeping notecards, props and other scripts', async () => {
    const f = await oldFurniture()
    const s = await sender(f, NEEDED)
    plan(f, s)
    s.answerDialog('APPLY', { name: owner.name })
    f.settle(30_000)
    expect(told(s).join('\n')).toContain('done: removed 7, started 5.')
    expect(told(s)).toContain('Migration complete! Sit and test every sitter, pose and prop.')
    expect(scriptsOf(f)).toEqual([...NEEDED, 'My plugin', RECEIVER].sort())
    for (const name of NEEDED) {
      const item = f.prims[0]!.inventory.find((i) => i.name === name)!
      expect(item.script!.running, name).toBe(true)
    }
    const kept = f.prims[0]!.inventory.map((i) => i.name)
    expect(kept).toContain('AVpos')
    expect(kept).toContain('ball')
    expect(kept).toContain('anim1')
  })

  it('does not migrate a prim when the sender lacks a needed script', async () => {
    const f = await oldFurniture()
    const s = await sender(f, NEEDED.filter((n) => n !== '[LS]sit 1'))
    plan(f, s)
    expect(told(s).join('\n')).toContain('  CANNOT migrate, this sender has no: [LS]sit 1')
    expect(told(s)).toContain('Nothing to migrate.')
    expect(scriptsOf(f)).toEqual([...OLD_SCRIPTS, RECEIVER].sort())
  })

  it('after APPLY, REMOVE deletes the LuaSitter receiver', async () => {
    const f = await oldFurniture()
    const s = await sender(f, NEEDED)
    plan(f, s)
    s.answerDialog('APPLY', { name: owner.name })
    f.settle(30_000)
    expect(s.dialogs.at(-1)!.buttons).toEqual(['REMOVE', 'KEEP'])
    s.answerDialog('REMOVE', { name: owner.name })
    f.settle(6_000)
    expect(told(s)).toContain('Removed 1 update receiver(s).')
    expect(scriptsOf(f)).toEqual([...NEEDED, 'My plugin'].sort())
  })

  it('REMOVE after an update names the prims whose LSL receiver cannot remove itself', async () => {
    const f = await oldFurniture()
    const card = makeInventoryItem({
      name: 'AVpos', type: InventoryType.NOTECARD, key: '44444444-0000-0000-0000-000000000003',
      notecardLines: ['SITTER 0', 'POSE New|anim1'], creator: OWNER,
    })
    const l = await loadLinkset({
      world: f.world, region: REGION, owner: OWNER, position: { x: 128, y: 128, z: 25 },
      prims: [{
        name: 'Sender',
        scripts: [{ name: 'LS-update-sender', source: path.normalize(LS2_SCRIPTS['LS-update-sender']!) }],
        inventory: [card],
      }],
    })
    const s = l.scripts['LS-update-sender']!
    s.start()
    f.settle(1_000)
    l.linkset.touch(1, { avatar: owner })
    f.settle(1_000)
    s.answerDialog('Update', { name: owner.name })
    f.settle(15_000)
    s.answerDialog('REMOVE', { name: owner.name })
    f.settle(6_000)
    expect(told(s)).toContain('Removed 0 update receiver(s).')
    expect(told(s)).toContain('Still have an update receiver (remove it by hand): Furniture')
    expect(scriptsOf(f)).toContain(RECEIVER)
  })

  it('finds a LuaSitter receiver under another name in the first step (it said "Found 0 prims" first)', async () => {
    const f = await buildFurniture({
      sources: { ...LS2_SCRIPTS, 'LS-update-receiver': LS2_SCRIPTS[RECEIVER]! },
      scripts: ['LS-update-receiver'],
      placeholders: ['[AV]sitA', '[AV]sitB'],
      notecards: { AVpos: 'SITTER 0\nPOSE Sit|anim1\n{Sit}<0,0,0.5><0,0,0>' },
      animations: ['anim1'],
    })
    f.start()
    f.settle(1_000)
    expect(f.printed('LS-update-receiver').join('\n')).toContain(`NOTICE: rename this script to "${RECEIVER}"`)
    const s = await sender(f, ['[LS]sit'])
    plan(f, s)
    expect(told(s)).not.toContain('No answer yet, asking again...')
    expect(told(s)).toContain('Found 1 prims with an update receiver...')
    expect(told(s).some((t) => t.startsWith(`Sending: ${RECEIVER}`))).toBe(false) // no second receiver
    s.answerDialog('APPLY', { name: owner.name })
    f.settle(30_000)
    expect(told(s).join('\n')).toContain('done: removed 2, started 1.')
    expect(scriptsOf(f)).toEqual(['LS-update-receiver', '[LS]sit'].sort())
  })

  it('CANCEL changes no script', async () => {
    const f = await oldFurniture()
    const s = await sender(f, NEEDED)
    plan(f, s)
    s.answerDialog('CANCEL', { name: owner.name })
    f.settle(5_000)
    expect(scriptsOf(f)).toEqual([...OLD_SCRIPTS, RECEIVER].sort())
  })
})

describe('LuaSitter2 LS-update-receiver: migration safety', () => {
  async function withLsReceiver() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: [RECEIVER],
      placeholders: ['[AV]sitA', 'My plugin', '[LS]sit'],
      notecards: { AVpos: 'SITTER 0' },
    })
    f.start()
    return f
  }

  it('only deletes AVsitter scripts and only starts LuaSitter scripts', async () => {
    const f = await withLsReceiver()
    const me = f.prims[0]!.key
    f.say(owner, PIN, `MIGRATE_REMOVE|${me}|[AV]sitA|My plugin|AVpos|${RECEIVER}`)
    f.say(owner, PIN, `MIGRATE_START|${me}|[LS]sit`)
    f.say(owner, PIN, `MIGRATE_GO|${me}`)
    const names = f.prims[0]!.inventory.map((i) => i.name)
    expect(names).not.toContain('[AV]sitA')
    expect(names).toEqual(expect.arrayContaining(['My plugin', 'AVpos', RECEIVER, '[LS]sit']))
    const reply = f.script(RECEIVER).chat.map((c) => c.text).find((t) => t.startsWith('MIGRATE_DONE|'))
    expect(reply).toBe(`MIGRATE_DONE|${me}|ok|1|1`)
  })

  it('deletes nothing when a new script did not arrive', async () => {
    const f = await withLsReceiver()
    const me = f.prims[0]!.key
    f.say(owner, PIN, `MIGRATE_REMOVE|${me}|[AV]sitA`)
    f.say(owner, PIN, `MIGRATE_START|${me}|[LS]sit|[LS]sit 1`)
    f.say(owner, PIN, `MIGRATE_GO|${me}`)
    expect(f.prims[0]!.inventory.map((i) => i.name)).toContain('[AV]sitA')
    const reply = f.script(RECEIVER).chat.map((c) => c.text).find((t) => t.startsWith('MIGRATE_DONE|'))
    expect(reply).toBe(`MIGRATE_DONE|${me}|missing|[LS]sit 1`)
  })

  it('ignores commands for another prim', async () => {
    const f = await withLsReceiver()
    const other = '00000000-0000-0000-0000-00000000beef'
    f.say(owner, PIN, `MIGRATE_REMOVE|${other}|[AV]sitA`)
    f.say(owner, PIN, `MIGRATE_GO|${other}`)
    expect(f.prims[0]!.inventory.map((i) => i.name)).toContain('[AV]sitA')
  })
})

describe('LS-update-sender: Migrate stops early or goes wrong', () => {
  const told = (s: Script) => s.chat.filter((c) => c.channel === 0).map((c) => c.text)

  async function migrating(opts: { name?: string; placeholders?: string[]; senderScripts?: string[]; senderHasReceiver?: boolean; lslReceiver?: boolean } = {}) {
    const f = await furniture({ name: opts.name, placeholders: opts.placeholders ?? ['[AV]sitA', '[AV]sitB'], lslReceiver: opts.lslReceiver })
    const scripts: Record<string, string> = {}
    if (opts.senderHasReceiver !== false) scripts[RECEIVER] = LS2_SCRIPTS[RECEIVER]!
    for (const n of opts.senderScripts ?? ['[LS]sit']) scripts[n] = LS2_SCRIPTS[n]!
    const u = await senderNear(f, { scripts })
    u.touch()
    return { f, ...u }
  }

  it('with no furniture around: nothing to migrate', async () => {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['LS-update-sender', RECEIVER] })
    f.start()
    f.touch(owner)
    f.click(owner, 'Migrate')
    f.settle(40_000)
    const s = f.script('LS-update-sender')
    expect(told(s)).toContain('Found 0 prims with an update receiver...')
    expect(told(s)).toContain('Found 0 prims with a LuaSitter receiver. Nothing to migrate.')
  })

  it('furniture without AVsitter scripts: nothing to migrate', async () => {
    const u = await migrating({ placeholders: ['[LS]sit'] })
    u.choose('Migrate', 40_000)
    expect(u.told()).toContain('Furniture (link 0): no AVsitter scripts.')
    expect(u.told()).toContain('Nothing to migrate.')
  })

  it('needs the LuaSitter receiver in the sender for furniture with the LSL receiver', async () => {
    const u = await migrating({ senderHasReceiver: false, lslReceiver: true })
    u.choose('Migrate', 20_000)
    expect(u.told()).toContain(`Put the LuaSitter "${RECEIVER}" (LS-update-receiver) in this sender to migrate.`)
    expect(u.f.prims[0]!.inventory.map((i) => i.name)).toContain('[AV]sitA')
  })

  it('migrates furniture that already has the LuaSitter receiver without one in the sender', async () => {
    const u = await migrating({ senderHasReceiver: false })
    u.choose('Migrate', 40_000)
    expect(u.told()).toContain('Found 1 prims with an update receiver...')
    expect(u.s.dialogs.at(-1)!.buttons).toEqual(['APPLY', 'CANCEL'])
    u.choose('APPLY', 30_000)
    expect(u.told().join('\n')).toContain('done: removed 2, started 1.')
  })

  it('no answer to APPLY / CANCEL in 2 minutes cancels the migration', async () => {
    const u = await migrating()
    u.choose('Migrate', 40_000)
    expect(u.s.dialogs.at(-1)!.buttons).toEqual(['APPLY', 'CANCEL'])
    u.f.settle(121_000)
    expect(u.told()).toContain('Migration cancelled (no answer).')
    expect(u.f.prims[0]!.inventory.map((i) => i.name)).toContain('[AV]sitA')
  })

  it('a [BOX] object gets the new scripts, not running', async () => {
    const u = await migrating({ name: 'Bench [BOX]' })
    u.choose('Migrate', 40_000)
    u.choose('APPLY', 30_000)
    expect(u.told().join('\n')).toContain('done: removed 2, started 0.')
    const sit = u.f.prims[0]!.inventory.find((i) => i.name === '[LS]sit')!
    expect(sit.script!.running).toBe(false)
    expect(u.f.prims[0]!.inventory.map((i) => i.name)).not.toContain('[AV]sitA')
  })

  it('says which scripts did not arrive, and removes nothing there', async () => {
    const u = await migrating()
    u.choose('Migrate', 40_000)
    u.s.mock('llRemoteLoadScriptPin', () => undefined) // the new scripts get lost on the way
    u.choose('APPLY', 30_000)
    expect(u.told()).toContain('  NOT migrated, these scripts did not arrive (nothing was removed): [LS]sit')
    expect(u.f.prims[0]!.inventory.map((i) => i.name)).toContain('[AV]sitA')
  })

  it('a prim that does not answer within 15 s is reported and skipped', async () => {
    const u = await migrating()
    u.choose('Migrate', 40_000)
    // from now on the furniture hears nothing the sender region-says (MIGRATE_GO included)
    u.s.mock('llRegionSay', () => undefined)
    u.choose('APPLY', 30_000)
    expect(u.told()).toContain('  no answer from Furniture (link 0): nothing was removed there.')
    expect(u.f.prims[0]!.inventory.map((i) => i.name)).toContain('[AV]sitA')
  })
})

describe('Migrate', () => {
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

  async function avFurniture(placeholders: string[], name?: string) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: [RECEIVER],
      placeholders,
      notecards: { AVpos: 'SITTER 0\nPOSE Sit|anim1' },
      animations: ['anim1'],
      primNames: name ? { 1: name } : undefined,
    })
    for (const n of placeholders) f.script(n).start()
    f.script(RECEIVER).start()
    f.settle(1_000)
    return f
  }
  async function migrate(f: Furniture, scripts: string[]) {
    const map: Record<string, string | typeof INERT> = { 'LS-update-sender': LS2_SCRIPTS['LS-update-sender']!, [RECEIVER]: LS2_SCRIPTS[RECEIVER]! }
    for (const n of scripts) map[n] = INERT
    const u = await sender(f, map, [])
    u.l.linkset.touch(1, { avatar: owner })
    f.settle(1_000)
    u.s.answerDialog('Migrate', { name: owner.name })
    f.settle(40_000)
    return u
  }

  it('a [BOX] object: the scripts arrived, the AVsitter ones are removed, the new ones stay not running', async () => {
    const f = await avFurniture(['[AV]sitA', '[AV]sitB'], 'Bench [BOX]')
    const u = await migrate(f, ['[LS]sit'])
    u.s.answerDialog('APPLY', { name: owner.name })
    f.settle(30_000)
    expect(u.s.chat.some((c) => c.channel === PIN && c.text.startsWith('MIGRATE_EXPECT|'))).toBe(true)
    expect(u.s.chat.some((c) => c.channel === PIN && c.text.startsWith('MIGRATE_START|'))).toBe(false)
    expect(u.told().join('\n')).toContain('done: removed 2, started 0.')
    expect(names(f)).not.toContain('[AV]sitA')
    expect(f.prims[0]!.inventory.find((i) => i.name === '[LS]sit')!.script!.running).toBe(false)
  })

  it('[AV]faces, [AV]camera and [AV]camera 1 become [LS]faces, [LS]camera and [LS]camera 1', async () => {
    const f = await avFurniture(['[AV]sitA', '[AV]sitB', '[AV]faces', '[AV]camera', '[AV]camera 1'])
    const u = await migrate(f, ['[LS]sit', '[LS]faces', '[LS]camera', '[LS]camera 1'])
    expect(u.told()).toContain('  add: [LS]camera, [LS]camera 1, [LS]faces, [LS]sit')
    u.s.answerDialog('APPLY', { name: owner.name })
    f.settle(30_000)
    expect(u.told().join('\n')).toContain('done: removed 5, started 4.')
  })
})

describe('Migrate', () => {
  const LSL_RECEIVER = ARCHIVE + 'Utilities/Updater/update-receiver.lsl'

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

  const names = (f: Furniture, link = 1) => f.prims[link - 1]!.inventory.map((i) => i.name)

  const scriptsOf = (f: Furniture, link = 1) => f.prims[link - 1]!.inventory.filter((i) => i.type === InventoryType.SCRIPT).map((i) => i.name).sort()

  // ---------------------------------------------------------------------------
  // Migrate
  // ---------------------------------------------------------------------------

  /** Old furniture with the original LSL receiver (or the LuaSitter one) and inert [AV] scripts. */
  async function oldFurniture(opts: { placeholders: string[]; lsReceiver?: boolean; name?: string; prims?: number; childPlaceholders?: Record<number, string[]> }) {
    const f = await buildFurniture({
      sources: { ...LS2_SCRIPTS, [RECEIVER]: opts.lsReceiver ? LS2_SCRIPTS[RECEIVER]! : LSL_RECEIVER },
      scripts: [RECEIVER],
      placeholders: opts.placeholders,
      notecards: { AVpos: 'SITTER 0\nPOSE Sit|anim1\n{Sit}<0,0,0.5><0,0,0>\nSITTER 1\nPOSE Sit|anim1\n{Sit}<1,0,0.5><0,0,0>' },
      animations: ['anim1'],
      prims: opts.prims,
      primNames: opts.name ? { 1: opts.name } : undefined,
    })
    for (const name of opts.placeholders) f.script(name).start()
    f.script(RECEIVER).start()
    f.settle(1_000)
    return f
  }

  /** A sender with the LuaSitter receiver and the given LuaSitter scripts (real sources, not running). */
  async function migrator(f: Furniture, scripts: string[], opts: { receiver?: boolean; inert?: boolean } = {}) {
    const map: Record<string, string | typeof INERT> = {}
    if (opts.receiver !== false) map[RECEIVER] = LS2_SCRIPTS[RECEIVER]!
    for (const n of scripts) {
      const base = n.replace(/ \d+$/, '')
      map[n] = opts.inert ? INERT : LS2_SCRIPTS[base] ?? (base.startsWith('[LS]') ? INERT : REPO + 'LuaSitter1/' + base + '.luau')
    }
    const u = await senderNear(f, { scripts: map })
    u.touch()
    return u
  }

  it('every AVsitter2 script in the archive has a LuaSitter2 replacement in the plan', async () => {
    const AV2 = ['[AV]sitA', '[AV]sitB', '[AV]adjuster', '[AV]select', '[AV]root', '[AV]root-security', '[AV]prop',
      '[AV]sequence', '[AV]favs', '[AV]menu', '[AV]faces', '[AV]camera', '[AV]root-RLV', '[AV]root-RLV-extra',
      '[AV]root-control', '[AV]LockGuard', '[AV]LockMeister', '[AV]Xcite!']
    const f = await oldFurniture({ placeholders: AV2 })
    const want = ['[LS]sit', '[LS]adjuster', '[LS]select', '[LS]root', '[LS]root-security', '[LS]plugins', '[LS]menu',
      '[LS]faces', '[LS]camera', '[LS]root-RLV', '[LS]root-control', '[LS]LockGuard', '[LS]LockMeister', '[LS]Xcite!']
    // inert stand-ins: only the names matter here ([LS]menu would remove itself next to [LS]sit,
    // as [AV]menu does next to [AV]sitA)
    const u = await migrator(f, want, { inert: true })
    u.choose('Migrate', 40_000)
    const add = u.told().find((t) => t.startsWith('  add: '))!.slice(7).split(', ')
    expect(add.sort()).toEqual([...want].sort())
    expect(u.told().some((t) => t.startsWith('  keep: '))).toBe(false)
    u.choose('APPLY', 90_000)
    expect(u.told().join('\n')).toContain(`done: removed ${AV2.length}, started ${want.length}.`)
    expect(scriptsOf(f)).toEqual([...want, RECEIVER].sort())
  })

  it('AVsitter1 furniture: AVsit copies, AVselect, AVplus, AVadjuster become their LuaSitter1 versions', async () => {
    const AV1 = ['AVsit', 'AVsit 1', 'AVselect', 'AVplus', 'AVadjuster']
    const f = await oldFurniture({ placeholders: AV1 })
    const want = ['LSsit', 'LSsit 1', 'LSselect', 'LSplus', 'LSadjuster']
    const u = await migrator(f, want)
    u.choose('Migrate', 40_000)
    u.choose('APPLY', 60_000)
    expect(u.told().join('\n')).toContain('done: removed 5, started 5.')
    expect(scriptsOf(f)).toEqual([...want, RECEIVER].sort())
  })

  it('a second Migrate after KEEP finds nothing to migrate and changes nothing', async () => {
    const f = await oldFurniture({ placeholders: ['[AV]sitA', '[AV]sitB'] })
    let u = await migrator(f, ['[LS]sit'])
    u.choose('Migrate', 40_000)
    u.choose('APPLY', 30_000)
    u.choose('KEEP', 2_000)
    const before = scriptsOf(f)
    u.touch()
    u.choose('Migrate', 40_000)
    expect(u.told()).toContain('Furniture (link 0): no AVsitter scripts.')
    expect(u.told().at(-1)).toBe('Nothing to migrate.')
    expect(scriptsOf(f)).toEqual(before)
  })

  it('a mixed prim (an [LS]sit already next to [AV]sitA) ends with one running [LS]sit', async () => {
    const f = await oldFurniture({ placeholders: ['[AV]sitA', '[AV]sitB', '[LS]sit'] })
    const u = await migrator(f, ['[LS]sit'])
    u.choose('Migrate', 40_000)
    u.choose('APPLY', 30_000)
    expect(scriptsOf(f)).toEqual(['[LS]sit', RECEIVER].sort())
    expect(f.prims[0]!.inventory.find((i) => i.name === '[LS]sit')!.script!.running).toBe(true)
  })

  it('a no-mod furniture: nothing is deleted (the sender cannot load scripts there)', async () => {
    const f = await oldFurniture({ placeholders: ['[AV]sitA', '[AV]sitB'], lsReceiver: true })
    const root = f.prims[0]!
    root.permMask = { ...root.permMask, owner: root.permMask.owner & ~PERM_MODIFY }
    const u = await migrator(f, ['[LS]sit'])
    u.choose('Migrate', 40_000)
    u.choose('APPLY', 30_000)
    expect(names(f)).toContain('[AV]sitA')
    expect(u.told().join('\n')).toContain('NOT migrated, these scripts did not arrive (nothing was removed): [LS]sit')
  })

  // FIXED (LuaSitter only): for a [BOX] object the sender sent no MIGRATE_START list, so
  // the receiver deleted the AVsitter scripts without checking that the LuaSitter ones
  // arrived. The sender now lists them with MIGRATE_EXPECT (checked, not started).
  it('a [BOX] object whose new scripts did not arrive keeps its AVsitter scripts', async () => {
    const f = await oldFurniture({ placeholders: ['[AV]sitA', '[AV]sitB'], lsReceiver: true, name: 'Bench [BOX]' })
    const u = await migrator(f, ['[LS]sit'])
    u.choose('Migrate', 40_000)
    u.s.mock('llRemoteLoadScriptPin', () => undefined) // the new scripts get lost on the way
    u.choose('APPLY', 30_000)
    expect(names(f)).toContain('[AV]sitA')
  })

  it('a prim with only some AVsitter scripts (a child prim with [AV]camera 1) is migrated on its own', async () => {
    const f = await buildFurniture({
      sources: { ...LS2_SCRIPTS, [RECEIVER]: LSL_RECEIVER },
      scripts: [RECEIVER],
      placeholders: ['[AV]sitA', '[AV]sitB'],
      prims: 2,
      notecards: { AVpos: 'SITTER 0\nPOSE Sit|anim1' },
      animations: ['anim1'],
    })
    f.start()
    // the child prim: its own LSL receiver and an [AV]camera 1
    await addScript(f.prims[1]!, { name: RECEIVER, source: path.normalize(LSL_RECEIVER) })
    await addScript(f.prims[1]!, { name: '[AV]camera 1', source: INERT })
    f.settle(1_000)
    const u = await migrator(f, ['[LS]sit', '[LS]camera 1'])
    u.choose('Migrate', 40_000)
    expect(u.told()).toContain('Found 2 prims with an update receiver...')
    u.choose('APPLY', 60_000)
    expect(scriptsOf(f, 1)).toEqual(['[LS]sit', RECEIVER].sort())
    expect(scriptsOf(f, 2)).toEqual(['[LS]camera 1', RECEIVER].sort())
  })

  it('migrating while someone sits: after standing up, the next sitter gets the LuaSitter menu and pose', async () => {
    const f = await oldFurniture({ placeholders: ['[AV]sitA', '[AV]sitB', '[AV]sitA 1', '[AV]sitB 1'], lsReceiver: true, prims: 2 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    const u = await migrator(f, ['[LS]sit', '[LS]sit 1'])
    u.choose('Migrate', 40_000)
    u.choose('APPLY', 40_000)
    expect(u.told().join('\n')).toContain('done: removed 4, started 2.')
    f.stand(alice)
    const bob = f.avatar('Bob')
    f.sit(bob)
    f.settle(3_000)
    expect(f.playing(bob)).toEqual(['anim1'])
    f.sit(alice)
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['anim1'])
  })
})
