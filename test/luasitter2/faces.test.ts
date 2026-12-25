// [LS]faces (one script for every sitter): expression sequences, built-in expressions, [FACES], DUMP,
// notecards (LSpos sitter N, AVpos, NAK fallback, too big for the memory).
import { describe, it, expect } from 'vitest'
import { BUILT_IN_ANIMATION_LENGTHS } from '@rezless/vitest'
import { buildFurniture, EXPRESSIONS, LS2_SCRIPTS, OWNER } from '../helpers/furniture.js'
import type { Furniture, Avatar } from '../helpers/furniture.js'
import { expressions, furniture, NAK, POSES, survive } from './_helpers.js'

const fc = (f: Furniture) => f.script('[LS]faces')

/** A card with `n` poses for sitter 0, each with the lines `extra` gives. */
function bigCard(n: number, extra: (name: string) => string[]): string {
  const lines = ['SITTER 0']
  for (let p = 0; p < n; p++) {
    const name = `Pose number ${p} long`
    lines.push(...extra(name))
  }
  return lines.join('\n')
}

describe('LuaSitter2 [LS]faces: sequences', () => {
  it('plays the expressions of the pose in turn, and loops', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(500) // the sit script plays it on the next event
    expect(expressions(f, alice)).toContain('+smile')
    expect(f.playing(alice)).toContain('smile')
    f.settle(2_000)
    expect(expressions(f, alice)).toContain('+grin')
    f.settle(3_000)
    expect(expressions(f, alice).filter((e) => e === '+smile').length).toBeGreaterThanOrEqual(2)
  })

  it('stops the expression when the pose changes to one without ANIM', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(f.playing(alice)).toEqual(['talk_a'])
    expect(expressions(f, alice).at(-1)).toMatch(/^-/)
  })

  it('one script plays the expressions of every sitter', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.click(alice, 'Sit2')
    expect(expressions(f, bob)).toContain('+grin')
  })

  it('"-" as duration plays the expression once and holds the sequence there', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.click(alice, 'Sit2')
    f.settle(10_000)
    expect(expressions(f, bob).filter((e) => e === '+grin')).toHaveLength(1)
  })

  it('a number plays a built-in expression, and it is stopped when the pose changes (FIX)', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|8|2`, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(500)
    expect(expressions(f, alice)).toContain('+express_smile')
    f.click(alice, 'Sit2')
    expect(expressions(f, alice)).toContain('-express_smile')
  })

  it('a negative duration repeats the expression every second while it lasts (as upstream: not in its last second)', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|smile|-3|grin|2`, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(4_000)
    // smile at 0 s and again at 1 s, nothing at 2 s, grin at 3 s
    expect(expressions(f, alice).filter((e) => e.startsWith('+')).slice(0, 3)).toEqual(['+smile', '+smile', '+grin'])
  })

  it('"none" in a sequence plays nothing for that time', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|smile|1|none|2`, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(5_000)
    const plays = expressions(f, alice).filter((e) => e.startsWith('+'))
    expect(plays).not.toContain('+none')
    expect(plays.filter((e) => e === '+smile').length).toBeGreaterThanOrEqual(2)
  })

  it('an ANIM line naming another pose uses that pose\'s expressions', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|grin|5\nANIM Sit2|Sit1`, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(500)
    const plays = expressions(f, alice).filter((e) => e.startsWith('+'))
    expect(plays).not.toContain('+Sit1')
    expect(plays.filter((e) => e === '+grin').length).toBe(2) // once for Sit1, once for Sit2
  })

  it('the adjuster adds an expression to the current pose (90172), and "none" removes it', async () => {
    const f = await furniture(POSES, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.sendLinked('[LS]faces', 90172, '0', 'grin')
    expect(fc(f).chat.map((c) => c.text)).toContain("FACE added: 'grin' to 'Sit2' for SITTER 0.")
    expect(expressions(f, alice)).toContain('+grin')
    f.sendLinked('[LS]faces', 90172, '0', 'none')
    expect(expressions(f, alice).at(-1)).toBe('-grin')
    const n = expressions(f, alice).length
    f.settle(5_000)
    expect(expressions(f, alice)).toHaveLength(n)
  })

  it('a rezzed object stops the running expressions', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|smile|2|grin|2`, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(500)
    fc(f).fire('on_rez', { start_param: 0 })
    f.settle()
    expect(expressions(f, alice)).toEqual(expect.arrayContaining(['-smile', '-grin']))
  })

  it('standing up stops the expressions', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|smile|2`, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(500)
    f.stand(alice)
    f.settle(500)
    expect(expressions(f, alice).at(-1)).toBe('-smile')
  })
})

