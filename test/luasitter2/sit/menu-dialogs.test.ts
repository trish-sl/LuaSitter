// llDialog limits in the pose menu: labels over 24 bytes shortened (uniquely, per dialog and channel),
// paging boundaries, stale and foreign dialog answers, and listens that must not pile up.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'
import { DEBUG_CHANNEL, debugChat, dialogErrors, linked } from './_helpers.js'

const bytes = (s: string) => Buffer.byteLength(s, 'utf8')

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

/** A card with one sitter and `n` poses Pose0..Pose<n-1> (all anim1), plus extra lines. */
function poses(n: number, head = '') {
  const lines = [head, 'SITTER 0']
  for (let i = 0; i < n; i++) lines.push(`POSE Pose${i}|anim1`)
  for (let i = 0; i < n; i++) lines.push(`{Pose${i}}<0,0,0.5><0,0,0>`)
  return lines.join('\n')
}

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

async function build(card: string, opts: { scripts?: string[]; prims?: number; animations?: string[]; descs?: string[]; memoryLimit?: boolean } = {}) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? ['[LS]sit'],
    prims: opts.prims ?? 1,
    notecards: { LSpos: card },
    animations: opts.animations ?? ['anim1', 'anim2', 'anim3'],
  })
  opts.descs?.forEach((d, i) => { f.prims[i]!.description = d })
  if (opts.memoryLimit) {
    // SLua's 128 KiB limit, as robustness.test.ts sets it (rezless only measures by default)
    for (const s of Object.values(f.scripts)) {
      const e = (s as any).slua
      e.memoryLimit = 131072
      e.x.rz_set_memory_limit(e.s, 131072)
    }
  }
  f.start()
  return f
}

/** n sitters, each with SYNC Hug (hug_N) first, then POSE Relax (relax_N). */
function card(n: number): string {
  const lines: string[] = []
  for (let i = 0; i < n; i++) {
    lines.push(`SITTER ${i}|Seat${i}`, `SYNC Hug|hug_${i}`, `POSE Relax|relax_${i}`,
      `{Hug}<${i},0,0.5><0,0,0>`, `{Relax}<${i},0,0.5><0,0,90>`)
  }
  return lines.join('\n')
}

function anims(n: number): string[] {
  const a: string[] = []
  for (let i = 0; i < n; i++) a.push(`hug_${i}`, `relax_${i}`)
  return a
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

async function twoSitters(card: string, extra: string[] = [], animations = ['anim1', 'anim2', 'anim3']) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]sit 1', ...extra],
    prims: 2,
    notecards: { LSpos: card },
    animations,
  })
  distinctRandom(f)
  f.start()
  return f
}

/**
 * rezless seeds every script's llFrand with the same seed (1), so "[LS]sit" and
 * "[LS]sit 1" draw the same "random" dialog channels. In Second Life each script gets
 * its own random numbers: give each script its own sequence, so that the channels
 * differ as they do in-world.
 */
