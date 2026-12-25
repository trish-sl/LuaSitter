// [LS]object (the script inside props): attaching (with and without an experience), detaching, the
// "rezzer gone" watchdog, [SAVE], messages not meant for it, and props rezzed outside LuaSitter.
import { describe, it, expect } from 'vitest'
import { Experience } from '@rezless/vitest'
import type { Script } from '@rezless/vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildFurniture, takeAndRezObject, LS2_SCRIPTS, OWNER } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { balls, propChair, propChannel, talker } from './_helpers.js'

const POSES = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.5><0,0,0>`

/** The [LS]object script of the (first) rezzed prop. */
function propScript(f: Furniture): Script {
  const prop = f.rezzed()[0]
  if (!prop) throw new Error('no prop rezzed')
  return prop.allScripts()[0]!
}

/** Prop events reported to plugins by link message 90500: "CMD|sitter|pose|object|group|key". */
const propEvents = (f: Furniture) => f.linked().filter((m) => m.num === 90500).map((m) => m.str.split('|')[0])

const PERMISSION_ATTACH = 0x20

/** The furniture with a prop "ball"; `xp`: the experience the prop's script is compiled with. */
async function furniture(propLine: string, xp?: Experience) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]plugins'],
    notecards: { LSpos: `${POSES}\n${propLine}` },
    animations: ['anim1', 'anim2'],
    objects: { ball: ['[LS]object'] },
    objectExperience: xp,
  })
  f.start()
  return f
}

/** What the prop said on its channel. */
const propSaid = (s: Script) => s.chat.map((c) => c.text)

/** Alice sits and chooses Sit2, which rezzes a PROP1 that she accepts through the permission fallback. */
async function wornProp() {
  const f = await furniture('PROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest')
  const alice = f.avatar('Alice')
  f.sit(alice)
  f.click(alice, 'Sit2')
  const obj = propScript(f)
  obj.grantPermissions()
  f.settle()
  return { f, alice, obj, prop: f.rezzed()[0]! }
}

/** The prop's experience, which the land does not allow (XP_ERROR_NOT_PERMITTED_LAND). */
const landRefuses = () => new Experience({ name: 'LuaSitter XP', owner: OWNER, allowedHere: false })

const XP_ERROR_NOT_PERMITTED_LAND = 17

const OBJECT_ATTACHED_POINT = 19

describe('LuaSitter2 [LS]object attach props', () => {
  async function furniture(propLine: string) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { LSpos: `${POSES}\n${propLine}` },
      animations: ['anim1', 'anim2'],
      objects: { ball: ['[LS]object'] },
    })
    f.start()
    return f
  }

  it('PROP1 attaches to the sitter (permission fallback without an experience)', async () => {
    const f = await furniture('PROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const obj = propScript(f)
    // asked the experience first, then fell back to a permission request to the sitter
    expect(obj.callsOf('llRequestExperiencePermissions').at(-1)!.args[0]).toBe(alice.key)
    const req = obj.permissionRequests.at(-1)!
    expect(req.agent).toBe(alice.key)
    obj.grantPermissions()
    f.settle()
    expect(f.rezzed()[0]!.attachment?.avatar).toBe(alice.key)
    expect(f.rezzed()[0]!.attachment?.point).toBe(1) // ATTACH_CHEST
    expect(propEvents(f)).toEqual(['REZ', 'ATTACHED'])
  })

  it('a worn PROP1 is detached when the pose changes', async () => {
    const f = await furniture('PROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const obj = propScript(f)
    obj.grantPermissions()
    f.settle()
    f.click(alice, 'Sit1')
    // a worn prop asks its wearer for the attach permission again, then detaches
    const req = obj.permissionRequests.at(-1)!
    if (!req.answered) obj.grantPermissions()
    f.settle(2_000)
    expect(f.rezzed()[0]?.attachment ?? null).toBeNull()
    expect(propEvents(f)).toContain('DETACHED')
  })

  it('denying the attach permission derezzes the prop', async () => {
    const f = await furniture('PROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const obj = propScript(f)
    obj.grantPermissions(0)
    f.settle()
    expect(f.rezzed()).toHaveLength(0)
    expect(propEvents(f)).toContain('DEREZ')
  })

  it('PR #32: gives up after 120 s without an answer to the permission request', async () => {
    const f = await furniture('PROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(60_000)
    expect(f.rezzed()).toHaveLength(1)
    f.settle(61_000)
    expect(f.rezzed()).toHaveLength(0)
    expect(propEvents(f)).toContain('DEREZ')
  })

  it('PROP2 attaches to whoever touches it', async () => {
    const f = await furniture('PROP2 Sit2|ball|G1|<0,0,1>|<0,0,0>|left hand')
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const prop = f.rezzed()[0]!
    const obj = propScript(f)
    expect(obj.permissionRequests).toHaveLength(0) // nothing until touched
    prop.touch(1, { avatar: { key: bob.key, name: bob.name } })
    f.settle()
    expect(obj.permissionRequests.at(-1)!.agent).toBe(bob.key)
    obj.grantPermissions()
    f.settle()
    expect(prop.attachment?.avatar).toBe(bob.key)
    expect(prop.attachment?.point).toBe(5) // ATTACH_LHAND
  })
})

describe('LuaSitter2 [LS]object: a worn prop that animates its wearer', () => {
  // A prop with its own animation script (a cup that plays a holding animation when worn). Second Life
  // stops the animations a worn object started 0.2-0.3 s after it detaches (rezless models it): LuaSitter only
  // has to detach the prop.
  async function cup() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-hold-'))
    const file = path.join(dir, 'hold.luau')
    fs.writeFileSync(file, [
      'LLEvents:on("attach", function(id) if id ~= NULL_KEY then ll.RequestPermissions(id, PERMISSION_TRIGGER_ANIMATION) end end)',
      'LLEvents:on("run_time_permissions", function(p) if bit32.btest(p, PERMISSION_TRIGGER_ANIMATION) then ll.StartAnimation("hold_r_handgun") end end)',
    ].join('\n'))
    const f = await buildFurniture({
      sources: { ...LS2_SCRIPTS, hold: file },
      scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { LSpos: `${POSES}\nPROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|right hand` },
      animations: ['anim1', 'anim2'],
      objects: { ball: ['[LS]object', 'hold'] },
    })
    f.start()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    propScript(f).grantPermissions()
    f.settle()
    expect(f.rezzed()[0]!.attachment?.avatar).toBe(alice.key)
    expect(f.playingBuiltIn(alice)).toContain('hold_r_handgun')
    return { f, alice }
  }

  it('the prop\'s animation stops when LuaSitter detaches the prop on a pose change', async () => {
    const { f, alice } = await cup()
    const obj = propScript(f)
    f.click(alice, 'Sit1')
    const req = obj.permissionRequests.at(-1)!
    if (!req.answered) obj.grantPermissions()
    f.settle(2_000)
    expect(f.rezzed()[0]?.attachment ?? null).toBeNull()
    expect(f.playingBuiltIn(alice)).not.toContain('hold_r_handgun')
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('the prop\'s animation stops when the sitter stands up and the prop is detached (REM_WORN)', async () => {
    const { f, alice } = await cup()
    f.stand(alice)
    f.settle(2_000)
    expect(f.rezzed().filter((l) => l.attachment)).toEqual([])
    expect(f.playingBuiltIn(alice)).not.toContain('hold_r_handgun')
    expect(f.playing(alice)).toEqual([])
  })
})

describe('LuaSitter2 [LS]object rezzed props', () => {
  async function furniture(propLine: string) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]plugins'],
      notecards: { LSpos: `${POSES}\n${propLine}` },
      animations: ['anim1', 'anim2'],
      objects: { ball: ['[LS]object'] },
    })
    f.start()
    return f
  }

  it('the prop derezzes itself when the furniture is gone (watchdog)', async () => {
    const f = await furniture('PROP Sit2|ball|G1|<0,0,1>|<0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    expect(f.rezzed()).toHaveLength(1)
    const prop = f.rezzed()[0]!
    const said: string[] = []
    const obj = propScript(f)
    f.linkset.remove()
    prop.advanceTime(11_000)
    for (const c of obj.chat) said.push(c.text)
    expect(said.some((t) => t.startsWith('DEREZ|'))).toBe(true)
    expect(prop.dead).toBe(true)
  })
})

describe('LuaSitter2 [LS]object attaching', () => {
  it('when the land does not allow the experience, the owner wearing the prop is told how to enable it (NAG)', async () => {
    // only the furniture's owner is told: a temporary attachment then still has the same owner
    const f = await furniture('PROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest', landRefuses())
    const alice = { key: OWNER, name: 'Owner Resident' }
    f.sit(alice)
    f.click(alice, 'Sit2')
    const obj = propScript(f)
    // the land refused the experience: the prop asked by the permission dialog instead
    expect(obj.permissionRequests.at(-1)).toMatchObject({ agent: alice.key, permissions: PERMISSION_ATTACH })
    obj.grantPermissions()
    f.settle()
    expect(propSaid(obj)).toContain('NAG|LuaSitter XP')
    const told = f.script('[LS]plugins').chat.filter((c) => c.to === OWNER).map((c) => c.text)
    expect(told).toEqual(["To enable auto-attachments, please enable the experience 'LuaSitter XP' by Code Violet in 'About Land'."])
  })

  it('ATTACHTO an avatar that is not in the region derezzes the prop', async () => {
    const f = await furniture('PROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const prop = f.rezzed()[0]!
    const obj = propScript(f)
    const chan = obj.listens.find((l) => l.active)!.channel
    obj.deliverChat({ channel: chan, name: 'Furniture', key: f.prims[0]!.key, message: `ATTACHTO|00000000-0000-0000-0000-00000000dead|${prop.prims[0]!.key}` })
    f.settle()
    expect(prop.dead).toBe(true)
    expect(propSaid(obj).at(-1)).toMatch(/^DEREZ\|/)
  })

  it('a worn prop is detached when its wearer stands up (REM_WORN)', async () => {
    const { f, alice, obj, prop } = await wornProp()
    expect(prop.attachment?.avatar).toBe(alice.key)
    f.stand(alice)
    const req = obj.permissionRequests.at(-1)!
    if (!req.answered) obj.grantPermissions()
    f.settle(2_000)
    expect(prop.attachment ?? null).toBeNull()
    expect(propEvents(f)).toContain('DETACHED')
  })

  it('a worn prop gives its point to another LuaSitter prop attached there (LOCAT)', async () => {
    const { f, obj, prop } = await wornProp()
    const owner = String(prop.attachment!.avatar)
    const asked = obj.permissionRequests.length
    obj.deliverChat({ channel: -2907539, name: 'other prop', key: owner, message: 'LOCAT|1' })
    f.settle()
    expect(obj.permissionRequests.length).toBe(asked + 1)
    expect(obj.permissionRequests.at(-1)).toMatchObject({ permissions: PERMISSION_ATTACH })
    obj.deliverChat({ channel: -2907539, name: 'other prop', key: owner, message: 'LOCAT|5' }) // another point: kept
    f.settle()
    expect(obj.permissionRequests.length).toBe(asked + 1)
  })

  it('a worn prop detaches itself when the furniture is gone (watchdog)', async () => {
    const { f, obj, prop } = await wornProp()
    const asked = obj.permissionRequests.length
    f.linkset.remove()
    prop.advanceTime(11_000)
    // it asks its wearer to detach; Second Life grants that to a worn object without a dialog
    expect(obj.permissionRequests.length).toBeGreaterThan(asked)
    expect(obj.permissionRequests.at(-1)).toMatchObject({ permissions: PERMISSION_ATTACH, answered: true })
    expect(propSaid(obj)).toContain('DETACHED|0')
    expect(prop.dead).toBe(true) // a temporary attachment is gone once detached
  })
})

// Second Life ignores llDie in a worn object (rezless 0.25 models it): a worn prop has to detach. A temporary
// attachment is deleted when it detaches.
describe('LuaSitter2 [LS]object: a worn prop goes by detaching, never by llDie', () => {
  const ways: [string, (w: Awaited<ReturnType<typeof wornProp>>) => void][] = [
    ['REM_ALL', ({ f, obj }) => fromFurniture(f, obj, 'REM_ALL')],
    ['REM_INDEX', ({ f, obj }) => fromFurniture(f, obj, 'REM_INDEX|0')],
    ['REM_WORN', ({ f, alice, obj }) => fromFurniture(f, obj, `REM_WORN|${alice.key}`)],
    ['another pose', ({ f, alice }) => f.click(alice, 'Sit1')],
    ['the wearer standing up', ({ f, alice }) => f.stand(alice)],
    ['the furniture deleted', ({ f }) => f.linkset.remove()],
  ]
  function fromFurniture(f: Furniture, obj: Script, message: string) {
    obj.deliverChat({ channel: obj.listens.find((l) => l.active && l.channel !== -2907539)!.channel, name: 'Furniture', key: f.prims[0]!.key, message })
  }
  for (const [name, remove] of ways) {
    it(`${name}: detached, says DETACHED and not DEREZ, and is gone`, async () => {
      const w = await wornProp()
      remove(w)
      w.f.settle(12_000) // the watchdog looks every 10 s
      expect(w.obj.callsOf('llDie')).toEqual([])
      expect(w.obj.callsOf('llDetachFromAvatar')).toHaveLength(1)
      expect(propSaid(w.obj).filter((t) => /^(DETACHED|DEREZ)/.test(t))).toEqual(['DETACHED|0'])
      expect(w.prop.dead).toBe(true)
      expect(w.f.world.linksets.filter((l) => l.attachment)).toEqual([])
    })
  }

  it('touched twice before answering: the first Yes wears it, and the other dialog no longer counts', async () => {
    const f = await furniture('PROP2 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const prop = f.rezzed()[0]!
    const obj = propScript(f)
    for (let i = 0; i < 2; i++) {
      prop.touch(1, { avatar: { key: alice.key, name: alice.name } })
      f.settle()
    }
    const [first, second] = obj.permissionRequests
    obj.grantPermissions(PERMISSION_ATTACH, second)
    f.settle()
    expect(prop.attachment?.avatar).toBe(alice.key)
    // the temporary attachment changed the prop's owner, so the old dialog is not honoured any more: rezless
    // marks it answered (answering it in a test throws, see "permissions" in its README)
    expect(first!.answered).toBe(true)
    expect(propEvents(f)).toEqual(['REZ', 'ATTACHED'])
  })

  it('a double click by an avatar in the experience wears the prop once', async () => {
    const alice = { key: OWNER, name: 'Owner Resident' }
    const f = await furniture('PROP2 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest', new Experience({ name: 'LuaSitter XP', owner: OWNER, agents: [OWNER] }))
    f.sit(alice)
    f.click(alice, 'Sit2')
    const prop = f.rezzed()[0]!
    const obj = propScript(f)
    prop.touch(1, { avatar: { key: alice.key, name: alice.name } })
    f.advance(45)
    prop.touch(1, { avatar: { key: alice.key, name: alice.name } })
    f.settle(3_000)
    expect(prop.attachment?.avatar).toBe(alice.key)
    expect(obj.callsOf('llDetachFromAvatar')).toEqual([])
    expect(propEvents(f)).toEqual(['REZ', 'ATTACHED'])
  })
})

describe('LuaSitter2 [LS]object rezzed props', () => {
  it('[SAVE] asks the props where they are (PROPSEARCH), and their new position is saved', async () => {
    const f = await furniture('PROP Sit2|ball|G1|<0,0,1>|<0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const prop = f.rezzed()[0]!
    const p = prop.prims[0]!.params.position
    prop.prims[0]!.params.position = { x: p.x + 0.5, y: p.y, z: p.z }
    f.broadcast(90101, '0|[SAVE]', OWNER)
    f.settle()
    expect(propSaid(propScript(f))).toContain('SAVEPROP|0')
    const said = f.script('[LS]plugins').chat.filter((c) => c.channel === 0).map((c) => c.text)
    expect(said).toContain('PROP Saved to memory, SITTER 0: PROP Sit2|ball|G1|<0.50000, 0.00000, 1.00000>|<0.00000, 0.00000, 0.00000>|')
    // the saved position is used from now on (and dumped)
    f.sendLinked('[LS]plugins', 90020, '0', '[LS]plugins')
    f.settle(2_000)
    expect(f.linked().filter((m) => m.num === 90022).map((m) => m.str)).toEqual(['PROP Sit2|ball|G1|<0.500000, 0.000000, 1.000000>|<0.000000, 0.000000, 0.000000>|'])
  })

  it('avatars sitting on a removed prop are unseated first, and it derezzes 1 s later', async () => {
    const f = await furniture('PROP Sit2|ball|G1|<0,0,1>|<0,0,0>')
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const prop = f.rezzed()[0]!
    const obj = propScript(f)
    // Bob sits on the prop: he becomes its link 2
    const wb = f.world.avatars.find((a) => a.key === bob.key)!
    expect(f.world.sitAvatar(wb, prop.prims[0]!)).toBeTruthy()
    f.settle()
    const chan = obj.listens.find((l) => l.active)!.channel
    obj.deliverChat({ channel: chan, name: 'Furniture', key: f.prims[0]!.key, message: 'REM_ALL' })
    expect(obj.callsOf('llUnSit').map((c) => String(c.args[0]))).toEqual([bob.key])
    expect(wb.sittingOn).toBeNull()
    expect(prop.dead).toBeFalsy()
    f.settle(1_100)
    expect(prop.dead).toBe(true)
  })

  it('a prop rezzed again (taken and rezzed) starts over on its channel', async () => {
    const f = await furniture('PROP Sit2|ball|G1|<0,0,1>|<0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const obj = propScript(f)
    const rez = () => propSaid(obj).filter((t) => t.startsWith('REZ|')).length
    expect(rez()).toBe(1)
    obj.fire('on_rez', { start_param: 0 })
    f.settle()
    expect(rez()).toBe(2)
    expect(obj.listens.filter((l) => l.active)).toHaveLength(1) // the old listen was closed
  })
})

describe('LuaSitter2 [LS]object through the experience', () => {
  it('PROP2: the toucher accepts the experience and the prop attaches without a permission dialog', async () => {
    const f = await furniture('PROP2 Sit2|ball|G1|<0,0,1>|<0,0,0>|left hand', new Experience({ name: 'LuaSitter XP' }))
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const prop = f.rezzed()[0]!
    const obj = propScript(f)
    prop.touch(1, { avatar: { key: bob.key, name: bob.name } })
    f.settle()
    expect(obj.experienceRequests.map((r) => r.agent)).toEqual([bob.key])
    obj.grantExperiencePermissions()
    f.settle()
    expect(prop.attachment?.avatar).toBe(bob.key)
    expect(prop.attachment?.point).toBe(5) // ATTACH_LHAND
    expect(obj.permissionRequests).toHaveLength(0) // no fallback dialog
    expect(propEvents(f)).toEqual(['REZ', 'ATTACHED'])
    expect(propSaid(obj)).toContain('LOCAT|5') // tells other LuaSitter props on that point
    expect(propSaid(obj).some((t) => t.startsWith('NAG|'))).toBe(false)
  })

  it('PROP2: an avatar who accepted the experience before is attached at once', async () => {
    const xp = new Experience({ name: 'LuaSitter XP' })
    const f = await furniture('PROP2 Sit2|ball|G1|<0,0,1>|<0,0,0>|left hand', xp)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    xp.agents.add(bob.key) // Bob accepted the experience before
    f.sit(alice)
    f.click(alice, 'Sit2')
    const prop = f.rezzed()[0]!
    const obj = propScript(f)
    prop.touch(1, { avatar: { key: bob.key, name: bob.name } })
    f.settle()
    expect(prop.attachment?.avatar).toBe(bob.key)
    expect(obj.permissionRequests).toHaveLength(0)
  })

  it('touching a PROP (not an attachment prop) or a worn prop asks nobody', async () => {
    const f = await furniture('PROP Sit2|ball|G1|<0,0,1>|<0,0,0>')
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const prop = f.rezzed()[0]!
    const obj = propScript(f)
    prop.touch(1, { avatar: { key: bob.key, name: bob.name } })
    f.settle()
    expect(obj.callsOf('llRequestExperiencePermissions')).toHaveLength(0)
    expect(obj.permissionRequests).toHaveLength(0)

    const w = await wornProp()
    const asked = w.obj.callsOf('llRequestExperiencePermissions').length
    w.prop.touch(1, { avatar: { key: bob.key, name: bob.name } })
    w.f.settle()
    expect(w.obj.callsOf('llRequestExperiencePermissions')).toHaveLength(asked)
  })

  it('no NAG when the experience details do not say the land refuses it', async () => {
    // a prop compiled without an experience: refused, and llGetExperienceDetails is empty
    const f = await furniture('PROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest')
    const owner = { key: OWNER, name: 'Owner Resident' }
    f.sit(owner)
    f.click(owner, 'Sit2')
    const obj = propScript(f)
    obj.grantPermissions()
    f.settle()
    expect(f.rezzed()[0]!.attachment?.avatar).toBe(OWNER)
    expect(propSaid(obj)).toContain('ATTACHED|0')
    expect(propSaid(obj).some((t) => t.startsWith('NAG|'))).toBe(false)
  })

  it('no NAG for a sitter who is not the owner (the temporary attachment changes the owner)', async () => {
    const f = await furniture('PROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest', landRefuses())
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const obj = propScript(f)
    obj.grantPermissions()
    f.settle()
    expect(f.rezzed()[0]!.attachment?.avatar).toBe(alice.key)
    expect(propSaid(obj).some((t) => t.startsWith('NAG|'))).toBe(false)
  })
})

describe('LuaSitter2 [LS]object messages not meant for it', () => {
  const chanOf = (obj: Script) => obj.listens.find((l) => l.active && l.channel !== -2907539)!.channel

  it('ATTACHTO to a PROP2 (it waits for a touch) or without a target is ignored', async () => {
    const f = await furniture('PROP2 Sit2|ball|G1|<0,0,1>|<0,0,0>|left hand')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const prop = f.rezzed()[0]!
    const obj = propScript(f)
    const from = { channel: chanOf(obj), name: 'Furniture', key: f.prims[0]!.key }
    obj.deliverChat({ ...from, message: `ATTACHTO|${alice.key}|${prop.prims[0]!.key}` })
    obj.deliverChat({ ...from, message: 'ATTACHTO' })
    f.settle()
    expect(obj.callsOf('llRequestExperiencePermissions')).toHaveLength(0)
    expect(prop.dead).toBeFalsy()
  })

  it('PROP1: ATTACHTO for another prop is ignored; to something that is not an avatar it derezzes', async () => {
    const f = await furniture('PROP1 Sit2|ball|G1|<0,0,1>|<0,0,0>|chest')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const prop = f.rezzed()[0]!
    const obj = propScript(f)
    const asked = obj.callsOf('llRequestExperiencePermissions').length
    const from = { channel: chanOf(obj), name: 'Furniture', key: f.prims[0]!.key }
    obj.deliverChat({ ...from, message: `ATTACHTO|${alice.key}|00000000-0000-0000-0000-00000000beef` })
    obj.deliverChat({ ...from, message: 'ATTACHTO' })
    f.settle()
    expect(obj.callsOf('llRequestExperiencePermissions')).toHaveLength(asked)
    expect(prop.dead).toBeFalsy()
    obj.deliverChat({ ...from, message: `ATTACHTO|not a key|${prop.prims[0]!.key}` })
    f.settle()
    expect(prop.dead).toBe(true)
    expect(propSaid(obj).at(-1)).toMatch(/^DEREZ\|/)
  })

  it('a worn prop ignores LOCAT from another owner, REM_WORN for someone else, REM_WORLD and REM_INDEX of other props', async () => {
    const { f, obj, prop } = await wornProp()
    const bob = f.avatar('Bob')
    const asked = obj.permissionRequests.length
    obj.deliverChat({ channel: -2907539, name: 'Bob prop', key: bob.key, message: 'LOCAT|1' })
    const from = { channel: chanOf(obj), name: 'Furniture', key: f.prims[0]!.key }
    obj.deliverChat({ ...from, message: `REM_WORN|${bob.key}` })
    obj.deliverChat({ ...from, message: 'REM_WORLD|0' }) // only for props that are not worn
    obj.deliverChat({ ...from, message: 'REM_INDEX|7' })
    f.settle()
    expect(obj.permissionRequests).toHaveLength(asked)
    expect(prop.attachment).toBeTruthy()
    expect(prop.dead).toBeFalsy()
  })

  it('a worn prop does not start over when it gets on_rez', async () => {
    const { f, obj } = await wornProp()
    obj.fire('on_rez', { start_param: 0 })
    f.settle()
    expect(propSaid(obj).filter((t) => t.startsWith('REZ|'))).toHaveLength(1)
  })

  it('a prop taken and rezzed again by hand (start parameter 0) stops listening and has no watchdog', async () => {
    const f = await furniture('PROP Sit2|ball|G1|<0,0,1>|<0,0,0>')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    const out = f.rezzed()[0]!
    expect(propSaid(propScript(f)).filter((t) => t.startsWith('REZ|'))).toHaveLength(1)
    // the owner takes the prop into inventory and rezzes it from there: on_rez with start parameter 0
    const prop = takeAndRezObject(f.world, out, OWNER, out.prims[0]!.regionPosition())
    const rezzedAt = prop.clock.now
    prop.advanceTime(1_000)
    const obj = prop.allScripts()[0]!
    expect(obj.callsOf('llGetStartParameter').at(-1)?.returned).toBe(0)
    expect(obj.chat.filter((c) => c.time >= rezzedAt && c.text.startsWith('REZ|'))).toEqual([])
    expect(obj.listens.filter((l) => l.active)).toHaveLength(0)
    // the furniture's REM_ALL no longer reaches it, and nothing watches for the furniture
    f.stand(alice)
    f.linkset.remove()
    prop.advanceTime(25_000)
    expect(prop.dead).toBeFalsy()
  })
})

describe('LuaSitter2 [LS]object rezzed outside LuaSitter', () => {
  /** An object with [LS]object (and maybe placeholder scripts), rezzed with `start`. */
  async function loose(start: number, opts: { placeholders?: string[]; mock?: (s: Script) => void } = {}) {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]object'],
      primNames: { 1: 'ball' },
      placeholders: opts.placeholders,
    })
    const s = f.script('[LS]object')
    s.mock('llGetStartParameter', () => start)
    opts.mock?.(s)
    f.start()
    s.fire('on_rez', { start_param: start })
    f.settle()
    return { f, s }
  }

  it('rezzed by hand (start parameter 0) it does nothing at all', async () => {
    const { f, s } = await loose(0)
    const alice = f.avatar('Alice')
    f.touch(alice)
    s.fire('attach', { avatar: alice.key })
    s.fire('run_time_permissions', { perm: PERMISSION_ATTACH })
    s.fire('experience_permissions', { agent_id: alice.key })
    s.fire('experience_permissions_denied', { agent_id: alice.key, reason: XP_ERROR_NOT_PERMITTED_LAND })
    f.settle(30_000)
    expect(s.chat).toEqual([])
    expect(s.listens).toEqual([])
    expect(s.permissionRequests).toEqual([])
    expect(s.callsOf('llSetClickAction')).toEqual([])
    expect(s.callsOf('llRequestExperiencePermissions')).toEqual([])
    expect(s.callsOf('llAttachToAvatarTemp')).toEqual([])
    expect(f.linkset.dead).toBeFalsy()
  })

  it('a start parameter not made by LuaSitter: no channel, no REZ, ATTACHED not said, touch switched off', async () => {
    const { f, s } = await loose(5)
    const alice = f.avatar('Alice')
    expect(s.chat).toEqual([])
    expect(s.listens).toEqual([])
    expect(s.callsOf('llSetClickAction').map((c) => c.args[0])).toEqual([-1])
    f.touch(alice) // prop type 0: not an attachment
    s.fire('attach', { avatar: alice.key })
    f.settle()
    expect(s.callsOf('llRequestExperiencePermissions')).toEqual([])
    expect(s.chat).toEqual([])
  })

  it('a sittable prop ([LS]sit or [AV]sitA inside) keeps its click action', async () => {
    for (const sitScript of ['[LS]sit', '[AV]sitA']) {
      const { s } = await loose(-77701000, { placeholders: [sitScript] })
      expect(s.chat.map((c) => c.text)).toEqual(['REZ|1'])
      expect(s.callsOf('llSetClickAction')).toEqual([])
    }
    const { s } = await loose(-77701000)
    expect(s.callsOf('llSetClickAction').map((c) => c.args[0])).toEqual([-1])
  })

  it('[LS]object in a child prim of the prop does not report (only the root prim does)', async () => {
    const { s } = await loose(-77701000, { mock: (x) => x.mock('llGetLinkNumber', () => 2) })
    expect(s.chat).toEqual([])
    expect(s.listens).toEqual([])
  })

  it('a prop rezzed by an attached rezzer (a HUD) has no "rezzer gone" watchdog', async () => {
    const hud = '00000000-0000-0000-0000-0000000000d1' // no such object here: llGetObjectMass gives 0
    const details = (point: number | null) => (x: Script) => x.mock('llGetObjectDetails', (_ctx, args) =>
      (args[1] as number[])[0] === OBJECT_ATTACHED_POINT ? (point === null ? [] : [point]) : [hud])
    const fromHud = await loose(-77701000, { mock: details(35) })
    fromHud.f.settle(25_000)
    expect(fromHud.f.linkset.dead).toBeFalsy()
    // without an attach point the rezzer is watched: it is gone, so the prop says DEREZ and dies
    const gone = await loose(-77701000, { mock: details(null) })
    gone.f.settle(11_000)
    expect(gone.f.linkset.dead).toBe(true)
    expect(gone.s.chat.map((c) => c.text)).toEqual(['REZ|1', 'DEREZ|1'])
  })

  it('a rezzer key that cannot be read counts as gone', async () => {
    const { f, s } = await loose(-77701000, { mock: (x) => x.mock('llGetObjectDetails', () => []) })
    f.settle(11_000)
    expect(f.linkset.dead).toBe(true)
    expect(s.chat.map((c) => c.text).at(-1)).toBe('DEREZ|1')
  })
})

// [LS]object obeys REM_* only from the object that rezzed it (any prim of it).
describe('[LS]object: REM_* only from the furniture that rezzed the prop', () => {
  const POSES = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
POSE Sit3|anim3
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.5><0,0,0>
{Sit3}<0,0,0.5><0,0,0>`

  const CARD = `${POSES}\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>`

  it('REM_ALL, REM_INDEX and REM_WORLD from another object of the owner on the prop channel are ignored', async () => {
    const f = await propChair(CARD)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(balls(f.world)).toHaveLength(1)
    const say = await talker(f)
    const ch = propChannel(f)
    say(ch, 'REM_ALL')
    say(ch, 'REM_INDEX|0')
    say(ch, 'REM_WORLD|0')
    expect(balls(f.world)).toHaveLength(1)
    // the furniture itself still removes it
    f.click(alice, 'Sit1')
    f.settle(2_000)
    expect(balls(f.world)).toHaveLength(0)
  })

  it('a REM_* said by a child prim of the furniture that rezzed the prop is obeyed', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-fix2-'))
    const file = path.join(dir, 'child-talk.luau')
    fs.writeFileSync(file, 'LLEvents:on("link_message", function(_s, num, str, _id) if num < 0 then ll.Say(num, str) end end)\n')
    const f = await propChair(CARD, {
      prims: 2,
      sources: { ...LS2_SCRIPTS, 'child talk': file },
      childScripts: { 2: ['child talk'] },
    })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(balls(f.world)).toHaveLength(1)
    f.sendLinked('child talk', propChannel(f), 'REM_INDEX|0', '')
    f.settle(2_000)
    expect(balls(f.world)).toHaveLength(0)
  })
})
