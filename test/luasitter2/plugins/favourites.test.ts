// [LS]plugins favourites: add, remove, play, duplicates, paging, per seat, memory full.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'
import { furniture, plugins, POSES, PROPS } from './_helpers.js'

describe('LuaSitter2 favourites', () => {
  const card = `${POSES}
BUTTON Add Fav|90401
BUTTON Del Fav|90402
BUTTON Favorites...|90403`

  it('adds the current pose to the favourites, and plays it from the favourites menu', async () => {
    const f = await furniture(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit3')
    f.click(alice, 'Add Fav')
    f.broadcast(90005, '', alice.key)
    f.click(alice, 'Sit1')
    f.click(alice, 'Favorites...')
    const favs = f.lastDialog(alice)
    expect(favs.script).toBe('[LS]plugins')
    expect(favs.buttons).toContain('Sit3')
    expect(favs.buttons).not.toContain('Sit2')
    f.click(alice, 'Sit3')
    expect(f.playing(alice)).toEqual(['anim3'])
  })

  it('removes the current pose from the favourites', async () => {
    const f = await furniture(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.click(alice, 'Add Fav')
    f.click(alice, 'Sit3')
    f.click(alice, 'Add Fav')
    f.click(alice, 'Del Fav') // Sit3 is playing
    f.click(alice, 'Favorites...')
    const favs = f.lastDialog(alice)
    expect(favs.script).toBe('[LS]plugins')
    expect(favs.buttons).toContain('Sit2')
    expect(favs.buttons).not.toContain('Sit3')
  })
})

describe('LuaSitter2 [LS]plugins favourites', () => {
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

  const card = `${POSES}\nBUTTON Add Fav|90401\nBUTTON Del Fav|90402\nBUTTON Favorites...|90403`
  const told = (f: Furniture, av: Avatar) => plugins(f).chat.filter((c) => c.to === av.key).map((c) => c.text)

  it('says when a pose is already a favourite, is not one, or there are none', async () => {
    const f = await furniture(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Favorites...')
    f.click(alice, 'Del Fav')
    f.click(alice, 'Add Fav')
    f.click(alice, 'Add Fav')
    expect(told(f, alice)).toEqual([
      'No favs found for this seat',
      'This pose is not in the favs for this seat',
      'Sit1 added to favs',
      'This pose is already in the favs for this seat',
    ])
  })

  it('removing the last favourite leaves none', async () => {
    const f = await furniture(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Add Fav')
    f.click(alice, 'Del Fav')
    f.click(alice, 'Favorites...')
    expect(told(f, alice).at(-1)).toBe('No favs found for this seat')
  })

  it('a long favourites list is paged, sorted, and [BACK] gives the pose menu', async () => {
    const many = Array.from({ length: 12 }, (_, i) => `P${String(i + 1).padStart(2, '0')}`)
    const poses = many.map((p) => `POSE ${p}|anim1`).join('\n')
    const f = await furniture(`SITTER 0\n${poses}\nBUTTON Add Fav|90401\nBUTTON Favorites...|90403`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    // add every pose: play it by link message, then 90401
    for (const p of [...many].reverse()) {
      f.broadcast(90000, p, alice.key)
      f.broadcast(90401, '', alice.key)
    }
    f.broadcast(90403, '', alice.key)
    const page1 = f.lastDialog(alice)
    expect(page1.script).toBe('[LS]plugins')
    expect(page1.buttons).toEqual(expect.arrayContaining(['P01', 'P09', '[<<]', '[>>]', '[BACK]']))
    expect(page1.buttons).not.toContain('P10')
    f.click(alice, '[>>]')
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['P10', 'P12']))
    f.click(alice, '[>>]')
    expect(f.lastDialog(alice).buttons).toContain('P01')
    f.click(alice, '[<<]') // before the first page: the last page (FIX)
    expect(f.lastDialog(alice).buttons).toContain('P12')
    f.click(alice, 'P11')
    expect(f.linked()).toContainEqual({ num: 90008, str: 'P11', id: alice.key })
    f.click(alice, '[BACK]')
    expect(f.lastDialog(alice).script).toBe('[LS]sit')
  })

  it('favourites belong to the seat: after a swap the other seat has none', async () => {
    const card2 = `SITTER 0\nSYNC S|anim1\nSYNC T|anim2\n{S}<0,0,0.5><0,0,0>\n{T}<0,0,0.5><0,0,0>\nBUTTON Add Fav|90401\nBUTTON Favorites...|90403\nSITTER 1\nSYNC S|anim1\nSYNC T|anim2\n{S}<1,0,0.5><0,0,0>\n{T}<1,0,0.5><0,0,0>`
    const f = await furniture(card2, { sitters: 2 })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.broadcast(90000, 'T', alice.key)
    f.broadcast(90401, '', alice.key)
    f.broadcast(90030, '0', '1')
    f.broadcast(90403, '', alice.key)
    expect(told(f, alice).at(-1)).toBe('No favs found for this seat')
  })
})

describe('favourites with long names', () => {
  it('names over 24 bytes are shortened on the button, and each button plays its own pose (FIX)', async () => {
    const names = ['ひざまくらでおやすみ', 'ひざまくらでおやすむ', 'Short']
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: ['[LS]sit', '[LS]plugins'], animations: ['anim1', 'anim2', 'anim3'],
      notecards: { LSpos: ['SITTER 0', ...names.flatMap((n, i) => [`POSE ${n}|anim${i + 1}`, `{${n}}<0,0,0.5><0,0,0>`])].join('\n') },
    })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    for (const n of names) {
      f.broadcast(90000, n, alice.key)
      f.settle(2_000)
      f.broadcast(90401, '', alice.key)
      f.settle(1_000)
    }
    const played: string[] = []
    for (let i = 0; i < 3; i++) {
      f.broadcast(90403, '', alice.key)
      f.settle(1_000)
      const d = f.lastDialog(alice)
      expect(d.script).toBe('[LS]plugins')
      const buttons = d.buttons.filter((b) => b !== '[BACK]')
      expect(buttons.every((b) => Buffer.byteLength(b) <= 24)).toBe(true)
      f.click(alice, buttons[i]!)
      f.settle(2_000)
      played.push(...f.playing(alice))
    }
    expect(played.sort()).toEqual(['anim1', 'anim2', 'anim3'])
  })
})
