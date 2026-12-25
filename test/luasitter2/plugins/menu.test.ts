// [LS]menu (a menu prim without sit scripts): BUTTON lines, [BACK], paging, labels cut to fit llDialog,
// Unicode, reloading, security, and listens.
import { describe, it, expect } from 'vitest'
import { addScript } from '@rezless/vitest'
import { buildFurniture, GROUP, LS2_SCRIPTS, INERT, OTHER_GROUP } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'
import { LAMP, menu, owner, reply } from './_helpers.js'

const NAK = '\n\x15\n'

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

const card = (...poses: string[]) =>
  ['SITTER 0', ...poses.map((p, i) => `POSE ${p}|anim${i + 1}`), ...poses.map((p, i) => `{${p}}<0,0,${0.5 + i * 0.1}><0,0,0>`)].join('\n')

const DEBUG_CHANNEL = 2147483647

const bytes = (s: string) => Buffer.byteLength(s, 'utf8')

const dialogErrors = (f: Furniture, script: string) =>
  f.script(script).chat.filter((c) => c.channel === DEBUG_CHANNEL && c.text.includes('llDialog')).map((c) => c.text)

/** Walk the pages of the current menu with [>>] until it wraps; the set of pose buttons seen. */
function walkPages(f: Furniture, av: Avatar, prefix = 'Pose'): { seen: Set<string>; pages: number } {
  const first = JSON.stringify(f.lastDialog(av).buttons)
  const seen = new Set<string>()
  let pages = 0
  for (let i = 0; i < 10; i++) {
    const page = f.lastDialog(av).buttons
    expect(page.length).toBeLessThanOrEqual(12)
    pages += 1
    for (const b of page) if (b.startsWith(prefix)) seen.add(b)
    if (!page.includes('[>>]')) break
    f.click(av, '[>>]')
    if (JSON.stringify(f.lastDialog(av).buttons) === first) break
  }
  return { seen, pages }
}

