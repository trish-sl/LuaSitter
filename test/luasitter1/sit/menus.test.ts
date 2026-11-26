// LuaSitter1 LSsit menus and notecard: paging, MTYPE, LOOP, the menu on sit and [BACK], DUMP lines.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS1_SCRIPTS, LS1, OWNER, REPO } from '../../helpers/furniture.js'
import type { Avatar, Furniture, FurnitureOptions } from '../../helpers/furniture.js'

const AV1 = REPO + 'Archive (Original AVSitter Source)/AVsitter1/'

type Kind = 'av' | 'ls'

const SOURCES: Record<Kind, Record<string, string>> = {
  av: {
    AVsit: AV1 + 'AVsit.lsl', AVselect: AV1 + 'AVselect.lsl', AVplus: AV1 + 'AVplus.lsl',
    AVadjuster: AV1 + 'AVadjuster.lsl', Helper: AV1 + 'Helper.lsl', 'Sittarget-Add': AV1 + 'Sittarget-Add.lsl',
  },
  ls: { ...LS1_SCRIPTS, 'LShelper-script': LS1 + 'LShelper-script.luau', 'LSsittarget-add': LS1 + 'LSsittarget-add.luau' },
}

const N: Record<Kind, Record<string, string>> = {
  av: { sit: 'AVsit', select: 'AVselect', plus: 'AVplus', adjuster: 'AVadjuster', helper: 'AVhelper', helperscript: 'Helper' },
  ls: { sit: 'LSsit', select: 'LSselect', plus: 'LSplus', adjuster: 'LSadjuster', helper: 'LShelper', helperscript: 'LShelper-script' },
}

const nm = (k: Kind, s: string) => s.replace(/^\w+/, (w) => N[k][w] ?? w)

const ANIMS = ['anim1', 'anim2', 'anim3']

