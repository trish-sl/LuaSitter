// [LS]plugins sequences from [LS]sequence_settings / [AV]sequence_settings: PLAY, WAIT, SAY, WHISPER,
// SOUND, LOOP, the control menu, DEBUG, and swaps and stands while a sequence runs.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { furniture, plugins, POSES, PROPS, said } from './_helpers.js'

const saidBy = (f: Furniture, script: string) => f.script(script).chat.filter((c) => c.channel === 0).map((c) => c.text)

describe('LuaSitter2 sequences', () => {
  const seq = `SEQUENCE Scene
PLAY Sit2
SAY Hello /0
WAIT 10
PLAY Sit3
WAIT 10
LOOP`
  const card = `${POSES}\nSEQUENCE Scene`

  for (const name of ['[LS]sequence_settings', '[AV]sequence_settings']) {
    it(`plays the steps of a sequence from "${name}", with WAIT and LOOP`, async () => {
      const f = await furniture(card, { [name]: seq })
      const alice = f.avatar('Alice')
      f.sit(alice)
      f.click(alice, 'Scene')
      f.settle(2_000) // PLAY pauses 0.5 s; the previous animation stops shortly after the new one starts
      expect(f.playing(alice)).toEqual(['anim2'])
      expect(f.lastDialog(alice).buttons).toContain('▶▶') // the sequence controls
      f.settle(10_000)
      expect(f.playing(alice)).toEqual(['anim3'])
      f.settle(10_500)
      expect(f.playing(alice)).toEqual(['anim2']) // LOOP back to the start
    })
  }

  it('each PLAY pauses 0.5 s before the next step, even though the sit script answers at once', async () => {
    // regression: the plugin's own 90003 and the sit script's answers ended the pause early
    const f = await furniture(card, { '[LS]sequence_settings': 'SEQUENCE Scene\nPLAY Sit2\nPLAY Sit3\nSAY Done\nWAIT 10' })
    const alice = f.avatar('Alice')
    f.sit(alice)
    const said = () => f.script('[LS]plugins').chat.map((c) => c.text)
    const plays = () => f.linked().filter((m) => m.num === 90003).map((m) => m.str)
    // from its own prim: link 1 while Alice sits on this one-prim object (link 0 otherwise)
    f.script('[LS]plugins').fire('link_message', { sender_num: f.prims[0]!.linkNumber, num: 90000, str: 'Scene', id: alice.key })
    f.settle(300)
    expect(plays()).toEqual(['Sit2'])
    expect(said()).not.toContain('Done')
    f.settle(500)
    expect(plays()).toEqual(['Sit2', 'Sit3'])
    expect(said()).not.toContain('Done')
    f.settle(500)
    expect(said()).toContain('Done')
  })

  it('SAY replaces /0 with the first name of sitter 0', async () => {
    const f = await furniture(card, { '[LS]sequence_settings': seq })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Scene')
    f.settle(2_000)
    const said = f.script('[LS]plugins').chat.map((c) => c.text)
    expect(said).toContain('Hello Alice')
  })

  it('▶▶ skips to the next step, ▮▮ pauses', async () => {
    const f = await furniture(card, { '[LS]sequence_settings': seq })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Scene')
    f.click(alice, '▶▶')
    expect(f.playing(alice)).toEqual(['anim3'])
    f.click(alice, '▮▮')
    f.settle(30_000)
    expect(f.playing(alice)).toEqual(['anim3'])
  })

  it('choosing another pose stops the sequence', async () => {
    const f = await furniture(card, { '[LS]sequence_settings': seq })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Scene')
    f.broadcast(90005, '', alice.key)
    f.click(alice, 'Sit1')
    f.settle(25_000)
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('a sequence named like a pose starts when that pose is chosen', async () => {
    const f = await furniture(POSES, { '[LS]sequence_settings': 'SEQUENCE Sit1\nPLAY Sit1\nWAIT 5\nPLAY Sit2' })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit3')
    f.click(alice, 'Sit1')
    f.settle(6_000)
    expect(f.playing(alice)).toEqual(['anim2'])
  })
})

describe('LuaSitter2 [LS]plugins sequences', () => {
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

  const card = `${POSES}\nSEQUENCE Scene\nBUTTON Sounds|90205`

  async function scene(steps: string) {
    const f = await furniture(card, { notecards: { '[LS]sequence_settings': `SEQUENCE Scene\n${steps}` } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    return { f, alice }
  }

  it('WHISPER says the text quietly, with sitter names; an empty seat is "nobody"', async () => {
    const f = await furniture(`SITTER 0\nSYNC S|anim1\n{S}<0,0,0.5><0,0,0>\nSEQUENCE Scene\nSITTER 1\nSYNC S|anim2\n{S}<1,0,0.5><0,0,0>`, {
      sitters: 2,
      notecards: { '[LS]sequence_settings': 'SEQUENCE Scene\nWHISPER /0 and /1\nWAIT 10' },
    })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Scene')
    const w = plugins(f).chat.find((c) => c.text === 'Alice and nobody')
    expect(w?.type).toBe('whisper')
  })

  it('SOUND plays a sound at its volume, and the next sound is preloaded during a long WAIT', async () => {
    const { f, alice } = await scene('SOUND bell|0.5\nWAIT 3\nSAY next\nSOUND gong|1\nWAIT 10')
    f.click(alice, 'Scene')
    const p = plugins(f)
    expect(p.callsOf('llPlaySound').map((c) => [String(c.args[0]), c.args[1]])).toEqual([['bell', 0.5]])
    expect(p.callsOf('llPreloadSound').map((c) => String(c.args[0]))).toEqual(['gong'])
    f.settle(3_000)
    expect(p.callsOf('llPlaySound').map((c) => String(c.args[0]))).toEqual(['bell', 'gong'])
  })

  it('a 90205 BUTTON switches the sounds off and on', async () => {
    const { f, alice } = await scene('SOUND bell|1\nWAIT 5\nLOOP')
    f.click(alice, 'Sounds')
    expect(said(f)).toContain('Sounds OFF')
    expect(plugins(f).callsOf('llStopSound').length).toBeGreaterThan(0)
    f.broadcast(90005, '', alice.key)
    f.click(alice, 'Scene')
    expect(plugins(f).callsOf('llPlaySound')).toHaveLength(0)
    f.broadcast(90205, '', alice.key)
    expect(said(f)).toContain('Sounds ON')
    f.settle(6_000)
    expect(plugins(f).callsOf('llPlaySound').length).toBeGreaterThan(0)
  })

  it('DEBUG 2 whispers what the sequence does', async () => {
    const { f, alice } = await scene('PLAY Sit2\nWAIT 5')
    f.setNotecard('[LS]sequence_settings', 'DEBUG 2\nSEQUENCE Scene\nPLAY Sit2\nWAIT 5')
    f.settle(2_000)
    f.broadcast(90005, '', alice.key)
    f.click(alice, 'Scene')
    f.settle(6_000)
    const w = plugins(f).chat.filter((c) => c.type === 'whisper').map((c) => c.text)
    expect(w).toEqual(expect.arrayContaining(["Sequence 'Scene' Started!", 'Playing pose Sit2', 'Waiting for 5.000000 seconds', "Sequence 'Scene' Ended!"]))
  })

  it('◀◀ goes back to the previous pose, ▶ resumes after a pause, [BACK] gives the pose menu', async () => {
    const { f, alice } = await scene('PLAY Sit1\nWAIT 10\nPLAY Sit2\nWAIT 10\nPLAY Sit3\nWAIT 10')
    f.click(alice, 'Scene')
    f.click(alice, '▶▶')
    f.click(alice, '▶▶')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim3'])
    f.click(alice, '◀◀')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    f.click(alice, '▮▮')
    expect(f.lastDialog(alice).buttons).toContain('▶')
    f.settle(20_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    f.click(alice, '▶')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim3'])
    f.click(alice, '[BACK]')
    expect(f.lastDialog(alice).script).toBe('[LS]sit')
  })

  it('a sequence without WAIT shows no controls and gives the pose menu back', async () => {
    const { f, alice } = await scene('SAY Hi\nSAY there')
    f.click(alice, 'Scene')
    expect(said(f)).toEqual(expect.arrayContaining(['Hi', 'there']))
    expect(f.lastDialog(alice).script).toBe('[LS]sit')
  })

  it('WAIT 0 stops the sequence there; LOOP as the last step starts it again', async () => {
    const stop = await scene('SAY one\nWAIT 0\nSAY two')
    stop.f.click(stop.alice, 'Scene')
    stop.f.settle(5_000)
    expect(said(stop.f)).toContain('one')
    expect(said(stop.f)).not.toContain('two')

    const loop = await scene('SAY again\nWAIT 2\nLOOP')
    loop.f.click(loop.alice, 'Scene')
    loop.f.settle(5_000)
    expect(said(loop.f).filter((t) => t === 'again').length).toBeGreaterThanOrEqual(3)
  })

  it('standing up stops the sequence and its sound', async () => {
    const { f, alice } = await scene('SOUND bell|1\nSAY tick\nWAIT 2\nLOOP')
    f.click(alice, 'Scene')
    f.stand(alice)
    const ticks = said(f).filter((t) => t === 'tick').length
    f.settle(6_000)
    expect(said(f).filter((t) => t === 'tick').length).toBe(ticks)
    expect(plugins(f).callsOf('llStopSound').length).toBeGreaterThan(0)
  })

  it('removing the sequence notecard reloads the plugin without sequences', async () => {
    const { f } = await scene('SAY hi\nWAIT 5')
    f.setNotecard('[LS]sequence_settings', null)
    f.settle(2_000)
    expect(f.printed('[LS]plugins').filter((t) => t.includes('Sequences Ready'))).toHaveLength(1)
  })
})

describe('[LS]plugins sequences', () => {
  async function plugins(card: string, notecards: Record<string, string> = {}, objects?: Record<string, string[]>) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { LSpos: card, ...notecards },
      animations: ['anim1', 'anim2', 'anim3'],
      objects,
    })
    f.start()
    return f
  }

  // BUG (upstream AVsitter too, low): "/1" is replaced before "/10" (parse_text,
  // [LS]plugins.luau:971-980, upstream [AV]sequence.lsl:170-180), so with 11 or more
  // sitters "/10" becomes sitter 1's first name followed by "0". Fix: replace from the
  // highest sitter number down. Text written for 10 sitters or fewer is unchanged.
  it('SAY "/10" names sitter 10 (BUG: /1 is replaced first)', async () => {
    const f = await plugins(POSES, { '[LS]sequence_settings': 'SEQUENCE Scene\nSAY /10 waves at /1\nWAIT 5' })
    const names = ['Ann', 'Bea', 'Cat', 'Dot', 'Eve', 'Fay', 'Gil', 'Hal', 'Ida', 'Jo', 'Kim']
    const avs = names.map((n) => f.avatar(n))
    // sitters 0..10 are known from 90070 (sent by each [LS]sit copy when it gets permissions)
    avs.forEach((av, i) => f.broadcast(90070, String(i), av.key))
    f.broadcast(90000, 'Scene', '')
    expect(saidBy(f, '[LS]plugins')).toContain('Kim waves at Bea')
  })

  it('a WAIT step paused (▮▮) while the sitter stands: the sequence is stopped, and nothing plays after', async () => {
    const f = await plugins(`${POSES}\nSEQUENCE Scene`, { '[LS]sequence_settings': 'SEQUENCE Scene\nPLAY Sit2\nWAIT 5\nPLAY Sit3\nWAIT 5\nLOOP' })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Scene')
    f.click(alice, '▮▮')
    f.stand(alice)
    const before = f.linked().filter((m) => m.num === 90003).length
    f.settle(20_000)
    expect(f.linked().filter((m) => m.num === 90003).length).toBe(before)
  })

  it('a sequence whose PLAY names a pose that does not exist goes on with the next steps', async () => {
    const f = await plugins(`${POSES}\nSEQUENCE Scene`, { '[LS]sequence_settings': 'SEQUENCE Scene\nPLAY Nope\nWAIT 2\nPLAY Sit3\nWAIT 5' })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Scene')
    f.settle(4_000)
    expect(f.playing(alice)).toEqual(['anim3'])
  })

  it('LOOP in the middle: the steps after it repeat, those before it play once', async () => {
    const f = await plugins(`${POSES}\nSEQUENCE Scene`, { '[LS]sequence_settings': 'SEQUENCE Scene\nPLAY Sit1\nSAY intro\nLOOP\nPLAY Sit2\nWAIT 2\nPLAY Sit3\nWAIT 2' })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Scene')
    f.settle(12_000)
    expect(saidBy(f, '[LS]plugins').filter((t) => t === 'intro')).toHaveLength(1)
    const plays = f.linked().filter((m) => m.num === 90003).map((m) => m.str)
    expect(plays[0]).toBe('Sit1')
    expect(plays.filter((p) => p === 'Sit1')).toHaveLength(1)
    expect(plays.filter((p) => p === 'Sit2').length).toBeGreaterThan(1)
  })

  it('◀◀ from the first step starts the sequence again', async () => {
    const f = await plugins(`${POSES}\nSEQUENCE Scene`, { '[LS]sequence_settings': 'SEQUENCE Scene\nPLAY Sit2\nWAIT 10\nPLAY Sit3\nWAIT 10' })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Scene')
    f.click(alice, '◀◀')
    f.settle(1_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    expect(f.lastDialog(alice).buttons).toContain('▶▶')
  })
})
