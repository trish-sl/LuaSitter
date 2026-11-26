// The [LS]sit link message API (90000-90070) as plugins see it, and link messages [LS]sit must not act on.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'

async function oneSitter(card: string, animations = ['anim1', 'anim2', 'anim3']) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit'],
    notecards: { LSpos: card },
    animations,
  })
  f.start()
  return f
}

describe('LuaSitter2 pose link messages', () => {
  const card = `SITTER 0|Left
POSE Sit1|anim1
POSE Café ☕|anim2
{Sit1}<0,0,0.5><0,0,0>
{Café ☕}<0,0,0.5><0,0,0>`

  it('a Unicode pose name shows in the menu and plays', async () => {
    const f = await oneSitter(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.lastDialog(alice).buttons).toContain('Café ☕')
    f.click(alice, 'Café ☕')
    expect(f.playing(alice)).toEqual(['anim2'])
  })

  it('90000 plays a pose for the sitter given by avatar key or by sitter number', async () => {
    const f = await oneSitter(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.broadcast(90000, 'Café ☕', alice.key)
    expect(f.playing(alice)).toEqual(['anim2'])
    f.broadcast(90000, 'Sit1', '0')
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('90000 with an unknown pose changes nothing', async () => {
    const f = await oneSitter(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.broadcast(90000, 'Nope', alice.key)
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('choosing a pose sends 90050 and 90045 with the sitter, pose and animation', async () => {
    const f = await oneSitter(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Café ☕')
    const chosen = f.linked().filter((m) => m.num === 90050).at(-1)!
    expect(chosen.str.split('|').slice(0, 2)).toEqual(['0', 'Café ☕'])
    expect(chosen.id).toBe(alice.key)
    const played = f.linked().filter((m) => m.num === 90045).at(-1)!
    const data = played.str.split('|')
    expect(data[0]).toBe('0')
    expect(data[1]).toBe('Café ☕')
    expect(data[2]).toBe('anim2')
    expect(data[4]).toContain(alice.key)
    expect(played.id).toBe(alice.key)
  })

  it('sitting sends 90060 (welcome) and 90070 (sitter list)', async () => {
    const f = await oneSitter(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(f.linked().some((m) => m.num === 90060 && m.id === alice.key)).toBe(true)
    expect(f.linked().some((m) => m.num === 90070 && m.str === '0' && m.id === alice.key)).toBe(true)
  })

  it('90005 gives the menu again', async () => {
    const f = await oneSitter(card)
    const alice = f.avatar('Alice')
    f.sit(alice)
    const before = f.dialogsFor(alice).length
    f.broadcast(90005, '', alice.key)
    expect(f.dialogsFor(alice).length).toBe(before + 1)
    expect(f.lastDialog(alice).message).toContain('Left')
  })
})

// Numbers [LS]sit does not handle, 90020 with a field, 90065 from another prim.
// 7. [LS]sit link_message: messages it does not act on

describe('[LS]sit: link messages that change nothing', () => {
  const CARD = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,90>`
  async function chair(prims = 1) {
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: ['[LS]sit'], prims, notecards: { LSpos: CARD }, animations: ['anim1', 'anim2'] })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(1_000)
    return { f, alice }
  }
  const sit = (f: Furniture) => f.script('[LS]sit')
  /** What [LS]sit has done so far (calls that users or plugins see). */
  const activity = (f: Furniture) => ({
    linked: sit(f).callsOf('llMessageLinked').length,
    placed: sit(f).callsOf('llSetLinkPrimitiveParamsFast').length,
    started: sit(f).callsOf('llStartAnimation').length,
    stopped: sit(f).callsOf('llStopAnimation').length,
    dialogs: sit(f).dialogs.length,
    listens: sit(f).listens.length,
    unsit: sit(f).callsOf('llUnSit').length,
  })

  it('90055 / 90056 / 90060 (and others it does not handle) with msg "0" change nothing', async () => {
    const { f, alice } = await chair()
    const before = activity(f)
    const fire = (num: number, id: string) => {
      sit(f).fire('link_message', { sender_num: sit(f).host.linkNumber, num, str: '0', id })
    }
    fire(90055, 'Sit2|<0,0,0.6>|<0,0,90>|anim2')
    fire(90056, 'Sit2|<0,0,0.6>|<0,0,90>|anim2')
    fire(90060, alice.key)
    fire(90021, '[LS]sit')
    fire(90022, alice.key)
    fire(90045, alice.key)
    fire(90173, alice.key)
    f.settle(2_000)
    expect(activity(f)).toEqual(before)
    expect(f.playing(alice)).toEqual(['anim1'])
    // still this sitter's copy: the menu and a pose change work
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(f.playing(alice)).toEqual(['anim2'])
  })

  it('90020 with a non-empty field is not a DUMP for [LS]sit; with an empty one it is', async () => {
    const { f } = await chair()
    const dumps = () => sit(f).callsOf('llMessageLinked').filter((c) => c.args[1] === 90022 || c.args[1] === 90021).length
    f.sendLinked('[LS]sit', 90020, '0', '[LS]faces')
    f.sendLinked('[LS]sit', 90020, '0', '[LS]camera')
    f.settle(3_000)
    expect(dumps()).toBe(0)
    f.sendLinked('[LS]sit', 90020, '0', '')
    f.settle(3_000)
    expect(dumps()).toBeGreaterThan(0)
  })

  it('90065 for this sitter from another prim does not forget the sitter', async () => {
    const { f, alice } = await chair(2)
    const before = activity(f)
    sit(f).fire('link_message', { sender_num: 2, num: 90065, str: '0', id: alice.key })
    f.settle(2_000)
    expect(activity(f)).toEqual(before)
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(f.playing(alice)).toEqual(['anim2'])
    // from its own prim it does: the menu listen is closed
    const listens = sit(f).listens.length
    sit(f).fire('link_message', { sender_num: sit(f).host.linkNumber, num: 90065, str: '0', id: alice.key })
    f.settle(1_000)
    expect(sit(f).listens.length).toBeLessThan(listens)
  })
})
