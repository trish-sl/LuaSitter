// LS-setup-checker: REPORT, PERMS, ANIMS, the chooser, timeouts and self-removal, odd inventories.
import { describe, it, expect } from 'vitest'
import { BUILT_IN_ANIMATIONS, InventoryType } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { owner, PERM_MODIFY } from './_helpers.js'

const CARD = 'SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>'

async function report(notecards: Record<string, string>, placeholders: string[] = []): Promise<string> {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', 'LS-setup-checker'],
    placeholders,
    notecards,
    animations: ['anim1'],
  })
  f.start()
  const owner = { key: OWNER, name: 'Owner Resident' }
  if (f.dialogsFor(owner).length === 0) f.touch(owner)
  f.click(owner, 'REPORT')
  const checker = f.script('LS-setup-checker')
  for (let i = 0; i < 5; i++) {
    const last = checker.dialogs.at(-1)
    if (last && !last.answered && last.buttons.includes('OK')) checker.answerDialog('OK', { name: owner.name })
    f.settle(5_000)
  }
  return f.script('LS-setup-checker').chat.map((c) => c.text).join('\n')
}

async function checker(notecards: Record<string, string>, animations: string[], objectName?: string) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['LS-setup-checker'],
    notecards,
    animations,
    ...(objectName ? { primNames: { 1: objectName } } : {}),
  })
  f.start()
  return f
}

// PERMS and ANIMS checks, the chooser and self-removal

const PERM_COPY = 0x8000

const PERM_TRANSFER = 0x2000

const printed = (f: Furniture) => f.printed('LS-setup-checker').map((t) => t.replace(/^LS-setup-checker: /, ''))

const hasScript = (f: Furniture) => f.prims[0]!.inventory.some((i) => i.name === 'LS-setup-checker')

const anims = (f: Furniture) => f.prims[0]!.inventory.filter((i) => i.type === InventoryType.ANIMATION).map((i) => i.name)

// more: the NOTECARD check without a notecard, the dataserver reader, REPORT details

const NAK = '\n\x15\n'

const EOF_LINE = '\n\n\n'

describe('LuaSitter2 LS-setup-checker REPORT', () => {
  it('names the pose notecard in use', async () => {
    const text = await report({ LSpos: CARD })
    expect(text).toContain('pose notecard: LSpos')
    expect(text).not.toContain('BOTH LSpos and AVpos')
  })

  it('reports AVpos when that is the only notecard', async () => {
    const text = await report({ AVpos: CARD })
    expect(text).toContain('pose notecard: AVpos')
  })

  it('warns when both LSpos and AVpos are present', async () => {
    const text = await report({ LSpos: CARD, AVpos: CARD })
    expect(text).toContain('BOTH LSpos and AVpos')
  })

  it('warns about duplicate copies named like "LSpos 1", but not about "LSpos sitter 1"', async () => {
    const text = await report({ LSpos: CARD, 'LSpos 1': CARD, 'AVpos 2': CARD, 'LSpos sitter 1': CARD })
    expect(text).toContain('DUPLICATE notecard "LSpos 1"')
    expect(text).toContain('DUPLICATE notecard "AVpos 2"')
    expect(text).not.toContain('DUPLICATE notecard "LSpos sitter 1"')
  })

  it('a leftover [AV]Xcite!, [AV]root, [AV]LockGuard or [AV]LockMeister makes the setup MIXED', async () => {
    for (const leftover of ['[AV]Xcite!', '[AV]root', '[AV]LockGuard', '[AV]LockMeister']) {
      const text = await report({ LSpos: CARD }, [leftover])
      expect(text).toContain('setup: MIXED LuaSitter and AVsitter scripts!')
    }
    const ls = await report({ LSpos: CARD }, ['[LS]root'])
    expect(ls).toContain('LuaSitter scripts (2): [LS]root, [LS]sit')
  })

  it('counts the helper script under both names ([LS]helperscript, [AV]helperscript)', async () => {
    const ls = await report({ LSpos: CARD }, ['[LS]helperscript'])
    expect(ls).toContain('LuaSitter scripts (2): [LS]helperscript, [LS]sit')
    expect(ls).toContain('setup: LuaSitter')
    const av = await report({ LSpos: CARD }, ['[AV]helperscript'])
    expect(av).toContain('setup: MIXED LuaSitter and AVsitter scripts!')
  })

  it('lists the inventory and the notecard text, and ends with ----END----', async () => {
    const text = await report({ LSpos: CARD })
    expect(text).toContain('----START----')
    expect(text).toContain('----ANIMATIONS----')
    expect(text).toContain('1.anim1 [')
    expect(text).toContain('LSpos (notecard)')
    expect(text).toContain('POSE Sit1|anim1')
    expect(text).toContain('setup: LuaSitter')
    expect(text).toContain('----END----')
  })
})

