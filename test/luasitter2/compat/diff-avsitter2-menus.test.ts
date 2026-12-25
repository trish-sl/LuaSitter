// AVsitter2 against LuaSitter2 (see _diff.ts): more menus and poses, [AV]select, [AV]menu, [AV]root-security.
import { describe, it, expect } from 'vitest'
import { OWNER } from '../../helpers/furniture.js'
import { both, same, sit, stand, click, touch, plugin, twoSitterCard, type Snapshot } from './_diff.js'

describe('diff AVsitter2 vs LuaSitter2: more menus and poses', () => {
  const three = `SITTER 0
POSE Sit1|anim1
SYNC Trio|anim3
SYNC Duo|anim5
{Sit1}<0,0,0.5><0,0,0>
{Trio}<0,0,0.5><0,0,30>
{Duo}<0,0,0.5><0,0,60>
SITTER 1
POSE Sit1|anim1
SYNC Trio|anim4
SYNC Duo|anim6
{Sit1}<1,0,0.5><0,0,0>
{Trio}<1,0,0.5><0,0,30>
{Duo}<1,0,0.5><0,0,60>
SITTER 2
POSE Sit1|anim1
SYNC Trio|anim2
{Sit1}<2,0,0.5><0,0,0>
{Trio}<2,0,0.5><0,0,30>`
  it('three sitters: SYNC for all, SYNC for two, [SWAP] round the seats', async () => {
    same(await both({ card: three, sitters: 3 }, ['Alice', 'Bob', 'Carol'], [
      sit('Alice'), sit('Bob'), sit('Carol'), click('Bob', 'Trio'), click('Carol', 'Sit1'), click('Alice', 'Duo'),
      click('Alice', '[SWAP]'), click('Carol', '[SWAP]'), stand('Bob'), click('Alice', '[SWAP]'), plugin(90008, 'Trio', '2'),
    ]))
  })

  it('submenus: paging inside a submenu, [BACK] from page 2, TOMENU without MENU, MENU without TOMENU', async () => {
    const lines = ['SITTER 0', 'TOMENU Big', 'TOMENU Ghost', 'POSE Top|anim1', 'MENU Hidden', 'POSE InHidden|anim2', 'MENU Big']
    for (let i = 0; i < 20; i++) lines.push(`POSE B${i}|anim${(i % 3) + 1}`)
    lines.push('{Top}<0,0,0.5><0,0,0>')
    same(await both({ card: lines.join('\n') }, ['Alice'], [
      sit('Alice'), click('Alice', 'Big*'), click('Alice', '[>>]'), click('Alice', 'B15'), click('Alice', '[<<]'), click('Alice', '[BACK]'),
      click('Alice', 'Ghost*'), plugin(90005, 'Hidden', '<Alice>'), click('Alice', 'InHidden'), click('Alice', '[BACK]'),
    ]))
  })

  it('names that look like numbers, buttons or menus', async () => {
    same(await both({ card: `SITTER 0
POSE 1|anim1
POSE 0|anim2
POSE Same|anim3
TOMENU Same
MENU Same
BUTTON Same|90111
POSE Deep|anim4
{1}<0,0,0.5><0,0,0>
{0}<0,0,0.6><0,0,0>` }, ['Alice'], [
      sit('Alice'), click('Alice', '0'), click('Alice', 'Same'), click('Alice', 'Same*'), click('Alice', 'Same'), touch('Alice'),
      plugin(90000, '1', ''), plugin(90000, '0', '0'), plugin(90000, 'Same', '0'),
    ]))
  })

  it('soft / hard animation variants (anim+ / anim-) in a V submenu', async () => {
    same(await both({ card: `SITTER 0
TOMENU Love
MENU Love|V
POSE Slow|anim1
POSE Fast|anim2
{Slow}<0,0,0.5><0,0,0>`, animations: ['anim1', 'anim1+', 'anim1-', 'anim2'] }, ['Alice'], [
      sit('Alice'), click('Alice', 'Love*'), click('Alice', 'Slow'), click('Alice', 'Harder >>'), click('Alice', 'Harder >>'),
      click('Alice', '<< Softer'), click('Alice', '<< Softer'), click('Alice', '<< Softer'), click('Alice', 'Fast'), click('Alice', 'Slow'),
    ]))
  })

  it('a stranger, then the owner, touches while someone sits (Menu for ...)', async () => {
    same(await both({ card: twoSitterCard(), sitters: 2 }, ['Alice', 'Bob'], [
      sit('Alice'), touch('Bob'), touch('Owner'), plugin(90005, '', '<Bob>|<Alice>'), click('Bob', 'Sit2'),
    ]))
  })
})

