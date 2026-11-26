// Limits and hostile input (with rezless's 128 KiB SLua memory limit switched on): big notecards, many
// avatars, long sessions, hostile link message payloads, malformed notecard lines, other owners' objects.
//
// Memory: rezless runs SLua in the real Luau VM and counts its heap (llGetUsedMemory). It only
// enforces the limit when asked; `enforce` sets SLua's 128 KiB limit (rezless' SLUA_MEMORY_LIMIT) on
// every script, so running out of memory crashes the script with "not enough memory", as it stops the
// script in Second Life. Luau's heap count includes garbage the incremental collector has not freed
// yet, and Second Life's exact accounting may differ, so the limits measured here are estimates.
import { describe, it, expect } from 'vitest'
import { loadLinkset } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER, REGION } from '../helpers/furniture.js'
import type { Furniture } from '../helpers/furniture.js'
import { enforce, errors, survive } from './_helpers.js'

/** Pose names of a given length, with non-ASCII characters (2 bytes each in UTF-8). */
function poseName(p: number, len: number) {
  return ('P' + p + '-' + 'ä'.repeat(40)).slice(0, len)
}

/** A pose notecard: `poses` SYNC poses per sitter in submenus of 20, plus `extra` lines per pose. */
function bigCard(poses: number, sitters: number, len: number, extra: (name: string) => string[] = () => []): string {
  const lines: string[] = ['MTYPE 0', 'ETYPE 1']
  for (let s = 0; s < sitters; s++) {
    lines.push(`SITTER ${s}|Seat ${s}`)
    for (let p = 0; p < poses; p++) {
      if (p % 20 === 0) lines.push(`MENU Menu${Math.floor(p / 20)}`)
      const name = poseName(p, len)
      lines.push(`SYNC ${name}|anim${p % 5}`, ...extra(name))
    }
    for (let p = 0; p < poses; p++) {
      lines.push(`{${poseName(p, len)}}<0.1234,${(s * 0.3).toFixed(4)},0.5000><0.0,0.0,${p % 360}.0>`)
    }
  }
  return lines.join('\n')
}

const ANIMS5 = ['anim0', 'anim1', 'anim2', 'anim3', 'anim4', 'smile']

async function loaded(scripts: string[], card: string, sitters = 1) {
  const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts, prims: sitters, notecards: { LSpos: card }, animations: ANIMS5 })
  enforce(f)
  return f
}

const NEAR = { x: 128, y: 126, z: 25 }

let uniqueCount = 0

/**
 * A new avatar with its own first 8 key digits. The helper's avatars all start with
 * "00000000", and [LS]sit (as AVsitter) keys personal adjustments by those 8 digits.
 */
function uniqueAvatar(f: Furniture, name: string) {
  uniqueCount += 1
  const key = `${(0x10000000 + uniqueCount * 7919).toString(16)}-0000-4000-8000-${uniqueCount.toString(16).padStart(12, '0')}`
  const av = { key, name: `${name} Resident` }
  f.world.addAvatar({ region: REGION, key, username: `${name.toLowerCase()}.resident`, name: av.name, position: NEAR })
  return av
}

function usedKB(f: Furniture, name: string): number {
  return (f.script(name) as any).slua.usedMemory() / 1024
}

// A full LuaSitter2 setup for two sitters ([LS]menu removes itself next to [LS]sit).
const FULL = ['[LS]sit', '[LS]sit 1', '[LS]select', '[LS]adjuster', '[LS]root-security', '[LS]plugins', '[LS]faces', '[LS]camera', '[LS]camera 1',
  '[LS]root-control', '[LS]root-RLV', '[LS]commands', '[LS]chains', '[LS]options', '[LS]Xcite!', '[LS]LockMeister', '[LS]LockGuard']

const SESSION_CARD = `MTYPE 0
COMMANDS 7
ONSIT NONE
ROLES D|S
SITTER 0|Left
SYNC Hug|hug_a
SYNC Kiss|hug_a
POSE Solo|anim1
ANIM Hug|smile|5
CAMERA Hug|<1,0,1>|<0,0,0>
PROP Kiss|ball|G1|<0,0,1>|<0,0,0>
BUTTON Add Fav|90401
{Hug}<0,0.3,0.5><0,0,0>
{Kiss}<0,0.3,0.5><0,0,0>
{Solo}<0,0.3,0.5><0,0,0>
SITTER 1|Right
SYNC Hug|hug_b
SYNC Kiss|hug_b
POSE Solo|anim2
ANIM Kiss|smile|5
{Hug}<0,-0.3,0.5><0,0,0>
{Kiss}<0,-0.3,0.5><0,0,0>
{Solo}<0,-0.3,0.5><0,0,0>`