describe('LuaSitter2 LS-setup-checker PERMS', () => {
  it('counts the next-owner permissions of the animations and removes itself', async () => {
    const f = await checker({}, ['ct', 'c', 't', 'none'])
    const set = (name: string, next: number) => {
      const item = f.prims[0]!.inventory.find((i) => i.name === name)!
      ;(item as { permMask: object }).permMask = { ...item.permMask, next }
    }
    set('ct', PERM_COPY | PERM_TRANSFER | PERM_MODIFY)
    set('c', PERM_COPY | PERM_MODIFY)
    set('t', PERM_TRANSFER)
    set('none', PERM_MODIFY)
    f.click(owner, 'PERMS')
    const out = printed(f)
    expect(out).toContain('ct is COPY-TRANSFER!')
    expect(out).toContain('4 anims total')
    expect(out).toContain('1 anims are TRANSFER')
    expect(out).toContain('1 anims are COPY.')
    expect(out).toContain('1 anims are COPY-TRANSFER!')
    expect(out).toContain('Check complete, removing script.')
    expect(hasScript(f)).toBe(false)
  })

  it('stays in a Utilities box', async () => {
    const f = await checker({}, ['a'], 'AVsitter Utilities box')
    f.click(owner, 'PERMS')
    expect(hasScript(f)).toBe(true)
  })
})

