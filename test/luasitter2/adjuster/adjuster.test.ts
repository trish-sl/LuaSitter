// [LS]adjuster with the [LS]helper object: helper mode, [SAVE], the [NEW] menu, commands, the start notice,
// and the furniture sold in place.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS2_SCRIPTS, FURNITURE_POS } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { adjuster, build, newMenu, ONE, owner, said, workshop } from './_helpers.js'

/** Answer the adjuster's text box (or any dialog) with free text. */
function type(f: Furniture, text: string) {
  adjuster(f).answerDialog(text, { name: owner.name })
  f.settle(2_000)
}

const CHANGED_OWNER = 0x80

const linked = (f: Furniture, num: number) => f.linked().filter((m) => m.num === num)

describe('LuaSitter2 [LS]adjuster', () => {
  async function workshop() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]adjuster'],
      notecards: { LSpos: 'SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>' },
      animations: ['anim1', 'anim2'],
      objects: { '[LS]helper': ['[LS]helperscript'] },
    })
    f.start()
    f.sit(owner)
    return f
  }

  /** Owner: [ADJUST] > [HELPER] rezzes the helper and switches to helper mode. */
  function helperMode(f: Awaited<ReturnType<typeof workshop>>) {
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
  }

  const said = (f: Awaited<ReturnType<typeof workshop>>) => f.script('[LS]adjuster').chat.map((c) => c.text)

  it('[HELPER] rezzes a helper for the sitter and shows the helper-mode menu', async () => {
    const f = await workshop()
    helperMode(f)
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['[LS]helper 0'])
    expect(f.lastDialog(owner).buttons).toEqual(expect.arrayContaining(['[NEW]', '[DUMP]', '[SAVE]']))
  })

  it('moving the helper and [SAVE] stores the new position of the pose', async () => {
    const f = await workshop()
    helperMode(f)
    const helper = f.rezzed()[0]!.prims[0]!
    const p = helper.params.position
    helper.params.position = { x: p.x, y: p.y, z: p.z + 0.2 } // the owner moves the helper up 20 cm
    f.settle(3_000)
    f.click(owner, '[SAVE]')
    f.settle(2_000)
    // 6 decimals, as AVsitter's llList2String of its position list; 0.700001: 25.7 - 25 in 32-bit floats
    expect(said(f).some((t) => t.includes('POSE Saved to memory') && t.includes('{Sit1}<0.000000, 0.000000, 0.700001>'))).toBe(true)
  })

  it('[NEW] > [POSE] adds a pose with the chosen animation and name', async () => {
    const f = await workshop()
    helperMode(f)
    f.click(owner, '[NEW]')
    expect(f.lastDialog(owner).message).toContain('Remember to delete [LS]adjuster')
    f.click(owner, '[POSE]')
    expect(f.lastDialog(owner).message).toContain('2.anim2')
    f.click(owner, '2')
    f.script('[LS]adjuster').answerDialog('Lean', { name: owner.name }) // the name text box
    f.settle(3_000)
    expect(said(f)).toContain("POSE Added: 'Lean' using anim 'anim2' to SITTER 0")
    expect(f.lastDialog(owner).buttons).toContain('Lean')
    expect(f.playing(owner)).toEqual(['anim2'])
  })

  it('[NEW] > [SYNC] offers [DONE] only once two animations are chosen (as upstream)', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]sit 2', '[LS]adjuster'],
      prims: 3,
      notecards: { LSpos: 'SITTER 0\nSYNC S|anim1\n{S}<0,0,0.5><0,0,0>\nSITTER 1\nSYNC S|anim1\n{S}<1,0,0.5><0,0,0>\nSITTER 2\nSYNC S|anim1\n{S}<2,0,0.5><0,0,0>' },
      animations: ['anim1', 'anim2'],
      objects: { '[LS]helper': ['[LS]helperscript'] },
    })
    f.start()
    f.sit(owner)
    helperMode(f)
    f.click(owner, '[NEW]')
    f.click(owner, '[SYNC]')
    expect(f.lastDialog(owner).buttons).not.toContain('[DONE]') // first sitter
    f.click(owner, '1')
    expect(f.lastDialog(owner).buttons).not.toContain('[DONE]') // second sitter
    f.click(owner, '2')
    expect(f.lastDialog(owner).buttons).toContain('[DONE]') // third sitter: may stop at two
  })

  it('reminds the owner to delete it when the object is rezzed', async () => {
    const f = await workshop()
    const adjuster = f.script('[LS]adjuster')
    adjuster.fire('on_rez', { start_param: 0 })
    f.settle()
    const texts = [...adjuster.chat.map((c) => c.text), ...f.printed('[LS]adjuster')].join('\n')
    expect(texts).toContain('/5 cleanup')
  })

  it('"/5 cleanup" removes the helper and the adjuster', async () => {
    const f = await workshop()
    helperMode(f)
    f.say(owner, 5, 'cleanup')
    f.settle(3_000)
    expect(f.rezzed()).toHaveLength(0)
    expect(f.script('[LS]adjuster').callsOf('llRemoveInventory').map((c) => String(c.args[0]))).toContain('[LS]adjuster')
  })
})

