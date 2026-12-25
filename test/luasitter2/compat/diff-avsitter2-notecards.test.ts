// AVsitter2 against LuaSitter2 (see _diff.ts): notecard edge cases, vectors, DUMP.
import { describe, it, expect } from 'vitest'
import { OWNER } from '../../helpers/furniture.js'
import { both, same, sit, stand, click, touch, wait, twoSitterCard, type Step } from './_diff.js'

describe('diff AVsitter2 vs LuaSitter2: notecard edge cases', () => {
  const cases: [string, string, number, Step[]][] = [
    ['comments, blank lines and odd whitespace', `# a comment
// another
   SITTER 0
POSE   Sit1  |  anim1
POSE Sit2 |anim2|
  {Sit1} < 0 , 0 , 0.5 > < 0 , 0 , 10 >
{ Sit2 }<0,0,0.7><0,0,90>   // note
`, 1, [sit('Alice'), click('Alice', 'Sit2')]],
    ['◆ pasted DUMP lines', `◆SITTER 0
◆POSE Sit1|anim1
◆POSE Sit2|anim2
[12:00] Object: ◆{Sit1}<0,0,0.5><0,0,0>
[12:00] Object: ◆{Sit2}<0,0,0.7><0,0,90>`, 1, [sit('Alice'), click('Alice', 'Sit2')]],
    ['Unicode pose names', `SITTER 0
POSE 座る|anim1
POSE Сидеть|anim2
POSE 💺 Seat|anim3
{座る}<0,0,0.5><0,0,0>
{Сидеть}<0,0,0.6><0,0,0>
{💺 Seat}<0,0,0.7><0,0,0>`, 1, [sit('Alice'), click('Alice', 'Сидеть'), click('Alice', '💺 Seat')]],
    // (a POSE line with an empty name has its own test below)
    ['empty values and lines without a space', `SITTER
POSE
POSE Sit1|anim1
POSE Sit2|
MTYPE
TEXT
BRAND
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6>
{}<1,1,1><0,0,0>`, 1, [sit('Alice'), touch('Alice')]],
    ['a command with only a space after it', `SITTER 0
TEXT 
BRAND 
SWAP 
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,0>`, 1, [sit('Alice'), click('Alice', 'Sit2')]],
    ['duplicate pose names and duplicate {positions}', `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
POSE Sit1|anim3
{Sit1}<0,0,0.5><0,0,0>
{Sit1}<0,0,0.9><0,0,0>
{Sit2}<0,0,0.6><0,0,0>`, 1, [sit('Alice'), click('Alice', 'Sit2'), click('Alice', 'Sit1')]],
    ['animation sequences in a POSE line', `SITTER 0
POSE Seq|anim1|anim2|anim3
POSE Two|anim4|anim5
{Seq}<0,0,0.5><0,0,0>
{Two}<0,0,0.5><0,0,0>`, 1, [sit('Alice'), wait(10_000), click('Alice', 'Two'), wait(5_000)]],
    ['long pose and menu names (over 23 characters)', `SITTER 0
POSE Abcdefghijklmnopqrstuvwxyz|anim1
TOMENU Abcdefghijklmnopqrstuvwxyz
MENU Abcdefghijklmnopqrstuvwxyz
POSE Inner|anim2
{Abcdefghijklmnopqrstuvw}<0,0,0.5><0,0,0>
{Inner}<0,0,0.6><0,0,0>`, 1, [sit('Alice'), click('Alice', 'Abcdefghijklmnopqrstuvw*')]],
    ['position lines before the POSE lines, and in another sitter', `SITTER 0
{Sit1}<0,0,0.5><0,0,0>
POSE Sit1|anim1
POSE Sit2|anim2
SITTER 1
POSE Sit1|anim1
{Sit2}<0,0,0.6><0,0,0>`, 2, [sit('Alice'), click('Alice', 'Sit2'), sit('Bob')]],
    ['menu-only BUTTONs and BUTTON variants', `SITTER 0
POSE Sit1|anim1
BUTTON Plain
BUTTON Num|90100
BUTTON Msg|90101|hello
BUTTON Who|90102|hi|<C>
BUTTON Me|90103|hi|<S>
BUTTON Key|90104|hi|00000000-0000-0000-0000-00000000beef
BUTTON |90105
SEQUENCE Seq1
{Sit1}<0,0,0.5><0,0,0>`, 1, [sit('Alice'), ...['Plain', 'Num', 'Msg', 'Who', 'Me', 'Key', ' ', 'Seq1'].flatMap((b) => [touch('Alice'), click('Alice', b)])]],
    ['gender POSE M / F lines', `SITTER 0|Her|F
POSE Sit1|anim1
POSE SitF|animF|F
POSE SitM|animM|M
{Sit1}<0,0,0.5><0,0,0>
{SitF}<0,0,0.6><0,0,0>
{SitM}<0,0,0.7><0,0,0>`, 1, [sit('Alice'), stand('Alice'), sit('Bob')]],
    ['DFLT 0: no default pose on sit', `DFLT 0
SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,0>`, 1, [sit('Alice'), click('Alice', 'Sit2'), stand('Alice'), sit('Alice')]],
    ['SELECT and ONSIT ASK', `SELECT 1
ONSIT ASK
SWAP 2
SITTER 0
POSE Sit1|anim1
SITTER 1
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>`, 2, [sit('Alice'), sit('Bob')]],
    ['ADJUST line: extra [ADJUST] menu buttons', `ADJUST Button1|90300|Button2|90301
SITTER 0
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>`, 1, [sit('Alice'), click('Alice', '[ADJUST]'), click('Alice', 'Button1')]],
    ['V submenu (softer / harder) and A / S submenus', `SWAP 0
AMENU 0
SITTER 0
TOMENU Vmenu
MENU Vmenu|VAS
POSE Sit1|anim1
SITTER 1
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>`, 2, [sit('Alice'), sit('Bob'), click('Alice', 'Vmenu*'), click('Alice', 'Harder >>'), click('Alice', '<< Softer')]],
  ]
  for (const [label, card, sitters, steps] of cases) {
    it(label, async () => {
      same(await both({ card, sitters }, ['Alice', 'Bob'], steps))
    })
  }
})

