// [LS]root-security: Sit and Menu access (ALL, OWNER, GROUP), the security menu, touches handed on to
// other scripts, and changes while avatars are seated.
import { describe, it, expect } from 'vitest'
import { buildFurniture, GROUP, LS2_SCRIPTS, OTHER_GROUP, OWNER } from '../helpers/furniture.js'
import type { Avatar, Furniture } from '../helpers/furniture.js'
import { build, owner, twoSitters, twoSets, SET1, SET2 } from './_helpers.js'

const CARD = `MTYPE 1
SITTER 0
POSE Sit1|anim1
{Sit1}<0,0.3,0.5><0,0,0>
SITTER 1
POSE Sit1|anim1
{Sit1}<0,-0.3,0.5><0,0,0>`

async function furniture(placeholders: string[] = []) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]sit 1', '[LS]root-security'],
    placeholders,
    prims: 2,
    notecards: { LSpos: CARD },
    animations: ['anim1'],
  })
  f.start()
  return f
}

/** The owner opens [ADJUST] > [SECURITY] (the owner sits first). */
function openSecurity(f: Furniture) {
  if (!f.seated.some((a) => a.key === OWNER)) f.sit(owner)
  f.touch(owner)
  f.click(owner, '[ADJUST]')
  f.click(owner, '[SECURITY]')
  expect(f.lastDialog(owner).script).toBe('[LS]root-security')
}

/** Only the root-security script, so the tests see exactly the link messages it sends. */
async function securityOnly(placeholders: string[] = []) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]root-security'],
    placeholders,
    prims: 2,
    notecards: { LSpos: CARD },
  })
  f.start()
  return f
}

const securityListens = (f: Furniture) => f.script('[LS]root-security').listens.filter((l) => l.active !== false)

/** Say something on the security menu's channel as the owner (an old dialog, or a typed answer). */
function ownerSays(f: Furniture, text: string) {
  const s = f.script('[LS]root-security')
  const channel = f.lastDialog(owner).channel
  s.deliverChat({ channel, name: owner.name, key: OWNER, message: text })
  f.settle()
}

describe('LuaSitter2 [LS]root-security', () => {
  async function furniture() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS,
      scripts: ['[LS]sit', '[LS]sit 1', '[LS]root-security'],
      prims: 2,
      notecards: { LSpos: CARD },
      animations: ['anim1'],
    })
    f.start()
    return f
  }

  /** The owner sits, and sets "Sit" or "Menu" access to a value from the [SECURITY] menu. */
  function setAccess(f: Awaited<ReturnType<typeof furniture>>, what: 'Sit' | 'Menu', value: string) {
    if (!f.seated.some((a) => a.key === OWNER)) f.sit(owner)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[SECURITY]')
    f.click(owner, what)
    f.click(owner, value)
    expect(f.lastDialog(owner).message).toContain(`${what} access: ${value}`)
  }

  const unsat = (f: Awaited<ReturnType<typeof furniture>>) =>
    Object.values(f.scripts).flatMap((s) => s.callsOf('llUnSit').map((c) => String(c.args[0])))

  it('by default anyone can sit and use the menu', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toContain('Sit1')
    expect(unsat(f)).toHaveLength(0)
  })

  it('shows [SECURITY] in the adjust menu', async () => {
    const f = await furniture()
    f.sit(owner)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    expect(f.lastDialog(owner).buttons).toContain('[SECURITY]')
  })

  it('Sit access OWNER unseats other avatars', async () => {
    const f = await furniture()
    setAccess(f, 'Sit', 'OWNER')
    const alice = f.avatar('Alice')
    f.sit(alice)
    expect(unsat(f)).toContain(alice.key)
    expect(unsat(f)).not.toContain(OWNER)
    expect(f.lastDialog(alice).message).toContain('Sit access is set to: OWNER')
  })

  it('Sit access OWNER also unseats someone already sitting', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    f.sit(owner)
    f.sit(alice)
    setAccess(f, 'Sit', 'OWNER')
    expect(unsat(f)).toContain(alice.key)
  })

  it('Menu access OWNER refuses the menu to others', async () => {
    const f = await furniture()
    setAccess(f, 'Menu', 'OWNER')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    expect(f.lastDialog(alice).message).toContain('Menu access is set to: OWNER')
    expect(f.lastDialog(alice).buttons).toEqual(['OK'])
    f.touch(owner)
    expect(f.lastDialog(owner).buttons).toContain('Sit1')
  })

  it('only the owner can open [SECURITY]', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, '[ADJUST]')
    f.click(alice, '[SECURITY]') // shown to every sitter, as in AVsitter
    const security = f.script('[LS]root-security')
    expect(security.dialogs).toHaveLength(0)
    expect(security.chat.map((c) => c.text)).toContain('Sorry, only the owner can change security settings.')
    expect(f.lastDialog(alice).buttons).toContain('[SECURITY]') // back to the adjust menu
  })
})