function distinctRandom(f: Furniture) {
  let seed = 7
  for (const s of Object.values(f.scripts)) {
    let state = (seed += 7919) >>> 0
    const next = () => {
      state = (state + 0x6d2b79f5) >>> 0
      let t = state
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    s.mock('llFrand', (_ctx: unknown, args: unknown[]) => Number(args[0]) * next())
  }
}

// [LS]sit: stale and foreign answers
const COUPLE = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0.3,0.5><0,0,0>
{Sit2}<0,0.3,0.5><0,0,0>
SITTER 1
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,-0.3,0.5><0,0,0>
{Sit2}<0,-0.3,0.5><0,0,0>`

/** Every open listen of every script, by script name. */
function listenCounts(f: Furniture): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [name, s] of Object.entries(f.scripts)) out[name] = s.listens.length
  return out
}

// [LS]sit: dialog limits
describe('[LS]sit pose menu and the llDialog limits', () => {
  it('a 23-character ASCII TOMENU name makes a 24-byte button ("name*"), which still shows', async () => {
    const name = 'Abcdefghijklmnopqrstuvw' // 23 characters
    const f = await oneSitter(`SITTER 0
POSE Sit1|anim1
TOMENU ${name}
MENU ${name}
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.5><0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).buttons).toContain(`${name}*`)
    f.click(alice, `${name}*`)
    expect(f.lastDialog(alice).buttons).toContain('Sit2')
    expect(dialogErrors(f, '[LS]sit')).toEqual([])
  })

  it('a very long ASCII pose name is cut to 23 characters and plays', async () => {
    const long = 'A really long pose name that goes on and on'
    const f = await oneSitter(`SITTER 0
POSE Sit1|anim1
POSE ${long}|anim2
{Sit1}<0,0,0.5><0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const cut = long.slice(0, 23)
    expect(f.lastDialog(alice).buttons).toContain(cut)
    f.click(alice, cut)
    expect(f.playing(alice)).toEqual(['anim2'])
  })

  // FIXED (was a bug, upstream, same in AVsitter2 [AV]sitA.lsl:1299 llGetSubString(part0, 0, 22)):
  // [LS]sit.luau:1152 `part0 = ll.GetSubString(part0, 1, 23)` cuts pose / menu names to
  // 23 *characters*, but llDialog limits each button label to 24 *bytes* (UTF-8). A name
  // of 13+ two-byte characters (Cyrillic, Greek, accented) or 9+ three-byte characters
  // (CJK, symbols) is longer than 24 bytes: llDialog refuses the whole dialog with
  // "button labels must be 24 or fewer characters long" on DEBUG_CHANNEL, so the sitter
  // gets no menu at all (every page that shows the name). LuaSitter advertises Unicode
  // pose names. Severity: medium (non-English furniture has no menu).
  // Fix: cut by bytes (keep whole characters, at most 24 bytes; 23 for MENU/TOMENU,
  // which add "*"). Compatibility: only names that never worked change.
  it('a Cyrillic pose name longer than 24 bytes still gives a menu', async () => {
    const russian = 'Поцелуй в щёчку' // 15 characters, 28 bytes
    const f = await oneSitter(`SITTER 0
POSE Sit1|anim1
POSE ${russian}|anim2
{Sit1}<0,0,0.5><0,0,0>
{${russian}}<0,0,0.5><0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(dialogErrors(f, '[LS]sit')).toEqual([])
    const d = f.lastDialog(alice)
    expect(d.buttons).toContain('Sit1')
    for (const b of d.buttons) expect(bytes(b)).toBeLessThanOrEqual(24)
  })

  // The fix above: only the button label is shortened; choosing it plays the pose under its
  // full name (90000 carries the full name, as plugins and {position} lines know it).
  it('the shortened Cyrillic button plays the pose under its full name', async () => {
    const russian = 'Поцелуй в щёчку'
    const f = await oneSitter(`SITTER 0
POSE Sit1|anim1
POSE ${russian}|anim2
{Sit1}<0,0,0.5><0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const label = f.lastDialog(alice).buttons.find((b) => russian.startsWith(b))!
    expect(label).not.toBe(russian)
    f.click(alice, label)
    expect(f.playing(alice)).toEqual(['anim2'])
    expect(f.linked()).toContainEqual(expect.objectContaining({ num: 90000, str: russian }))
  })

  // FIXED (was a bug, upstream: AVsitter2 [AV]sitA.lsl:1284 also looks the {name} up uncut):
  // [LS]sit.luau:1134-1150 a "{name}<pos><rot>" line looks the pose up by its full name
  // (updatePosRot -> lookupPose), but POSE names were cut to 23 characters
  // ([LS]sit.luau:1152), so a hand-written card with a long pose name never finds it:
  // that pose sits at <0,0,0> (a long FIRST pose name fails the same way: the
  // FIRST_POSENAME check at :1141 compares the uncut name too).
  // Severity: low-medium (hand-written cards; DUMP writes cut names).
  // Fix: cut the {name} to 23 characters before the lookup. Compatibility: only lines
  // that were ignored start to apply.
  it('a long pose name gets the position of its {name} line', async () => {
    const long = 'A really long pose name that goes on and on'
    const f = await oneSitter(`SITTER 0
POSE Sit1|anim1
POSE ${long}|anim2
{Sit1}<0,0,0.5><0,0,0>
{${long}}<1,2,3><0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, long.slice(0, 23))
    const info = f.linked().filter((m) => m.num === 90055).at(-1)!
    // 90055 id = pose|anim|pos|rot|...
    const pos = info.id.split('|')[2]!.replace(/[<> ]/g, '').split(',').map(Number)
    expect(pos).toEqual([1, 2, 3])
  })
})