const SESSION_ANIMS = ['hug_a', 'hug_b', 'anim1', 'anim2', 'smile']

async function fullFurniture() {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS, scripts: FULL, prims: 2,
    notecards: { LSpos: SESSION_CARD, '[LS]sequence_settings': 'SEQUENCE Show\nPLAY Hug\nWAIT 2\nPLAY Kiss\nLOOP', '[LS]Xcite_settings': 'Hug|0|1|0' },
    animations: SESSION_ANIMS,
    objects: { ball: ['[LS]object'] },
  })
  f.start()
  return f
}

const memOf = (f: Furniture) => Object.fromEntries(Object.keys(f.scripts).map((n) => [n, usedKB(f, n)]))

const listensOf = (f: Furniture) => Object.fromEntries(Object.entries(f.scripts).map(([n, s]) => [n, s.listens.length]))

const owner = { key: OWNER, name: 'Owner Resident' }

const ANIMS = ['sit_anim', 'anim1', 'anim2', 'hug_a', 'hug_b', 'smile']

// Uses every notecard command LuaSitter reads, in well-formed lines.
const GOOD = `MTYPE 0
ETYPE 1
SELECT 0
SWAP 2
AMENU 2
HELPER 0
SET -1
KFM 0
LROT 0
DFLT 1
WARN 1
TEXT Welcome\\nto the bed
BRAND Acme
ROLES D|S
ONSIT ASK
RLV 1
TIMELOCK 10
COMMANDS 5
ADJUST Pillow|2
Notes for the bed: free text is ignored
// a comment
◆SITTER 0|Left|M
MENU Cuddles
POSE Sit|sit_anim
POSE Walk|anim1|2|anim2|3
POSE Female|anim1|F
POSE Builtin|sit_ground
SYNC Hug|hug_a
SYNC A pose with a very long name|hug_a
TOMENU Extras
BUTTON Lamp|97
BUTTON Rez
SEQUENCE Show
ANIM Hug|smile|5
CAMERA Hug|<1,0,1>|<0,0,0>
PROP Ball|ball|0|<0,0,1>|<0,0,0>
{Sit}<0,0,0.5><0,0,0>
{Walk}<0.000,0.000,0.500><0.0,0.0,90.0>
{Hug}<0, 0.3, 0.5> <0, 0, 0>
{A pose with a very long}<0,0,1><0,0,0>
SITTER 1|Right
SYNC Hug|hug_b
SYNC A pose with a very long name|hug_b
{Hug}<0,-0.3,0.5><0,0,0>`

const ROBUST_SCRIPTS = ['[LS]sit', '[LS]sit 1', '[LS]select', '[LS]root-security', '[LS]faces', '[LS]camera', '[LS]camera 1',
  '[LS]root-control', '[LS]root-RLV', '[LS]Xcite!', '[LS]commands', '[LS]LockGuard', '[LS]LockMeister']

