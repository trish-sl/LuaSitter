// The pose menu of [LS]sit: TOMENU / MENU submenus and [BACK], long pose menus, BUTTON lines (including
// "+"), TEXT, MTYPE, AMENU, SWAP, ETYPE, BRAND, ADJUST buttons, [TEXTURE], the [FACES] button.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { dialogErrors, owner, posesCard, oneSitter, card, anims } from './_helpers.js'

const SUBMENUS = `SITTER 0
TOMENU Fun
POSE Sit1|anim1
MENU Fun
POSE Dance|anim2
TOMENU Deeper
MENU Deeper
POSE Spin|anim3
MENU Hidden
POSE Secret|anim3
{Sit1}<0,0,0.5><0,0,0>
{Dance}<0,0,0.5><0,0,0>
{Spin}<0,0,0.5><0,0,0>
{Secret}<0,0,0.5><0,0,0>`

async function twoSitters(card: string) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]sit 1'],
    prims: 2,
    notecards: { LSpos: card },
    animations: ['anim1', 'anim2', 'anim3', 'cud_a', 'cud_b'],
  })
  f.start()
  return f
}

async function chair(card: string, opts: { animations?: string[]; scripts?: string[]; placeholders?: string[]; prims?: number; notecards?: Record<string, string> } = {}) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? ['[LS]sit'],
    placeholders: opts.placeholders,
    prims: opts.prims,
    notecards: { LSpos: card, ...(opts.notecards ?? {}) },
    animations: opts.animations ?? ['anim1', 'anim2', 'anim3'],
  })
  f.start()
  return f
}

interface Opts {
  card?: string
  extra?: string[]
  prims?: number
  notecards?: Record<string, string>
  /** Prim descriptions by link - 1 (set before the scripts start). */
  descs?: string[]
  animations?: string[]
}

/** Furniture with n "[LS]sit" copies, one prim per sitter, and the LShipfix animation. */
async function furniture(n: number, opts: Opts = {}): Promise<Furniture> {
  const scripts = ['[LS]sit']
  for (let i = 1; i < n; i++) scripts.push(`[LS]sit ${i}`)
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: [...scripts, ...(opts.extra ?? [])],
    prims: opts.prims ?? n,
    notecards: { LSpos: opts.card ?? card(n), ...(opts.notecards ?? {}) },
    animations: [...anims(n), 'LShipfix', ...(opts.animations ?? [])],
  })
  opts.descs?.forEach((d, i) => { f.prims[i]!.description = d })
  f.start()
  return f
}

describe('LuaSitter2 submenus (TOMENU / MENU)', () => {
  it('TOMENU opens its submenu, a pose there plays, and [BACK] returns', async () => {
    const f = await oneSitter(SUBMENUS)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const top = f.lastDialog(alice).buttons
    expect(top).toContain('Fun*')
    expect(top).toContain('Sit1')
    expect(top).not.toContain('Dance')
    expect(top).not.toContain('[BACK]') // no [BACK] at the top level without [LS]select

    f.click(alice, 'Fun*')
    const sub = f.lastDialog(alice).buttons
    expect(sub).toContain('Dance')
    expect(sub).toContain('Deeper*')
    expect(sub).toContain('[BACK]')
    expect(sub).not.toContain('Sit1')

    f.click(alice, 'Dance')
    expect(f.playing(alice)).toEqual(['anim2'])
    expect(f.lastDialog(alice).buttons).toContain('Dance') // the menu comes back in the same submenu

    f.click(alice, '[BACK]')
    expect(f.lastDialog(alice).buttons).toContain('Sit1')
  })

  it('a submenu inside a submenu goes back one level at a time', async () => {
    const f = await oneSitter(SUBMENUS)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Fun*')
    f.click(alice, 'Deeper*')
    expect(f.lastDialog(alice).buttons).toContain('Spin')
    f.click(alice, 'Spin')
    expect(f.playing(alice)).toEqual(['anim3'])
    f.click(alice, '[BACK]')
    expect(f.lastDialog(alice).buttons).toContain('Dance')
    f.click(alice, '[BACK]')
    expect(f.lastDialog(alice).buttons).toContain('Sit1')
  })

  it('a MENU without a TOMENU is hidden, but its poses play by link message 90000', async () => {
    const f = await oneSitter(SUBMENUS)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const seen = [...f.lastDialog(alice).buttons]
    f.click(alice, 'Fun*')
    seen.push(...f.lastDialog(alice).buttons)
    expect(seen).not.toContain('Hidden*')
    expect(seen).not.toContain('Secret')
    f.broadcast(90000, 'Secret', alice.key)
    expect(f.playing(alice)).toEqual(['anim3'])
  })
})