const CARD = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
TOMENU Sub
MENU Sub
POSE Sit3|anim3
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,90>
{Sit3}<0,0,0.7><0,0,0>
SITTER 1
POSE Sit1|anim1
POSE Sit2|anim2
TOMENU Sub
MENU Sub
POSE Sit3|anim3
{Sit1}<1,0,0.5><0,0,0>
{Sit2}<1,0,0.6><0,0,90>
{Sit3}<1,0,0.7><0,0,0>`

async function build(kind: Kind, card: string, use: string[], opts: { helper?: boolean } = {}) {
  const f = await buildFurniture({
    sources: SOURCES[kind],
    scripts: use.map((s) => nm(kind, s)),
    prims: 2,
    notecards: { AVpos: card },
    animations: ANIMS,
    ...(opts.helper ? { objects: { [N[kind].helper!]: [N[kind].helperscript!] } } : {}),
  })
  f.start()
  f.settle(10_000)
  return f
}

/** The dialogs (buttons only) an avatar got since `from`, with the kind of script that sent them. */
function dialogs(f: Furniture, av: Avatar, from = 0) {
  return f.dialogsFor(av).slice(from).map((d) => `${d.script.replace(/^(AV|LS)/, '')}: ${JSON.stringify(d.buttons)}`)
}

/** Runs the same actions in both builds and returns what each returned. */
async function both<T>(card: string, use: string[], act: (f: Furniture, k: Kind) => T, opts: { helper?: boolean } = {}) {
  const av = act(await build('av', card, use, opts), 'av')
  const ls = act(await build('ls', card, use, opts), 'ls')
  return { av, ls }
}

const owner: Avatar = { key: OWNER, name: 'Owner Resident' }

describe('LuaSitter1 LSsit menus and notecard', () => {
  const CARD = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,90>`

  async function chair(card = CARD, opts: Partial<FurnitureOptions> = {}) {
    const f = await buildFurniture({
      sources: LS1_SCRIPTS,
      scripts: ['LSsit'],
      notecards: { LSpos: card },
      animations: ['anim1', 'anim2'],
      ...opts,
    })
    f.start()
    f.settle(5_000)
    return f
  }

  it('[SWAP] from a POSE moves the sitter to the free seat, with that seat\'s pose', async () => {
    const card = CARD + '\nSITTER 1\nPOSE Sit1|anim2\n{Sit1}<1,0,0.5><0,0,0>'
    const f = await chair(card, { scripts: ['LSsit', 'LSsit 1'], prims: 2 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    f.touch(alice)
    f.click(alice, '[SWAP]')
    expect(f.linked()).toContainEqual({ num: 90030, str: '0', id: '1' })
    f.settle(2_000)
    expect(f.script('LSsit 1').permissionRequests.at(-1)!.agent).toBe(alice.key)
    expect(f.playing(alice)).toEqual(['anim2'])
    f.touch(alice)
    expect(f.lastDialog(alice).message).toContain('Sitter 1')
  })

  it('a menu with more than 12 buttons is paged, and wraps around', async () => {
    const poses = Array.from({ length: 14 }, (_, i) => `P${i + 1}`)
    const card = 'SITTER 0\n' + poses.map((p) => `POSE ${p}|anim1`).join('\n') + '\n' + poses.map((p) => `{${p}}<0,0,0.5><0,0,0>`).join('\n')
    const f = await chair(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    const page1 = f.lastDialog(alice).buttons
    expect(page1).toEqual(expect.arrayContaining(['[PAGE-]', '[PAGE+]', '[ADJUST]', 'P1', 'P9']))
    expect(page1).not.toContain('P10')
    f.click(alice, '[PAGE+]')
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['P10', 'P14']))
    f.click(alice, '[PAGE+]') // past the last page
    expect(f.lastDialog(alice).buttons).toContain('P1')
    f.click(alice, '[PAGE-]') // before the first page
    expect(f.lastDialog(alice).buttons).toContain('P14')
  })

  it('MTYPE 2 with LOOP: touching cycles through the poses up to a LOOP mark', async () => {
    const card = `MTYPE 2
SITTER 0
POSE A|anim1
POSE B|anim2
LOOP
POSE C|anim1
POSE D|anim2
{A}<0,0,0.5><0,0,0>
{B}<0,0,0.5><0,0,0>
{C}<0,0,0.5><0,0,0>
{D}<0,0,0.5><0,0,0>`
    const f = await chair(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const pose = () => f.linked().filter((m) => m.num === 90045).at(-1)!.str.split('|')[0]
    expect(pose()).toBe('A')
    f.touch(alice)
    expect(pose()).toBe('B')
    f.touch(alice) // the LOOP mark: back to the first pose
    expect(pose()).toBe('A')
    f.sendLinked('LSsit', 90000, 'C', '') // a pose after the LOOP mark
    expect(pose()).toBe('C')
    f.touch(alice)
    expect(pose()).toBe('D')
    f.touch(alice) // the end: back to the last LOOP mark
    expect(pose()).toBe('C')
  })

  it('MTYPE 3 passes touches on and opens no menu', async () => {
    const f = await chair('MTYPE 3\n' + CARD)
    expect(f.script('LSsit').callsOf('llPassTouches').map((c) => Number(c.args[0]))).toEqual([0, 1])
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    expect(f.dialogsFor(alice)).toHaveLength(0)
  })

  it('plays the LShipfix animation (or AVhipfix) when a sitter sits', async () => {
    for (const hipfix of ['LShipfix', 'AVhipfix']) {
      const f = await chair(CARD, { animations: ['anim1', 'anim2', hipfix] })
      const alice = f.avatar('Alice')
      f.sit(alice)
      expect(f.playing(alice).sort()).toEqual([hipfix, 'anim1'].sort())
    }
  })

  it('cuts pose names to 23 characters', async () => {
    const f = await chair('SITTER 0\nPOSE A very long pose name, really|anim1\n{A very long pose name, r}<0,0,0.5><0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toContain('A very long pose name, ')
  })

  it('reports a position line for a pose that is not in the menu', async () => {
    const f = await chair(CARD + '\n{Nope}<0,0,0.5><0,0,0>')
    expect(f.printed('LSsit')).toContain("LSsit:Error: 'Nope' not found in menu structure")
  })

  it('reports a missing notecard', async () => {
    const f = await chair(CARD, { notecards: {} })
    expect(f.printed('LSsit')).toContain("LSsit:Error: notecard 'LSpos' not found")
  })

  it('the DUMP writes MTYPE, ETYPE, SELECT, LOOP and BUTTON lines', async () => {
    const card = `MTYPE 1
ETYPE 2
SELECT 1
SITTER 0|Lady
POSE Sit1|anim1
LOOP
POSE Sit2|anim2
BUTTON Ring|42
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,90>`
    const f = await chair(card)
    f.sendLinked('LSsit', 90020, '0', '')
    f.settle(5_000)
    // the DUMP lines, said to the owner (not the "Reading..." notices of llOwnerSay)
    const out = f.script('LSsit').chat.filter((c) => c.type !== 'ownerSay').map((c) => c.text.replace(/^◆/, ''))
    expect(out.slice(0, 9)).toEqual([
      'MTYPE 1',
      'ETYPE 2',
      'SELECT 1',
      '',
      'SITTER 0|Lady',
      'POSE Sit1|anim1',
      'LOOP',
      'POSE Sit2|anim2',
      'BUTTON Ring|42',
    ])
  })
})

describe('LuaSitter1 MTYPE 2', () => {
  it('a touch plays the next pose instead of opening the menu', async () => {
    const f = await buildFurniture({
      sources: LS1_SCRIPTS,
      scripts: ['LSsit'],
      notecards: { LSpos: 'MTYPE 2\nSITTER 0\nPOSE Sit1|anim1\nPOSE Sit2|anim2\n{Sit1}<0,0,0.5><0,0,0>\n{Sit2}<0,0,0.5><0,0,0>' },
      animations: ['anim1', 'anim2'],
    })
    f.start()
    f.settle(5_000)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.playing(alice)).toEqual(['anim1'])
    f.touch(alice)
    expect(f.playing(alice)).toEqual(['anim2'])
    expect(f.dialogsFor(alice)).toHaveLength(0)
    f.touch(alice)
    expect(f.playing(alice)).toEqual(['anim1']) // cycles back to the first pose
  })
})