describe('LuaSitter2 [LS]root-security: GROUP access', () => {
  const unsat = (f: Furniture) =>
    Object.values(f.scripts).flatMap((s) => s.callsOf('llUnSit').map((c) => String(c.args[0])))

  it('Sit access GROUP keeps group members seated and unseats the others', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice') // in the object's group
    const bob = f.avatar('Bob') // not
    f.setGroup(GROUP)
    f.wearTag(alice, GROUP)
    f.wearTag(bob, OTHER_GROUP)
    openSecurity(f)
    f.click(owner, 'Sit')
    expect(f.lastDialog(owner).buttons.sort()).toEqual(['ALL', 'GROUP', 'OWNER'])
    f.click(owner, 'GROUP')
    const shown = f.dialogsFor(owner).slice(-3).map((d) => d.message)
    expect(shown.some((m) => m.includes('Sit access: GROUP\nMenu access: ALL'))).toBe(true)
    // GROUP does not include the owner (as in AVsitter): an owner who is not in the
    // object's group is unseated too
    expect(unsat(f)).toEqual([OWNER])
    expect(shown.at(-1)).toContain('Sorry, Sit access is set to: GROUP')
    f.sit(alice)
    expect(unsat(f)).not.toContain(alice.key)
    f.sit(bob)
    expect(unsat(f)).toContain(bob.key)
    expect(f.lastDialog(bob).message).toContain('Sorry, Sit access is set to: GROUP')
  })

  it('Menu access GROUP gives the menu to group members only', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.setGroup(GROUP)
    f.wearTag(alice, GROUP)
    f.wearTag(bob, OTHER_GROUP)
    openSecurity(f)
    f.click(owner, 'Menu')
    f.click(owner, 'GROUP')
    f.stand(owner)
    f.sit(alice)
    f.sit(bob)
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toContain('Sit1')
    f.touch(bob)
    expect(f.lastDialog(bob).message).toContain('Sorry, Menu access is set to: GROUP')
  })

  /** Set "Sit" or "Menu" access to GROUP as the owner, who then stands up. */
  function groupOnly(f: Furniture, what: 'Sit' | 'Menu') {
    openSecurity(f)
    f.click(owner, what)
    f.click(owner, 'GROUP')
    f.stand(owner)
  }

  it('Menu access GROUP follows the active group while seated', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    f.setGroup(GROUP)
    f.wearTag(alice, GROUP)
    groupOnly(f, 'Menu')
    f.sit(alice)
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toContain('Sit1')
    f.wearTag(alice, OTHER_GROUP) // another tag: not a member any more
    f.touch(alice)
    expect(f.lastDialog(alice).message).toContain('Sorry, Menu access is set to: GROUP')
    expect(unsat(f)).not.toContain(alice.key) // Sit access is ALL
    f.wearTag(alice, GROUP)
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toContain('Sit1')
  })

  it('a sitter who changes group is unseated at the next seat change, not before', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.setGroup(GROUP)
    f.wearTag(alice, GROUP)
    f.wearTag(bob, GROUP)
    groupOnly(f, 'Sit')
    f.sit(alice)
    f.wearTag(alice, OTHER_GROUP)
    f.settle(5_000)
    expect(unsat(f)).not.toContain(alice.key)
    f.sit(bob)
    expect(unsat(f)).toContain(alice.key)
    expect(unsat(f)).not.toContain(bob.key)
  })

  it('furniture without a group: GROUP lets in avatars without an active group only', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice') // no tag, as the furniture: llSameGroup is true
    const bob = f.avatar('Bob')
    f.wearTag(bob, GROUP)
    groupOnly(f, 'Sit')
    f.sit(alice)
    f.sit(bob)
    expect(unsat(f)).not.toContain(alice.key)
    expect(unsat(f)).toContain(bob.key)
  })

  it('a click released after its avatar logged off gives no menu; the next one does', async () => {
    const f = await furniture()
    const alice = f.avatar('Alice')
    f.sit(owner)
    const before = f.dialogsFor(alice).length
    f.press(alice)
    f.logOff(alice)
    f.release(alice)
    expect(f.dialogsFor(alice)).toHaveLength(before)
    f.logOn(alice)
    f.sit(alice)
    f.touch(alice)
    expect(f.lastDialog(alice).buttons).toContain('Sit1')
  })
})