describe('LuaSitter2 long pose menus', () => {
  const anims = Array.from({ length: 20 }, (_, i) => `a${i}`)
  const card = ['SITTER 0', ...anims.map((a, i) => `POSE Pose${i}|${a}`), ...anims.map((_, i) => `{Pose${i}}<0,0,0.5><0,0,0>`)].join('\n')

  it('20 poses are paged with [<<] / [>>], every pose is reachable, and pages wrap', async () => {
    const f = await oneSitter(card, anims)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const seen = new Set<string>()
    const first = f.lastDialog(alice).buttons
    expect(first.length).toBeLessThanOrEqual(12)
    expect(first).toContain('[>>]')
    expect(first).toContain('[<<]')
    expect(first).toContain('[ADJUST]')
    let page = first
    for (let i = 0; i < 5; i++) {
      for (const b of page) if (b.startsWith('Pose')) seen.add(b)
      f.click(alice, '[>>]')
      page = f.lastDialog(alice).buttons
      if (JSON.stringify(page) === JSON.stringify(first)) break
    }
    expect(page).toEqual(first) // wrapped around to the first page
    expect(seen.size).toBe(20)
    f.click(alice, '[<<]')
    const last = f.lastDialog(alice).buttons
    expect(last).toContain('Pose19')
    f.click(alice, 'Pose19')
    expect(f.playing(alice)).toEqual(['a19'])
  })
})