describe('LuaSitter2 LS-setup-checker ANIMS', () => {
  const POSES = [
    'SITTER 0',
    'POSE Sit|used',
    'SYNC Hug|hugA',
    'POSE Gone|missing',
    'MENU Speed|V',
    'POSE Walk|walk',
    'SITTER 1',
    'POSE Late|late',
  ].join('\n')

  it('reports missing and unused anims; variable-speed +/- anims count as used', async () => {
    const f = await checker({ LSpos: POSES }, ['used', 'hugA', 'walk', 'walk+', 'walk-', 'late', 'extra', 'LShipfix'])
    f.click(owner, 'ANIMS')
    const out = printed(f)
    expect(out).toContain("Animation 'missing' not found in inventory!")
    expect(out).toContain('Anims were used in the notecard but not found in inventory!')
    expect(out).toContain("Animation 'extra' found in inventory but not used in notecard!")
    expect(out.join('\n')).not.toContain("'walk+' found")
    expect(out.join('\n')).not.toContain("'LShipfix' found")
    // asks before deleting the unused anims
    expect(f.lastDialog(owner).buttons).toEqual(['YES', 'NO'])
    expect(f.lastDialog(owner).message).toContain('1 unused')
  })

  it('YES deletes the unused anims, NO keeps them', async () => {
    const yes = await checker({ LSpos: 'SITTER 0\nPOSE A|a' }, ['a', 'b', 'c'])
    yes.click(owner, 'ANIMS')
    yes.click(owner, 'YES')
    expect(anims(yes)).toEqual(['a'])
    expect(printed(yes)).toContain("Deleted unused anim: 'b'")
    expect(printed(yes)).toContain('Check complete, removing script.')

    const no = await checker({ LSpos: 'SITTER 0\nPOSE A|a' }, ['a', 'b'])
    no.click(owner, 'ANIMS')
    no.click(owner, 'NO')
    expect(anims(no)).toEqual(['a', 'b'])
    expect(hasScript(no)).toBe(false)
  })

  it('warns about missing +/- anims of a variable-speed submenu', async () => {
    const f = await checker({ LSpos: 'SITTER 0\nMENU Fast|V\nPOSE Run|run' }, ['run', 'run+'])
    f.click(owner, 'ANIMS')
    const out = printed(f)
    expect(out).toContain("Variable-Speed Animation 'run-' not found in inventory!")
    expect(out.join('\n')).not.toContain("'run+' not found")
    expect(out).toContain('All anims referenced in the notecard were accounted for.')
    expect(out).toContain('No unused anims were found!')
  })

  it('anims only used in a per-sitter notecard are not unused; duplicate copies are not read', async () => {
    const f = await checker({
      LSpos: 'SITTER 0\nPOSE A|a',
      'LSpos sitter 1': 'POSE B|b',
      'LSpos 1': 'POSE C|c',
      // not read by [LS]sit either (sitter 0 uses the main card; no leading zeros)
      'LSpos sitter 0': 'POSE D|d',
      'LSpos sitter 02': 'POSE E|e',
    }, ['a', 'b', 'c', 'd', 'e'])
    f.click(owner, 'ANIMS')
    const out = printed(f).join('\n')
    expect(out).not.toContain("'b' found in inventory but not used")
    expect(out).toContain("'c' found in inventory but not used")
    expect(out).toContain("'d' found in inventory but not used")
    expect(out).toContain("'e' found in inventory but not used") // and no hang reading a missing "LSpos sitter 2"
  })

  it('reads AVpos when there is no LSpos, and says when there is no pose notecard', async () => {
    const av = await checker({ AVpos: 'SITTER 0\nPOSE A|a' }, ['a'])
    av.click(owner, 'ANIMS')
    expect(printed(av)).toContain('No unused anims were found!')

    const none = await checker({}, ['a'])
    none.click(owner, 'ANIMS')
    expect(printed(none)).toContain("LSpos notecard not found. Removing 'LS-setup-checker' from inventory.")
    expect(hasScript(none)).toBe(false)
  })

  it('the delete question times out after 60 s', async () => {
    const f = await checker({ LSpos: 'SITTER 0\nPOSE A|a' }, ['a', 'b'])
    f.click(owner, 'ANIMS')
    f.settle(61_000)
    expect(printed(f)).toContain('timeout')
    expect(anims(f)).toEqual(['a', 'b'])
    expect(hasScript(f)).toBe(false)
  })
})

describe('LuaSitter2 LS-setup-checker chooser', () => {
  it('ALL runs PERMS, ANIMS, NOTECARD then REPORT, and only the last step says it removes the script', async () => {
    const f = await checker({ LSpos: 'SITTER 0\nPOSE A|a' }, ['a'])
    f.click(owner, 'ALL')
    const out = printed(f)
    expect(out).toContain('1 anims total')
    expect(out).toContain('No unused anims were found!')
    expect(out).toContain('No problems found.')
    expect(out.filter((t) => t === 'Check complete.').length).toBe(3)
    expect(out).not.toContain('Check complete, removing script.')
    // then REPORT: the disclaimer dialog
    expect(f.lastDialog(owner).message).toContain('Click OK to proceed.')
  })

  it('CANCEL keeps the script; touching shows the menu again', async () => {
    const f = await checker({}, [])
    f.click(owner, 'CANCEL')
    expect(printed(f)).toContain('Cancelled. Touch to show the menu again.')
    expect(hasScript(f)).toBe(true)
    const before = f.dialogsFor(owner).length
    f.touch(owner)
    expect(f.dialogsFor(owner).length).toBe(before + 1)
    expect(f.lastDialog(owner).buttons).toContain('ALL')
  })

  it('removes itself when no check is chosen in 2 minutes (but not from a Utilities box)', async () => {
    const f = await checker({}, [])
    f.settle(121_000)
    expect(printed(f)).toContain('No check selected, removing script.')
    expect(hasScript(f)).toBe(false)

    const box = await checker({}, [], 'Utilities')
    box.settle(121_000)
    expect(printed(box)).toContain('No check selected. Touch to show the menu again.')
    expect(hasScript(box)).toBe(true)
  })

  it('REPORT without a LuaSitter/AVsitter product removes itself', async () => {
    const f = await checker({}, [])
    f.click(owner, 'REPORT')
    expect(printed(f)).toContain('Sorry, could not find correct product for this script.')
    expect(hasScript(f)).toBe(false)
  })

  it('REPORT removes itself when the disclaimer is not answered in 2 minutes', async () => {
    const f = await checker({ LSpos: 'SITTER 0' }, [])
    f.click(owner, 'REPORT')
    f.settle(121_000)
    expect(printed(f)).toContain('Diagnostic script removed.')
    expect(hasScript(f)).toBe(false)
  })
})

