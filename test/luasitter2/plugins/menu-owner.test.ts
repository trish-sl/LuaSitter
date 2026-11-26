// [LS]menu [OWNER] options: [NEW] (prop chooser), [SAVE], [CLEAR], [RESET], [DUMP].
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { LAMP, menu, owner, reply } from './_helpers.js'

async function lamp(card = LAMP, opts: { scripts?: string[]; objects?: Record<string, string[]>; placeholders?: string[]; prims?: number } = {}) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? ['[LS]menu'],
    notecards: { LSpos: card },
    objects: opts.objects,
    placeholders: opts.placeholders,
    prims: opts.prims,
  })
  f.start()
  return f
}

/** What the menu said to the owner (DUMP lines), without the ◆ marker. */
// the DUMP lines, said to the owner with llRegionSayTo (print() output is in `chat` too, as llOwnerSay)
const dumped = (f: Furniture) => menu(f).chat.filter((c) => c.type === 'regionSayTo').map((c) => c.text.replace(/^◆/, ''))

describe('LuaSitter2 [LS]menu prop options ([OWNER])', () => {
  const props = { ball: ['[LS]object'], cube: ['[LS]object'] }

  it('[OWNER] only appears with a prop script ([LS]plugins or the LSL [AV]prop)', async () => {
    const alone = await lamp()
    alone.touch(owner)
    expect(alone.lastDialog(owner).buttons).not.toContain('[OWNER]')
    const mixed = await lamp(LAMP, { placeholders: ['[AV]prop'] })
    mixed.touch(owner)
    expect(mixed.lastDialog(owner).buttons).toContain('[OWNER]')
    mixed.click(owner, '[OWNER]')
    expect(mixed.lastDialog(owner).buttons).toEqual(expect.arrayContaining(['[NEW]', '[DUMP]', '[SAVE]', '[CLEAR]', '[SECURITY]', '[RESET]']))
  })

  it('[NEW] and [DUMP] are hidden when the prop script is not copy and transfer', async () => {
    const f = await lamp(LAMP, { scripts: ['[LS]menu', '[LS]plugins'] })
    menu(f).mock('llGetInventoryPermMask', () => 0x8000) // copy only
    f.touch(owner)
    f.click(owner, '[OWNER]')
    const d = f.lastDialog(owner)
    expect(d.buttons).not.toContain('[NEW]')
    expect(d.buttons).not.toContain('[DUMP]')
    expect(d.buttons).toContain('[SAVE]')
  })

  it('[NEW]: choose a prop from the inventory, name its button, and it is added to the menu (90173)', async () => {
    const f = await lamp(LAMP, { scripts: ['[LS]menu', '[LS]plugins'], objects: props })
    f.touch(owner)
    f.click(owner, '[OWNER]')
    f.click(owner, '[NEW]')
    const chooser = f.lastDialog(owner)
    expect(chooser.message).toContain('(Page 1/1)')
    expect(chooser.message).toContain('1.ball')
    expect(chooser.message).toContain('2.cube')
    expect(f.linked()).toContainEqual({ num: 90200, str: '', id: '' }) // props cleared first
    f.click(owner, '2')
    expect(f.lastDialog(owner).message).toContain('Please type a button name for your prop\nProp: cube')
    reply(f, owner, '') // an empty name asks again
    expect(f.lastDialog(owner).message).toContain('Prop: cube')
    reply(f, owner, 'My Cube')
    expect(f.linked()).toContainEqual({ num: 90173, str: 'My Cube', id: 'cube' })
    expect(f.lastDialog(owner).message).toContain('Prop options')
    f.click(owner, '[BACK]')
    expect(f.lastDialog(owner).buttons).toContain('My Cube')
    f.click(owner, 'My Cube')
    expect(f.linked()).toContainEqual({ num: 90200, str: 'My Cube', id: OWNER })
  })

  it('a prop added from a submenu keeps the submenu (FIX: the index was not shifted)', async () => {
    const f = await lamp(LAMP, { scripts: ['[LS]menu', '[LS]plugins'], objects: props })
    f.touch(owner)
    f.click(owner, 'Colours*')
    f.click(owner, '[OWNER]')
    f.click(owner, '[NEW]')
    f.click(owner, '1')
    reply(f, owner, 'Ball')
    reply(f, owner, '[>>]') // any reply that only re-shows the current menu
    const d = f.lastDialog(owner)
    expect(d.buttons).toEqual(expect.arrayContaining(['Red', 'Blue']))
  })

  it('a prop that is not copy for the next owner is refused', async () => {
    const f = await lamp(LAMP, { scripts: ['[LS]menu', '[LS]plugins'], objects: props })
    f.touch(owner)
    f.click(owner, '[OWNER]')
    f.click(owner, '[NEW]')
    f.click(owner, '1')
    menu(f).mock('llGetInventoryPermMask', () => 0x2000 | 0x4000) // transfer and modify, no copy
    reply(f, owner, 'Ball')
    expect(menu(f).chat.map((c) => c.text)).toContain("Could not add prop 'ball'. Props and their content must be COPY-OK for NEXT owner.")
    expect(f.linked().filter((m) => m.num === 90173)).toHaveLength(0)
  })

  it('the prop chooser pages long inventories and shortens long names', async () => {
    const objects: Record<string, string[]> = {}
    for (let i = 1; i <= 11; i++) objects[`prop${String(i).padStart(2, '0')}`] = ['[LS]object']
    objects['a prop with a very long name that goes on and on and on, far beyond sixty-five characters'] = ['[LS]object']
    const f = await lamp(LAMP, { scripts: ['[LS]menu', '[LS]plugins'], objects })
    f.touch(owner)
    f.click(owner, '[OWNER]')
    f.click(owner, '[NEW]')
    const page1 = f.lastDialog(owner)
    expect(page1.message).toContain('(Page 1/2)')
    expect(page1.message).toMatch(/1\.a prop with a very long name.*\.\.\n/)
    expect(page1.message).not.toContain('sixty-five characters')
    expect(page1.buttons).toEqual(expect.arrayContaining(['1', '9', '[BACK]', '[<<]', '[>>]']))
    f.click(owner, '[>>]')
    const page2 = f.lastDialog(owner)
    expect(page2.message).toContain('(Page 2/2)')
    expect(page2.message).toContain('1.prop09')
    expect(page2.buttons).toContain(' ') // filler buttons on a short page
    f.click(owner, '[>>]')
    expect(f.lastDialog(owner).message).toContain('(Page 1/2)')
    f.click(owner, '[<<]')
    expect(f.lastDialog(owner).message).toContain('(Page 2/2)')
    f.click(owner, '3')
    expect(f.lastDialog(owner).message).toContain('Prop: prop11')
  })

  /** Owner: [OWNER] > [NEW] with these prop names; the numbered lines of the chooser. */
  async function chooserLines(names: string[]) {
    const objects: Record<string, string[]> = {}
    for (const n of names) objects[n] = ['[LS]object']
    const f = await lamp(LAMP, { scripts: ['[LS]menu', '[LS]plugins'], objects })
    f.touch(owner)
    f.click(owner, '[OWNER]')
    f.click(owner, '[NEW]')
    return { f, lines: f.lastDialog(owner).message.split('\n').filter((l) => /^\d\./.test(l)) }
  }

  it('the prop chooser shortens names to 44 characters when they are long together', async () => {
    // 7 names of 60 characters: over 412 together, so each is cut to 44 characters and ".."
    const { lines } = await chooserLines(Array.from({ length: 7 }, (_, i) => `prop ${i + 1} ${'x'.repeat(53)}`))
    expect(lines).toHaveLength(7)
    expect(lines[0]).toBe(`1.prop 1 ${'x'.repeat(37)}..`)
  })

  // FIX (also upstream AVsitter): with 9 names of about 50 characters the chooser text
  // was over llDialog's 512-byte limit even after shortening to 44 characters, so the
  // owner got no chooser at all. The names are now shortened to fit.
  it('the prop chooser shows 9 long names within the 512-byte dialog limit', async () => {
    const { f, lines } = await chooserLines(Array.from({ length: 9 }, (_, i) => `prop ${i + 1} with a rather long name, fifty characters`))
    expect(menu(f).chat.map((c) => c.text)).not.toContain('llDialog: message too long, must be less than 512 characters')
    expect(lines).toHaveLength(9)
    expect(new TextEncoder().encode(f.lastDialog(owner).message).length).toBeLessThan(512)
    expect(lines[0]).toMatch(/^1\.prop 1 with a rather long name.*\.\.$/)
  })

  it('the prop chooser says so when there are no props', async () => {
    const f = await lamp(LAMP, { scripts: ['[LS]menu', '[LS]plugins'] })
    f.touch(owner)
    f.click(owner, '[OWNER]')
    f.click(owner, '[NEW]')
    const d = f.lastDialog(owner)
    expect(d.message).toContain('No items of required type in the prim inventory.')
    expect(d.buttons).toEqual(['[BACK]'])
  })

  it('[SAVE] sends 90101 and shows the options again; [CLEAR] clears the props', async () => {
    const f = await lamp(LAMP, { scripts: ['[LS]menu', '[LS]plugins'] })
    f.touch(owner)
    f.click(owner, '[OWNER]')
    f.click(owner, '[SAVE]')
    expect(f.linked()).toContainEqual({ num: 90101, str: '0|[SAVE]', id: '' })
    expect(f.lastDialog(owner).message).toContain('Prop options')
    const cleared = f.linked().filter((m) => m.num === 90200 && m.str === '').length
    f.click(owner, '[CLEAR]')
    expect(f.linked().filter((m) => m.num === 90200 && m.str === '').length).toBe(cleared + 1)
    expect(f.printed('[LS]menu').join('\n')).toContain('Props have been cleared!')
    expect(f.lastDialog(owner).buttons).toContain('On')
  })

  it('[RESET] clears the props, then resets the prop script and itself 1 s later', async () => {
    const f = await lamp(LAMP, { scripts: ['[LS]menu', '[LS]plugins'] })
    f.touch(owner)
    f.click(owner, '[OWNER]')
    f.script('[LS]menu').answerDialog('[RESET]', { name: owner.name })
    f.advance(500)
    expect(menu(f).callsOf('llResetOtherScript')).toHaveLength(0)
    f.settle(1_000)
    expect(menu(f).callsOf('llResetOtherScript').map((c) => String(c.args[0]))).toEqual(['[LS]plugins'])
    expect(f.linked()).toContainEqual({ num: 90200, str: '', id: '' })
  })

  it('[DUMP] writes TEXT, MENU, TOMENU and BUTTON lines (90200 left out), then asks the props', async () => {
    const f = await lamp(`${LAMP}\nBUTTON Ball`, { scripts: ['[LS]menu', '[LS]plugins'] })
    f.touch(owner)
    f.click(owner, '[OWNER]')
    f.click(owner, '[DUMP]')
    f.settle(5_000)
    const out = dumped(f).filter((t) => t.trim() !== '')
    expect(out).toEqual([
      '--✄--COPY BELOW INTO "LSpos" NOTECARD--✄--',
      'TEXT Lamp controls\\nPick one',
      'BUTTON On|5001',
      `BUTTON Off|5002|off|key-1`,
      'TOMENU Colours',
      'MENU Colours',
      'BUTTON Red|5003|red',
      'BUTTON Blue|5003|blue',
      'BUTTON Ball',
      '--✄--COPY ABOVE INTO "LSpos" NOTECARD--✄--',
    ])
    expect(menu(f).chat.filter((c) => c.type === 'regionSayTo').every((c) => c.to === OWNER)).toBe(true)
  })

  it('the menu listen is closed 120 s after the last dialog', async () => {
    const f = await lamp()
    const bob = f.avatar('Bob')
    f.touch(bob)
    const removed = () => menu(f).callsOf('llListenRemove').length
    const open = removed()
    f.settle(118_000)
    expect(removed()).toBe(open)
    f.settle(3_000)
    expect(removed()).toBe(open + 1)
    expect(menu(f).listens.filter((l) => l.active)).toHaveLength(0)
  })
})