describe('LuaSitter2 BUTTON lines', () => {
  const card = `SITTER 0
POSE Sit1|anim1
BUTTON Ring|12345|hello
BUTTON Bell|23456
BUTTON Who|34567|me|<S>
BUTTON Prop
BUTTON Keep|45678+
{Sit1}<0,0,0.5><0,0,0>`

  it('sends the link message of the button with its number, string and the sitter', async () => {
    const f = await oneSitter(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Ring')
    expect(f.linked()).toContainEqual({ num: 12345, str: 'hello', id: alice.key })
  })

  it('uses the button name when the string is empty', async () => {
    const f = await oneSitter(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Bell')
    expect(f.linked()).toContainEqual({ num: 23456, str: 'Bell', id: alice.key })
  })

  it('replaces <S> with the sitter', async () => {
    const f = await oneSitter(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Who')
    expect(f.linked()).toContainEqual({ num: 34567, str: 'me', id: alice.key })
  })

  it('a "+" after the number keeps the menu open (LuaSitter); without it the menu closes', async () => {
    const f = await oneSitter(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const before = f.dialogsFor(alice).length
    f.click(alice, 'Keep')
    expect(f.linked()).toContainEqual({ num: 45678, str: 'Keep', id: alice.key })
    expect(f.dialogsFor(alice).length).toBe(before + 1)
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['Sit1', 'Keep', 'Bell']))
    const after = f.dialogsFor(alice).length
    f.click(alice, 'Bell')
    expect(f.dialogsFor(alice).length).toBe(after)
  })

  it('defaults to 90200 (rez a prop) without a number', async () => {
    const f = await oneSitter(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Prop')
    expect(f.linked()).toContainEqual({ num: 90200, str: 'Prop', id: alice.key })
  })
})

describe('LuaSitter2 menu settings', () => {
  const poses = `SITTER 0
POSE Sit1|anim1
TOMENU More
MENU More
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.5><0,0,0>`

  it('TEXT is shown in the menu', async () => {
    const f = await oneSitter('TEXT Welcome to the bench!\n' + poses)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).message).toContain('Welcome to the bench!')
  })

  it('MTYPE 0 (default) gives the menu on sit', async () => {
    const f = await oneSitter(poses)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.dialogsFor(alice).length).toBeGreaterThan(0)
  })

  it('MTYPE 1 gives the menu on touch only', async () => {
    const f = await oneSitter('MTYPE 1\n' + poses)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.dialogsFor(alice)).toHaveLength(0)
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toContain('Sit1')
  })

  it('MTYPE 2 does not give the menu back after a pose is chosen', async () => {
    const f = await oneSitter('MTYPE 2\n' + poses)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    const before = f.dialogsFor(alice).length
    f.click(alice, 'More*')
    f.click(alice, 'Sit2')
    expect(f.playing(alice)).toEqual(['anim2'])
    expect(f.dialogsFor(alice)).toHaveLength(before + 1) // the submenu, but no menu after the pose
  })

  it('MTYPE 3 gives no menu on sit or touch, but 90005 still does', async () => {
    const f = await oneSitter('MTYPE 3\n' + poses)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    expect(f.dialogsFor(alice)).toHaveLength(0)
    f.broadcast(90005, '', alice.key)
    expect(f.lastDialog(alice).buttons).toContain('Sit1')
  })

  it('AMENU 0 removes [ADJUST]', async () => {
    const f = await oneSitter('AMENU 0\n' + poses)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).buttons).not.toContain('[ADJUST]')
  })

  it('AMENU 1 shows [ADJUST] at the top level only', async () => {
    const f = await oneSitter('AMENU 1\n' + poses)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).buttons).toContain('[ADJUST]')
    f.click(alice, 'More*')
    expect(f.lastDialog(alice).buttons).not.toContain('[ADJUST]')
  })

  it('AMENU 2 (default) shows [ADJUST] in submenus too', async () => {
    const f = await oneSitter(poses)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'More*')
    expect(f.lastDialog(alice).buttons).toContain('[ADJUST]')
  })

  const couple = (settings: string) => `${settings}
SITTER 0
SYNC Cuddle|cud_a
TOMENU More
MENU More
POSE Alone|anim1
SITTER 1
SYNC Cuddle|cud_b
{Cuddle}<0,0.3,0.5><0,0,0>
{Alone}<0,0.3,0.5><0,0,0>`

  it('SWAP 0 removes [SWAP]', async () => {
    const f = await twoSitters(couple('SWAP 0'))
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.sit(f.avatar('Bob'))
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).not.toContain('[SWAP]')
  })

  it('SWAP 1 shows [SWAP] at the top level only', async () => {
    const f = await twoSitters(couple('SWAP 1'))
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.sit(f.avatar('Bob'))
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toContain('[SWAP]')
    f.click(alice, 'More*')
    expect(f.lastDialog(alice).buttons).not.toContain('[SWAP]')
  })

  it('[SWAP] is shown with one sitter seated when there is a free seat to swap to', async () => {
    const f = await twoSitters(couple(''))
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).buttons).toContain('[SWAP]')
    f.click(alice, '[SWAP]')
    expect(f.playing(alice)).toEqual(['cud_b']) // moved to SITTER 1
  })

  it('[SWAP] is not shown with a single SITTER section', async () => {
    const f = await oneSitter('SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).buttons).not.toContain('[SWAP]')
  })
})