describe('LuaSitter2 memory limits with big notecards (rezless VM heap, 128 KiB SLua limit)', () => {
  // Measured: [LS]sit runs out at ~485 poses per sitter with 23-character Unicode names,
  // ~610 with 10-character names, ~315 when every pose also has a BUTTON line.
  it('[LS]sit loads 400 poses with 23-character Unicode names for its sitter', async () => {
    const f = await loaded(['[LS]sit'], bigCard(400, 1, 23))
    const alice = f.avatar('Alice')
    expect(survive(() => {
      f.start()
      f.settle(10_000)
      f.sit(alice)
    })).toBe('')
    expect(f.script('[LS]sit').crashed).toBe(false)
    expect(f.lastDialog(alice).script).toBe('[LS]sit')
  })

  // FIXED (was a bug, low; upstream has it too): [LS]sit reads every pose line into memory with no check,
  // so a notecard past its limit (~485 poses with long names) crashes the script while it
  // loads: no sitter can use the seat until the notecard is cut and the script reset, and
  // nothing says why except "not enough memory". Upstream [AV]sitA / [AV]sitB also had no
  // check (a Stack-Heap Collision). Fix: in readNotecard's line loop ([LS]sit.luau ~1191),
  // stop reading when ll.GetFreeMemory() drops below a margin and tell the owner "too many
  // poses for sitter N, stopped at line L". No compatibility impact (only cards that crash today).
  it('[LS]sit with 700 poses for one sitter stops reading with a message instead of crashing', async () => {
    const f = await loaded(['[LS]sit'], bigCard(700, 1, 23))
    expect(survive(() => {
      f.start()
      f.settle(10_000)
    })).toBe('')
    expect(f.script('[LS]sit').crashed).toBe(false)
  })

  // FIXED (was medium-high; LuaSitter only): the faces script kept each ANIM
  // line as a table { trigger, seq, anims = {...}, durations = {...} } (~300 bytes per
  // line) and the CAMERA lines of its sitter in the same script, and copy 0 held the ANIM
  // lines of every sitter: it ran out of memory at ~330 ANIM lines, ~220 poses with ANIM
  // and CAMERA, or ~165 poses with an expression for each of two sitters. Faces and
  // cameras are separate scripts again ([LS]faces, [LS]camera N, as upstream), [LS]faces
  // keeps two strings per ANIM line, and both check free memory while loading (see
  // faces.test.ts for a card that is too big).
  it('[LS]faces and [LS]camera load 250 poses with an ANIM and a CAMERA line each', async () => {
    const card = bigCard(250, 1, 12, (name) => [`ANIM ${name}|smile|5`, `CAMERA ${name}|<1,2,3>|<0,0,0>`])
    const f = await loaded(['[LS]sit', '[LS]faces', '[LS]camera'], card)
    expect(survive(() => {
      f.start()
      f.settle(10_000)
    })).toBe('')
    expect(f.script('[LS]faces').crashed).toBe(false)
    expect(f.script('[LS]camera').crashed).toBe(false)
    expect(f.printed('[LS]faces').join('\n')).toContain('250 Expressions Ready')
    expect(f.printed('[LS]camera').join('\n')).toContain('250 Cameras Ready')
  })

  it('[LS]faces loads 180 poses with ANIM lines for both sitters', async () => {
    const card = bigCard(180, 2, 12, (name) => [`ANIM ${name}|smile|5`])
    const f = await loaded(['[LS]sit', '[LS]sit 1', '[LS]faces'], card, 2)
    expect(survive(() => {
      f.start()
      f.settle(10_000)
    })).toBe('')
    expect(f.script('[LS]faces').crashed).toBe(false)
    expect(f.printed('[LS]faces').join('\n')).toContain('360 Expressions Ready')
  })

  it('[LS]plugins favourites say "Memory full" instead of crashing, and props / sequences still work', async () => {
    const poses = Array.from({ length: 10 }, (_, i) => `POSE Fav${i}|anim${i % 5}\n{Fav${i}}<0,0,0.5><0,0,0>`).join('\n')
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { LSpos: `SITTER 0\n${poses}\nPROP Fav9|ball|G1|<0,0,1>|<0,0,0>\nBUTTON Add Fav|90401`,
        '[LS]sequence_settings': 'SEQUENCE Show\nPLAY Fav1\nWAIT 2\nPLAY Fav2\nLOOP' },
      animations: ANIMS5,
      objects: { ball: ['[LS]object'] },
    })
    enforce(f)
    f.start()
    const plugins = f.script('[LS]plugins')
    let rezzed = 0
    const err = survive(() => {
      // ~175 bytes per avatar with 3 favourites: full after ~440 avatars
      for (let i = 0; i < 700 && !plugins.chat.some((c) => c.text === 'Memory full'); i++) {
        const a = uniqueAvatar(f, 'Fan' + i)
        f.sit(a)
        for (const p of ['Fav1', 'Fav2', 'Fav3']) {
          f.broadcast(90000, p, a.key)
          f.broadcast(90401, '', a.key)
        }
        f.stand(a)
      }
      const last = uniqueAvatar(f, 'Last')
      f.sit(last)
      f.broadcast(90000, 'Fav9', last.key) // rezzes the prop
      f.settle(3_000)
      rezzed = f.rezzed().length
      f.broadcast(90210, 'Show', last.key) // plays the sequence: Fav1, then Fav2
      f.settle(3_000)
    })
    expect(err).toBe('')
    expect(plugins.chat.some((c) => c.text === 'Memory full')).toBe(true)
    expect(plugins.crashed).toBe(false)
    expect(rezzed).toBe(1)
    expect(f.playing(f.seated[0]!)).toEqual(['anim2'])
  }, 120_000)
})