// [LS]sit: paging boundaries
describe('[LS]sit paging boundaries', () => {
  for (const n of [9, 10, 11]) {
    it(`${n} poses with [ADJUST] fit one dialog without paging`, async () => {
      const f = await oneSitter(poses(n), ['anim1'])
      const alice = f.avatar('Alice')
      f.sit(alice)
      const d = f.lastDialog(alice)
      expect(d.buttons).not.toContain('[>>]')
      expect(d.buttons).toContain('[ADJUST]')
      expect(d.buttons.filter((b) => b.startsWith('Pose'))).toHaveLength(n)
      expect(dialogErrors(f, '[LS]sit')).toEqual([])
    })
  }

  for (const n of [12, 18, 19, 27, 28]) {
    it(`${n} poses are paged, every pose is reachable exactly once per round, and pages wrap`, async () => {
      const f = await oneSitter(poses(n), ['anim1'])
      const alice = f.avatar('Alice')
      f.sit(alice)
      const { seen, pages } = walkPages(f, alice)
      expect(seen.size).toBe(n)
      expect(pages).toBe(Math.ceil(n / 9))
      // [<<] from the first page goes to the last page, which holds the last pose
      f.click(alice, '[<<]')
      expect(f.lastDialog(alice).buttons).toContain(`Pose${n - 1}`)
      f.click(alice, `Pose${n - 1}`)
      expect(f.lastDialog(alice).buttons).toContain(`Pose${n - 1}`) // the menu stays on that page
      expect(dialogErrors(f, '[LS]sit')).toEqual([])
    })
  }

  it('a submenu with 10 poses plus [BACK] and [ADJUST] fits; with 11 it is paged and [BACK] still works', async () => {
    const mk = (n: number) => {
      const lines = ['SITTER 0', 'POSE Top|anim1', 'TOMENU Sub', 'MENU Sub']
      for (let i = 0; i < n; i++) lines.push(`POSE Pose${i}|anim1`)
      return lines.join('\n')
    }
    const f10 = await oneSitter(mk(10), ['anim1'])
    const a = f10.avatar('Alice')
    f10.sit(a)
    f10.click(a, 'Sub*')
    expect(f10.lastDialog(a).buttons).toHaveLength(12)
    expect(f10.lastDialog(a).buttons).not.toContain('[>>]')

    const f11 = await oneSitter(mk(11), ['anim1'])
    const b = f11.avatar('Bob')
    f11.sit(b)
    f11.click(b, 'Sub*')
    const { seen } = walkPages(f11, b)
    expect(seen.size).toBe(11)
    f11.click(b, '[>>]')
    f11.click(b, '[BACK]')
    expect(f11.lastDialog(b).buttons).toContain('Top')
    // the top menu starts on its first page again
    f11.click(b, 'Sub*')
    expect(f11.lastDialog(b).buttons).toContain('Pose0')
  })

  it('a pose chosen on page 2 of a submenu keeps the submenu and page; BUTTON "+" too', async () => {
    const lines = ['SITTER 0', 'POSE Top|anim1', 'TOMENU Sub', 'MENU Sub']
    for (let i = 0; i < 14; i++) lines.push(`POSE Pose${i}|anim1`)
    lines.push('BUTTON Keep|5555+')
    const f = await oneSitter(lines.join('\n'), ['anim1'])
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sub*')
    f.click(alice, '[>>]')
    const page2 = [...f.lastDialog(alice).buttons]
    expect(page2).toContain('Keep')
    f.click(alice, 'Keep')
    expect(f.linked()).toContainEqual({ num: 5555, str: 'Keep', id: alice.key })
    expect(f.lastDialog(alice).buttons).toEqual(page2)
    f.click(alice, 'Pose13')
    expect(f.lastDialog(alice).buttons).toEqual(page2)
  })
})