describe('LuaSitter2 LS-setup-checker more', () => {
  it('NOTECARD without a pose notecard says so and removes itself', async () => {
    const f = await checker({}, [])
    f.click(owner, 'NOTECARD')
    const out = printed(f)
    expect(out).toContain('LSpos notecard not found.')
    expect(out).toContain('Check complete, removing script.')
    expect(out).not.toContain('Checking the pose notecards line by line.')
    expect(hasScript(f)).toBe(false)
  })

  it('ALL without a pose notecard: ANIMS and NOTECARD say so without "removing", REPORT finds no product', async () => {
    const f = await checker({}, ['a'])
    f.click(owner, 'ALL')
    const out = printed(f)
    expect(out.filter((t) => t === 'LSpos notecard not found.')).toHaveLength(2)
    expect(out.join('\n')).not.toContain("Removing 'LS-setup-checker'")
    expect(out).toContain('Sorry, could not find correct product for this script.')
    expect(hasScript(f)).toBe(false)
  })

  it('ANIMS through the dataserver (NAK): an anim used again in a variable-speed submenu, a MENU line without a name', async () => {
    const f = await checker({ LSpos: 'SITTER 0\nPOSE Run|run\nMENU Fast|V\nPOSE RunFast|run\nMENU |\nPOSE Walk|walk' },
      ['run', 'run-', 'walk', 'walk-'])
    f.script('LS-setup-checker').mock('llGetNotecardLineSync', () => NAK)
    f.click(owner, 'ANIMS')
    f.settle(3_000)
    const out = printed(f)
    // "run" is used in the V submenu too: its +/- anims are checked and run- is used
    expect(out).toContain("Variable-Speed Animation 'run+' not found in inventory!")
    expect(out.join('\n')).not.toContain("'run-' not found")
    expect(out.join('\n')).not.toContain("'run-' found in inventory but not used")
    // "MENU |" (no name) ends the V submenu: walk is not variable-speed, so walk- is unused
    expect(out.join('\n')).not.toContain("'walk+' not found")
    expect(out).toContain("Animation 'walk-' found in inventory but not used in notecard!")
    expect(out).toContain('All anims referenced in the notecard were accounted for.')
    expect(f.lastDialog(owner).message).toContain('1 unused')
    // chat on another channel during the question is ignored
    f.script('LS-setup-checker').fire('listen', { channel: 5, name: owner.name, id: owner.key, msg: 'YES' })
    expect(anims(f)).toContain('walk-')
    f.click(owner, 'YES')
    expect(anims(f)).not.toContain('walk-')
  })

  it('NOTECARD through the dataserver: answers to other requests are ignored, blank lines skipped', async () => {
    const f = await checker({ LSpos: 'x' }, ['a'])
    const s = f.script('LS-setup-checker')
    const keys = Array.from({ length: 5 }, (_, i) => `99999999-0000-0000-0000-00000000000${i + 1}`)
    let asked = 0
    s.mock('llGetNotecardLineSync', () => NAK)
    s.mock('llGetNotecardLine', () => keys[asked++]!) // answered by hand below
    f.click(owner, 'NOTECARD')
    expect(asked).toBe(1)
    s.fire('dataserver', { queryid: '77777777-0000-0000-0000-000000000001', data: 'POSE Stray|stray' })
    s.fire('dataserver', { queryid: keys[0], data: 'POSE A|nope' })
    s.fire('dataserver', { queryid: keys[1], data: '   ' })
    s.fire('dataserver', { queryid: keys[2], data: EOF_LINE })
    f.settle()
    const out = printed(f)
    const start = out.indexOf('Checking the pose notecards line by line.')
    expect(out.slice(start + 1, start + 3)).toEqual([
      "LSpos line 1: animation 'nope' is not in inventory",
      '1 problem(s) found.',
    ])
    expect(hasScript(f)).toBe(false)
  })

  it('REPORT: an AVsitter setup in several prims, double spaces in names, a script not running, an over-long line', async () => {
    const long = 'x'.repeat(1100)
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['LS-setup-checker'],
      placeholders: ['[AV]sitA', '[AV]menu'],
      prims: 2,
      primNames: { 2: 'Pillow' },
      notecards: { AVpos: `SITTER 0\nPOSE Sit|anim1\n${long}`, 'My  notes': 'hello' },
      animations: ['anim1'],
    })
    f.start()
    f.script('[AV]menu').running = false
    const s = f.script('LS-setup-checker')
    f.click(owner, 'REPORT')
    expect(printed(f)).toContain('setup: AVsitter')
    // chat on another channel while the disclaimer is shown is ignored
    const before = s.chat.length
    s.fire('listen', { channel: 5, name: owner.name, id: owner.key, msg: 'OK' })
    expect(s.chat.slice(before)).toEqual([])
    s.answerDialog('OK', { name: owner.name })
    f.settle(5_000)
    const text = s.chat.map((c) => c.text).join('\n')
    expect(text).toContain('setup: AVsitter')
    expect(text).toContain('AVsitter scripts (2): ')
    expect(text).toContain('total prims: 2')
    expect(text).toContain('1, Furniture, ')
    expect(text).toContain('2, Pillow, ')
    expect(text).toMatch(/\.My {2}notes \[[^\]]*\]\[[^\]]*\]~DOUBLE-SPACE IN NAME!~/)
    expect(text).toMatch(/\.\[AV\]menu \[[^\]]*\]\[[^\]]*\]~NOT RUNNING!~/)
    expect(text).not.toMatch(/\.\[AV\]sitA \[[^\]]*\]\[[^\]]*\]~NOT RUNNING!~/)
    // the 1100-character notecard line is cut to the 1000-byte chunk limit
    expect(text).toContain('x'.repeat(1000))
    expect(text).not.toContain('x'.repeat(1001))
    expect(text).toContain('----END----')
    expect(hasScript(f)).toBe(false)
  })

  it('REPORT: any answer but OK to the disclaimer removes the script without a report', async () => {
    const f = await checker({ LSpos: 'SITTER 0' }, [])
    const s = f.script('LS-setup-checker')
    f.click(owner, 'REPORT')
    const d = s.dialogs.at(-1)!
    f.say(owner, d.channel, 'no thanks')
    expect(printed(f)).toContain('Diagnostic script removed.')
    expect(s.chat.map((c) => c.text).join('\n')).not.toContain('----START----')
    expect(hasScript(f)).toBe(false)
  })
})