describe('LuaSitter2 personal adjustments from many avatars', () => {
  async function adjustingFurniture(poses: number) {
    const f = await loaded(['[LS]sit'], bigCard(poses, 1, 23))
    f.start()
    return f
  }
  /** `n` new avatars each sit, move the pose up and save it; returns how many got through. */
  function saveFor(f: Furniture, n: number, all: boolean): number {
    let i = 0
    survive(() => {
      for (; i < n; i++) {
        const a = uniqueAvatar(f, 'Adj' + i)
        f.sit(a)
        f.click(a, '[ADJUST]')
        f.click(a, 'Z+')
        if (all) {
          f.click(a, '[SAVE ALL]')
          f.click(a, '[ALL POSES]')
        } else {
          f.click(a, '[SAVE]')
        }
        f.stand(a)
      }
    })
    return i
  }

  // FIXED (was a bug, medium; LuaSitter only): [SAVE] keeps one entry per pose and avatar, capped at
  // customs_cap = (free memory - 8000) // 150 ([LS]sit.luau:1243), from the ~100 bytes
  // per entry of upstream's LSL lists (upstream: (free - 5000) / 100). An entry here is a
  // Luau table { pose, who, pos, rot } of ~195 bytes, so the cap is never reached: with a
  // small notecard (~66 KB free, cap 390) [LS]sit runs out of memory after ~317 avatars
  // saved a personal position. In a public place that is a matter of weeks; the seat then
  // stops working until the script is reset. Fix: count ~250 bytes per entry (or store
  // entries in parallel arrays / one packed string each), and check ll.GetFreeMemory() when
  // saving. No compatibility impact (fewer remembered personal positions on busy furniture).
  it('[SAVE] by 400 different avatars stays within the cap without crashing', async () => {
    const f = await adjustingFurniture(20)
    const saved = saveFor(f, 400, false)
    expect(f.script('[LS]sit').crashed).toBe(false)
    expect(saved).toBe(400)
  }, 120_000)

  it('[SAVE] is capped with a big notecard: 300 avatars, no growth past the cap', async () => {
    const f = await adjustingFurniture(380)
    saveFor(f, 60, false)
    const before = usedKB(f, '[LS]sit')
    expect(saveFor(f, 240, false)).toBe(240)
    expect(f.script('[LS]sit').crashed).toBe(false)
    expect(usedKB(f, '[LS]sit') - before).toBeLessThan(4)
  }, 120_000)

  // FIXED (was a bug, medium; upstream has it too): [SAVE ALL] > [ALL POSES] adds one "M#T!" entry per
  // avatar and never checks customs_cap ([LS]sit.luau ~1370; upstream [AV]sitA.lsl:582 the
  // same), so CUSTOMS grows with every new avatar until [LS]sit runs out of memory: ~320
  // avatars with a small notecard, ~60 with a 380-pose one. Fix: apply the same cap (drop
  // the oldest entry) as [SAVE]. No compatibility impact.
  it('[SAVE ALL] by 100 different avatars with a big notecard does not crash [LS]sit', async () => {
    const f = await adjustingFurniture(380)
    const saved = saveFor(f, 100, true)
    expect(f.script('[LS]sit').crashed).toBe(false)
    expect(saved).toBe(100)
  }, 120_000)
})