describe('LuaSitter2 SYNC exit (ETYPE)', () => {
  const card = (etype: string) => `${etype}
SITTER 0
SYNC Cuddle|cud_a
POSE Alone|anim1
SITTER 1
POSE Stand|anim2
SYNC Cuddle|cud_b
{Cuddle}<0,0.3,0.5><0,0,0>
{Alone}<0,0.3,0.5><0,0,0>
{Stand}<0,-0.3,0.5><0,0,0>
{Cuddle}<0,-0.3,0.5><0,0,0>`

  it('ETYPE 1 (default): leaving a SYNC sends the partner back to their first pose', async () => {
    const f = await twoSitters(card(''))
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    expect(f.playing(bob)).toEqual(['cud_b'])
    f.click(alice, 'Alone')
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.playing(bob)).toEqual(['anim2'])
  })

  it('ETYPE 0: the partner keeps the SYNC animation', async () => {
    const f = await twoSitters(card('ETYPE 0'))
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.click(alice, 'Alone')
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.playing(bob)).toEqual(['cud_b'])
  })

  it('ETYPE 2: the partner is unseated', async () => {
    const f = await twoSitters(card('ETYPE 2'))
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.click(alice, 'Alone')
    const unsat = Object.values(f.scripts).flatMap((s) => s.callsOf('llUnSit').map((c) => String(c.args[0])))
    expect(unsat).toContain(bob.key)
  })
})

describe('LuaSitter2 [FACES] button', () => {
  const adjustButtons = async (card: string) => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit'],
      placeholders: ['[LS]faces'],
      notecards: { LSpos: card },
      animations: ['anim1', 'smile'],
    })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    return f.lastDialog(alice).buttons
  }

  it('is shown when the sitter has ANIM lines', async () => {
    const buttons = await adjustButtons('SITTER 0\nPOSE Sit1|anim1\nANIM Sit1|smile|5\n{Sit1}<0,0,0.5><0,0,0>')
    expect(buttons).toContain('[FACES]')
  })

  it('is hidden when there are no ANIM lines', async () => {
    const buttons = await adjustButtons('SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>')
    expect(buttons).not.toContain('[FACES]')
  })
})