// LS-setup-checker on odd inventories
describe('LS-setup-checker on odd inventories', () => {
  async function checker(opts: { notecards: Record<string, string>; animations?: string[]; placeholders?: string[] }) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', 'LS-setup-checker'],
      placeholders: opts.placeholders,
      notecards: opts.notecards,
      animations: opts.animations ?? ['anim1'],
    })
    f.start()
    return f
  }
  /** Run one check (answering OK where REPORT asks) and return all that the checker said. */
  function run(f: Furniture, check: string, ms = 60_000) {
    const c = f.script('LS-setup-checker')
    if (f.dialogsFor(owner).length === 0) f.touch(owner)
    f.click(owner, check)
    for (let t = 0; t < ms; t += 5_000) {
      const last = c.dialogs.at(-1)
      if (last && !last.answered && last.buttons.includes('OK')) c.answerDialog('OK', { name: owner.name })
      f.settle(5_000)
    }
    return c.chat.map((ch) => ch.text)
  }

  it('NOTECARD on a pose notecard of 1500 lines reports the problem on the right line', async () => {
    const lines = ['SITTER 0']
    for (let i = 0; i < 700; i++) lines.push(`POSE P${i}|anim1`, `{P${i}}<0,0,0.5><0,0,0>`)
    lines.push('POSE Last|missing_anim') // line 1402
    for (let i = 0; i < 100; i++) lines.push(`{P${i}}<0,0,0.6><0,0,0>`)
    const f = await checker({ notecards: { LSpos: lines.join('\n') } })
    const said = run(f, 'NOTECARD').join('\n')
    expect(said).toContain('LSpos line 1402:')
    expect(said).toMatch(/1 problem\(s\) found\./)
  })

  it('NOTECARD on a notecard too big for its memory says where it stopped instead of crashing', async () => {
    const lines = ['SITTER 0']
    for (let i = 0; i < 6000; i++) lines.push(`POSE P${i} with a name|anim1`)
    const f = await checker({ notecards: { LSpos: lines.join('\n') } })
    const said = run(f, 'NOTECARD').join('\n')
    expect(said).toMatch(/LSpos line \d+: not enough memory to check this notecard further/)
    expect(said).toMatch(/problem\(s\) found\./)
    expect(f.script('LS-setup-checker').crashed).toBeFalsy()
  })

  it('REPORT says every chunk below the 1024-byte chat limit, with lines of 2000 bytes', async () => {
    const long = 'POSE ' + 'x'.repeat(2000) + '|anim1'
    const f = await checker({ notecards: { LSpos: `SITTER 0\n${long}\n{x}<0,0,0><0,0,0>` } })
    const said = run(f, 'REPORT')
    const enc = new TextEncoder()
    for (const t of said) expect(enc.encode(t).length).toBeLessThanOrEqual(1024)
    expect(said.join('\n')).toContain('----END----')
  })

  // FIXED (LuaSitter only, cosmetic): add_out cut a line over 1000 bytes with
  // string.sub, which counts bytes and could cut a multi-byte character in two. It now
  // cuts on a character boundary.
  it('REPORT cuts an over-long Unicode line on a character boundary', async () => {
    const long = 'POSE ' + 'é'.repeat(1000) + '|anim1' // 2000+ bytes
    const f = await checker({ notecards: { LSpos: `SITTER 0\n${long}\n{x}<0,0,0><0,0,0>` } })
    const said = run(f, 'REPORT')
    const enc = new TextEncoder()
    for (const t of said) expect(enc.encode(t).length).toBeLessThanOrEqual(1024)
    // a line cut in the middle of a 2-byte character leaves no broken character
    for (const t of said) expect(t).not.toContain('�')
    expect(said.join('\n')).toContain('----END----')
  })

  it('REPORT with 300 items with special characters in their names lists them all', async () => {
    const anims: string[] = []
    for (let i = 0; i < 300; i++) anims.push(`anim ${i} [x] (y) {z} %d$ *?.^ "q"`)
    const f = await checker({ notecards: { LSpos: 'SITTER 0\nPOSE Sit|anim1' }, animations: ['anim1', ...anims] })
    const said = run(f, 'REPORT', 120_000).join('\n')
    expect(said).toContain('----ANIMATIONS----')
    for (const a of [anims[0]!, anims[150]!, anims[299]!]) expect(said).toContain(a)
    expect(said).toContain('----END----')
  })

  it('ANIMS with names that are Lua patterns or have special characters', async () => {
    const odd = ['a.b', 'a%b', 'a+', 'a-', '[x]', '(y)', 'a*b']
    const card = ['SITTER 0', ...odd.map((n, i) => `POSE P${i}|${n}`)].join('\n')
    const f = await checker({ notecards: { LSpos: card }, animations: ['anim1', ...odd] })
    const said = run(f, 'ANIMS').join('\n')
    for (const n of odd) expect(said).not.toContain(`Animation '${n}' not found`)
    expect(said).toContain("Animation 'anim1' found in inventory but not used in notecard!")
  })
})