describe('LuaSitter2 [LS]menu menus', () => {
  it('TEXT with \\n shows on two lines, and a BUTTON with a message and key sends them', async () => {
    const f = await lamp()
    const bob = f.avatar('Bob')
    f.touch(bob)
    expect(f.lastDialog(bob).message).toContain('Lamp controls\nPick one')
    f.click(bob, 'Off')
    expect(f.linked()).toContainEqual({ num: 5002, str: 'off', id: 'key-1' })
  })

  it('a "+" after the number keeps the menu open (LuaSitter); without it the menu closes', async () => {
    const f = await lamp(['BUTTON On|5001+', 'BUTTON Off|5002'].join('\n'))
    const bob = f.avatar('Bob')
    f.touch(bob)
    const before = f.dialogsFor(bob).length
    f.click(bob, 'On')
    expect(f.linked()).toContainEqual({ num: 5001, str: 'On', id: bob.key })
    expect(f.dialogsFor(bob).length).toBe(before + 1)
    expect(f.lastDialog(bob).buttons).toEqual(expect.arrayContaining(['On', 'Off']))
    f.click(bob, 'Off')
    expect(f.linked()).toContainEqual({ num: 5002, str: 'Off', id: bob.key })
    expect(f.dialogsFor(bob).length).toBe(before + 1)
  })

  it('[BACK] in a submenu returns to the top menu', async () => {
    const f = await lamp()
    const bob = f.avatar('Bob')
    f.touch(bob)
    f.click(bob, 'Colours*')
    expect(f.lastDialog(bob).buttons).toEqual(expect.arrayContaining(['[BACK]', 'Red', 'Blue']))
    f.click(bob, '[BACK]')
    expect(f.lastDialog(bob).buttons).toEqual(expect.arrayContaining(['On', 'Off', 'Colours*']))
    expect(f.lastDialog(bob).buttons).not.toContain('[BACK]')
  })

  it('a long menu is paged with [<<] and [>>], wrapping around', async () => {
    const buttons = Array.from({ length: 14 }, (_, i) => `BUTTON B${i + 1}|6000`).join('\n')
    const f = await lamp(buttons)
    const bob = f.avatar('Bob')
    f.touch(bob)
    const page1 = f.lastDialog(bob).buttons
    expect(page1).toEqual(expect.arrayContaining(['[<<]', '[>>]', 'B1', 'B10']))
    expect(page1).not.toContain('B11')
    f.click(bob, '[>>]')
    const page2 = f.lastDialog(bob).buttons
    expect(page2).toEqual(expect.arrayContaining(['B11', 'B14', '[<<]', '[>>]']))
    expect(page2).not.toContain('B1')
    f.click(bob, '[>>]') // past the last page: back to the first
    expect(f.lastDialog(bob).buttons).toContain('B1')
    f.click(bob, '[<<]') // before the first page: the last
    expect(f.lastDialog(bob).buttons).toContain('B14')
    f.click(bob, '[<<]')
    expect(f.lastDialog(bob).buttons).toContain('B1')
  })

  it('[<<] on the first page goes to the last page when the pages are exactly full', async () => {
    const buttons = Array.from({ length: 20 }, (_, i) => `BUTTON B${i + 1}|6000`).join('\n')
    const f = await lamp(buttons)
    const bob = f.avatar('Bob')
    f.touch(bob)
    f.click(bob, '[<<]')
    const last = f.lastDialog(bob).buttons
    expect(last).toEqual(expect.arrayContaining(['B11', 'B20']))
    expect(last).not.toContain('B10')
  })

  it('reads lines pasted from chat with the ◆ marker of a DUMP', async () => {
    const f = await lamp('[12:00] Lamp: ◆BUTTON On|5001\n◆BUTTON Off|5002')
    const bob = f.avatar('Bob')
    f.touch(bob)
    expect(f.lastDialog(bob).buttons).toEqual(expect.arrayContaining(['On', 'Off']))
    f.click(bob, 'On')
    expect(f.linked()).toContainEqual({ num: 5001, str: 'On', id: bob.key })
  })

  it('a long name is cut to 23 characters, and Unicode names are kept', async () => {
    const f = await lamp('BUTTON Abcdefghijklmnopqrstuvwxyz|6000\nBUTTON Café ☕|6001')
    const bob = f.avatar('Bob')
    f.touch(bob)
    expect(f.lastDialog(bob).buttons).toEqual(expect.arrayContaining(['Abcdefghijklmnopqrstuvw', 'Café ☕']))
    f.click(bob, 'Café ☕')
    expect(f.linked()).toContainEqual({ num: 6001, str: 'Café ☕', id: bob.key })
  })

  it('a second avatar touching within 5 s is told to wait; after 5 s they get the menu', async () => {
    const f = await lamp()
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    f.touch(bob)
    f.touch(carol)
    const d = f.lastDialog(carol)
    expect(d.message).toContain('Bob is already using the menu.')
    expect(d.buttons).toEqual(['OK'])
    f.settle(6_000)
    f.touch(carol)
    expect(f.lastDialog(carol).buttons).toContain('On')
  })

  it('90004 opens the top menu, 90005 re-shows the current submenu for the same avatar', async () => {
    const f = await lamp()
    const bob = f.avatar('Bob')
    f.broadcast(90005, 'Colours', bob.key)
    expect(f.lastDialog(bob).buttons).toContain('Red')
    f.broadcast(90005, '', bob.key) // no submenu named: the current menu again
    expect(f.lastDialog(bob).buttons).toContain('Red')
    f.broadcast(90004, '', bob.key)
    expect(f.lastDialog(bob).buttons).toContain('On')
  })

  it('90005 without a submenu name gives a different avatar the top menu (FIX of PR #78)', async () => {
    const f = await lamp()
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    f.broadcast(90005, 'Colours', bob.key)
    f.settle(6_000)
    f.broadcast(90005, '', carol.key)
    expect(f.lastDialog(carol).buttons).toContain('On')
    expect(f.lastDialog(carol).buttons).not.toContain('Red')
  })

  it('link messages from another prim are ignored, unless LMSOURCE 1', async () => {
    const bob = { key: '', name: '' }
    for (const lmsource of [0, 1]) {
      const f = await lamp(`LMSOURCE ${lmsource}\n${LAMP}`, { prims: 2 })
      const b = f.avatar('Bob')
      bob.key = b.key
      const before = f.dialogsFor(b).length
      menu(f).fire('link_message', { sender_num: 2, num: 90004, str: '', id: b.key })
      f.settle()
      expect(f.dialogsFor(b).length - before).toBe(lmsource)
    }
  })

  it('MTYPE 3: touching does not open the menu, and touches pass to the root', async () => {
    const f = await lamp(`MTYPE 3\n${LAMP}`)
    const bob = f.avatar('Bob')
    f.touch(bob)
    expect(f.dialogsFor(bob)).toHaveLength(0)
    expect(menu(f).callsOf('llPassTouches').map((c) => c.args[0])).toEqual([0, 1])
    f.broadcast(90004, '', bob.key) // a link message still opens it
    expect(f.lastDialog(bob).buttons).toContain('On')
  })

  it('reads AVpos when there is no LSpos, also through the dataserver when the fast reader answers NAK', async () => {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['[LS]menu'], notecards: { AVpos: LAMP } })
    menu(f).mock('llGetNotecardLineSync', () => NAK)
    f.start()
    f.settle(3_000)
    expect(menu(f).callsOf('llGetNotecardLine').length).toBeGreaterThan(0)
    const bob = f.avatar('Bob')
    f.touch(bob)
    expect(f.lastDialog(bob).buttons).toEqual(expect.arrayContaining(['On', 'Off', 'Colours*']))
  })

  it('reloads the menu when the notecard is edited', async () => {
    const f = await lamp()
    f.setNotecard('LSpos', 'BUTTON Dim|5009')
    f.settle(2_000)
    const bob = f.avatar('Bob')
    f.touch(bob)
    expect(f.lastDialog(bob).buttons).toContain('Dim')
    expect(f.lastDialog(bob).buttons).not.toContain('On')
  })

  it('an extra copy ("[LS]menu 1") removes itself and tells the owner', async () => {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['[LS]menu', '[LS]menu 1'], notecards: { LSpos: LAMP } })
    f.start()
    expect(f.script('[LS]menu 1').callsOf('llRemoveInventory').map((c) => String(c.args[0]))).toEqual(['[LS]menu 1'])
    expect(f.lastDialog(owner).message).toContain('Use only one copy of this script!')
    expect(f.script('[LS]menu').callsOf('llRemoveInventory')).toHaveLength(0)
  })

  it('removes itself when a sit script is added later', async () => {
    const f = await lamp()
    await addScript(f.prims[0]!, { source: INERT, name: '[LS]sit' }) // a sit script dropped in
    f.settle()
    expect(menu(f).callsOf('llRemoveInventory').map((c) => String(c.args[0]))).toContain('[LS]menu')
  })
})