describe('diff AVsitter2 vs LuaSitter2: more notecard edge cases', () => {
  const cases: [string, string, number, Step[]][] = [
    // (a number followed by other text inside a vector has its own DIFF test below)
    ['malformed position vectors', `SITTER 0
POSE A|anim1
POSE B|anim2
POSE C|anim3
POSE D|anim4
POSE E|anim5
POSE F|anim6
{A}<0,0,0.5
{B}<0,0,0.6><0,0,45>
{C}<0;0;0.7><0,0,10>
{D}<,,0.8><,,20>
{E}<0,0,0.9,1><0,0,30,1>
{F}\t<0,\t0,\t1.1>\t<0,0,40>`, 1, [sit('Alice'), ...['B', 'C', 'D', 'E', 'F', 'A'].map((b) => click('Alice', b))]],
    ['SITTER sections out of order and repeated', `SITTER 1
POSE Right|anim2
{Right}<1,0,0.5><0,0,0>
SITTER 0
POSE Left|anim1
{Left}<0,0,0.5><0,0,0>
SITTER 1
POSE Right2|anim3
{Right2}<1,0,0.7><0,0,0>`, 2, [sit('Alice'), sit('Bob'), click('Bob', 'Right2')]],
    ['spaces around | and in SITTER lines, tabs in names', `SITTER 0 | Lefty | F
POSE  Sit One  |  anim1  |  anim2
POSE Sit\tTwo|anim2
{Sit One}<0,0,0.5><0,0,0>
{Sit\tTwo}<0,0,0.6><0,0,0>`, 1, [sit('Alice'), click('Alice', 'Sit\tTwo'), wait(5_000)]],
    ['lower-case and unknown commands are ignored', `SITTER 0
pose Low|anim2
POSE Sit1|anim1
POSES Typo|anim2
Pose Mixed|anim3
{Sit1}<0,0,0.5><0,0,0>`, 1, [sit('Alice'), touch('Alice')]],
    ['TEXT with \\n, a long BRAND and a BRAND with |', `TEXT First line\\nSecond line\\n
BRAND My | Brand
SITTER 0
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>`, 1, [sit('Alice')]],
  ]
  for (const [label, card, sitters, steps] of cases) {
    it(label, async () => {
      same(await both({ card, sitters }, ['Alice', 'Bob'], steps))
    })
  }
})

