// AVsitter2 against LuaSitter2 (see _diff.ts): sitting, poses, menus, swaps, [ADJUST].
import { describe, it, expect } from 'vitest'
import { both, same, sit, stand, click, touch, plugin, COUPLES, twoSitterCard, manyPoses, male } from './_diff.js'

describe('diff AVsitter2 vs LuaSitter2: sitting and the pose menu', () => {
  it('one sitter: sit, choose a pose, stand', async () => {
    same(await both({ card: 'SITTER 0\nPOSE Sit1|anim1\nPOSE Sit2|anim2\n{Sit1}<0,0,0.5><0,0,0>\n{Sit2}<0,0,0.7><0,0,90>' },
      ['Alice'], [sit('Alice'), click('Alice', 'Sit2'), stand('Alice')]))
  })

  it('docs couples notecard: nested menus, SYNC across sitters, [BACK]', async () => {
    same(await both({ card: COUPLES, sitters: 2 }, ['Alice', 'Bob'], [
      sit('Alice'), sit('Bob'),
      click('Alice', 'Couples*'), click('Alice', 'Laying*'), click('Alice', 'Lay2'),
      click('Bob', 'Couples*'), click('Bob', 'Kissing*'), click('Bob', 'Kiss1'),
      click('Bob', '[BACK]'), click('Bob', '[BACK]'), click('Bob', 'Singles*'), click('Bob', 'Sit2'),
      click('Alice', '[BACK]'), click('Alice', '[BACK]'),
      stand('Bob'), stand('Alice'),
    ]))
  })

  it('two sitters: SYNC, swap with [SWAP], stand', async () => {
    same(await both({ card: twoSitterCard(), sitters: 2 }, ['Alice', 'Bob'], [
      sit('Alice'), sit('Bob'), click('Alice', 'Hug'), click('Bob', 'Sit3'), click('Alice', '[SWAP]'),
      stand('Alice'), sit('Carol'), stand('Bob'),
    ]))
  })

  it('paging: 30 poses, [>>] round the pages and [<<]', async () => {
    same(await both({ card: manyPoses(30) }, ['Alice'], [
      sit('Alice'), click('Alice', '[>>]'), click('Alice', '[>>]'), click('Alice', '[>>]'), click('Alice', '[<<]'), click('Alice', '[<<]'),
      click('Alice', 'P10'),
    ]))
  })

  for (const mtype of [0, 1, 2, 3, 4]) {
    it(`MTYPE ${mtype}: sit, touch, choose`, async () => {
      same(await both({ card: twoSitterCard(`MTYPE ${mtype}`), sitters: 2 }, ['Alice', 'Bob'], [
        sit('Alice'), touch('Alice'), ...(mtype < 3 ? [click('Alice', 'Sit2')] : []), sit('Bob'), touch('Bob'), touch('Owner'),
      ]))
    })
  }

  for (const etype of [0, 1, 2]) {
    it(`ETYPE ${etype}: SYNC, then the partner leaves or picks a POSE`, async () => {
      same(await both({ card: twoSitterCard(`ETYPE ${etype}`), sitters: 2 }, ['Alice', 'Bob'], [
        sit('Alice'), sit('Bob'), click('Alice', 'Hug'), click('Bob', 'Sit3'), click('Alice', 'Hug'), stand('Bob'),
      ]))
    })
  }

  for (const sw of [0, 1, 2]) {
    it(`SWAP ${sw}: the [SWAP] button`, async () => {
      same(await both({ card: COUPLES.replace('SITTER 0', `SWAP ${sw}\nSITTER 0`), sitters: 2 }, ['Alice', 'Bob'], [
        sit('Alice'), sit('Bob'), click('Alice', 'Couples*'),
      ]))
    })
  }

  for (const am of [0, 1, 2, 3]) {
    it(`AMENU ${am}: the [ADJUST] button`, async () => {
      same(await both({ card: COUPLES.replace('SITTER 0', `AMENU ${am}\nSITTER 0`), sitters: 2 }, ['Alice'], [
        sit('Alice'), click('Alice', 'Singles*'),
      ]))
    })
  }

  it('TEXT, BRAND and SITTER names in the menu text', async () => {
    same(await both({ card: twoSitterCard('TEXT Hello\nWorld\nBRAND My Bench').replace('SITTER 0', 'SITTER 0|Lefty').replace('SITTER 1', 'SITTER 1|Righty'), sitters: 2 }, ['Alice', 'Bob'], [
      sit('Alice'), sit('Bob'), click('Bob', 'Sit3'),
    ]))
  })

  it('SET: each avatar goes to a set sitter', async () => {
    const card = twoSitterCard().replace('SITTER 1\n', 'SITTER 1\nSET 0\n')
    same(await both({ card, sitters: 2 }, ['Alice', 'Bob'], [sit('Alice'), sit('Bob'), stand('Alice'), sit('Carol')]))
  })

  it('sitting on a given prim (sit target per prim)', async () => {
    same(await both({ card: twoSitterCard(), sitters: 2 }, ['Alice', 'Bob'], [sit('Alice', 2), sit('Bob', 1), stand('Alice'), sit('Carol', 2)]))
  })

  it('more sitters than prims (WARN)', async () => {
    same(await both({ card: twoSitterCard(), sitters: 2, prims: 1 }, ['Alice', 'Bob'], [sit('Alice'), sit('Bob')]))
  })
})