describe('LuaSitter2 [LS]menu security', () => {
  it('the owner sets OWNER ONLY with [SECURITY]; others are refused, the owner still gets the menu', async () => {
    const f = await lamp(LAMP, { scripts: ['[LS]menu', '[LS]plugins'] })
    const bob = f.avatar('Bob')
    f.touch(owner)
    f.click(owner, '[OWNER]')
    f.click(owner, '[SECURITY]')
    expect(f.lastDialog(owner).message).toContain('Who is allowed to control this menu?')
    f.click(owner, 'OWNER ONLY')
    expect(f.printed('[LS]menu').join('\n')).toContain('Menu access set to: OWNER ONLY')
    expect(f.lastDialog(owner).message).toContain('Prop options') // back in the options menu
    f.settle(6_000)
    f.touch(bob)
    expect(f.lastDialog(bob).message).toContain('Sorry, the owner has set this menu to: OWNER ONLY')
    f.touch(owner)
    expect(f.lastDialog(owner).buttons).toContain('On')
  })

  it('GROUP ONLY lets in avatars of the same group, without a prop script the menu reopens', async () => {
    const f = await lamp()
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    f.touch(owner)
    reply(f, owner, '[SECURITY]')
    reply(f, owner, 'GROUP ONLY')
    expect(f.lastDialog(owner).buttons).toContain('On') // no prop script: the menu again
    f.setGroup(GROUP)
    f.wearTag(bob, GROUP)
    f.wearTag(carol, OTHER_GROUP)
    f.settle(6_000)
    f.touch(carol)
    expect(f.lastDialog(carol).message).toContain('GROUP ONLY')
    f.settle(6_000)
    f.touch(bob)
    expect(f.lastDialog(bob).buttons).toContain('On')
  })

  it('GROUP ONLY on a worn object: the group is the active group of its wearer', async () => {
    const f = await lamp()
    const bob = f.avatar('Bob')
    f.setGroup(OTHER_GROUP) // the group it was set to on the ground
    f.touch(owner)
    reply(f, owner, '[SECURITY]')
    reply(f, owner, 'GROUP ONLY')
    f.linkset.attachToAvatar(owner.key, 1)
    f.settle(6_000)
    f.wearTag(owner, GROUP)
    f.wearTag(bob, OTHER_GROUP)
    f.touch(bob)
    expect(f.lastDialog(bob).message).toContain('GROUP ONLY')
    f.settle(6_000)
    f.wearTag(bob, GROUP)
    f.touch(bob)
    expect(f.lastDialog(bob).buttons).toContain('On')
  })

  it('[SECURITY], [OWNER] and access levels from others are refused', async () => {
    const f = await lamp(LAMP, { scripts: ['[LS]menu', '[LS]plugins'] })
    const bob = f.avatar('Bob')
    f.touch(bob)
    reply(f, bob, '[SECURITY]')
    reply(f, bob, '[OWNER]')
    const told = menu(f).chat.filter((c) => c.to === bob.key).map((c) => c.text)
    expect(told).toEqual(['Sorry, only the owner can use this.', 'Sorry, only the owner can use this.'])
    expect(f.lastDialog(bob).buttons).toContain('On') // [OWNER] refused: the menu again
    reply(f, bob, 'OWNER ONLY')
    expect(f.printed('[LS]menu').join('\n')).not.toContain('Menu access set to')
  })
})