describe('LuaSitter2 [LS]adjuster [NEW] menu', () => {
  it('[SUBMENU] adds a submenu with the typed name', async () => {
    const f = await workshop()
    newMenu(f)
    f.click(owner, '[SUBMENU]')
    expect(f.lastDialog(owner).message).toContain('Name your submenu:')
    type(f, 'Lying|down\nnow') // "|" and new lines are removed
    expect(said(f)).toContain("MENU Added: 'Lyingdownnow' for SITTER 0")
    expect(f.linked()).toContainEqual(expect.objectContaining({ num: 90300, str: '0', id: 'T:Lyingdownnow*||' }))
    expect(f.lastDialog(owner).buttons).toContain('Lyingdownnow*')
  })

  it('an empty name goes back to the menu without adding anything', async () => {
    const f = await workshop()
    newMenu(f)
    f.click(owner, '[SUBMENU]')
    type(f, '')
    expect(f.linked().filter((m) => m.num === 90300)).toHaveLength(0)
    expect(f.lastDialog(owner).script).toBe('[LS]sit')
  })

  it('[BACK] returns to the pose menu', async () => {
    const f = await workshop()
    newMenu(f)
    f.click(owner, '[BACK]')
    expect(f.lastDialog(owner).script).toBe('[LS]sit')
    expect(f.lastDialog(owner).buttons).toContain('Sit1')
  })

  it('[PROP] needs [LS]plugins', async () => {
    const f = await workshop()
    newMenu(f)
    f.click(owner, '[PROP]')
    expect(said(f)).toContain('For this you need the [LS]plugins plugin script.')
    expect(f.lastDialog(owner).script).toBe('[LS]sit')
  })

  it('[PROP] lists the objects (not the helper), and adds the chosen prop to the pose (90171)', async () => {
    const f = await workshop({ scripts: ['[LS]plugins'], objects: { ball: ['[LS]object'] } })
    newMenu(f)
    f.click(owner, '[PROP]')
    const d = f.lastDialog(owner)
    expect(d.message).toContain('Choose your prop:')
    expect(d.message).toContain('1.ball')
    expect(d.message).not.toContain('helper')
    f.click(owner, '1')
    expect(f.linked()).toContainEqual(expect.objectContaining({ num: 90171, str: '0', id: 'ball' }))
  })

  it('[PROP] refuses a prop that is not copy for the next owner', async () => {
    const f = await workshop({ scripts: ['[LS]plugins'], objects: { ball: ['[LS]object'] } })
    newMenu(f)
    f.click(owner, '[PROP]')
    adjuster(f).mock('llGetInventoryPermMask', () => 0x2000) // transfer only
    f.click(owner, '1')
    expect(said(f)).toContain("Could not add prop 'ball'. Props and their content must be COPY-OK for NEXT owner.")
    expect(f.linked().filter((m) => m.num === 90171)).toHaveLength(0)
  })

  it('[FACE] needs [LS]faces (or [AV]faces); with it, lists the expressions and adds the chosen one (90172)', async () => {
    const without = await workshop()
    newMenu(without)
    without.click(owner, '[FACE]')
    expect(said(without)).toContain('For this you need the [LS]faces plugin script.')

    const f = await workshop({ scripts: ['[LS]faces'] })
    newMenu(f)
    f.click(owner, '[FACE]')
    const page1 = f.lastDialog(owner)
    expect(page1.message).toContain('Choose your facial anim:')
    expect(page1.message).toContain('(Page 1/3)')
    expect(page1.message).toContain('2.express_afraid_emote')
    f.click(owner, '[>>]')
    f.click(owner, '[>>]')
    expect(f.lastDialog(owner).message).toContain('(Page 3/3)')
    expect(f.lastDialog(owner).message).toContain('2.express_tongue_out')
    f.click(owner, '[>>]') // wraps to the first page
    expect(f.lastDialog(owner).message).toContain('(Page 1/3)')
    f.click(owner, '[<<]') // wraps to the last page
    expect(f.lastDialog(owner).message).toContain('(Page 3/3)')
    f.click(owner, '2')
    expect(f.linked()).toContainEqual(expect.objectContaining({ num: 90172, str: '0', id: 'express_tongue_out' }))
  })

  it('[POSE] pages a long list of animations', async () => {
    const animations = Array.from({ length: 12 }, (_, i) => `anim${i + 1}`)
    const f = await workshop({ animations })
    newMenu(f)
    f.click(owner, '[POSE]')
    expect(f.lastDialog(owner).message).toContain('(Page 1/2)')
    f.click(owner, '[>>]')
    const page2 = f.lastDialog(owner)
    expect(page2.message).toContain('(Page 2/2)')
    expect(page2.message).toMatch(/1\.anim\d+/)
    f.click(owner, '1')
    type(f, 'Late')
    expect(said(f).some((t) => t.startsWith("POSE Added: 'Late' using anim"))).toBe(true)
  })

  it('[POSE] says so when there are no animations', async () => {
    const f = await workshop({ animations: [] })
    newMenu(f)
    f.click(owner, '[POSE]')
    expect(f.lastDialog(owner).message).toContain('No items of required type in prim inventory.')
    expect(f.lastDialog(owner).buttons).toEqual(['[BACK]'])
  })

  it('[SYNC] with [DONE] after two sitters adds the pose to those two sitters', async () => {
    const card = 'SITTER 0\nSYNC S|anim1\n{S}<0,0,0.5><0,0,0>\nSITTER 1\nSYNC S|anim1\n{S}<1,0,0.5><0,0,0>\nSITTER 2\nSYNC S|anim1\n{S}<2,0,0.5><0,0,0>'
    const f = await workshop({ card, sitters: 3 })
    newMenu(f)
    f.click(owner, '[SYNC]')
    f.click(owner, '2') // anim2 for sitter 0
    f.click(owner, '1') // anim1 for sitter 1
    f.click(owner, '[DONE]')
    expect(f.lastDialog(owner).message).toContain('Type a menu name for SYNC\nSITTER 0: anim2\nSITTER 1: anim1')
    type(f, 'Duo')
    expect(said(f)).toEqual(expect.arrayContaining([
      "SYNC Added: 'Duo' using anim 'anim2' to SITTER 0",
      "SYNC Added: 'Duo' using anim 'anim1' to SITTER 1",
    ]))
    expect(said(f).some((t) => t.includes('to SITTER 2'))).toBe(false)
  })
})