describe('LuaSitter2 [LS]sit: menus', () => {
  it('BRAND replaces the menu title', async () => {
    const f = await chair('BRAND Cosy Chair\nSITTER 0\nPOSE Sit|anim1\nPOSE Lean|anim2\n{Sit}<0,0,0.5><0,0,0>\n{Lean}<0,0,0.5><0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    const d = f.lastDialog(alice)
    expect(d.message.startsWith('Cosy Chair\n\n')).toBe(true)
    expect(d.message).not.toContain('LuaSitter')
  })

  it('ADJUST buttons appear in the adjust menu and send their link message', async () => {
    const f = await chair('ADJUST Lights|90500|Music|90501\nSITTER 0\nPOSE Sit|anim1\n{Sit}<0,0,0.5><0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    const d = f.lastDialog(alice)
    expect(d.message).toContain('Adjust:')
    expect(d.buttons).toEqual(expect.arrayContaining(['[BACK]', 'Lights', 'Music', '[POSE]']))
    f.click(alice, 'Music')
    expect(f.linked()).toContainEqual({ num: 90501, str: 'Music', id: alice.key })
    // [POSE] opens the personal adjust menu
    f.touch(alice)
    f.click(alice, '[ADJUST]')
    f.click(alice, '[POSE]')
    expect(f.lastDialog(alice).message).toContain('Personal adjustment:')
  })

  it('90203 (a texture plugin) adds [TEXTURE] to the adjust menu', async () => {
    const f = await chair('SITTER 0\nPOSE Sit|anim1\n{Sit}<0,0,0.5><0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.sendLinked('[LS]sit', 90203, '', '')
    f.click(alice, '[ADJUST]')
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['[BACK]', '[TEXTURE]', '[POSE]']))
    f.click(alice, '[TEXTURE]')
    expect(f.linked()).toContainEqual({ num: 90100, str: `0|[TEXTURE]|${alice.key}|0`, id: alice.key })
  })

  it('90005 with a submenu name opens that submenu', async () => {
    const f = await chair('SITTER 0\nPOSE Sit|anim1\nMENU Dances\nPOSE Slow|anim2\nPOSE Fast|anim3\n{Sit}<0,0,0.5><0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.sendLinked('[LS]sit', 90005, 'Dances', alice.key)
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['[BACK]', 'Slow', 'Fast']))
    expect(f.lastDialog(alice).buttons).not.toContain('Sit')
  })

  it('90033 closes the menus: a click on an open menu does nothing', async () => {
    const f = await chair('SITTER 0\nPOSE Sit|anim1\nPOSE Lean|anim2\n{Sit}<0,0,0.5><0,0,0>\n{Lean}<0,0,0.5><0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.script('[LS]sit').listens.length).toBeGreaterThan(0)
    f.sendLinked('[LS]sit', 90033, '', '')
    expect(f.script('[LS]sit').listens).toEqual([])
  })

  it('a sitter\'s own "LSpos sitter N" card gives the name shown in its menu', async () => {
    const card = 'SITTER 0|Left\nPOSE Sit|anim1\n{Sit}<0,0.3,0.5><0,0,0>\nSITTER 1|Right\nPOSE Sit|anim1\n{Sit}<0,-0.3,0.5><0,0,0>'
    const f = await chair(card, {
      scripts: ['[LS]sit', '[LS]sit 1'],
      prims: 2,
      notecards: { 'LSpos sitter 1': 'SITTER 1|Captain\nPOSE Own|anim2\nPOSE Own2|anim3\n{Own}<0,-0.3,0.5><0,0,0>' },
    })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    expect(f.playing(bob)).toEqual(['anim2'])
    const d = f.lastDialog(bob)
    expect(d.message).toContain('[Captain]')
    expect(d.buttons).toEqual(expect.arrayContaining(['Own', 'Own2']))
  })
})

describe('LuaSitter2 [LS]sit: menus, BUTTON and submenus', () => {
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

  it('[BACK] from a submenu whose TOMENU follows a pose climbs to the top menu', async () => {
    const card = `SITTER 0
POSE Sit1|anim1
TOMENU Fun
MENU Fun
POSE Dance|anim2
TOMENU Deeper
MENU Deeper
POSE Spin|anim3
{Sit1}<0,0,0.5><0,0,0>
{Dance}<0,0,0.5><0,0,0>
{Spin}<0,0,0.5><0,0,0>`
    const f = await chair(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Fun*')
    f.click(alice, 'Deeper*')
    f.click(alice, 'Spin')
    f.click(alice, '[BACK]')
    expect(f.lastDialog(alice).buttons).toContain('Dance')
    f.click(alice, '[BACK]')
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['Sit1', 'Fun*']))
  })

  it('a BUTTON sends <C> as the controller, and controller|sitter without an id, when someone else has the menu', async () => {
    const card = 'SITTER 0\nPOSE Sit1|anim1\nBUTTON Ctl|34567|me|<C>\nBUTTON Bell|23456\n{Sit1}<0,0,0.5><0,0,0>'
    const f = await chair(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    // the owner opens Alice's menu (as [LS]root-control does)
    f.broadcast(90005, '', `${OWNER}|${alice.key}`)
    expect(f.lastDialog(owner).message).toContain('Menu for Alice Resident')
    f.click(owner, 'Ctl')
    expect(f.linked()).toContainEqual({ num: 34567, str: 'me', id: OWNER })
    f.broadcast(90005, '', `${OWNER}|${alice.key}`)
    f.click(owner, 'Bell')
    expect(f.linked()).toContainEqual({ num: 23456, str: 'Bell', id: `${OWNER}|${alice.key}` })
  })

  it('[HELPER] in the adjust menu of a sitter who is not the owner says only the owner can rez helpers', async () => {
    const f = await chair(posesCard(1), { scripts: ['[LS]sit', '[LS]adjuster'], objects: { '[LS]helper': ['[LS]helperscript'] } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    expect(f.lastDialog(alice).buttons).toContain('[HELPER]')
    f.click(alice, '[HELPER]')
    expect(f.lastDialog(alice).message).toContain('Only the owner can rez the helpers')
    expect(f.rezzed()).toHaveLength(0)
  })

  it('a sitter who refuses the animation permission gets no pose', async () => {
    const f = await chair(posesCard(1))
    const sit = f.script('[LS]sit')
    sit.autoGrantPermissions = 'none'
    const alice = f.avatar('Alice')
    f.sit(alice)
    sit.denyPermissions()
    f.settle(2_000)
    expect(f.playing(alice)).toEqual([])
    expect(f.linked().filter((m) => m.num === 90070)).toEqual([])
    expect(f.dialogsFor(alice)).toEqual([])
  })

  it('unlinking a prim makes the sit scripts place their sit targets again, and warns when too few are left', async () => {
    const card = 'SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>\nSITTER 1\nPOSE Sit1|anim2\n{Sit1}<1,0,0.5><0,0,0>'
    const f = await chair(card, { scripts: ['[LS]sit', '[LS]sit 1'], prims: 2 })
    expect(f.dialogsFor(owner)).toEqual([])
    const before = f.linked().filter((m) => m.num === 90150).length
    f.linkset.breakOff(f.prims[1]!)
    f.settle(2_000)
    expect(f.linked().filter((m) => m.num === 90150).length).toBeGreaterThan(before)
    expect(f.lastDialog(owner).message).toContain("There aren't enough prims for required SitTargets.")
  })
})

// [LS]sit: submenus, BUTTON lines, names
describe('[LS]sit submenus and BUTTON names', () => {
  async function oneSitter(card: string, animations = ['anim1', 'anim2', 'anim3'], extra: string[] = []) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', ...extra],
      notecards: { LSpos: card },
      animations,
    })
    f.start()
    return f
  }

  it('[BACK] walks back one level at a time through 4 nested submenus', async () => {
    const f = await oneSitter(`SITTER 0
POSE P0|anim1
TOMENU L1
MENU L1
POSE P1|anim1
TOMENU L2
MENU L2
POSE P2|anim1
TOMENU L3
MENU L3
POSE P3|anim1
TOMENU L4
MENU L4
POSE P4|anim1`, ['anim1'])
    const alice = f.avatar('Alice')
    f.sit(alice)
    for (const m of ['L1*', 'L2*', 'L3*', 'L4*']) f.click(alice, m)
    expect(f.lastDialog(alice).buttons).toContain('P4')
    f.click(alice, 'P4') // a pose in between keeps the place
    for (const expected of ['P3', 'P2', 'P1', 'P0']) {
      f.click(alice, '[BACK]')
      expect(f.lastDialog(alice).buttons).toContain(expected)
    }
    expect(f.lastDialog(alice).buttons).not.toContain('[BACK]')
  })

  it('BUTTONs with the same name in two submenus each send their own message', async () => {
    const f = await oneSitter(`SITTER 0
POSE Sit1|anim1
TOMENU Lamp
TOMENU Fire
MENU Lamp
BUTTON On|5001
MENU Fire
BUTTON On|6001`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Fire*')
    f.click(alice, 'On')
    expect(f.linked()).toContainEqual({ num: 6001, str: 'On', id: alice.key })
    expect(f.linked().filter((m) => m.num === 5001)).toEqual([])
  })

  it('a BUTTON with an empty name does not make an empty (invalid) dialog button', async () => {
    const f = await oneSitter(`SITTER 0
POSE Sit1|anim1
BUTTON |5001
{Sit1}<0,0,0.5><0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).buttons).toContain('Sit1')
    expect(dialogErrors(f, '[LS]sit')).toEqual([])
  })

  it('a SYNC pose with the same name as a POSE in another menu is chosen from its own menu', async () => {
    // documents AVsitter behaviour: exact (SYNC) names are looked up before "P:" names
    const f = await oneSitter(`SITTER 0
POSE Hug|anim1
TOMENU Sync
MENU Sync
SYNC Hug|anim2
{Hug}<0,0,0.5><0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sync*')
    f.click(alice, 'Hug')
    expect(f.playing(alice)).toEqual(['anim2'])
  })
})

describe('[LS]sit: BUTTON "+" (keep the menu open) edge cases', () => {
  const lines = ['SITTER 0', 'POSE Sit|hug_0', 'BUTTON Spaced|90242 +', 'BUTTON Bare|+', 'BUTTON Again|90005+', 'TOMENU Many', 'MENU Many']
  for (let i = 1; i <= 12; i++) lines.push(`POSE P${i}|relax_0`)
  lines.push('BUTTON Deep|90250+', '{Sit}<0,0,0.5><0,0,0>')
  const CARD = lines.join('\n')

  async function chair() {
    const f = await furniture(1, { card: CARD })
    const alice = f.avatar('Alice')
    f.sit(alice)
    return { f, alice }
  }

  it('"90242 +" (a space before the +) sends 90242 and keeps the menu open', async () => {
    const { f, alice } = await chair()
    const before = f.dialogsFor(alice).length
    f.click(alice, 'Spaced')
    expect(f.linked()).toContainEqual({ num: 90242, str: 'Spaced', id: alice.key })
    expect(f.dialogsFor(alice).length).toBe(before + 1)
  })

  // AVsitter-compatible: LSL's (integer)"+" is 0, so the button sends link message 0;
  // the "+" still keeps the menu open.
  it('"+" alone sends link message 0 (as LSL reads it) and keeps the menu open', async () => {
    const { f, alice } = await chair()
    const before = f.dialogsFor(alice).length
    f.click(alice, 'Bare')
    expect(f.linked()).toContainEqual({ num: 0, str: 'Bare', id: alice.key })
    expect(f.dialogsFor(alice).length).toBe(before + 1)
  })

  it('"90005+" gives the menu once, not twice', async () => {
    const { f, alice } = await chair()
    const before = f.dialogsFor(alice).length
    f.click(alice, 'Again')
    expect(f.dialogsFor(alice).length).toBe(before + 1)
    expect(f.lastDialog(alice).buttons).toContain('Sit')
  })

  it('a "+" button on the second page of a submenu shows that page again', async () => {
    const { f, alice } = await chair()
    f.click(alice, 'Many*')
    f.click(alice, '[>>]')
    const page2 = f.lastDialog(alice).buttons
    expect(page2).toContain('Deep')
    f.click(alice, 'Deep')
    expect(f.linked()).toContainEqual({ num: 90250, str: 'Deep', id: alice.key })
    expect(f.lastDialog(alice).buttons).toEqual(page2)
  })
})

describe('[LS]sit: entries added before the current pose ([NEW] in helper mode)', () => {
  it('a new submenu leaves the current pose the current one, for the menu and for [SAVE] (FIX)', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: ['[LS]sit'], animations: ['anim1', 'anim2', 'anim3'],
      notecards: { LSpos: 'SITTER 0\nTOMENU More\nPOSE Top|anim3\nMENU More\nPOSE P1|anim1\nPOSE P2|anim2\n{P2}<0,0,0.5><0,0,0>' },
    })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'More*')
    f.click(alice, 'P2')
    f.touch(alice)
    f.click(alice, '[BACK]') // the top menu: new entries go in there
    f.broadcast(90300, '0', 'T:Fresh*||')
    f.broadcast(90300, '0', 'M:Fresh*||')
    f.touch(alice)
    expect(f.lastDialog(alice).message).toContain('[P2]')
    f.broadcast(90301, '0', 'P:P2|<0,0,0.7>|<0,0,0>|')
    f.settle(2_000)
    expect(f.playing(alice)).toEqual(['anim2'])
  })
})