describe('LuaSitter2 [LS]menu (no sit scripts)', () => {
  const MENU_CARD = `TEXT Lamp controls
BUTTON On|5001
BUTTON Off|5002
TOMENU Colours
MENU Colours
BUTTON Red|5003|red
BUTTON Blue|5003|blue`

  async function lamp(scripts = ['[LS]menu']) {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts, notecards: { LSpos: MENU_CARD } })
    f.start()
    return f
  }

  it('touch opens the menu with its TEXT and BUTTONs', async () => {
    const f = await lamp()
    const bob = f.avatar('Bob')
    f.touch(bob)
    const d = f.lastDialog(bob)
    expect(d.message).toContain('Lamp controls')
    expect(d.buttons).toEqual(expect.arrayContaining(['On', 'Off', 'Colours*']))
  })

  it('a BUTTON sends its link message, in submenus too', async () => {
    const f = await lamp()
    const bob = f.avatar('Bob')
    f.touch(bob)
    f.click(bob, 'On')
    expect(f.linked()).toContainEqual({ num: 5001, str: 'On', id: bob.key })
    f.touch(bob)
    f.click(bob, 'Colours*')
    f.click(bob, 'Blue')
    expect(f.linked()).toContainEqual({ num: 5003, str: 'blue', id: bob.key })
  })

  it('90005 with a submenu name opens that submenu (AVsitter PR #78)', async () => {
    const f = await lamp()
    const bob = f.avatar('Bob')
    f.broadcast(90005, 'Colours', bob.key)
    expect(f.lastDialog(bob).buttons).toEqual(expect.arrayContaining(['Red', 'Blue']))
  })

  it('removes itself when the object has a sit script', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]menu'],
      notecards: { LSpos: card('Sit1') },
      animations: ['anim1'],
    })
    f.start()
    expect(f.script('[LS]menu').callsOf('llRemoveInventory').map((c) => String(c.args[0]))).toContain('[LS]menu')
  })
})