describe('LuaSitter2 long sessions', () => {
  it('120 couples sitting, changing poses, swapping and standing: no memory growth, no listens left', async () => {
    const f = await fullFurniture()
    let at20: Record<string, number> = {}
    for (let i = 0; i < 120; i++) {
      const a = f.avatar('A' + i)
      const b = f.avatar('B' + i)
      f.sit(a)
      f.sit(b)
      f.touch(a)
      f.broadcast(90000, i % 2 ? 'Hug' : 'Kiss', a.key)
      f.settle(3_000)
      f.touch(b)
      f.broadcast(90030, '0', '1')
      f.settle(2_000)
      f.say(a, 7, 'next')
      f.stand(a)
      f.stand(b)
      f.settle(5_000)
      if (i === 20) at20 = memOf(f)
    }
    f.settle(200_000)
    expect(errors(f)).toEqual([])
    const now = memOf(f)
    for (const [name, kb] of Object.entries(now)) expect(kb - at20[name]!, name).toBeLessThan(3)
    // nobody sits: only the permanent listens ([LS]select menu, [LS]adjuster chat/comm, [LS]root-RLV relay)
    const open = Object.values(listensOf(f)).reduce((a, b) => a + b, 0)
    expect(open).toBeLessThanOrEqual(5)
    expect(f.rezzed()).toEqual([])
  }, 120_000)

  it('300 menus opened and never answered keep the number of listens constant', async () => {
    const f = await fullFurniture()
    const a = f.avatar('A')
    const b = f.avatar('B')
    const c = f.avatar('C')
    f.sit(a)
    f.sit(b)
    let at10: Record<string, number> = {}
    for (let i = 0; i < 300; i++) {
      f.touch(i % 2 ? a : b)
      f.touch(c)
      f.broadcast(90005, '', a.key)
      f.broadcast(90100, '0|[ADJUST]', a.key)
      f.broadcast(90005, '', OWNER)
      f.say(a, 7, 'menu')
      f.say(a, 7, 'adjust')
      f.broadcast(90000, i % 2 ? 'Hug' : 'Kiss', a.key)
      if (i === 10) at10 = listensOf(f)
    }
    expect(listensOf(f)).toEqual(at10)
    for (const n of Object.values(listensOf(f))) expect(n).toBeLessThan(10)
    expect(errors(f)).toEqual([])
  }, 120_000)
})

describe('LuaSitter2 hostile link messages (a buggy or malicious LSL plugin)', () => {
  const NUMS = [20001, 20014, 20020, 90000, 90001, 90002, 90003, 90004, 90005, 90006, 90007, 90008, 90009, 90010, 90011,
    90012, 90013, 90014, 90015, 90016, 90017, 90018, 90020, 90021, 90022, 90030, 90032, 90033, 90045, 90050, 90051, 90055,
    90056, 90057, 90060, 90065, 90070, 90075, 90076, 90100, 90101, 90150, 90171, 90172, 90173, 90174, 90200, 90201, 90202,
    90203, 90205, 90206, 90207, 90208, 90209, 90210, 90211, 90220, 90230, 90231, 90240, 90241, 90242, 90250, 90298, 90299,
    90300, 90301, 90302, 90401, 90402, 90403, 90500]

  it('long strings, separators, Unicode, odd numbers and keys that are not keys cause no run-time error', async () => {
    const f = await fullFurniture()
    const a = f.avatar('A')
    f.sit(a)
    f.sit(f.avatar('B'))
    const ak = a.key
    const SEP = '�'
    const long = 'x'.repeat(1000)
    // numbers that read as small sitter numbers (large ones: the tests below)
    const odd = ['nan', 'inf', '-inf', '1e309', '-0', '1e9', '-99999', '0x', '+5', '1.5', '']
    const payloads: [string, string][] = [
      [long, long], ['|'.repeat(300), '|'.repeat(50)], [SEP.repeat(100), ak], ['a' + SEP + 'b|c' + SEP, ak + SEP + ak],
      ['😀'.repeat(100), '😀'], ['é'.repeat(50) + '|' + 'é'.repeat(50), ak], ['◆'.repeat(20), ak],
      ['Hug', ak.toUpperCase()], ['Hug', ' ' + ak + ' '], ['Hug', 'not-a-key'], ['Hug', '00000000-0000-0000-0000-00000000000g'],
      ...odd.map((n) => [n + '|' + n + '|' + n, n] as [string, string]),
      ...odd.map((n) => [n + '|Hug|' + ak, ak] as [string, string]),
      ['Hug|' + '|'.repeat(50), ak], ['0|' + long, ak], ['0|Hug|' + long, ak],
    ]
    for (const num of NUMS) {
      for (const [str, id] of payloads) {
        for (const s of Object.values(f.scripts)) s.fire('link_message', { sender_num: s.host.linkNumber, num, str, id })
        f.advance(50)
      }
    }
    f.settle(10_000)
    expect(errors(f)).toEqual([])
  }, 120_000)

  // BUG (medium; LuaSitter only): [LS]plugins pads its seat lists up to the sitter number it
  // gets: pad() in the FAVS module ([LS]plugins.luau:1304, used for 90030/90032/90045/90065/
  // 90070) and the SEQUENCE module's 90070 loop ([LS]plugins.luau:1155), and the merged
  // [LS]faces's setSitter for 90070. A sitter number of a few thousand, or an
  // avatar key in the number field (int() reads its leading digits: "12345678-..." is
  // 12345678; ~15% of keys start with 4+ digits), fills the memory and crashes the script
  // (rezless without the limit loops for minutes). Props, sequences and favourites (or faces
  // and cameras) stop until a reset. Upstream used llListReplaceList, which does not pad.
  // Fix: ignore sitter numbers >= the number of sit scripts (or > 255) in these handlers.
  // No compatibility impact ([LS]sit only sends real sitter numbers).
  for (const [script, num, str, id] of [
    ['[LS]plugins', 90030, '0', '12345678-1234-4234-8234-123456789abc'],
    ['[LS]plugins', 90065, '3000', '3000'],
    ['[LS]plugins', 90045, '12345678-1234-4234-8234-123456789abc', ''],
    ['[LS]faces', 90070, '12345678-1234-4234-8234-123456789abc', ''],
    ['[LS]faces', 90045, '3000|Hug', '3000'],
    ['[LS]faces', 90172, '12345678-1234-4234-8234-123456789abc', 'smile'],
  ] as const) {
    // fixed: [LS]plugins ignores sitter numbers above 255, [LS]faces those without a sit script
    it(`${script} survives ${num} with sitter number "${str.slice(0, 8)}" / "${id.slice(0, 8)}" (was: padded its seat list to that size)`, async () => {
      const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: FULL, prims: 2, notecards: { LSpos: SESSION_CARD }, animations: SESSION_ANIMS })
      enforce(f)
      f.start()
      const s = f.script(script)
      expect(survive(() => {
        s.fire('link_message', { sender_num: s.host.linkNumber, num, str, id })
        f.settle(2_000)
      })).toBe('')
      expect(s.crashed).toBe(false)
    })
  }

  it('the other scripts ignore huge sitter numbers and keys in number fields', async () => {
    const others = FULL.filter((n) => n !== '[LS]plugins' && n !== '[LS]faces')
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: others, prims: 2, notecards: { LSpos: SESSION_CARD }, animations: SESSION_ANIMS })
    enforce(f)
    f.start()
    const key = '12345678-1234-4234-8234-123456789abc'
    const err = survive(() => {
      for (const num of [90030, 90032, 90045, 90065, 90070, 90000, 90005, 90100, 90101, 90008, 90020, 90200, 90220, 90401, 90402, 90403]) {
        for (const [str, id] of [[key, ''], ['3000', '3000'], ['0', key], ['2147483648', '2147483647'], ['0x7FFFFFFF', '99999999999999999999']]) {
          for (const s of Object.values(f.scripts)) s.fire('link_message', { sender_num: s.host.linkNumber, num, str, id })
          f.advance(50)
        }
      }
      f.settle(5_000)
    })
    expect(err).toBe('')
    expect(errors(f)).toEqual([])
  }, 60_000)
})