describe('[LS]sit: button labels over 24 bytes', () => {
  const debugChat = (f: Furniture) => Object.values(f.scripts).flatMap((s) => s.chat.filter((c) => c.channel === DEBUG_CHANNEL).map((c) => c.text))

  it('two long names with the same first 24 bytes get distinct labels, each playing its own pose', async () => {
    const a = 'ポーズポーズポーズ一' // 10 characters, 30 bytes: both cut to the same 8 characters
    const b = 'ポーズポーズポーズ二'
    const f = await build(`SITTER 0\nPOSE Sit|anim1\nPOSE ${a}|anim2\nPOSE ${b}|anim3`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(debugChat(f)).toEqual([])
    const buttons = f.lastDialog(alice).buttons
    for (const x of buttons) expect(bytes(x)).toBeLessThanOrEqual(24)
    const labels = buttons.filter((x) => x.startsWith('ポーズ'))
    expect(labels).toHaveLength(2)
    expect(new Set(labels).size).toBe(2)
    f.click(alice, labels[0]!)
    expect(f.linked()).toContainEqual(expect.objectContaining({ num: 90000, str: a }))
    expect(f.playing(alice)).toEqual(['anim2'])
    f.click(alice, labels[1]!)
    expect(f.linked()).toContainEqual(expect.objectContaining({ num: 90000, str: b }))
    expect(f.playing(alice)).toEqual(['anim3'])
  })

  it('a long ADJUST button is shortened and sends its link message with the full label', async () => {
    const label = 'Беспроводная зарядка' // 20 characters, 39 bytes
    const f = await build(`ADJUST ${label}|90500\nSITTER 0\nPOSE Sit|anim1\n{Sit}<0,0,0.5><0,0,0>`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    expect(debugChat(f)).toEqual([])
    const short = f.lastDialog(alice).buttons.find((x) => label.startsWith(x) && x.length > 3)!
    expect(bytes(short)).toBeLessThanOrEqual(24)
    f.click(alice, short)
    expect(f.linked()).toContainEqual({ num: 90500, str: label, id: alice.key })
  })

  it('a long TOMENU name opens its submenu', async () => {
    const menu = 'Позы для двоих людей' // 20 characters + "*", over 24 bytes
    const f = await build(`SITTER 0\nPOSE Sit|anim1\nTOMENU ${menu}\nMENU ${menu}\nPOSE Inner|anim2`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const short = f.lastDialog(alice).buttons.find((x) => x.startsWith('Позы'))!
    expect(bytes(short)).toBeLessThanOrEqual(24)
    f.click(alice, short)
    expect(f.lastDialog(alice).buttons).toContain('Inner')
  })
})

describe('button labels longer than 24 bytes', () => {
  // FIXED (was a bug, also in AVsitter [AV]sitA: llGetSubString(part0, 0, 22)): pose names are cut to
  // 23 CHARACTERS ([LS]sit.luau:1152), but llDialog refuses any button label over 24
  // BYTES (UTF-8) and shows no dialog at all. Nine Japanese characters (27 bytes) or a few
  // emoji are enough: the whole pose menu fails, for every pose, with only an error on
  // DEBUG_CHANNEL. (LuaSitter supports Unicode pose names from notecards.)
  // Fix: cut the button label (not necessarily the pose name) to 24 bytes on a character
  // boundary when building the dialog, and map the answer back. Cutting the name itself
  // would change names that currently match {positions} and 90000 messages.
  it('a pose named with 9 Japanese characters still shows the pose menu', async () => {
    const name = 'ポーズポーズポーズ'
    const f = await furniture(1, { card: `SITTER 0\nPOSE Sit|hug_0\nPOSE ${name}|relax_0\n{Sit}<0,0,0.5><0,0,0>` })
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(debugChat(f)).toEqual([])
    expect(f.lastDialog(alice).buttons).toContain('Sit')
  })

  // FIXED (was a bug, also in AVsitter [AV]select): the seat button takes the SITTER line's name
  // unshortened ([LS]select.luau:352-356). A name over 24 bytes ("SITTER 0|The left side
  // of the big bed") makes llDialog fail, and since a new sitter's first menu with
  // [LS]select is the seat menu, sitters get no menu at all.
  // Fix: cut BUTTONS to 24 bytes (keeping them unique).
  it('[LS]select: a SITTER name longer than 24 characters still gives the seat menu', async () => {
    const c = 'SITTER 0|The left side of the big bed\nPOSE A|hug_0\nPOSE B|relax_0\nSITTER 1|Right\nPOSE A|hug_1\nPOSE B|relax_1'
    const f = await furniture(2, { card: c, extra: ['[LS]select'] })
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(debugChat(f)).toEqual([])
    expect(f.lastDialog(alice).script).toBe('[LS]select')
  })
})

describe('[LS]sit: shortened button labels', () => {
  const poses = (f: Furniture, av: Avatar) => f.playing(av).filter((a) => a !== 'LShipfix')

  async function build(card: string, opts: { scripts?: string[]; prims?: number; animations?: string[] } = {}) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: opts.scripts ?? ['[LS]sit'],
      prims: opts.prims ?? 1,
      notecards: { LSpos: card },
      animations: opts.animations ?? ['anim1', 'anim2', 'anim3', 'hug_0', 'relax_0', 'hug_1', 'LShipfix'],
    })
    f.start()
    return f
  }

  // 13 Cyrillic characters = 26 bytes: shown as its first 12 characters (24 bytes)
  const LONG = 'ПозаПозаПозаХ'
  const SHORT = 'ПозаПозаПоза'

  it('the long pose and a real pose named like its label, on the same page, each play their own pose', async () => {
    const f = await build(`SITTER 0\nPOSE Sit|anim1\nPOSE ${LONG}|anim2\nPOSE ${SHORT}|anim3`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const b = f.lastDialog(alice).buttons
    for (const x of b) expect(bytes(x)).toBeLessThanOrEqual(24)
    expect(b).toContain(SHORT)
    const other = b.find((x) => x.startsWith('ПозаПоза') && x !== SHORT)!
    f.click(alice, SHORT)
    expect(poses(f, alice)).toEqual(['anim3'])
    f.click(alice, other)
    expect(poses(f, alice)).toEqual(['anim2'])
  })

  // FIXED: one label map per channel (menuLabels / adjLabels), rebuilt for
  // every dialog. Was BUG (introduced by an earlier fix, [LS]sit.luau:216-238 + 1615): labelOf (shortened label ->
  // full name) is one table for every dialog and is never cleared. A label made for one
  // menu page stays mapped after that dialog is gone, so a REAL pose whose name equals it,
  // shown in another submenu / page (where it needs no shortening and is not renamed),
  // is mapped to the long pose when clicked: the wrong pose plays. The same happens with a
  // pose named like a shortened ADJUST label (the map is shared with the adjust channel).
  // Severity: medium (wrong pose; only with Unicode names long enough to be shortened).
  // Suggested fix: rebuild labelOf per dialog (clear it in fitLabels, one map per channel)
  // or only map a label when it is not itself a real name in MENU_LIST / ADJUST_MENU.
  it('a real pose named like the shortened label of a pose in another menu plays itself (regression: played the long pose)', async () => {
    const f = await build(`SITTER 0\nPOSE Sit|anim1\nPOSE ${LONG}|anim2\nTOMENU Sub\nMENU Sub\nPOSE ${SHORT}|anim3`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).buttons).toContain(SHORT) // the label of LONG
    f.click(alice, f.lastDialog(alice).buttons.find((x) => x.startsWith('Sub'))!)
    expect(f.lastDialog(alice).buttons).toContain(SHORT) // the real pose
    f.click(alice, SHORT)
    expect(poses(f, alice)).toEqual(['anim3'])
  })

  it('two pages: a long pose cut to the same label on each page plays the pose of the page clicked', async () => {
    const lines = ['SITTER 0']
    for (let i = 0; i < 9; i++) lines.push(`POSE P${i}|anim1`)
    lines.push(`POSE ${SHORT}Ааа|anim2`) // page 1 (10th item, fits in 10 slots)
    for (let i = 9; i < 18; i++) lines.push(`POSE P${i}|anim1`)
    lines.push(`POSE ${SHORT}Ббб|anim3`) // page 2
    const f = await build(lines.join('\n'))
    const alice = f.avatar('Alice')
    f.sit(alice)
    let b = f.lastDialog(alice).buttons
    if (!b.includes(SHORT)) {
      f.click(alice, '[>>]')
      b = f.lastDialog(alice).buttons
    }
    expect(b).toContain(SHORT)
    f.click(alice, SHORT)
    const first = poses(f, alice)
    expect(first.length).toBe(1)
    expect(['anim2', 'anim3']).toContain(first[0])
    expect(debugChat(f)).toEqual([])
  })
})