// The exact 90001 / 90002 streams of the sequence tick (negative last duration, an out-of-range
// built-in number, " 2 ", "-" after "abc", "none" and a blank name, two sitters in the same second).
describe('LuaSitter2 [LS]faces: built-in expressions end by themselves', () => {
  // Second Life's built-in expressions are one-shots: express_smile ("8") plays 1.6 s and then leaves the
  // avatar's animation list; starting it again while it plays does not lengthen it (rezless models
  // both, with the lengths measured in Second Life). LuaSitter, as AVsitter, sends it once per step.
  /** The most 0.1 s samples one run of express_smile can show (1.6 s, so 17). */
  const LONGEST = Math.ceil(BUILT_IN_ANIMATION_LENGTHS.get('express_smile')! / 100) + 1

  /** The runs (in 0.1 s samples) during which the avatar plays express_smile, over `ms` after the sit. */
  function runs(f: Furniture, av: Avatar, ms: number): { from: number; length: number }[] {
    const out: { from: number; length: number }[] = []
    for (let i = 0; i < ms / 100; i++) {
      if (f.playingBuiltIn(av).includes('express_smile')) {
        const last = out.at(-1)
        if (last && last.from + last.length === i) last.length++
        else out.push({ from: i, length: 1 })
      }
      f.advance(100)
    }
    return out
  }

  it('with a duration longer than the expression, the face ends after 1.6 s and comes back when the sequence loops', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|8|5`, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    const r = runs(f, alice, 7_000)
    expect(r).toHaveLength(2) // the first step, and the step 5 s later
    expect(r[1]!.length).toBeGreaterThanOrEqual(LONGEST - 2)
    for (const run of r) expect(run.length).toBeLessThanOrEqual(LONGEST)
    expect(r[1]!.from - (r[0]!.from + r[0]!.length)).toBeGreaterThanOrEqual(20) // seconds without it
    expect(expressions(f, alice).filter((e) => e === '+express_smile')).toHaveLength(2)
  })

  it('a negative duration starts it again every second: it plays again after each 1.6 s run, with a 0.4 s gap', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|8|-5`, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    const r = runs(f, alice, 7_000)
    // the start a second into a run does not lengthen it; the next start, after the run ended, plays it again
    expect(r.length).toBeGreaterThanOrEqual(3)
    for (const run of r.slice(0, -1)) expect(run.length).toBeLessThanOrEqual(LONGEST)
    expect(r[1]!.from - (r[0]!.from + r[0]!.length)).toBeLessThanOrEqual(5) // a gap of about 0.4 s
  })

  it('numbers 0 to 18 play the same expressions as in AVsitter, each a real built-in that ends by itself', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|${EXPRESSIONS.map((_, i) => `${i}|3`).join('|')}`, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    const seen: string[] = []
    let together = 0
    for (let i = 0; i < EXPRESSIONS.length * 30 - 15; i++) { // 3 s each, up to the end of the last one
      const now = f.playingBuiltIn(alice).filter((n) => n.startsWith('express_'))
      together = Math.max(together, now.length)
      if (now[0] && now[0] !== seen.at(-1)) seen.push(now[0])
      f.advance(100)
    }
    expect(seen).toEqual(EXPRESSIONS)
    expect(together).toBe(1) // each is over before the next one starts
  })

  it('stopping a built-in expression that has already ended (pose change) raises no error', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|8|5`, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(2_000)
    expect(f.playingBuiltIn(alice)).not.toContain('express_smile')
    f.click(alice, 'Sit2')
    expect(expressions(f, alice)).toContain('-express_smile')
    expect(f.allScripts().flatMap((s) => s.chat.filter((c) => c.channel === 2147483647))).toEqual([])
  })
})