describe('LuaSitter2 [LS]root-security: the security menu', () => {
  it('[BACK] returns to the adjust menu', async () => {
    const f = await furniture()
    openSecurity(f)
    expect(f.lastDialog(owner).buttons).toContain('[BACK]')
    f.click(owner, '[BACK]')
    const d = f.lastDialog(owner)
    expect(d.script).toBe('[LS]sit')
    expect(d.buttons).toContain('[SECURITY]')
  })

  it('an unknown answer keeps the setting', async () => {
    const f = await furniture()
    openSecurity(f)
    f.click(owner, 'Sit')
    ownerSays(f, 'EVERYONE')
    expect(f.lastDialog(owner).message).toContain('Sit access: ALL')
  })

  it('stops listening after 10 minutes, on an answer it does not know, and on 90033', async () => {
    const f = await furniture()
    openSecurity(f)
    expect(securityListens(f)).toHaveLength(1)
    f.settle(601_000)
    expect(securityListens(f)).toHaveLength(0)

    openSecurity(f)
    expect(securityListens(f)).toHaveLength(1)
    ownerSays(f, 'OK') // not a security button
    expect(securityListens(f)).toHaveLength(0)

    openSecurity(f)
    f.sendLinked('[LS]root-security', 90033, '', '')
    expect(securityListens(f)).toHaveLength(0)
  })

  it('a non-owner asking for [SECURITY] without a sitter gets the adjust menu back for nobody', async () => {
    const f = await securityOnly()
    const alice = f.avatar('Alice')
    f.sendLinked('[LS]root-security', 90100, '3|[SECURITY]', alice.key)
    expect(f.linked()).toContainEqual({ num: 90101, str: `3|[ADJUST]|${alice.key}`, id: '00000000-0000-0000-0000-000000000000' })
  })
})