describe('LS-setup-checker faces / camera names', () => {
  async function notecardCheck(placeholders: string[]) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', 'LS-setup-checker'],
      placeholders,
      notecards: { LSpos: 'SITTER 0\nPOSE Sit|anim1\nANIM Sit|smile|5\nCAMERA Sit|<1,0,1>|<0,0,0>' },
      animations: ['anim1'],
    })
    f.start()
    f.click(owner, 'NOTECARD')
    f.settle(2_000)
    return f.printed('LS-setup-checker').join('\n')
  }

  for (const scripts of [['[LS]faces', '[LS]camera'], ['[LS]faces', '[LS]camera 1'], ['[AV]faces', '[AV]camera']]) {
    it(`ANIM and CAMERA lines are fine with ${scripts.join(' + ')}`, async () => {
      expect(await notecardCheck(scripts)).toContain('No problems found.')
    })
  }

  it('without them, the problem names [LS]faces and [LS]camera', async () => {
    const said = await notecardCheck([])
    expect(said).toContain("ANIM lines need the script '[LS]faces' in this prim")
    expect(said).toContain("CAMERA lines need the script '[LS]camera' in this prim")
  })

  it('REPORT counts [LS]faces and [LS]camera as LuaSitter scripts', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', 'LS-setup-checker'],
      placeholders: ['[LS]faces', '[LS]camera 1'],
      notecards: { LSpos: 'SITTER 0\nPOSE Sit|anim1' },
      animations: ['anim1'],
    })
    f.start()
    f.click(owner, 'REPORT')
    const c = f.script('LS-setup-checker')
    for (let t = 0; t < 60_000; t += 5_000) {
      const last = c.dialogs.at(-1)
      if (last && !last.answered && last.buttons.includes('OK')) c.answerDialog('OK', { name: owner.name })
      f.settle(5_000)
    }
    const said = c.chat.map((ch) => ch.text).join('\n')
    expect(said).toContain('----SETUP----')
    expect(said).not.toContain('MIXED')
  })
})

