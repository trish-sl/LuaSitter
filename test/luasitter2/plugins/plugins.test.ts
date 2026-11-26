// [LS]plugins as a whole: reading the notecard (NAK fallback, ◆ lines), reloading, mixed setups with LSL
// sit scripts, menu mode, limits.
import { describe, it, expect } from 'vitest'
import { addScript } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, INERT } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { names, plugins, POSES, PROPS, said } from './_helpers.js'

async function furniture(card: string, opts: { notecards?: Record<string, string>; scripts?: string[]; sitters?: number; sounds?: boolean } = {}) {
  const sitters = opts.sitters ?? 1
  const sits = ['[LS]sit']
  for (let i = 1; i < sitters; i++) sits.push(`[LS]sit ${i}`)
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? [...sits, '[LS]plugins'],
    prims: sitters,
    notecards: { LSpos: card, ...(opts.notecards ?? {}) },
    animations: ['anim1', 'anim2', 'anim3'],
    objects: PROPS,
  })
  f.start()
  return f
}

/** Drop an empty script into a prim of the running furniture, as the owner does. */
async function dropInert(f: Furniture, name: string, link = 1) {
  await addScript(f.prims[link - 1]!, { source: INERT, name, language: 'slua' })
  f.settle(2_000)
}

async function chair(card: string, opts: { scripts?: string[]; prims?: number; objects?: Record<string, string[]>; animations?: string[]; notecards?: Record<string, string>; beforeStart?: (f: Furniture) => void } = {}) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? ['[LS]sit'],
    prims: opts.prims,
    notecards: { LSpos: card, ...(opts.notecards ?? {}) },
    animations: opts.animations ?? ['anim1', 'anim2', 'anim3'],
    objects: opts.objects,
  })
  opts.beforeStart?.(f)
  f.start()
  return f
}