describe('[LS]faces: sequence streams', () => {
  async function chair(card: string, sitters = 1) {
    const sits = ['[LS]sit', ...Array.from({ length: sitters - 1 }, (_, i) => `[LS]sit ${i + 1}`)]
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: [...sits, '[LS]faces'],
      prims: sitters,
      notecards: { LSpos: card },
      animations: ['sit1', 'sit2', 'smile', 'grin'],
    })
    f.start()
    return f
  }
  /** 90001 (+) / 90002 (-) for an avatar, in order. */
  const stream = (f: Furniture, av: Avatar) => f.linked()
    .filter((m) => (m.num === 90001 || m.num === 90002) && m.id === av.key)
    .map((m) => `${m.num === 90001 ? '+' : '-'}${m.str}`)

  it('a negative duration on the last entry: repeated while it lasts, the first anim again after the wrap', async () => {
    const f = await chair(`${POSES}\nANIM Sit1|smile|2|grin|-3`)
    const alice = f.avatar('Alice')
    f.sit(alice) // first tick in this second
    f.settle(5_400) // ticks at 1..5 s more: one full cycle of 5 s, and the wrap
    // 0 s smile, 2 s grin, 3 s grin again (negative), 4 s nothing (its last second), 5 s smile
    expect(stream(f, alice)).toEqual(['+smile', '+grin', '+grin', '+smile'])
    f.click(alice, 'Sit2')
    expect(stream(f, alice).slice(4)).toEqual(['-smile', '-grin'])
  })

  it('a built-in number out of range ("25") sends 90001 with an empty name, and no 90002', async () => {
    const f = await chair(`${POSES}\nANIM Sit1|25|1|smile|1`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(2_400)
    expect(stream(f, alice)).toEqual(['+', '+smile', '+', '+smile'])
    f.click(alice, 'Sit2')
    expect(stream(f, alice).slice(4)).toEqual(['-smile'])
  })

  it('" 2 " (spaces around a number) plays built-in expression 2', async () => {
    const f = await chair(`${POSES}\nANIM Sit1|smile|1|  2  |1`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(2_400) // ticks at 0 to 3 s
    expect(stream(f, alice)).toEqual(['+smile', '+express_laugh_emote', '+smile', '+express_laugh_emote'])
    // FIX: the stop trims the name as the start does, so it stops what was played
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(stream(f, alice).filter((e) => e.startsWith('-'))).toEqual(['-smile', '-express_laugh_emote'])
  })

  it('"-" after a duration that is not a number ("abc" = 0): both play at once, then the sequence holds', async () => {
    const f = await chair(`${POSES}\nANIM Sit1|smile|abc|grin|-`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(6_000)
    expect(stream(f, alice)).toEqual(['+smile', '+grin'])
  })

  it('"none" and a blank name are never sent', async () => {
    const f = await chair(`${POSES}\nANIM Sit1|none|1|   |1|smile|1`)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(5_400) // 0 none, 1 blank, 2 smile, 3 none, 4 blank, 5 smile
    expect(stream(f, alice)).toEqual(['+smile', '+smile'])
  })

  it('two sitters tick in the same second, in the order their sequences started', async () => {
    const card = `SITTER 0
SYNC S|sit1
ANIM S|smile|1|grin|1
{S}<0,0.3,0.5><0,0,0>
SITTER 1
SYNC S|sit2
ANIM S|grin|1|smile|1
{S}<0,-0.3,0.5><0,0,0>`
    const f = await chair(card, 2)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(3_000)
    const who = (id: string) => (id === alice.key ? 'A' : id === bob.key ? 'B' : '?')
    const ticks = f.linked().filter((m) => m.num === 90001).map((m) => `${who(m.id)}${m.str}`)
    // Alice alone (2 ticks); when Bob sits, Alice's seat gets its pose (90045) again after
    // Bob's: her sequence starts again after his, so from then on his expression comes
    // first in each tick, both in the same tick
    expect(ticks).toEqual([
      'Asmile', 'Agrin',
      'Bgrin',
      'Bsmile', 'Asmile',
      'Bgrin', 'Agrin',
      'Bsmile', 'Asmile',
      'Bgrin', 'Agrin',
    ])
  })
})

describe('LuaSitter2 [LS]faces: [FACES]', () => {
  it('[FACES] in the adjust menu switches expressions off for the owner', async () => {
    const f = await furniture()
    const owner: Avatar = { key: OWNER, name: 'Owner Resident' }
    f.sit(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[FACES]')
    const before = expressions(f, owner).filter((e) => e.startsWith('+')).length
    f.settle(10_000)
    expect(expressions(f, owner).filter((e) => e.startsWith('+')).length).toBe(before)
  })

  it('[FACES] from someone else than the owner is refused', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|smile|2`, { sitters: 1 })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.sendLinked('[LS]faces', 90100, `0|[FACES]|${alice.key}`, alice.key)
    expect(fc(f).chat.filter((c) => c.to === alice.key).map((c) => c.text)).toEqual(['Sorry, only the owner can change this.'])
    expect(f.linked()).toContainEqual(expect.objectContaining({ num: 90101, str: `0|[ADJUST]|${alice.key}` }))
  })

  it('[FACES] by the owner says OFF, then ON', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|smile|2`, { sitters: 1 })
    f.sendLinked('[LS]faces', 90100, `0|[FACES]|${OWNER}`, OWNER)
    f.sendLinked('[LS]faces', 90100, `0|[FACES]|${OWNER}`, OWNER)
    expect(fc(f).chat.filter((c) => c.to === OWNER).map((c) => c.text)).toEqual(['Facial Expressions OFF', 'Facial Expressions ON'])
  })
})