// 5. LSsit: paging submenus

describe('LuaSitter1 LSsit: submenu paging', () => {
  const FULL = Array.from({ length: 12 }, (_, i) => `F${i + 1}`)
  // MENU entries (0-based): 0 A, 1 B, 2 T:EMPTY*, 3 T:FULL*, 4 M:EMPTY*, 5 M:FULL*, 6..17 F1..F12
  const CARD = `SITTER 0
POSE A|anim1
POSE B|anim1
TOMENU EMPTY
TOMENU FULL
MENU EMPTY
MENU FULL
${FULL.map((p) => `POSE ${p}|anim1`).join('\n')}`

  async function chair() {
    const f = await buildFurniture({ sources: LS1_SCRIPTS, scripts: ['LSsit'], notecards: { LSpos: CARD }, animations: ['anim1'] })
    f.start()
    f.settle(5_000)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    return { f, alice }
  }
  /** Say a menu answer that is not a button of the dialog (as a stale dialog or a typed answer). */
  const answer = (f: Furniture, av: Avatar, text: string) => f.say(av, f.lastDialog(av).channel, text)

  it('[PAGE-] in an empty submenu: page -1 shows the entries before it, counted from the end of the list', async () => {
    const { f, alice } = await chair()
    f.click(alice, 'EMPTY*')
    expect(f.lastDialog(alice).buttons).toEqual(['[BACK]'])
    answer(f, alice, '[PAGE-]')
    // 11 per page; page -1 starts at entry 5 - 11 = -6 (F7) and stops at M:EMPTY*
    expect(f.lastDialog(alice).buttons).toEqual(['B', 'EMPTY*', 'FULL*', 'F11', 'F12', 'A', 'F8', 'F9', 'F10', '[BACK]', 'F7'])
    expect(f.lastDialog(alice).message).toMatch(/^\nLuaSitter [^\n]+\n>EMPTY$/)
    // [PAGE+] from page -1 goes back to page 0
    answer(f, alice, '[PAGE+]')
    expect(f.lastDialog(alice).buttons).toEqual(['[BACK]'])
  })

  it('a submenu of 12 poses is paged 9 per page; [PAGE-] from the first page wraps to the last', async () => {
    const { f, alice } = await chair()
    f.click(alice, 'FULL*')
    expect(f.lastDialog(alice).buttons).toEqual(['F9', '[PAGE-]', '[PAGE+]', 'F6', 'F7', 'F8', 'F3', 'F4', 'F5', '[BACK]', 'F1', 'F2'])
    f.click(alice, '[PAGE-]')
    expect(f.lastDialog(alice).buttons).toEqual(['F12', '[PAGE-]', '[PAGE+]', '[BACK]', 'F10', 'F11'])
    f.click(alice, '[PAGE+]') // past the last page: the first
    expect(f.lastDialog(alice).buttons).toEqual(['F9', '[PAGE-]', '[PAGE+]', 'F6', 'F7', 'F8', 'F3', 'F4', 'F5', '[BACK]', 'F1', 'F2'])
    f.click(alice, '[PAGE+]')
    f.click(alice, 'F11')
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.linked().filter((m) => m.num === 90045).at(-1)!.str.split('|')[0]).toBe('F11')
  })
})