// Shortened button labels are mapped per channel and per dialog (menuLabels / adjLabels).
describe('[LS]sit: shortened labels per dialog and channel', () => {
  interface Opts { scripts?: string[]; prims?: number; animations?: string[]; placeholders?: string[]; objects?: Record<string, string[]> }

  async function build(card: string, opts: Opts = {}): Promise<Furniture> {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: opts.scripts ?? ['[LS]sit'],
      prims: opts.prims ?? 1,
      notecards: { LSpos: card },
      animations: opts.animations ?? ['anim1', 'anim2', 'anim3', 'anim4', 'anim5', 'anim6'],
      placeholders: opts.placeholders,
      objects: opts.objects,
    })
    f.start()
    return f
  }

  const LONG = 'ПозаПозаПозаХ' // 26 bytes, shown as its first 12 characters
  const SHORT = 'ПозаПозаПоза'

  it('an ADJUST button with a long name does not take the click of a pose named like its label', async () => {
    const card = `SITTER 0\nADJUST ${LONG}|90555\nPOSE Sit|anim1\nPOSE ${SHORT}|anim2`
    const f = await build(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[ADJUST]')
    const adj = f.lastDialog(alice).buttons
    expect(adj).toContain(SHORT) // the label of the ADJUST button
    f.click(alice, SHORT)
    const sent = linked(f, 90555)
    expect(sent.map((m) => m.str)).toEqual([LONG]) // the full name is sent
    // back in the pose menu, the real pose of that name plays itself
    f.broadcast(90005, '', alice.key)
    f.settle()
    expect(f.lastDialog(alice).buttons).toContain(SHORT)
    f.click(alice, SHORT)
    expect(f.playing(alice).filter((a) => a !== 'LShipfix')).toEqual(['anim2'])
    expect(linked(f, 90555)).toHaveLength(1)
  })

  it('the long pose still plays from its shortened label after the menu was shown again', async () => {
    const f = await build(`SITTER 0\nPOSE Sit|anim1\nPOSE ${LONG}|anim2`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.broadcast(90005, '', alice.key)
    f.settle()
    f.click(alice, SHORT)
    expect(f.playing(alice)).toEqual(['anim2'])
    expect(linked(f, 90000).map((m) => m.str)).toContain(LONG)
  })
})