describe('LuaSitter2 [LS]adjuster helper mode and commands', () => {
  it('[HELPER] again ends helper mode and removes the helpers', async () => {
    const f = await workshop()
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    expect(f.rezzed()).toHaveLength(1)
    f.broadcast(90100, `0|[HELPER]|${owner.key}|0`, owner.key)
    f.settle(2_000)
    expect(f.rezzed()).toHaveLength(0)
  })

  it('[ADJUST] ends helper mode', async () => {
    const f = await workshop()
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    f.broadcast(90100, `0|[ADJUST]|${owner.key}`, owner.key)
    f.settle(2_000)
    expect(f.rezzed()).toHaveLength(0)
  })

  it('the sitter standing up ends helper mode', async () => {
    const f = await workshop()
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    f.stand(owner)
    adjuster(f).fire('changed', { changes: 0x20 }) // CHANGED_LINK
    f.settle(2_000)
    expect(f.rezzed()).toHaveLength(0)
  })

  it('choosing a pose in helper mode moves the helper to it', async () => {
    const card = 'SITTER 0\nPOSE Sit1|anim1\nPOSE Sit2|anim2\n{Sit1}<0,0,0.5><0,0,0>\n{Sit2}<0,1,0.5><0,0,0>'
    const f = await workshop({ card })
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    f.click(owner, 'Sit2')
    f.settle(2_000)
    const p = f.rezzed()[0]!.prims[0]!.params.position
    expect([p.x, p.y, p.z].map((v) => Math.round(v * 100) / 100)).toEqual([128, 129, 25.5])
  })

  it('"/5 helper" starts helper mode for the owner while seated; "/5 targets" asks for the sit targets (90298)', async () => {
    const f = await workshop()
    f.say(owner, 5, 'helper')
    f.settle(3_000)
    expect(f.rezzed()).toHaveLength(1)
    f.say(owner, 5, 'targets')
    expect(f.linked()).toContainEqual(expect.objectContaining({ num: 90298 }))
  })

  it('an inventory change ends helper mode and resets the adjuster', async () => {
    const f = await workshop()
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    const notices = () => f.printed('[LS]adjuster').filter((t) => t.startsWith('NOTICE')).length
    expect(notices()).toBe(1)
    f.setItem('anim3', 'animation')
    f.settle(2_000)
    expect(f.rezzed()).toHaveLength(0)
    expect(notices()).toBe(2) // started again
  })

  it('with the old helper method (HELPER 1), swapping sitters (90030) swaps the helpers too', async () => {
    const card = 'HELPER 1\nSITTER 0\nSYNC S|anim1\n{S}<0,0,0.5><0,0,0>\nSITTER 1\nSYNC S|anim1\n{S}<1,0,0.5><0,0,0>'
    const f = await workshop({ card, sitters: 2 })
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    expect(adjuster(f).callsOf('llUnSit').map((c) => String(c.args[0]))).toContain(owner.key) // the old method unseats
    const byName = (n: string) => f.rezzed().find((h) => h.prims[0]!.name === n)!
    const h0 = byName('[LS]helper 0')
    const h1 = byName('[LS]helper 1')
    f.broadcast(90030, '0', '1')
    f.settle(2_000)
    expect(said(f)).toContain('SWAP|0|1')
    expect(h0.prims[0]!.name).toBe('[LS]helper 1')
    expect(h1.prims[0]!.name).toBe('[LS]helper 0')
  })
})