describe('LuaSitter2 [LS]faces: DUMP', () => {
  it('dumps ANIM lines with expression names, then 90021 "[LS]faces"', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|8|2|grin|3\nCAMERA Sit1|<0,-2,1>|<0,0,0.5>`, { sitters: 1 })
    f.sendLinked('[LS]faces', 90020, '0', '[LS]faces')
    f.settle(2_000)
    const out = f.linked().filter((m) => m.num === 90022 || m.num === 90021).map((m) => `${m.num} ${m.str} ${m.id}`)
    expect(out).toEqual([
      '90022 ANIM Sit1|express_smile|2|grin|3 0',
      '90021 0 [LS]faces',
    ])
  })

  it('dumps the expressions of sitter 1; a 90020 for another script is ignored', async () => {
    const card = `SITTER 0\nSYNC S|sit1\n{S}<0,0,0.5><0,0,0>\nSITTER 1\nSYNC S|sit2\nANIM S|grin|2\nCAMERA S|<0,2,1>|<0,0,0.5>\n{S}<0,0,0.5><0,0,0>`
    const f = await furniture(card)
    for (const other of ['[LS]plugins', '[LS]camera', '[AV]faces']) f.sendLinked('[LS]faces', 90020, '1', other)
    f.settle(1_000)
    expect(f.linked().filter((m) => m.num === 90022)).toHaveLength(0)
    f.sendLinked('[LS]faces', 90020, '1', '[LS]faces')
    f.settle(2_000)
    expect(f.linked().filter((m) => m.num === 90022).map((m) => m.str)).toEqual(['ANIM S|grin|2'])
  })
})

describe('LuaSitter2 [LS]faces: notecards', () => {
  it('"LSpos sitter 1" replaces the ANIM lines of sitter 1 from the main notecard', async () => {
    const card = `SITTER 0\nSYNC S|sit1\n{S}<0,0,0.5><0,0,0>\nSITTER 1\nSYNC S|sit2\nANIM S|smile|2\n{S}<0,0,0.5><0,0,0>`
    const f = await furniture(card, { notecards: { 'LSpos sitter 1': 'SYNC S|sit2\nANIM S|grin|2\n{S}<0,0,0.5><0,0,0>' } })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(500)
    expect(expressions(f, bob)).toContain('+grin')
    expect(expressions(f, bob)).not.toContain('+smile')
  })

  it('reloads when the notecard is edited', async () => {
    const f = await furniture(`${POSES}\nANIM Sit1|smile|2`, { sitters: 1 })
    f.setNotecard('LSpos', `${POSES}\nANIM Sit1|grin|2`)
    f.settle(2_000)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(500)
    expect(expressions(f, alice)).toContain('+grin')
    expect(expressions(f, alice)).not.toContain('+smile')
  })

  it('editing "LSpos sitter 1" reloads the expressions of sitter 1', async () => {
    const card = `SITTER 0\nSYNC S|sit1\n{S}<0,0.3,0.5><0,0,0>\nSITTER 1\nSYNC S|sit2\n{S}<0,-0.3,0.5><0,0,0>`
    const f = await furniture(card, { notecards: { 'LSpos sitter 1': 'SYNC S|sit2\nANIM S|grin|2\n{S}<0,-0.3,0.5><0,0,0>' } })
    f.setNotecard('LSpos sitter 1', 'SYNC S|sit2\nANIM S|smile|2\n{S}<0,-0.3,0.5><0,0,0>')
    f.settle(2_000)
    expect(f.printed('[LS]faces').filter((t) => t.includes('Ready'))).toHaveLength(2) // reloaded
    const before = f.linked().length
    f.sendLinked('[LS]faces', 90020, '1', '[LS]faces')
    f.settle(2_000)
    expect(f.linked().slice(before).filter((m) => m.num === 90022).map((m) => m.str)).toEqual(['ANIM S|smile|2'])
  })

  it('reads AVpos through the dataserver when the fast reader answers NAK', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]faces'],
      notecards: { AVpos: `${POSES}\nANIM Sit1|smile|2` },
      animations: ['sit1', 'sit2', 'smile'],
    })
    fc(f).mock('llGetNotecardLineSync', () => NAK)
    f.start()
    f.settle(3_000)
    expect(fc(f).callsOf('llGetNotecardLine').length).toBeGreaterThan(0)
    expect(f.printed('[LS]faces').join('\n')).toContain('1 Expressions Ready')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(500)
    expect(expressions(f, alice)).toContain('+smile')
  })
})

describe('LuaSitter2 [LS]faces: cards', () => {
  const CARD2 = `SITTER 0
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>
SITTER 1
POSE Lie1|anim2
{Lie1}<1,0,0.5><0,0,0>
ANIM Lie1|smile|5`
  async function two(notecards: Record<string, string> = {}, placeholders: string[] = []) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]faces'],
      placeholders,
      prims: 2,
      notecards: { LSpos: CARD2, ...notecards },
      animations: ['anim1', 'anim2'],
    })
    f.start()
    return f
  }
  const faces = (f: Furniture, av: Avatar) => f.linked().filter((m) => m.num === 90001 && m.id === av.key).map((m) => m.str)

  it('a camera copy for sitter 1 ("[LS]camera 01") does not take sitter 1\'s faces', async () => {
    const f = await two({}, ['[LS]camera 01'])
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob, 2)
    f.settle(2_000)
    expect(faces(f, bob)).toContain('smile') // [LS]faces plays every sitter's faces
  })

  it('a card named "LSpos sitter 01" is not sitter 1\'s card', async () => {
    const f = await two({ 'LSpos sitter 01': 'POSE Lie1|anim2\n{Lie1}<1,0,0.5><0,0,0>\nANIM Lie1|frown|5' })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob, 2)
    f.settle(2_000)
    expect(faces(f, bob)).toContain('smile')
    expect(faces(f, bob)).not.toContain('frown')
  })

  it('deleting sitter 1\'s own card brings back the faces of the main card', async () => {
    const f = await two({ 'LSpos sitter 1': 'POSE Lie1|anim2\n{Lie1}<1,0,0.5><0,0,0>\nANIM Lie1|frown|5' })
    f.setNotecard('LSpos sitter 1', null)
    f.settle(3_000)
    expect(f.printed('[LS]faces').filter((l) => l.includes('loading...')).length).toBe(2) // reset
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob, 2)
    f.settle(2_000)
    expect(faces(f, bob)).toContain('smile')
    expect(faces(f, bob)).not.toContain('frown')
  })
})

describe('[LS]faces / [LS]camera: a notecard too big for the memory', () => {
  it('[LS]faces stops reading, says at which line, and keeps playing what it read', async () => {
    const card = bigCard(4000, (name) => [`ANIM ${name}|smile|5|grin|2`])
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['[LS]faces'], notecards: { LSpos: card } })
    expect(survive(() => {
      f.start()
      f.settle(10_000)
    })).toBe('')
    const s = f.script('[LS]faces')
    expect(s.crashed).toBe(false)
    const out = f.printed('[LS]faces').join('\n')
    expect(out).toMatch(/not enough memory for all ANIM lines: stopped reading notecard 'LSpos' at line \d+\./)
    const loaded = Number(/(\d+) Expressions Ready/.exec(out)![1])
    expect(loaded).toBeGreaterThan(1000)
    expect(loaded).toBeLessThan(4000)
  })

  it('[LS]camera stops reading, says at which line', async () => {
    const card = bigCard(4000, (name) => [`CAMERA ${name}|<1.2345,2.3456,3.4567>|<0.1234,0.2345,0.3456>`])
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['[LS]camera'], notecards: { LSpos: card } })
    expect(survive(() => {
      f.start()
      f.settle(10_000)
    })).toBe('')
    expect(f.script('[LS]camera').crashed).toBe(false)
    const out = f.printed('[LS]camera').join('\n')
    expect(out).toMatch(/not enough memory for all CAMERA lines: stopped reading notecard 'LSpos' at line \d+\./)
    expect(Number(/(\d+) Cameras Ready/.exec(out)![1])).toBeGreaterThan(500)
  })
})