describe('LuaSitter2 [LS]plugins reloading and edge cases', () => {
  const NAK = '\n\x15\n'

  it('reads props and sequences through the dataserver when the fast reader answers NAK', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { LSpos: `${POSES}\nSEQUENCE Scene\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`, '[LS]sequence_settings': 'SEQUENCE Scene\nSAY hello\nWAIT 10' },
      animations: ['anim1', 'anim2', 'anim3'],
      objects: PROPS,
    })
    plugins(f).mock('llGetNotecardLineSync', () => NAK)
    f.start()
    f.settle(5_000)
    expect(plugins(f).callsOf('llGetNotecardLine').length).toBeGreaterThan(0)
    const ready = f.printed('[LS]plugins').join('\n')
    expect(ready).toContain('1 Props Ready')
    expect(ready).toContain('1 Sequences Ready')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(names(f)).toEqual(['ball'])
  })

  it('editing the pose notecard removes the props and reloads', async () => {
    const f = await furniture(`${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(names(f)).toEqual(['ball'])
    f.setNotecard('LSpos', `${POSES}\nPROP Sit2|cube|G1|<0,0,1>|<0,0,0>`)
    f.settle(3_000)
    expect(names(f)).toEqual([])
    expect(f.printed('[LS]plugins').filter((t) => t.includes('Props Ready'))).toHaveLength(2)
  })

  it('a prop rezzed before the furniture is rezzed again keeps no listen on the old channel', async () => {
    const f = await furniture(`${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(plugins(f).listens.filter((l) => l.active)).toHaveLength(1)
    plugins(f).fire('on_rez', { start_param: 0 })
    f.settle()
    expect(plugins(f).listens.filter((l) => l.active)).toHaveLength(0)
  })

  it('LOOP in the middle loops back to that line after the last step', async () => {
    const f = await furniture(`${POSES}\nSEQUENCE Scene`, { notecards: { '[LS]sequence_settings': 'SEQUENCE Scene\nSAY intro\nLOOP\nSAY verse\nWAIT 2' } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Scene')
    f.settle(5_000)
    const out = said(f)
    expect(out.filter((t) => t === 'intro')).toHaveLength(1)
    expect(out.filter((t) => t === 'verse').length).toBeGreaterThanOrEqual(2)
  })

  it('swapping sitters stops a running sequence', async () => {
    const card = `SITTER 0\nSYNC S|anim1\n{S}<0,0,0.5><0,0,0>\nSEQUENCE Scene\nSITTER 1\nSYNC S|anim2\n{S}<1,0,0.5><0,0,0>`
    const f = await furniture(card, { sitters: 2, notecards: { '[LS]sequence_settings': 'SEQUENCE Scene\nSAY tick\nWAIT 2\nLOOP' } })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.click(alice, 'Scene')
    f.broadcast(90030, '0', '1')
    const ticks = said(f).filter((t) => t === 'tick').length
    f.settle(6_000)
    expect(said(f).filter((t) => t === 'tick').length).toBe(ticks)
  })

  it('favourite buttons from someone not seated do nothing but give the menu back', async () => {
    const f = await furniture(`${POSES}\nBUTTON Add Fav|90401`)
    const bob = f.avatar('Bob')
    f.broadcast(90401, '', bob.key)
    f.broadcast(90402, '', bob.key)
    expect(plugins(f).chat.filter((c) => c.to === bob.key)).toHaveLength(0)
    expect(f.linked().filter((m) => m.num === 90005 && m.id === bob.key)).toHaveLength(2)
  })

  it('"Memory full" stops adding favourites', async () => {
    const f = await furniture(`${POSES}\nBUTTON Add Fav|90401`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    plugins(f).mock('llGetUsedMemory', () => 1_000_000)
    plugins(f).mock('llGetMemoryLimit', () => 1_000_000)
    f.click(alice, 'Add Fav')
    expect(plugins(f).chat.filter((c) => c.to === alice.key).map((c) => c.text)).toEqual(['Memory full'])
  })
})

describe('LuaSitter2 [LS]plugins: mixed setups and limits', () => {
  const POSES = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.5><0,0,0>`

  const plugins = (f: Furniture) => f.script('[LS]plugins')
  const commands = (f: Furniture) => plugins(f).chat.filter((c) => c.channel < 0 && c.type === 'say').map((c) => c.text)

  it('works with the LSL "[AV]sitA" of a mixed setup: a pose change removes the prop by index', async () => {
    const f = await chair(`${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`, {
      scripts: ['[LS]plugins'],
      objects: { ball: ['[LS]object'] },
    })
    // no [LS]sit: an inert "[AV]sitA" stands in for the LSL sit script
    await dropInert(f, '[AV]sitA')
    const alice = f.avatar('Alice')
    f.broadcast(90070, '0', alice.key)
    f.broadcast(90045, '0|Sit2|anim2', alice.key)
    f.settle(2_000)
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['ball'])
    f.broadcast(90045, '0|Sit1|anim1', alice.key)
    f.settle(2_000)
    expect(commands(f)).toContain('REM_INDEX|0')
    expect(f.rezzed()).toHaveLength(0)
  })

  it('without a sit script (menu mode), a sitter standing removes the props in-world only (REM_WORLD)', async () => {
    const f = await chair(`${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`, { scripts: ['[LS]plugins'], objects: { ball: ['[LS]object'] } })
    const alice = f.avatar('Alice')
    f.broadcast(90200, 'Sit2', alice.key)
    f.settle(2_000)
    expect(f.rezzed()).toHaveLength(1)
    f.broadcast(90065, '0', alice.key)
    f.settle(2_000)
    expect(commands(f)).toContain('REM_WORLD|0')
    expect(f.rezzed()).toHaveLength(0)
  })

  it('reads PROP lines after a ◆ (DUMP output pasted into the notecard)', async () => {
    const f = await chair(`${POSES}\n◆PROP Sit2|ball|G1|<0,0,1>|<0,0,0>`, { scripts: ['[LS]sit', '[LS]plugins'], objects: { ball: ['[LS]object'] } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['ball'])
  })

  it('keeps at most 100 props and says so for the others', async () => {
    const lines = Array.from({ length: 102 }, (_, i) => `PROP Sit2|ball|G${i}|<0,0,1>|<0,0,0>`).join('\n')
    const f = await chair(`${POSES}\n${lines}`, { scripts: ['[LS]plugins'], objects: { ball: ['[LS]object'] } })
    const warned = f.printed('[LS]plugins').filter((l) => l.includes('Max props is 100, could not add prop!'))
    expect(warned).toHaveLength(2)
    expect(f.printed('[LS]plugins').some((l) => l.includes('100 Props Ready'))).toBe(true)
  })

  it('reads several sequences from the settings notecard', async () => {
    const f = await chair(`${POSES}\nSEQUENCE First\nSEQUENCE Second`, {
      scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { '[LS]sequence_settings': 'SEQUENCE First\nSAY one\nWAIT 5\nSEQUENCE Second\nSAY two\nWAIT 5' },
    })
    expect(f.printed('[LS]plugins').some((l) => l.includes('2 Sequences Ready'))).toBe(true)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Second')
    expect(plugins(f).chat.filter((c) => c.channel === 0).map((c) => c.text)).toContain('two')
  })

  it('▶▶ while paused steps through PLAY, WAIT and LOOP but stays paused until ▶', async () => {
    const f = await chair(`${POSES}\nSEQUENCE Scene`, {
      scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { '[LS]sequence_settings': 'SEQUENCE Scene\nPLAY Sit1\nWAIT 10\nPLAY Sit2\nWAIT 10\nLOOP' },
    })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Scene')
    expect(f.playing(alice)).toEqual(['anim1'])
    f.click(alice, '▮▮')
    f.click(alice, '▶▶') // PLAY Sit2, then the WAIT: no timer while paused
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    f.settle(30_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    f.click(alice, '▶▶') // the LOOP: back to the start, still paused
    f.settle(30_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    f.click(alice, '▶') // resumes from the start
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('favourites: nothing is added before a pose is known, and the list opened twice keeps one listen', async () => {
    const f = await chair(`${POSES}\nBUTTON Add Fav|90401\nBUTTON Favorites...|90403`, { scripts: ['[LS]plugins'] })
    const alice = f.avatar('Alice')
    const told = () => plugins(f).chat.filter((c) => c.to === alice.key).map((c) => c.text)
    // seated (90060) but no pose yet (no 90045)
    f.broadcast(90060, '0', alice.key)
    f.broadcast(90401, '', alice.key)
    expect(told()).toEqual([])
    expect(f.linked()).toContainEqual({ num: 90005, str: '', id: alice.key })
    f.broadcast(90045, '0|Sit2|anim2', alice.key)
    f.broadcast(90401, '', alice.key)
    expect(told()).toEqual(['Sit2 added to favs'])
    const before = plugins(f).listens.length
    f.broadcast(90403, '', alice.key)
    f.broadcast(90403, '', alice.key)
    expect(plugins(f).listens.length).toBe(before + 1)
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['Sit2', '[BACK]']))
  })
})