describe('LuaSitter2 [LS]root-security: touches and checks', () => {
  it('touching the furniture while nobody sits opens no menu', async () => {
    const f = await securityOnly()
    const alice = f.avatar('Alice')
    f.touch(alice)
    expect(f.linked().filter((m) => m.num === 90005 || m.num === 90007 || m.num === 90012)).toEqual([])
  })

  it('a touch is handed to [LS]root-control (90007), or to [LS]root-RLV with the prim (90012) even when nobody sits', async () => {
    const f = await securityOnly(['[LS]root-control'])
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    expect(f.linked()).toContainEqual({ num: 90007, str: '', id: alice.key })
    expect(f.linked().some((m) => m.num === 90005)).toBe(false)

    const rlv = await securityOnly(['[LS]root-control', '[LS]root-RLV'])
    const bob = rlv.avatar('Bob')
    rlv.touch(bob, 2)
    expect(rlv.linked()).toContainEqual({ num: 90012, str: '2', id: bob.key })
  })

  it('answers 90201 with 90202: 1 when [LS]root-RLV is present, else 0 (also said at start)', async () => {
    const f = await securityOnly()
    expect(f.linked()).toContainEqual({ num: 90202, str: '0', id: '' })
    f.sendLinked('[LS]root-security', 90201, '', '')
    expect(f.linked().filter((m) => m.num === 90202)).toHaveLength(2)
    const rlv = await securityOnly(['[LS]root-RLV'])
    expect(rlv.linked()).toContainEqual({ num: 90202, str: '1', id: '' })
  })

  it('a touch relayed by a sit script (90006) opens the menu, is refused silently, and is left to [LS]root-control', async () => {
    const f = await securityOnly()
    const alice = f.avatar('Alice')
    f.sendLinked('[LS]root-security', 90006, '2', alice.key)
    expect(f.linked()).toContainEqual({ num: 90005, str: '2', id: alice.key })

    // Menu access OWNER: refused without a message (the sit script's own touch handles that)
    f.sit(owner)
    f.sendLinked('[LS]root-security', 90100, '0|[SECURITY]|' + OWNER, OWNER)
    f.click(owner, 'Menu')
    f.click(owner, 'OWNER')
    const before = f.dialogsFor(alice).length
    f.sendLinked('[LS]root-security', 90006, '0', alice.key)
    expect(f.linked().filter((m) => m.num === 90005)).toHaveLength(1)
    expect(f.dialogsFor(alice)).toHaveLength(before)

    const ctl = await securityOnly(['[LS]root-control'])
    ctl.sendLinked('[LS]root-security', 90006, '0', alice.key)
    expect(ctl.linked().filter((m) => m.num === 90005 || m.num === 90007)).toEqual([])
  })

  it('[LS]commands checks (90013): "menu" opens the menu, other commands are allowed back (90016) or refused', async () => {
    const f = await securityOnly()
    const alice = f.avatar('Alice')
    f.sendLinked('[LS]root-security', 90013, 'menu', alice.key)
    expect(f.linked()).toContainEqual({ num: 90005, str: '0', id: alice.key })
    f.sendLinked('[LS]root-security', 90013, 'next', alice.key)
    expect(f.linked()).toContainEqual({ num: 90016, str: 'next', id: alice.key })

    f.sit(owner)
    f.sendLinked('[LS]root-security', 90100, '0|[SECURITY]|' + OWNER, OWNER)
    f.click(owner, 'Menu')
    f.click(owner, 'OWNER')
    f.sendLinked('[LS]root-security', 90013, 'menu', alice.key)
    expect(f.lastDialog(alice).message).toContain('Sorry, Menu access is set to: OWNER')
    f.sendLinked('[LS]root-security', 90013, 'prev', alice.key)
    expect(f.linked().some((m) => m.num === 90016 && m.str === 'prev')).toBe(false)
    expect(f.dialogsFor(alice)).toHaveLength(2)
  })
})

