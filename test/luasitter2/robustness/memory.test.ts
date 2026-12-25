// Limits of SLua's 128 KiB (see _helpers.ts): big notecards, and personal adjustments from many avatars.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { survive } from '../_helpers.js'
import { bigCard, ANIMS5, loaded, uniqueAvatar, usedKB, owner } from './_helpers.js'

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