// A shortened label of the previous dialog still plays its pose.
describe('[LS]sit: a shortened label of the previous dialog', () => {
  interface Opts { scripts?: string[]; prims?: number; descs?: string[]; seed?: [string, string][]; extra?: string[] }

  async function build(card: string, opts: Opts = {}): Promise<Furniture> {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: [...(opts.scripts ?? ['[LS]sit']), ...(opts.extra ?? [])],
      prims: opts.prims ?? 1,
      notecards: { LSpos: card },
      animations: ['anim1', 'anim2', 'anim3', 'anim4', 'anim5', 'anim6'],
    })
    opts.descs?.forEach((d, i) => { f.prims[i]!.description = d })
    if (opts.seed) f.script('[LS]sit').seedLinksetData(opts.seed.map(([k, v]) => [k, { value: v }]))
    f.start()
    return f
  }

  const LONG = 'ПозаПозаПозаХ' // 26 bytes, shown as its first 12 characters
  const SHORT = 'ПозаПозаПоза'
  const answer = (f: Furniture, av: Avatar, d: { script: string; channel: number }, message: string) => {
    f.script(d.script).deliverChat({ channel: d.channel, name: av.name, key: av.key, message })
    f.settle()
  }

  it('clicked on the older dialog still on the screen after [>>]: plays its long pose', async () => {
    const lines = ['SITTER 0', 'POSE Sit|anim1', `POSE ${LONG}|anim2`]
    for (let i = 0; i < 12; i++) lines.push(`POSE P${i}|anim5`)
    const f = await build(lines.join('\n'))
    const alice = f.avatar('Alice')
    f.sit(alice)
    const first = f.lastDialog(alice)
    expect(first.buttons).toContain(SHORT)
    f.click(alice, '[>>]')
    expect(f.lastDialog(alice).buttons).not.toContain(SHORT)
    answer(f, alice, first, SHORT)
    f.settle(2_000) // (the menu sent back sleeps 1 s in llDialog before the old pose's stop)
    expect(f.playing(alice)).toEqual(['anim2'])
  })

  it('but a real name of the menu is never taken for the older dialog\'s label', async () => {
    const lines = ['SITTER 0', 'POSE Sit|anim1', `POSE ${LONG}|anim2`]
    for (let i = 0; i < 12; i++) lines.push(`POSE P${i}|anim5`)
    lines.push(`POSE ${SHORT}|anim3`) // page 2
    const f = await build(lines.join('\n'))
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, '[>>]')
    expect(f.lastDialog(alice).buttons).toContain(SHORT)
    f.click(alice, SHORT)
    expect(f.playing(alice)).toEqual(['anim3'])
  })
})