describe('LuaSitter2 [LS]root-security: what the messages carry', () => {
  it('the menu has [BACK] only when it was opened for a sitter', async () => {
    const f = await securityOnly()
    f.sendLinked('[LS]root-security', 90100, '0|[SECURITY]', OWNER) // no sitter key
    expect(f.lastDialog(owner).buttons.filter((b) => b !== ' ').sort()).toEqual(['Menu', 'Sit'])
    f.sendLinked('[LS]root-security', 90100, '0|[SECURITY]|00000000-0000-0000-0000-000000000000', OWNER)
    expect(f.lastDialog(owner).buttons).not.toContain('[BACK]')
    f.sendLinked('[LS]root-security', 90100, '0|[SECURITY]|' + OWNER, OWNER)
    expect(f.lastDialog(owner).buttons).toContain('[BACK]')
  })

  it('[BACK] gives the adjust channel back as a number, read as LSL reads it (hex too)', async () => {
    const f = await securityOnly()
    const alice = f.avatar('Alice')
    f.sendLinked('[LS]root-security', 90100, '0x1F|[SECURITY]|' + alice.key, OWNER)
    f.click(owner, '[BACK]')
    expect(f.linked()).toContainEqual({ num: 90101, str: `31|[ADJUST]|${OWNER}`, id: alice.key })
    f.sendLinked('[LS]root-security', 90100, '-0x10|[SECURITY]|' + alice.key, OWNER)
    f.click(owner, '[BACK]')
    expect(f.linked()).toContainEqual({ num: 90101, str: `-16|[ADJUST]|${OWNER}`, id: alice.key })
    f.sendLinked('[LS]root-security', 90100, '12abc|[SECURITY]|' + alice.key, OWNER)
    f.click(owner, '[BACK]')
    expect(f.linked()).toContainEqual({ num: 90101, str: `12|[ADJUST]|${OWNER}`, id: alice.key })
  })

  it('other adjust buttons (90100) are left to the other scripts', async () => {
    const f = await securityOnly()
    const before = f.dialogsFor(owner).length
    f.sendLinked('[LS]root-security', 90100, '0|[HELPER]|' + OWNER, OWNER)
    f.sendLinked('[LS]root-security', 90100, '0|[SECURITY]|' + OWNER, f.avatar('Alice').key)
    expect(f.dialogsFor(owner)).toHaveLength(before)
    // only the non-owner's [SECURITY] was answered (with the adjust menu back)
    expect(f.linked().filter((m) => m.num === 90101)).toHaveLength(1)
  })

  it('a relayed touch (90006) without a number opens the main menu (0)', async () => {
    const f = await securityOnly()
    const alice = f.avatar('Alice')
    f.sendLinked('[LS]root-security', 90006, '', alice.key)
    f.sendLinked('[LS]root-security', 90006, 'menu', alice.key)
    expect(f.linked().filter((m) => m.num === 90005)).toEqual([
      { num: 90005, str: '0', id: alice.key },
      { num: 90005, str: '0', id: alice.key },
    ])
  })

  it('an unknown answer in the Menu list keeps Menu access', async () => {
    const f = await furniture()
    openSecurity(f)
    f.click(owner, 'Menu')
    f.click(owner, 'OWNER')
    expect(f.lastDialog(owner).message).toContain('Menu access: OWNER')
    f.click(owner, 'Menu')
    ownerSays(f, 'NOBODY')
    expect(f.lastDialog(owner).message).toContain('Sit access: ALL\nMenu access: OWNER')
    expect(securityListens(f)).toHaveLength(1) // still listening: the main menu is shown again
  })
})

// [LS]root-security
describe('[LS]root-security changes while seated', () => {
  const CARD = `MTYPE 1
SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0.3,0.5><0,0,0>
{Sit2}<0,0.3,0.5><0,0,0>
SITTER 1
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,-0.3,0.5><0,0,0>
{Sit2}<0,-0.3,0.5><0,0,0>`

  // FIXED (was a bug, upstream: AVsitter2 [AV]sitB.lsl answers its own dialog with 90005 the same
  // way; [AV]root-security only checks touches):
  // Menu access is only checked when a menu is opened by a touch (or a command). The
  // pose menu re-opens itself after each choice ([LS]sit.luau:1418 sends 90005 straight
  // to [LS]sit, not through [LS]root-security), so a non-owner who had the menu open
  // when the owner set "Menu access: OWNER" keeps using it for as long as they keep
  // clicking. Severity: low (the owner can unseat them, or set Sit access).
  // Fix: [LS]sit could ask [LS]root-security again (90006) when it has security, or
  // root-security could send 90033 (clear menu listens) when menu access is narrowed.
  // Compatibility: 90033 already exists for this; LSL plugins are not affected.
  it('a non-owner\'s open pose menu stops working when the owner sets Menu access to OWNER', async () => {
    const f = await twoSitters(CARD, ['[LS]root-security'])
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.sit(owner)
    f.touch(alice)
    const aliceMenu = f.lastDialog(alice)
    expect(aliceMenu.buttons).toContain('Sit2')
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[SECURITY]')
    f.click(owner, 'Menu')
    f.click(owner, 'OWNER')
    f.touch(alice)
    expect(f.lastDialog(alice).message).toContain('Sorry, Menu access is set to: OWNER')
    // her old dialog
    f.script(aliceMenu.script).answerDialog('Sit2', { name: alice.name, dialog: f.script(aliceMenu.script).dialogs.find((d) => d.channel === aliceMenu.channel && d.agent.toLowerCase() === alice.key)! })
    f.settle(2_000)
    expect(f.playing(alice)).toEqual(['anim1'])
  })

  it('an unknown answer in the security dialog keeps the settings and closes nothing open', async () => {
    const f = await twoSitters(CARD, ['[LS]root-security'])
    f.sit(owner)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[SECURITY]')
    f.click(owner, 'Sit')
    const d = f.lastDialog(owner)
    f.script('[LS]root-security').deliverChat({ channel: d.channel, name: owner.name, key: owner.key, message: 'NOBODY' })
    f.settle()
    expect(f.lastDialog(owner).message).toContain('Sit access: ALL')
  })
})