describe('[LS]menu', () => {
  async function lamp(card: string) {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['[LS]menu'], notecards: { LSpos: card } })
    f.start()
    return f
  }

  it('a button name in the top menu and a submenu: each sends its own message', async () => {
    const f = await lamp('BUTTON On|5001\nTOMENU Fire\nMENU Fire\nBUTTON On|6001')
    const bob = f.avatar('Bob')
    f.touch(bob)
    f.click(bob, 'On')
    expect(f.linked()).toContainEqual({ num: 5001, str: 'On', id: bob.key })
    f.touch(bob)
    f.click(bob, 'Fire*')
    f.click(bob, 'On')
    expect(f.linked()).toContainEqual({ num: 6001, str: 'On', id: bob.key })
  })

  it('a long Unicode button: the shortened label sends the full name; a long TOMENU label keeps its "*" and opens the menu', async () => {
    const name = 'ライトをつける明るさ最大' // 12 characters, 36 bytes
    const menu = 'Освещение и музыка' // 18 characters, 33 bytes
    const f = await lamp(`BUTTON ${name}\nTOMENU ${menu}\nMENU ${menu}\nBUTTON Inside|7001`)
    const bob = f.avatar('Bob')
    f.touch(bob)
    expect(dialogErrors(f, '[LS]menu')).toEqual([])
    const d = f.lastDialog(bob)
    for (const b of d.buttons) expect(bytes(b)).toBeLessThanOrEqual(24)
    const label = d.buttons.find((b) => name.startsWith(b))!
    expect(label).toBe('ライトをつける明') // 8 characters, 24 bytes
    f.click(bob, label)
    expect(f.linked()).toContainEqual({ num: 90200, str: name, id: bob.key })
    f.touch(bob)
    const sub = f.lastDialog(bob).buttons.find((b) => b.endsWith('*'))!
    expect(bytes(sub)).toBeLessThanOrEqual(24)
    f.click(bob, sub)
    expect(f.lastDialog(bob).buttons).toContain('Inside')
    // 90005 with the full menu name still opens it
    f.broadcast(90005, menu, bob.key)
    expect(f.lastDialog(bob).buttons).toContain('Inside')
  })

  it('two long names that share their first 24 bytes get different labels, each sending its own message', async () => {
    const a = 'ÄÄÄÄÄÄÄÄÄÄÄÄ one' // 12 x 2 bytes, then more
    const b = 'ÄÄÄÄÄÄÄÄÄÄÄÄ two'
    const f = await lamp(`BUTTON ${a}|5001\nBUTTON ${b}|5002`)
    const bob = f.avatar('Bob')
    f.touch(bob)
    const labels = f.lastDialog(bob).buttons.filter((x) => x.startsWith('Ä'))
    expect(labels).toHaveLength(2)
    expect(new Set(labels).size).toBe(2)
    for (const l of labels) expect(bytes(l)).toBeLessThanOrEqual(24)
    for (const l of labels) {
      f.touch(bob)
      f.click(bob, l)
    }
    expect(f.linked()).toContainEqual({ num: 5001, str: a, id: bob.key })
    expect(f.linked()).toContainEqual({ num: 5002, str: b, id: bob.key })
  })

  it('DUMP still writes the full names', async () => {
    const name = 'ライトをつける明るさ最大'
    const f = await lamp(`BUTTON ${name}|5001`)
    const owner = f.avatar('Owner')
    f.sendLinked('[LS]menu', 90005, '', owner.key)
    // the [OWNER] options only exist with [LS]plugins; dump through the listen directly
    const d = f.lastDialog(owner)
    f.script('[LS]menu').fire('listen', { channel: d.channel, name: owner.name, id: owner.key, msg: '[DUMP]' })
    f.settle(3_000)
    expect(f.script('[LS]menu').chat.map((c) => c.text)).toContain(`◆BUTTON ${name}|5001`)
  })
})