describe('[LS]sit stale dialogs and listen security', () => {
  it('an old dialog answered after its sitter stood (and someone else took the seat) does nothing', async () => {
    const f = await oneSitter(COUPLE.split('SITTER 1')[0]!)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    const old = f.script('[LS]sit').dialogs.at(-1)!
    f.stand(alice)
    f.sit(bob)
    expect(f.playing(bob)).toEqual(['anim1'])
    // Alice clicks "Sit2" in her old dialog
    f.script('[LS]sit').answerDialog('Sit2', { name: alice.name, dialog: old })
    f.settle(2_000)
    expect(f.playing(bob)).toEqual(['anim1'])
    expect(f.dialogsFor(alice)).toHaveLength(1)
  })

  it('another sitter cannot answer a sitter\'s menu by typing on its channel', async () => {
    const f = await twoSitters(COUPLE)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const d = f.lastDialog(alice)
    f.say(bob, d.channel, 'Sit2')
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.playing(bob)).toEqual(['anim1'])
  })

  it('after a swap, a sitter\'s old dialog no longer controls the seat they left', async () => {
    // seats with different animations, so that the swap is not hit by the race below
    const f = await twoSitters(`SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
SITTER 1
POSE Sit1|anim3
POSE Sit2|anim2`)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    const aliceOld = f.dialogsFor(alice).at(-1)!
    expect(aliceOld.script).toBe('[LS]sit')
    f.click(alice, '[SWAP]')
    f.settle(2_000)
    expect(f.playing(alice)).toEqual(['anim3'])
    expect(f.playing(bob)).toEqual(['anim1'])
    f.script('[LS]sit').deliverChat({ channel: aliceOld.channel, name: alice.name, key: alice.key, message: 'Sit2' })
    f.settle(2_000)
    // seat 0 now holds Bob: Alice's old answer must not move him (nor her)
    expect(f.playing(bob)).toEqual(['anim1'])
    expect(f.playing(alice)).toEqual(['anim3'])
  })

  // FIXED (was a bug, race; upstream has the same code: AVsitter2 [AV]sitA.lsl:681-702 and
  // end_sitter :438): on a swap (90030) each [LS]sit stops its current animation on the
  // sitter leaving its seat (swapSitters -> end_sitter, [LS]sit.luau:1521 and end_sitter at :684),
  // then asks the other sitter for permissions and starts its animation on them
  // (run_time_permissions). Animations belong to the avatar, not to the script: when
  // both seats play the SAME animation (e.g. "POSE Sit|sit1" on both sides of a bench)
  // and one script handles 90030 later than the other (its event queue is longer: here
  // "[LS]sit 1" still had the menu's link messages queued), the fast script's
  // llStartAnimation on the arriving sitter is a no-op (already playing) and the slow
  // script's llStopAnimation then stops it: that sitter is left in the default sit.
  // Trace (frames after the answer): sit 0 stops anim1 on Alice (1), starts anim1 on
  // Bob (4, no-op), sit 1 stops anim1 on Bob (8), starts anim1 on Alice (15).
  // Severity: medium (common setup); needs an in-world check of how often the slower
  // script loses the race in Second Life, where a script can run several events a frame.
  // Fix ideas: restart the arriving sitter's animation once the other script has handled
  // the swap (e.g. on its 90070), or skip end_sitter's stop when the other seat's
  // current animation is the same file. Compatibility: internal; link messages unchanged.
  it('[SWAP] between two seats playing the same animation leaves both sitters animated', async () => {
    const f = await twoSitters(COUPLE)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.click(alice, '[SWAP]')
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['anim1'])
    expect(f.playing(bob)).toEqual(['anim1'])
  })

  it('a controller\'s menu for a sitter who stood up stops working; the next sitter of that seat is not affected', async () => {
    const f = await twoSitters(COUPLE, ['[LS]root-security', '[LS]root-control'])
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    const watcher = f.avatar('Watcher')
    const carol = f.avatar('Carol')
    f.sit(alice)
    f.sit(bob)
    f.touch(watcher)
    f.click(watcher, 'Alice')
    const menuForAlice = f.lastDialog(watcher)
    expect(menuForAlice.message).toContain('Menu for Alice')
    f.stand(alice)
    f.sit(carol, 1)
    expect(f.playing(carol)).toEqual(['anim1'])
    f.script(menuForAlice.script).deliverChat({ channel: menuForAlice.channel, name: watcher.name, key: watcher.key, message: 'Sit2' })
    f.settle(2_000)
    expect(f.playing(carol)).toEqual(['anim1'])
  })
})