describe('diff AVsitter2 vs LuaSitter2: vectors in PROP and CAMERA lines', () => {
  const card = (props: string, cams: string) => `SITTER 0
POSE Sit1|anim1
POSE P1|anim2
POSE P2|anim3
POSE P3|anim4
POSE P4|anim5
{Sit1}<0,0,0.5><0,0,0>
${props}
${cams}`
  // (a number followed by other text inside a vector has its own DIFF test)
  it('PROP lines as the docs and DUMP write them, and with small slips', async () => {
    same(await both({
      card: card(`PROP P1|ball|G1|<0.000004, 0.003191, 0.204285>|<180.000000, 0.000000, 0.000000>|
PROP P2|ball|G1|<0.5,0,1> |<0,0,90>
PROP P3|ball|G1|<0.5,0,1|<0,0,0,1>
PROP P4|ball|G1|<0.5,0,1.25>|<0,0,45>`, ''), extras: ['prop'], props: ['ball'],
    }, ['Alice'], [sit('Alice'), click('Alice', 'P1'), click('Alice', 'P2'), click('Alice', 'P3'), click('Alice', 'P4')]))
  })
  it('CAMERA lines as the docs write them, and with small slips', async () => {
    same(await both({
      card: card('', `CAMERA P1|<-0.02579, -2.34928, 1.61621>|<-0.00772, -1.49104, 1.10328>
CAMERA P2|<0.1,-1.6,3.3> | <0.1,-1.2,2.4>
CAMERA P3|<0.1,-1.6,3.3>|<0.1,-1.2,2.4>`), extras: ['camera'],
    }, ['Alice'], [sit('Alice'), click('Alice', 'P1'), stand('Alice'), sit('Alice'), click('Alice', 'P2'), stand('Alice'), sit('Alice'), click('Alice', 'P3'), stand('Alice'), sit('Alice')]),
    ['sitting', 'dialogs', 'linked', 'chat', 'calls'])
  })
})

describe('diff AVsitter2 vs LuaSitter2: DUMP with the adjuster', () => {
  const dump = (who = 'Owner'): Step => [`${who} DUMP`, (r) => {
    const k = r.av(who).key
    r.f.broadcast(90101, `0|[DUMP]|${k}`, k)
    r.f.settle(60_000)
  }]
  const cards: [string, string, number][] = [
    ['two sitters, SYNC, menus, buttons', `MTYPE 1
ETYPE 2
SWAP 1
TEXT Line1\\nLine2
ADJUST Lights|90400
SELECT 1
AMENU 1
HELPER 0
SITTER 0|Her|F
TOMENU Sitting
MENU Sitting
POSE Sit1|anim1
POSE Seq|anim1|anim2
SYNC Hug|anim3
BUTTON Lamp|90400|on|<S>
SEQUENCE Show
{Sit1}<0.123456,-1.5,0.25><10.4,-20,359.99>
{Seq}<10.55,-10.55,0.35><45.05,-0.45,0.35>
{Hug}<123.4565,12.345,-0.0005><0,90,10.55>
SITTER 1|Him|M
POSE Sit1|anim1
SYNC Hug|anim4
{Sit1}<0,0,0.5><0,0,0>
{Hug}<0,0,0.5><0,0,180>`, 2],
    ['one sitter, defaults', twoSitterCard().split('SITTER 1')[0]!, 1],
  ]
  for (const [label, card, sitters] of cards) {
    it(`DUMP: ${label}`, async () => {
      const run = await both({ card, sitters, extras: ['adjuster'] }, ['Owner'], [dump()])
      // DUMP is chat only in LuaSitter (no web settings copy): that line is not compared
      for (const s of [...run.av, ...run.ls]) {
        s.chat = s.chat.filter((c) => !c.includes('Settings copy:'))
        s.rawChat = s.rawChat.filter((c) => !c.includes('Settings copy:'))
      }
      // the positions as AVsitter's FormatFloat writes them (10.55 -> "10.6" for a rotation)
      if (label.startsWith('two sitters')) expect(run.av.at(-1)!.rawChat.join('\n')).toContain('{Seq}<10.55,-10.55,0.35><45.1,-0.5,0.4>')
      same(run, ['chat', 'rawChat'])
    })
  }
})