describe('LuaSitter2 [LS]adjuster chooser', () => {
  // FIX (also upstream): long names could make the chooser text 512 bytes or more, and
  // llDialog then showed nothing. Cyrillic letters take 2 bytes each.
  it('[NEW] > [POSE] lists 9 long Unicode animation names within the 512-byte dialog limit', async () => {
    // Second Life (and rezless) drop non-ASCII characters from the names of items in a
    // prim, so this is defensive: the adjuster is told Unicode names
    const names = Array.from({ length: 9 }, (_, i) => `поза ${i + 1} ${'ж'.repeat(45)}`)
    const f = await workshop({ animations: Array.from({ length: 9 }, (_, i) => `pose ${i + 1}`) })
    adjuster(f).mock('llGetInventoryName', (_ctx, args) => // mocks get the 0-based LSL index
      Number(args[0]) === 20 ? names[Number(args[1])] ?? '' : '') // INVENTORY_ANIMATION
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    f.click(owner, '[NEW]')
    f.click(owner, '[POSE]')
    const d = f.lastDialog(owner)
    expect(new TextEncoder().encode(d.message).length).toBeLessThan(512)
    const lines = d.message.split('\n').filter((l) => /^\d\./.test(l))
    expect(lines).toHaveLength(9)
    expect(lines[0]).toMatch(/^1\.поза 1 ж+\.\.$/)
  })
})