// listens and timers left open
describe('listens do not pile up', () => {
  it('30 rounds of sitting, menus, adjust menus, controller menus and standing leave a fixed number of listens', async () => {
    const f = await twoSitters(COUPLE + '\nCOMMANDS 1888', ['[LS]root-security', '[LS]root-control', '[LS]commands', '[LS]select'])
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    const watcher = f.avatar('Watcher')
    let after1: Record<string, number> = {}
    for (let round = 0; round < 30; round++) {
      f.sit(alice)
      f.sit(bob)
      // a sitter touching gets "Which avatar?" from [LS]root-control: their own name opens their menu
      f.touch(alice)
      if (f.lastDialog(alice).buttons.includes('Alice')) f.click(alice, 'Alice')
      f.click(alice, '[ADJUST]')
      if (f.lastDialog(alice).buttons.includes('Keys')) f.click(alice, 'Keys')
      f.click(alice, '[BACK]')
      f.touch(watcher)
      if (f.lastDialog(watcher).buttons.includes('Take Control')) f.click(watcher, 'Take Control')
      if (f.lastDialog(watcher).buttons.includes('Bob')) f.click(watcher, 'Bob')
      f.say(bob, 1888, 'menu')
      f.say(alice, 1888, 'keys')
      f.stand(alice)
      f.stand(bob)
      if (round === 0) after1 = listenCounts(f)
    }
    expect(listenCounts(f)).toEqual(after1)
    for (const s of Object.values(f.scripts)) expect(s.crashed).toBe(false)
  })

  it('[LS]menu: many touches by different avatars keep one listen', async () => {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['[LS]menu'], notecards: { LSpos: 'BUTTON On|5001\nTOMENU Sub\nMENU Sub\nBUTTON X|5002' } })
    f.start()
    for (let i = 0; i < 40; i++) {
      const av = f.avatar(`Toucher${i}`)
      f.settle(6_000)
      f.touch(av)
      f.click(av, 'Sub*')
    }
    expect(f.script('[LS]menu').listens.length).toBeLessThanOrEqual(1)
    expect(f.script('[LS]menu').crashed).toBe(false)
  })
})