describe('diff AVsitter2 vs LuaSitter2: DUMP through the plugins', () => {
  it('DUMP with faces, camera and props (DUMP chain 90020 / 90021 / 90022)', async () => {
    const card = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
ANIM Sit2|express_smile|2
CAMERA Sit2|<0.1,-1.6,3.3>|<0.1,-1.2,2.4>
PROP Sit2|ball|G1|<0,0,1>|<0,0,45>
PROP1 Sit1|ball|G2|<10.55,-0.35,123.4565>|<45.05,0,0.45>|chest
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,0>`
    const run = await both({ card, sitters: 1, extras: ['adjuster', 'faces', 'camera', 'prop'], props: ['ball'] }, ['Owner'], [
      ['Owner DUMP', (r) => { r.f.broadcast(90101, `0|[DUMP]|${OWNER}`, OWNER); r.f.settle(60_000) }],
    ])
    for (const s of [...run.av, ...run.ls]) {
      s.chat = s.chat.filter((c) => !c.includes('Settings copy:'))
      s.rawChat = s.rawChat.filter((c) => !c.includes('Settings copy:'))
    }
    // PROP vectors come from a list in [AV]prop: 6 decimals, 7 significant digits
    expect(run.av.at(-1)!.rawChat.join('\n')).toContain('PROP1 Sit1|ball|G2|<10.550000, -0.350000, 123.456500>|<45.050000, 0.000000, 0.450000>|chest')
    same(run, ['chat', 'rawChat'])
  })
})

describe('DIFF AVsitter2 vs LuaSitter2: odd position, PROP and CAMERA lines', () => {
  // FIXED in [LS]sit, [LS]adjuster and [LS]helperscript (toVec / vec read the
  // leading number of each component). PROP / CAMERA lines: see their tests.
  // DIFF: a vector whose number is followed by other text ("<0,0,0.6x>", "<0,0,45deg>").
  // AVsitter: LSL's (vector) cast reads each number as far as it goes (like sscanf "%f"), so
  //   "<0,0,0.6x>" is <0,0,0.6>, "<0,0,45deg>" is <0,0,45>.
  // LuaSitter: the number of each component must be the whole text:
  //   [LS]sit.luau:137 toVec() -> tonumber("0.6x") is nil -> ZERO_VECTOR (position lines);
  //   [LS]plugins.luau:102 vec() and [LS]camera.luau:98 vec() use tovector() only -> ZERO_VECTOR
  //   (PROP and CAMERA lines). [LS]adjuster.luau:97 and [LS]helperscript.luau:54 have the same vec().
  // Severity: low to medium. A notecard with such a slip (typo, unit, stray character) works
  //   in AVsitter but in LuaSitter the sitter sits at the prim centre / the prop rezzes at the
  //   root / the camera looks at the region origin. Existing furniture can have such lines.
  // Fix: read each component with the leading-number rule (the num() helper in [LS]sit does
  //   this), in one shared toVec used by every vec(); no impact on well-formed vectors.
  it('position line "<0,0,0.6x><0,0,45deg>" places the sitter as AVsitter does (regression: at the centre)', async () => {
    same(await both({ card: 'SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.6x><0,0,45deg>' }, ['Alice'], [sit('Alice')]), ['sitting'])
  })
  // FIXED: [LS]plugins and [LS]camera read vectors with the same toVec as [LS]sit.
  it('"{" and "{}" lines do not place a pose without a name', async () => {
    same(await both({ card: 'SITTER 0\nPOSE |anim1\n{\n{}<0,0,0.9><0,0,90>' }, ['Alice'], [sit('Alice')]), ['sitting'])
  })
  it('PROP line with "<0.5,0,1.25x>" rezzes the prop where AVsitter does', async () => {
    same(await both({
      card: 'SITTER 0\nPOSE Sit1|anim1\nPOSE P1|anim2\n{Sit1}<0,0,0.5><0,0,0>\nPROP P1|ball|G1|<0.5,0,1.25x>|<0,0,45>', extras: ['prop'], props: ['ball'],
    }, ['Alice'], [sit('Alice'), click('Alice', 'P1')]), ['props'])
  })
  it('CAMERA line with "<0.1,-1.6,3.3x>" sets the camera as AVsitter does', async () => {
    same(await both({
      card: 'SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>\nCAMERA Sit1|<0.1,-1.6,3.3>|<0.1,-1.2,2.4x>', extras: ['camera'],
    }, ['Alice'], [sit('Alice'), stand('Alice'), sit('Alice')]), ['calls'])
  })
})