describe('LuaSitter2 [LS]adjuster start', () => {
  it('an extra copy ("[LS]adjuster 1") removes itself', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]adjuster', '[LS]adjuster 1'],
      notecards: { LSpos: ONE },
      animations: ['anim1'],
    })
    f.start()
    expect(f.script('[LS]adjuster 1').callsOf('llRemoveInventory').map((c) => String(c.args[0]))).toEqual(['[LS]adjuster 1'])
    expect(f.lastDialog(owner).message).toContain('Use only one of this script!')
  })

  it('tells a customer they may keep and use the setup tool, and keeps working for them', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]adjuster'],
      notecards: { LSpos: ONE },
      animations: ['anim1'],
      primCreator: '00000000-0000-0000-0000-00000000c0de', // made by someone else
    })
    f.start()
    const told = f.printed('[LS]adjuster').join('\n')
    expect(told).toContain('You can use it to adjust, add and save poses.')
    expect(told).not.toContain('normally removes')
    expect(adjuster(f).callsOf('llRemoveInventory')).toHaveLength(0) // stays in the furniture
  })

  it('reminds the creator on start that customers can edit poses with it', async () => {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]adjuster'],
      notecards: { LSpos: ONE },
      animations: ['anim1'],
    }) // the owner made it (the harness's default creator)
    f.start()
    expect(f.printed('[LS]adjuster').join('\n')).toContain('If your customers should not edit poses, delete it')
  })
})

describe('LuaSitter2 [LS]adjuster: helpers and paging', () => {
  async function workshop(card: string, animations = ['anim1', 'anim2']) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]adjuster'],
      notecards: { LSpos: card },
      animations,
      objects: { '[LS]helper': ['[LS]helperscript'] },
    })
    f.start()
    return f
  }

  it('rezzes the helper of a pose more than 10 m away at the furniture', async () => {
    const f = await workshop('SITTER 0\nPOSE Far|anim1\n{Far}<20,0,0.5><0,0,0>')
    f.sit(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    // rezzed at the furniture (the helper then moves itself to the pose)
    const at = f.script('[LS]adjuster').callsOf('llRezAtRoot')[0]!.args[1] as { x: number; y: number }
    expect(Math.abs(at.x - FURNITURE_POS.x)).toBeLessThan(0.01)
    expect(Math.abs(at.y - FURNITURE_POS.y)).toBeLessThan(0.01)
  })

  it('with the old helper method (HELPER 1), someone sitting on the furniture ends helper mode', async () => {
    const f = await workshop('HELPER 1\nSITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>')
    f.sit(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    expect(f.rezzed()).toHaveLength(1) // the owner was unseated, the helper is out
    f.sit(f.avatar('Alice'))
    f.settle(3_000)
    expect(f.rezzed()).toHaveLength(0)
  })

  it('"/5 helper" with nobody seated does nothing', async () => {
    const f = await workshop('SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>')
    f.say(owner, 5, 'helper')
    f.settle(3_000)
    expect(f.linked().filter((m) => m.num === 90100)).toEqual([])
    expect(f.rezzed()).toHaveLength(0)
  })

  it('[<<] from the second page of the animation list goes back to the first', async () => {
    const anims = Array.from({ length: 14 }, (_, i) => `anim${i + 1}`)
    const f = await workshop('SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>', anims)
    f.sit(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    f.click(owner, '[NEW]')
    f.click(owner, '[POSE]')
    expect(f.lastDialog(owner).message).toContain('(Page 1/2)')
    f.click(owner, '[>>]')
    expect(f.lastDialog(owner).message).toContain('(Page 2/2)')
    f.click(owner, '[<<]')
    expect(f.lastDialog(owner).message).toContain('(Page 1/2)')
  })
})

// 3. [LS]sit: 90057 "helper moved" (new helper method)

describe('[LS]sit: 90057 with [LS]adjuster and [LS]helperscript', () => {
  async function workshop() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]adjuster'],
      notecards: { LSpos: 'SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>' },
      animations: ['anim1', 'anim2'],
      objects: { '[LS]helper': ['[LS]helperscript'] },
    })
    f.start()
    f.sit(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    return f
  }
  const placement = (f: Furniture) => {
    const wa = f.world.avatars.find((a) => a.key === owner.key)!
    const p = wa.sitPlacement!.position
    const q = wa.sitPlacement!.rotation
    const r = (n: number) => Math.round(n * 1000) / 1000
    return { pos: [r(p.x), r(p.y), r(p.z)], rot: [r(q.x), r(q.y), r(q.z), r(q.s)] }
  }

  /** "<x, y, z>|<x, y, z>" (90057's id) as numbers rounded to 3 decimals. */
  const vecs = (id: string) => id.split('|').map((v) => v.replace(/[<>]/g, '').split(',').map((n) => Math.round(Number(n) * 1000) / 1000))

  it('moving and turning the helper moves the seated sitter with it', async () => {
    const f = await workshop()
    expect(f.seated.map((a) => a.key)).toEqual([owner.key]) // new method: the sitter stays seated
    const before = placement(f)
    const msgs = () => f.linked().filter((m) => m.num === 90057)
    expect(msgs()).toEqual([])
    const helper = f.rezzed()[0]!.prims[0]!
    const p = helper.params.position
    helper.params.position = { x: p.x + 0.1, y: p.y - 0.2, z: p.z + 0.3 }
    f.settle(3_000)
    expect(msgs().map((m) => m.str)).toEqual(['0'])
    expect(vecs(msgs()[0]!.id)).toEqual([[0.1, -0.2, 0.8], [0, 0, 0]])
    const moved = placement(f)
    expect(moved.pos).toEqual([before.pos[0]! + 0.1, before.pos[1]! - 0.2, before.pos[2]! + 0.3].map((n) => Math.round(n * 1000) / 1000))
    expect(moved.rot).toEqual(before.rot)
    // turned 90 degrees around Z
    helper.params.rotation = { x: 0, y: 0, z: Math.SQRT1_2, s: Math.SQRT1_2 }
    f.settle(3_000)
    expect(msgs()).toHaveLength(2)
    expect(vecs(msgs()[1]!.id)).toEqual([[0.1, -0.2, 0.8], [0, 0, 90]])
    const turned = placement(f)
    expect(turned.pos).toEqual(moved.pos)
    expect(turned.rot).toEqual([0, 0, 0.707, 0.707])
  })
})