describe('LuaSitter1: the menu on sit and [BACK] (LSL && / || precedence)', () => {
  it('MTYPE 0, two sitters, no select script: each new sitter gets the pose menu, as AVsitter1', async () => {
    const t = await both(CARD, ['sit', 'sit 1'], (f) => {
      const alice = f.avatar('Alice')
      const bob = f.avatar('Bob')
      f.sit(alice)
      f.settle(2_000)
      f.sit(bob)
      f.settle(2_000)
      return { alice: dialogs(f, alice), bob: dialogs(f, bob), m99899: f.linked().filter((m) => m.num === 99899).length }
    })
    expect(t.ls).toEqual(t.av)
    expect(t.ls.alice).toHaveLength(1)
    expect(t.ls.alice[0]).toMatch(/^sit: .*"Sit2"/)
    expect(t.ls.bob[0]).toMatch(/^sit 1: .*"\[SWAP\]"/)
    expect(t.ls.m99899).toBe(0)
  })

  it('with the select script: a new sitter gets the seat menu (99899), not the pose menu, as AVsitter1', async () => {
    const t = await both(CARD, ['sit', 'sit 1', 'select'], (f) => {
      const alice = f.avatar('Alice')
      f.sit(alice)
      f.settle(2_000)
      return { alice: dialogs(f, alice), m99899: f.linked().filter((m) => m.num === 99899).length }
    })
    expect(t.ls).toEqual(t.av)
    expect(t.ls.m99899).toBe(1)
    expect(t.ls.alice.every((d) => d.startsWith('select'))).toBe(true)
  })

  it('MTYPE 3 with the select script: [BACK] in a submenu opens the seat menu, as AVsitter1', async () => {
    const t = await both('MTYPE 3\n' + CARD, ['sit', 'sit 1', 'select'], (f) => {
      const alice = f.avatar('Alice')
      f.sit(alice)
      f.settle(2_000)
      const seen = f.dialogsFor(alice).length
      f.broadcast(90005, '3', alice.key)
      f.settle(1_000)
      f.click(alice, 'Sub*')
      f.click(alice, '[BACK]')
      return dialogs(f, alice, seen)
    })
    expect(t.ls).toEqual(t.av)
    expect(t.ls.at(-1)).toMatch(/^select: /)
  })

  it('MTYPE 3 without a select script: [BACK] goes to the top pose menu, then the pose works', async () => {
    const t = await both('MTYPE 3\n' + CARD, ['sit', 'sit 1'], (f) => {
      const alice = f.avatar('Alice')
      f.sit(alice)
      f.settle(2_000)
      f.broadcast(90005, '3', alice.key)
      f.settle(1_000)
      f.click(alice, 'Sub*')
      f.click(alice, 'Sit3')
      f.click(alice, '[BACK]')
      const last = dialogs(f, alice).at(-1)
      f.click(alice, 'Sit2')
      f.settle(2_000)
      return { last, playing: f.playing(alice) }
    })
    expect(t.ls).toEqual(t.av)
    expect(t.ls.last).toMatch(/^sit: .*"Sit2"/)
    expect(t.ls.playing).toEqual(['anim2'])
  })
})