describe('diff AVsitter2 vs LuaSitter2: personal [ADJUST] menu', () => {
  const card = twoSitterCard()
  it('position and rotation steps, [DEFAULT], [SAVE], another pose and back', async () => {
    same(await both({ card, sitters: 2 }, ['Alice', 'Bob'], [
      sit('Alice'), click('Alice', '[ADJUST]'),
      click('Alice', 'X+'), click('Alice', 'Z-'), click('Alice', '0.05m'), click('Alice', 'Y+'), click('Alice', '0.25m'), click('Alice', 'X-'),
      click('Alice', 'Position'), click('Alice', 'Z+'), click('Alice', '1°'), click('Alice', 'X+'),
      click('Alice', '[SAVE]'), click('Alice', '[BACK]'), click('Alice', 'Sit2'), click('Alice', 'Sit1'),
      click('Alice', '[ADJUST]'), click('Alice', '[DEFAULT]'), click('Alice', '[BACK]'),
    ]))
  })

  it('[ADJUST] with the adjuster present (owner and sitter)', async () => {
    same(await both({ card, sitters: 2, extras: ['adjuster'] }, ['Alice', 'Owner'], [
      sit('Alice'), click('Alice', '[ADJUST]'), sit('Owner'), click('Owner', '[ADJUST]'),
    ]))
  })

  it('ADJUST line buttons from another avatar than the sitter (AMENU 4 flag)', async () => {
    for (const am of [2, 6]) {
      same(await both({ card: `AMENU ${am}\nADJUST Extra|90310\n` + card, sitters: 2 }, ['Alice'], [
        sit('Alice'), click('Alice', '[ADJUST]'), click('Alice', 'Extra'),
      ]))
    }
  })
})

describe('diff AVsitter2 vs LuaSitter2: genders', () => {
  const card = `SITTER 0|Her|F
POSE Sit1|anim1
POSE SitF|animF|F
POSE SitM|animM|M
{Sit1}<0,0,0.5><0,0,0>
{SitF}<0,0,0.6><0,0,0>
{SitM}<0,0,0.7><0,0,0>
SITTER 1|Him|M
POSE Sit1|anim1
POSE SitM|animM|M
{Sit1}<1,0,0.5><0,0,0>
{SitM}<1,0,0.7><0,0,0>`
  it('a male sitter takes the M seat first and gets the M pose', async () => {
    same(await both({ card, sitters: 2 }, ['Alice', 'Bob'], [male('Bob'), sit('Bob'), sit('Alice'), stand('Bob'), stand('Alice'), sit('Alice')]))
  })
  it('one seat with M / F poses', async () => {
    same(await both({ card: card.split('SITTER 1')[0], sitters: 1 }, ['Alice', 'Bob'], [male('Bob'), sit('Bob'), stand('Bob'), sit('Alice')]))
  })
})

describe('diff AVsitter2 vs LuaSitter2: turned furniture, LROT, KFM', () => {
  for (const head of ['', 'LROT 1', 'KFM 1']) {
    it(`furniture turned 90°${head ? `, ${head}` : ''}: sit and move with the [ADJUST] arrows`, async () => {
      same(await both({ card: twoSitterCard(head), sitters: 2, turnZ: 90 }, ['Alice', 'Bob'], [
        sit('Alice'), sit('Bob', 2), click('Alice', '[ADJUST]'), click('Alice', 'X+'), click('Alice', 'Y-'), click('Alice', 'Position'),
        click('Alice', 'Z+'), click('Bob', 'Sit3'), click('Alice', '[DEFAULT]'),
      ]), ['sitting', 'dialogs', 'linked', 'chat', 'targets', 'calls'])
    })
  }
})

describe('diff AVsitter2 vs LuaSitter2: upstream races LuaSitter does not have', () => {
  it('stand in the same frame as a pose change: LuaSitter resets the seat to the first pose, AVsitter keeps the new one', async () => {
    // AVsitter: [AV]sitA resets to the first pose when the last sitter stands, then [AV]sitB's
    // 90055 for the pose chosen in the same frame arrives and sets it again: the next sitter
    // gets that pose (DFLT 1 says: the first pose). LuaSitter applies the choice at once, so
    // the reset comes last. Not a compatibility problem: the documented DFLT behaviour.
    const run = await both({ card: twoSitterCard(), sitters: 2 }, ['Alice'], [
      sit('Alice'), ['click Sit2 and stand in the same frame', (r) => {
        const a = r.av('Alice')
        r.f.script(r.f.lastDialog(a).script).answerDialog('Sit2', { name: a.name })
        r.f.stand(a)
      }], sit('Alice'),
    ])
    expect(run.av.at(-1)!.sitting['Alice']!.pos).toBe('<0,0,0.7>')
    expect(run.ls.at(-1)!.sitting['Alice']!.pos).toBe('<0,0,0.5>')
    expect(run.ls.at(-1)!.sitting['Alice']!.anims).toEqual(['anim1'])
  })
})

describe('diff AVsitter2 vs LuaSitter2: a controller using a sitter\'s menu', () => {
  for (const am of [2, 6]) {
    it(`AMENU ${am}: the owner controls Alice's menu: poses, [ADJUST], ADJUST buttons, BUTTON <C> / <S>`, async () => {
      const card = `AMENU ${am}\nADJUST Extra|90490\n` + twoSitterCard().replace('SYNC Hug|anim3\n', 'SYNC Hug|anim3\nBUTTON Ctl|90491|hi|<C>\nBUTTON Sit|90492|hi|<S>\nBUTTON Plain|90493\n')
      same(await both({ card, sitters: 2 }, ['Alice'], [
        sit('Alice'), plugin(90005, '', '<Owner>|<Alice>'), click('Owner', 'Sit2'), click('Owner', 'Ctl'),
        plugin(90005, '', '<Owner>|<Alice>'), click('Owner', 'Sit'), plugin(90005, '', '<Owner>|<Alice>'), click('Owner', 'Plain'),
        plugin(90005, '', '<Owner>|<Alice>'), click('Owner', '[ADJUST]'), click('Owner', 'Extra'),
      ]))
    })
  }
})