// [LS]adjuster resets when it is sold in place (CHANGED_OWNER).
describe('[LS]adjuster: sold in place', () => {
  it('the new owner\'s /5 commands work and the old owner\'s do not, with helpers out', async () => {
    const f = await build('SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>', {
      scripts: ['[LS]sit', '[LS]adjuster'], objects: { '[LS]helper': ['[LS]helperscript'] },
    })
    f.sit(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    expect(f.rezzed()).toHaveLength(1)
    const buyer = f.avatar('Buyer')
    f.linkset.owner = buyer.key
    const adj = f.script('[LS]adjuster')
    adj.fire('changed', { changes: CHANGED_OWNER })
    f.settle(3_000)
    // (the helpers belong to the old owner and ignore the new owner's DONEA; they remove
    // themselves after a day, as after a take and rez)
    f.say(owner, 5, 'targets')
    expect(linked(f, 90298)).toHaveLength(0)
    f.say(buyer, 5, 'targets')
    expect(linked(f, 90298)).toHaveLength(1)
  })
})

describe('[LS]adjuster: naming a SYNC pose for many sitters', () => {
  it('the name box opens however long the animation names are (FIX)', async () => {
    const long = (i: number) => `${i}_` + 'x'.repeat(58)
    const card = Array.from({ length: 10 }, (_, i) => `SITTER ${i}\nPOSE Sit|anim1\n{Sit}<${i},0,0.5><0,0,0>`).join('\n')
    const f = await workshop({ card, sitters: 10, animations: ['anim1', ...Array.from({ length: 3 }, (_, i) => long(i))] })
    newMenu(f)
    f.click(owner, '[SYNC]')
    for (let i = 0; i < 10; i++) f.click(owner, '2')
    f.settle(2_000)
    const box = adjuster(f).callsOf('llTextBox').at(-1)!
    const text = String(box.args[1])
    expect(text).toContain('SITTER 5:')
    expect(Buffer.byteLength(text)).toBeLessThan(512)
    expect(adjuster(f).chat.filter((c) => c.text.includes('llTextBox'))).toEqual([])
  })
})