describe('LuaSitter2 pathological notecards', () => {
  it('BOM, CRLF, tabs, 1000-character lines, separators only and odd Unicode load without a run-time error', async () => {
    const bad = [
      '﻿MTYPE 0', 'SITTER 0|A\r', '\tPOSE Tab|anim1', 'POSE\tTabbed|anim1', 'SYNC Crlf|anim1\r', '{Crlf}<0,0,1><0,0,0>\r',
      'POSE ' + 'y'.repeat(1000) + '|anim1', '{' + 'y'.repeat(1000) + '}<0,0,1><0,0,0>', 'ANIM Crlf|' + 'smile|1|'.repeat(120),
      'CAMERA Crlf|' + '<1,2,3>|'.repeat(100), 'PROP Crlf|' + 'ball|'.repeat(200), '|'.repeat(1000), '◆'.repeat(300), '�'.repeat(300),
      '{}'.repeat(300), '<'.repeat(500), 'BUTTON ' + '😀'.repeat(200) + '|90200', 'MENU ' + 'é'.repeat(100), 'TEXT ' + '\\n'.repeat(400),
      'SEQUENCE ' + 'x'.repeat(500), 'ADJUST ' + 'a|90100|'.repeat(100), 'ROLES ' + 'D|S|'.repeat(200), 'SITTER 0|' + 'z'.repeat(500),
      'POSE Last|anim1', '{Last}<0,0,1><0,0,0>',
    ].join('\n')
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: [...FULL, 'LS-setup-checker'], prims: 2,
      notecards: { LSpos: bad, 'LSpos sitter 1': bad, '[LS]sequence_settings': bad, '[LS]Xcite_settings': bad, '[LS]chains_settings': bad },
      animations: ['anim1', 'smile'],
      objects: { ball: ['[LS]object'] },
    })
    enforce(f)
    const err = survive(() => {
      f.start()
      f.click(owner, 'NOTECARD')
      f.settle(5_000)
      const a = f.avatar('A')
      f.sit(a)
      f.sit(f.avatar('B'))
      f.touch(a)
      f.broadcast(90020, '', '')
      f.settle(10_000)
      f.stand(a)
      f.settle(3_000)
    })
    expect(err).toBe('')
    expect(errors(f)).toEqual([])
  }, 60_000)
})