describe('[LS]root-security', () => {
  const COUPLE = 'MTYPE 1\nSITTER 0\nPOSE Sit1|anim1\nPOSE Sit2|anim2\nSITTER 1\nPOSE Sit1|anim1\nPOSE Sit2|anim2'

  it('[LS]root-security: narrowing Menu access keeps the owner\'s security menu working; widening sends no 90033', async () => {
    const f = await build(COUPLE, { scripts: ['[LS]sit', '[LS]sit 1', '[LS]root-security'], prims: 2 })
    f.sit(owner)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[SECURITY]')
    f.click(owner, 'Menu')
    f.click(owner, 'OWNER')
    expect(f.linked().filter((m) => m.num === 90033)).toHaveLength(1)
    expect(f.lastDialog(owner).message).toContain('Menu access: OWNER')
    f.click(owner, 'Menu') // the security menu still listens
    f.click(owner, 'ALL')
    expect(f.lastDialog(owner).message).toContain('Menu access: ALL')
    expect(f.linked().filter((m) => m.num === 90033)).toHaveLength(1)
  })
})

describe('LuaSitter2 [LS]root-security with two sets in one linkset', () => {
  it('a sitter touching any prim gets the menu of the set it sits in, once', async () => {
    const f = await twoSets({ root: ['[LS]root-security'], set: ['[LS]select'] })
    const [alice, carol] = ['Alice', 'Carol'].map((n) => f.avatar(n))
    f.sit(alice!, SET1)
    f.sit(carol!, SET2)
    const touched = (av: Avatar, link: number) => {
      const n = f.dialogsFor(av).length
      f.touch(av, link)
      f.settle(1_500)
      return f.dialogsFor(av).slice(n).map((d) => [d.script, d.link])
    }
    expect(touched(alice!, SET2)).toEqual([['[LS]sit', SET1]])
    expect(touched(alice!, 1)).toEqual([['[LS]sit', SET1]])
    expect(touched(carol!, SET1)).toEqual([['[LS]sit', SET2]])
    expect(touched(carol!, 1)).toEqual([['[LS]sit', SET2]])
  })
})

describe('[LS]root-security: Menu access after a notecard is saved', () => {
  const OWN = 'POSE Sit1|anim1\n{Sit1}<0,-0.3,0.5><0,0,0>'
  const CARD0 = 'SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0.3,0.5><0,0,0>\nSITTER 1\n' + OWN
  for (const own of [false, true]) {
    for (const reader of ['fast', 'dataserver']) {
      it(`a refused sitter gets no menu after ${own ? 'its own notecard' : 'LSpos'} is saved (${reader} reader)`, async () => {
        const f = await buildFurniture({
          sources: LS2_SCRIPTS, scripts: ['[LS]sit', '[LS]sit 1', '[LS]root-security'], prims: 2, animations: ['anim1'],
          notecards: { LSpos: CARD0, ...(own ? { 'LSpos sitter 1': OWN } : {}) },
        })
        if (reader === 'dataserver') for (const s of f.allScripts()) s.mock('llGetNotecardLineSync', () => '\n\x15\n')
        f.start()
        f.settle(5_000)
        const alice = f.avatar('Alice')
        f.sit(owner)
        f.sit(alice)
        f.touch(owner)
        f.click(owner, '[ADJUST]')
        f.click(owner, '[SECURITY]')
        f.click(owner, 'Menu')
        f.click(owner, 'OWNER')
        const menus = () => f.dialogsFor(alice).filter((d) => d.script.startsWith('[LS]sit')).length
        const n = menus()
        f.setNotecard(own ? 'LSpos sitter 1' : 'LSpos', (own ? OWN : CARD0) + '\n')
        f.settle(8_000)
        f.stand(alice)
        f.sit(alice)
        f.settle(3_000)
        expect(menus() - n).toBe(0)
      })
    }
  }
})