describe('LS-setup-checker ANIMS: what counts as used', () => {
  it('expressions, BUTTON 90001 animations and built-in animations are not reported (FIX)', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: ['LS-setup-checker'], animations: ['anim1', 'myface', 'wave', 'junk'],
      notecards: { LSpos: 'SITTER 0\nPOSE Sit|anim1\nPOSE Dance|dance1\nPOSE Lost|nowhere\nANIM Sit|myface|1\nBUTTON Wave|90001|wave' },
    })
    f.start()
    f.click({ key: OWNER, name: 'Owner Resident' }, 'ANIMS')
    f.settle(3_000)
    const said = [...f.printed('LS-setup-checker'), ...f.script('LS-setup-checker').chat.map((c) => c.text)].join('\n')
    expect(said).toContain('junk')
    expect(said).toContain("'nowhere' not found")
    expect(said).not.toContain('myface')
    expect(said).not.toContain('wave')
    expect(said).not.toContain('dance1')
  })

  for (const button of ['ANIMS', 'NOTECARD']) {
    it(`${button} knows every built-in animation, and no others`, async () => {
      // names that look built-in, but Second Life has no such animations
      const others = ['cry', 'kneel_left', 'kneel_right', 'lol', 'target', 'uphillwalk', 'express_embarrased_emote']
      const names = [...BUILT_IN_ANIMATIONS.keys(), 'DANCE1', ...others]
      const f = await buildFurniture({
        sources: LS2_SCRIPTS, scripts: ['[LS]sit', 'LS-setup-checker'],
        notecards: { LSpos: ['SITTER 0', ...names.map((n, i) => `POSE P${i}|${n}`)].join('\n') },
      })
      f.start()
      if (f.dialogsFor(owner).length === 0) f.touch(owner)
      f.click(owner, button)
      f.settle(10_000)
      const said = [...f.printed('LS-setup-checker'), ...f.script('LS-setup-checker').chat.map((c) => c.text)].join('\n')
      const missing = [...said.matchAll(/animation '([^']+)' (?:is )?not (?:found )?in inventory/gi)].map((m) => m[1]!)
      expect([...new Set(missing)].sort()).toEqual([...others].sort())
    })
  }
})