describe('LuaSitter2 chat from another owner\'s object', () => {
  const STRANGER = '00000000-0000-0000-0000-0000000000b2'
  /** An object of another owner next to the furniture; the returned function makes it chat. */
  async function strangerObject(f: Furniture) {
    const l = await loadLinkset({
      world: f.world, region: REGION, owner: STRANGER, position: { x: 129, y: 128, z: 25 },
      prims: [{ name: 'Spoofer', scripts: [{ name: 'spoof', language: 'slua', source: { source: 'LLEvents:on("link_message", function(_s, num, str, _id) ll.Say(num, str) end)', filename: 'spoof.luau' } }] }],
    })
    const s = l.scripts['spoof']!
    s.start()
    return (channel: number, text: string) => {
      s.fire('link_message', { sender_num: 0, num: channel, str: text, id: '' })
      f.settle(1_000)
    }
  }

  async function withProp() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: ['[LS]sit', '[LS]plugins', '[LS]chains'],
      notecards: { LSpos: 'SITTER 0\nPOSE Sit|anim1\nPOSE Ball|anim1\nPROP Ball|ball|G1|<0,0,1>|<0,0,0>\n{Sit}<0,0,0.5><0,0,0>' },
      animations: ['anim1'],
      objects: { ball: ['[LS]object'] },
    })
    f.start()
    const a = f.avatar('A')
    f.sit(a)
    f.click(a, 'Ball')
    f.settle(3_000)
    expect(f.rezzed().length).toBe(1)
    // the props' channel: one of 9000 values, open while props are out
    const channel = f.script('[LS]plugins').listens[0]!.channel
    return { f, channel, say: await strangerObject(f) }
  }

  // BUG (low; upstream has it too): the props' chat channel of [LS]plugins accepts SAVEPROP,
  // REZ, ATTACHED, DETACHED and DEREZ from any object ([LS]plugins.luau:758, no owner check;
  // upstream [AV]prop.lsl listen() the same). The channel is one of only 9000 (-1000 to
  // -9999) and open while a prop is out, so another resident's object can find it:
  // "SAVEPROP|0" moves the prop's saved position to that object (said in chat, used for the
  // next rez and written by DUMP), and "REZ|n" sends fake 90500 prop events (chains /
  // LockGuard plugins draw to the spoofer). Fix: ignore the message unless
  // ll.GetOwnerKey(id) == ll.GetOwner() (props rezzed by the furniture have its owner).
  // Compatibility: none for props rezzed by the furniture.
  it('SAVEPROP from another owner\'s object does not change the prop position (BUG: no owner check)', async () => {
    const { f, channel, say } = await withProp()
    say(channel, 'SAVEPROP|0')
    expect(f.script('[LS]plugins').chat.some((c) => c.text.startsWith('PROP Saved to memory'))).toBe(false)
  })

  it('REZ from another owner\'s object sends no 90500 prop event (BUG: no owner check)', async () => {
    const { f, channel, say } = await withProp()
    const before = f.linked().filter((m) => m.num === 90500).length
    say(channel, 'REZ|0')
    expect(f.linked().filter((m) => m.num === 90500).length).toBe(before)
  })

  it('the menu, adjuster and helper channels ignore another owner\'s object', async () => {
    const f = await fullFurniture()
    const say = await strangerObject(f)
    const a = f.avatar('A')
    f.sit(a)
    f.touch(a)
    const menu = f.lastDialog(a)
    const posesBefore = f.playing(a)
    const linkedBefore = f.linked().length
    // dialog answers and helper / adjuster commands on every channel a furniture script listens on
    const channels = new Set<number>([menu.channel])
    for (const s of Object.values(f.scripts)) for (const l of s.listens) channels.add(l.channel)
    for (const ch of channels) {
      for (const msg of ['Kiss', '[ADJUST]', '[SWAP]', 'Left', 'Right', '[STOP]', 'DONEA', 'cleanup', 'POS|0|<1,1,1>|<0,0,0,1>|0|' + a.key,
        'MENU|0|' + OWNER, 'ANIMA|' + a.key, 'GETUP', 'DUMP']) say(ch, msg)
    }
    f.settle(3_000)
    expect(f.playing(a)).toEqual(posesBefore)
    expect(Object.keys(f.scripts).filter((n) => !f.script(n).dead)).toEqual(FULL) // nothing removed itself ("cleanup")
    // no link message caused by the stranger's chat (a pose, a swap, a menu button, a helper move)
    expect(f.linked().slice(linkedBefore).filter((m) => [90000, 90030, 90100, 90101, 90075, 90076].includes(m.num))).toEqual([])
    expect(errors(f)).toEqual([])
  }, 60_000)
})