describe('LuaSitter1 LSsit with LSselect', () => {
  it('in a seat with one pose, [BACK] in the adjust menu returns to the seat menu', async () => {
    const f = await buildFurniture({
      sources: LS1_SCRIPTS,
      scripts: ['LSsit', 'LSsit 1', 'LSselect'],
      prims: 2,
      notecards: { LSpos: 'SITTER 0|Left\nPOSE A|anim1\nSITTER 1|Right\nPOSE A|anim1' },
      animations: ['anim1'],
    })
    f.start()
    f.settle(5_000)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).script).toBe('LSselect')
    f.click(alice, '[ADJUST]')
    expect(f.lastDialog(alice).message).toBe('\nPersonal Adjust:')
    f.click(alice, '[BACK]')
    expect(f.lastDialog(alice).script).toBe('LSselect')
    expect(f.lastDialog(alice).buttons).toEqual(expect.arrayContaining(['Left', 'Right']))
  })
})

describe('LuaSitter1: DUMP position lines', () => {
  /** [ADJUST] > [HELPER], sit on the helper, [DUMP]: the ◆ lines of the sit scripts. */
  function dump(f: Furniture, k: Kind) {
    f.sit(owner)
    f.settle(2_000)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    const wa = f.world.avatars.find((a) => a.key === OWNER)!
    const helper = f.rezzed().find((l) => /helper 0$/.test(l.prims[0]!.name))!
    if (!f.world.sitAvatar(wa, helper.prims[0]!)) throw new Error('refused')
    f.settle(2_000)
    f.script(N[k].sit!).grantPermissions()
    f.settle(2_000)
    helper.touch(1, { avatar: { key: owner.key, name: owner.name } })
    f.settle(2_000)
    f.click(owner, '[DUMP]')
    f.settle(15_000)
    return [N[k].sit!, N[k].sit + ' 1'].flatMap((s) => f.script(s).chat.filter((c) => c.text.startsWith('◆')).map((c) => c.text.slice(1)))
  }
  const ODD = CARD
    .replace('{Sit1}<0,0,0.5><0,0,0>', '{Sit1}<-0.25, 0.00005,1.5><0,0,-90>')
    .replace('{Sit2}<0,0,0.6><0,0,90>', '{Sit2}<0.1234567,-2,0.6><1e-3,0,90.5>')

  it('negative, tiny, long and exponent numbers are written as AVsitter1 writes them (6 decimals)', async () => {
    const t = await both('MTYPE 1\n' + ODD, ['sit', 'sit 1', 'adjuster'], (f, k) => dump(f, k), { helper: true })
    expect(t.ls).toEqual(t.av)
    expect(t.ls).toContain('{Sit1}<-0.250000, 0.000050, 1.500000><0.000000, 0.000000, -90.000000>')
    expect(t.ls).toContain('{Sit2}<0.123457, -2.000000, 0.600000><0.001000, 0.000000, 90.500000>')
  })

  it('pasting the DUMP back as the notecard gives the same DUMP', async () => {
    const first = dump(await build('ls', 'MTYPE 1\n' + ODD, ['sit', 'sit 1', 'adjuster'], { helper: true }), 'ls')
    const card = first.join('\n')
    const again = dump(await build('ls', card, ['sit', 'sit 1', 'adjuster'], { helper: true }), 'ls')
    expect(again).toEqual(first)
  })
})