describe('diff AVsitter2 vs LuaSitter2: [AV]select / [LS]select', () => {
  const card = (select: number) => `SELECT ${select}
TEXT Pick a seat\\n
SITTER 0|Left
POSE Sit1|anim1
SYNC Hug|anim3
{Sit1}<0,0,0.5><0,0,0>
{Hug}<0,0,0.5><0,0,0>
SITTER 1|Right
POSE Sit1|anim1
SYNC Hug|anim4
{Sit1}<1,0,0.5><0,0,0>
{Hug}<1,0,0.5><0,0,0>
SITTER 2|Middle
POSE Sit1|anim1
{Sit1}<2,0,0.5><0,0,0>`
  for (const sel of [0, 1, 2]) {
    it(`SELECT ${sel}: seat menu, move to a free seat, swap with a sitter`, async () => {
      same(await both({ card: card(sel), sitters: 3, extras: ['select'] }, ['Alice', 'Bob'], [
        sit('Alice'), click('Alice', 'Middle'), sit('Bob'), touch('Bob'), click('Bob', '[BACK]'),
      ]))
    })
  }
  it('SELECT 0 with a SYNC playing: the partner seat shows the name', async () => {
    same(await both({ card: card(0), sitters: 3, extras: ['select'] }, ['Alice', 'Bob'], [
      // (choosing your own seat is a deliberate change, AVsitter PR #158: not compared)
      sit('Alice'), touch('Alice'), sit('Bob'), touch('Bob'), click('Bob', 'Hug'), click('Alice', '[BACK]'),
    ]))
  })
})

describe('diff AVsitter2 vs LuaSitter2: [AV]root-security / [LS]root-security', () => {
  it('touch by a sitter, a stranger and the owner; the [SECURITY] menu', async () => {
    same(await both({ card: twoSitterCard(), sitters: 2, extras: ['security'] }, ['Alice', 'Bob'], [
      sit('Alice'), touch('Alice'), touch('Bob'), touch('Owner'), click('Alice', '[ADJUST]'), sit('Owner'), click('Owner', '[ADJUST]'),
      click('Owner', '[SECURITY]'),
    ]))
  })
})

describe('diff AVsitter2 vs LuaSitter2: [AV]menu / [LS]menu (a menu prim without sitters)', () => {
  const card = `TEXT Choose something\\n
TOMENU Lights
TOMENU Props
BUTTON Bell|90460|ding
BUTTON Who|90461|x|<C>
MENU Lights
BUTTON On|90470|on
BUTTON Off|90470|off
MENU Props
BUTTON Ball
BUTTON Clear
PROP Ball|ball|G1|<0,0,1>|<0,0,0>
PROP Clear||G1
BUTTON Shared|90480`
  it('touch, submenus, buttons, [BACK], props', async () => {
    const run = await both({ card, sitters: 0, prims: 1, extras: ['menu', 'prop'], props: ['ball'] }, ['Alice'], [
      touch('Alice'), click('Alice', 'Bell'), touch('Alice'), click('Alice', 'Lights*'), click('Alice', 'On'), touch('Alice'), click('Alice', 'Lights*'), click('Alice', '[BACK]'),
      click('Alice', 'Props*'), click('Alice', 'Ball'), touch('Alice'), click('Alice', 'Props*'), click('Alice', 'Clear'), touch('Alice'), click('Alice', 'Who'),
    ])
    // Deliberate (the [LS]menu header, PR #78): the menu [AV]prop / [LS]plugins sends back after a
    // prop button (90005 "") re-shows the submenu the avatar was in; [AV]menu went to the top menu.
    const after = (s: Snapshot[], step: string) => s.find((x) => x.step === step)!.dialogs.map((d) => d.buttons)
    expect(after(run.av, 'Alice clicks Ball')).toEqual([['Bell', 'Who', '[OWNER]', 'Lights*', 'Props*']])
    expect(after(run.ls, 'Alice clicks Ball')).toEqual([['Clear', 'Shared', '[OWNER]', '[BACK]', 'Ball']])
    for (const s of [...run.av, ...run.ls]) if (s.step === 'Alice clicks Ball' || s.step === 'Alice clicks Clear') s.dialogs = []
    same(run)
  })
  // (90004 / 90005 with a submenu name: deliberate change, AVsitter PR #78)
  it('90005 from a plugin', async () => {
    same(await both({ card, sitters: 0, prims: 1, extras: ['menu'] }, ['Alice'], [
      plugin(90005, '', '<Alice>'),
    ]))
  })
})