describe('LuaSitter2 robustness', () => {
  it('malformed lines of every command are read without a run-time error', async () => {
    const bad = [
      'SITTER', 'SITTER ', 'SITTER x', 'SITTER 0|', 'SITTER -1', 'SITTER 99', 'POSE', 'POSE |', 'POSE a|', 'POSE a|nope|x|nope2',
      'SYNC |', 'MENU', 'TOMENU |', 'BUTTON |', 'BUTTON x|abc', '{', '{}', '{a}<', '{nope}<1,2,3><4,5,6>', '}{',
      'ANIM |', 'ANIM a|x|y', 'ANIM a|1|x|', 'CAMERA a|<1|', 'PROP |', 'PROP1 a|b|c|<1>|<2>|x', 'MTYPE 99', 'ETYPE -5',
      'AMENU 7', 'KFM 9', 'TEXT |', 'ADJUST a|b|c', 'ROLES x|y', 'RLV x', 'TIMELOCK x|y', 'ONSIT x', 'COMMANDS x',
      'LMSOURCE x', 'SEQUENCE |', '◆', 'x◆POSE z|anim1', '|||', 'é', 'POSE ' + 'é'.repeat(40) + '|anim1', 'SYNC ' + 'x'.repeat(300) + '|anim1',
    ].join('\n')
    const good = 'SITTER 0|A\nPOSE p|anim1\n{p}<0,0,1><0,0,0>\nSITTER 1|B\nPOSE q|anim1'
    for (const card of [bad + '\n' + good, good + '\n' + bad]) {
      const f = await buildFurniture({
        sources: LS2_SCRIPTS,
        scripts: [...ROBUST_SCRIPTS, '[LS]adjuster', 'LS-setup-checker'],
        prims: 2,
        notecards: { LSpos: card, 'LSpos sitter 1': card, '[LS]Xcite_settings': bad },
        animations: ['anim1', 'smile'],
      })
      f.start()
      f.click(owner, 'NOTECARD')
      const a = f.avatar('Alice')
      const b = f.avatar('Bob')
      f.sit(a)
      f.sit(b)
      f.touch(a)
      f.broadcast(90020, '', '')
      f.settle(10_000)
      f.stand(a)
      f.settle(3_000)
      expect(errors(f)).toEqual([])
    }
  }, 60_000)

  it('malformed link messages 90000-90500 (as from a third-party LSL plugin) cause no run-time error', async () => {
    for (const seated of [false, true]) {
      const f = await buildFurniture({
        sources: LS2_SCRIPTS,
        scripts: ROBUST_SCRIPTS,
        prims: 2,
        notecards: { LSpos: GOOD, '[LS]Xcite_settings': 'Hug|0|1|0' },
        animations: ANIMS,
      })
      f.start()
      const alice = f.avatar('Alice')
      if (seated) f.sit(alice)
      const ak = alice.key
      const payloads: [string, string][] = [
        ['', ''], ['|', '|'], ['x', 'x'], ['0', ''], ['-1', '-1'], ['99', '99'], ['a|b|c|d|e|f|g|h|i|j', 'a|b|c'],
        ['Hug', ak], [ak, ak], ['0', ak], ['Hug', ak + '|' + ak], [ak + '|x', ''], ['Hug|' + ak, ak], ['', ak + '|' + ak + '|' + ak],
      ]
      for (let n = 90000; n <= 90500; n++) {
        for (const [str, id] of payloads) {
          for (const s of Object.values(f.scripts)) s.fire('link_message', { sender_num: s.host.linkNumber, num: n, str, id })
          f.advance(20)
        }
      }
      f.settle(5_000)
      expect(errors(f)).toEqual([])
    }
  }, 120_000)
})