// [LS]menu suffixes only shortened labels; labels that fit are shown as written.
describe('[LS]menu: only shortened labels get a number', () => {
  async function lamp(card: string) {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['[LS]menu'], notecards: { LSpos: card } })
    f.start()
    return f
  }

  it('three "-" spacers and two "Stop" buttons are shown as written; a duplicate triggers its first entry, as AVsitter', async () => {
    const f = await lamp('BUTTON -|5001\nBUTTON Stop|5002\nBUTTON -|5003\nBUTTON Stop|5004\nBUTTON -|5005')
    const bob = f.avatar('Bob')
    f.touch(bob)
    const labels = f.lastDialog(bob).buttons.filter((b) => b !== '[OWNER]')
    expect(labels.filter((b) => b === '-')).toHaveLength(3)
    expect(labels.filter((b) => b === 'Stop')).toHaveLength(2)
    expect(labels.some((b) => /^(-|Stop)\d$/.test(b))).toBe(false)
    f.click(bob, 'Stop')
    expect(f.linked()).toContainEqual({ num: 5002, str: 'Stop', id: bob.key })
  })

  it('a short name before a long name cut to it: the short one is shown as written, the long one gets a number', async () => {
    const short = 'ÄÄÄÄÄÄÄÄÄÄÄÄ' // 24 bytes: fits
    const f = await lamp(`BUTTON ${short}|5002\nBUTTON ${short} one|5001`)
    const bob = f.avatar('Bob')
    f.touch(bob)
    const labels = f.lastDialog(bob).buttons.filter((b) => b.startsWith('Ä'))
    expect(labels).toContain(short)
    expect(labels).toHaveLength(2)
    const other = labels.find((b) => b !== short)!
    expect(Buffer.byteLength(other, 'utf8')).toBeLessThanOrEqual(24)
    f.click(bob, short)
    expect(f.linked()).toContainEqual({ num: 5002, str: short, id: bob.key })
    f.touch(bob)
    f.click(bob, other)
    expect(f.linked()).toContainEqual({ num: 5001, str: `${short} one`, id: bob.key })
  })

  it('two Latin names equal in their first 23 characters are cut to the same button, as AVsitter (no number)', async () => {
    const f = await lamp('BUTTON ABCDEFGHIJKLMNOPQRSTUVWX|5001\nBUTTON ABCDEFGHIJKLMNOPQRSTUVWYZ|5002')
    const bob = f.avatar('Bob')
    f.touch(bob)
    expect(f.lastDialog(bob).buttons.filter((b) => b.startsWith('ABC'))).toEqual(['ABCDEFGHIJKLMNOPQRSTUVW', 'ABCDEFGHIJKLMNOPQRSTUVW'])
  })

  it('two long names with the same first 24 bytes get distinct labels; "*" of a TOMENU is kept', async () => {
    const f = await lamp('TOMENU ÄÄÄÄÄÄÄÄÄÄÄÄÄ one\nTOMENU ÄÄÄÄÄÄÄÄÄÄÄÄÄ two\nMENU ÄÄÄÄÄÄÄÄÄÄÄÄÄ one\nBUTTON A|5001\nMENU ÄÄÄÄÄÄÄÄÄÄÄÄÄ two\nBUTTON B|5002')
    const bob = f.avatar('Bob')
    f.touch(bob)
    const labels = f.lastDialog(bob).buttons.filter((b) => b.startsWith('Ä'))
    expect(labels).toHaveLength(2)
    expect(new Set(labels).size).toBe(2)
    for (const l of labels) {
      expect(l.endsWith('*')).toBe(true)
      expect(Buffer.byteLength(l, 'utf8')).toBeLessThanOrEqual(24)
    }
    f.click(bob, labels[1]!)
    expect(f.lastDialog(bob).buttons).toContain('B')
  })
})

describe('[LS]menu labels', () => {
  async function lamp(card: string) {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['[LS]menu'], notecards: { LSpos: card } })
    f.start()
    return f
  }

  // FIXED (was introduced by an earlier fix): avmenu made EVERY label of a page unique by
  // appending a number, so two "-" spacer buttons showed as "-", "-2". Now only labels
  // that had to be shortened get a number, as [LS]sit's fitLabels; labels that fit are
  // shown as written, as in AVsitter (an exact duplicate triggers its first entry).
  it('two buttons with the same short name on one page are both shown as written', async () => {
    const f = await lamp('BUTTON -|5001\nBUTTON Light|5002\nBUTTON -|5003')
    const bob = f.avatar('Bob')
    f.touch(bob)
    expect(f.lastDialog(bob).buttons.filter((b) => b.startsWith('-'))).toEqual(['-', '-'])
  })

  it('a shortened label that equals another button of the page: both reach their own entry', async () => {
    const long = 'ÄÄÄÄÄÄÄÄÄÄÄÄ one' // cut to the 24 bytes 'ÄÄÄÄÄÄÄÄÄÄÄÄ'
    const f = await lamp(`BUTTON ${long}|5001\nBUTTON ÄÄÄÄÄÄÄÄÄÄÄÄ|5002`)
    const bob = f.avatar('Bob')
    f.touch(bob)
    const labels = f.lastDialog(bob).buttons.filter((x) => x.startsWith('Ä'))
    expect(new Set(labels).size).toBe(2)
    for (const l of labels) {
      f.touch(bob)
      f.click(bob, l)
    }
    expect(f.linked()).toContainEqual({ num: 5001, str: long, id: bob.key })
    expect(f.linked()).toContainEqual({ num: 5002, str: 'ÄÄÄÄÄÄÄÄÄÄÄÄ', id: bob.key })
  })

  it('a shortened label on the second page sends its own entry', async () => {
    const lines: string[] = []
    for (let i = 0; i < 12; i++) lines.push(`BUTTON B${i}|${6000 + i}`)
    const long = 'ライトをつける明るさ最大'
    lines.push(`BUTTON ${long}|5001`)
    const f = await lamp(lines.join('\n'))
    const bob = f.avatar('Bob')
    f.touch(bob)
    f.click(bob, '[>>]')
    const label = f.lastDialog(bob).buttons.find((b) => long.startsWith(b))!
    expect(label).toBeDefined()
    f.click(bob, label)
    expect(f.linked()).toContainEqual({ num: 5001, str: long, id: bob.key })
  })
})

describe('[LS]menu', () => {
  // ---------------------------------------------------------------------------
  // [LS]menu (menu objects without sit scripts)
  // ---------------------------------------------------------------------------
  async function lamp(card: string) {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['[LS]menu'], notecards: { LSpos: card } })
    f.start()
    return f
  }

  // BUG (upstream: AVsitter2 Plugins/AVprop/[AV]menu.lsl:380
  // llListFindList(MENU_LIST, ["B:" + msg]) has the same first-match lookup):
  // [LS]menu.luau:501 `table.find(MENU_LIST, "B:" .. msg)` finds the FIRST button with
  // that name anywhere in the notecard, not the one in the menu that was shown. With
  // "On"/"Off" buttons in a "Lamp" and a "Fire" submenu, "On" in Fire sends Lamp's
  // message. ([LS]sit searches from the current menu on: [LS]sit.luau:1434.)
  // Severity: medium (a common menu layout silently does the wrong thing).
  // Fix: search from current_menu + 1 up to the next "M:" entry (fall back to the
  // global lookup). Compatibility: only cards with duplicate button names change, and
  // they change to what the author wrote.
  it('a BUTTON in a submenu sends its own message when another submenu has a button of the same name (BUG: first match wins)', async () => {
    const f = await lamp(`TOMENU Lamp
TOMENU Fire
MENU Lamp
BUTTON On|5001
BUTTON Off|5002
MENU Fire
BUTTON On|6001
BUTTON Off|6002`)
    const bob = f.avatar('Bob')
    f.touch(bob)
    f.click(bob, 'Fire*')
    f.click(bob, 'On')
    expect(f.linked()).toContainEqual({ num: 6001, str: 'On', id: bob.key })
  })

  // BUG (upstream: [AV]menu.lsl:608 llGetSubString(part0, 0, 22)): same cause as the
  // [LS]sit Unicode bug, at [LS]menu.luau:718 `part0 = ll.GetSubString(part0, 1, 23)`.
  // A BUTTON (or MENU) name of more than 24 bytes makes llDialog refuse the menu: the
  // object has no menu at all. Severity: medium. Fix: cut to 24 bytes (23 + "*" for menus).
  it('a Japanese BUTTON name longer than 24 bytes still gives a menu (BUG: cut to 23 characters, not 24 bytes)', async () => {
    const f = await lamp('BUTTON ライトをつける明るさ最大|5001\nBUTTON Off|5002') // 13 characters, 39 bytes
    const bob = f.avatar('Bob')
    f.touch(bob)
    expect(dialogErrors(f, '[LS]menu')).toEqual([])
    const d = f.lastDialog(bob)
    expect(d.buttons).toContain('Off')
    for (const b of d.buttons) expect(bytes(b)).toBeLessThanOrEqual(24)
  })

  for (const n of [11, 12]) {
    it(`${n} buttons fit one dialog without paging`, async () => {
      const f = await lamp(Array.from({ length: n }, (_, i) => `BUTTON B${i}|${5000 + i}`).join('\n'))
      const bob = f.avatar('Bob')
      f.touch(bob)
      expect(f.lastDialog(bob).buttons).toHaveLength(n)
      expect(f.lastDialog(bob).buttons).not.toContain('[>>]')
    })
  }

  it('13 buttons are paged and every button is reachable', async () => {
    const f = await lamp(Array.from({ length: 13 }, (_, i) => `BUTTON B${i}|${5000 + i}`).join('\n'))
    const bob = f.avatar('Bob')
    f.touch(bob)
    const { seen } = walkPages(f, bob, 'B')
    expect(seen.size).toBe(13)
  })

  it('a stale dialog answered after another avatar took the menu does nothing', async () => {
    const f = await lamp('BUTTON On|5001\nBUTTON Off|5002')
    const bob = f.avatar('Bob')
    const carol = f.avatar('Carol')
    f.touch(bob)
    const old = f.lastDialog(bob)
    f.settle(6_000)
    f.touch(carol)
    f.script('[LS]menu').deliverChat({ channel: old.channel, name: bob.name, key: bob.key, message: 'On' })
    f.settle()
    expect(f.linked().filter((m) => m.num === 5001)).toEqual([])
  })
})
