// AVsitter2 against LuaSitter2 (see _diff.ts): link messages from and to LSL plugins, props, faces, camera, sequences.
import { describe, it, expect } from 'vitest'
import { both, same, sit, stand, click, touch, plugin, wait, twoSitterCard, type Snapshot, type Step } from './_diff.js'

describe('diff AVsitter2 vs LuaSitter2: link messages from a plugin', () => {
  // sitter 0: Sit1, Sit2, Hug and a submenu More (Sub1); sitter 1: Sit1, Sit3, Hug
  const card = twoSitterCard().replace('SYNC Hug|anim3\n', 'SYNC Hug|anim3\nTOMENU More\nMENU More\nPOSE Sub1|anim6\n')

  const seated: Step[] = [sit('Alice'), sit('Bob')]
  const cases: [string, Step[]][] = [
    ['90000 pose for everyone (""), POSE then SYNC', [plugin(90000, 'Sit1', ''), plugin(90000, 'Hug', '')]],
    ['90000 pose by sitter number', [plugin(90000, 'Sit3', '1'), plugin(90000, 'Sit2', '0'), plugin(90000, 'Sit2', '1')]],
    ['90000 pose by avatar key', [plugin(90000, 'Sit2', '<Alice>'), plugin(90000, 'Hug', '<Bob>')]],
    ['90000 with a non-key, non-number id', [plugin(90000, 'Sit2', 'hello')]],
    ['90000 unknown pose and empty pose name', [plugin(90000, 'Nope', ''), plugin(90000, '', '0')]],
    ['90003 and 90010', [plugin(90003, 'Sit2', '0'), plugin(90010, 'Hug', '1')]],
    ['90008 SYNC to one sitter plays for all', [plugin(90008, 'Hug', '0'), plugin(90008, 'Sit2', '0')]],
    ['90005 menu to a sitter, to a TOMENU, with controller', [plugin(90005, '', '<Alice>'), plugin(90005, 'More', '<Bob>'), plugin(90005, '', '<Bob>|<Alice>')]],
    ['90004 back to the top menu', [click('Alice', 'More*'), plugin(90004, '', '<Alice>')]],
    ['90030 swap sitters 0 and 1', [plugin(90030, '0', '1')]],
    ['90030 swap with an empty seat', [stand('Bob'), plugin(90030, '0', '1')]],
    ['90033 then a menu answer', [plugin(90033, '', ''), click('Alice', 'Sit2')]],
    ['90001 / 90002 overlay animations', [plugin(90001, 'anim6', '<Alice>'), plugin(90002, 'anim6', '<Alice>')]],
    ['90101 [ADJUST] chosen for a sitter', [plugin(90101, '0|[ADJUST]|<Alice>', '<Alice>')]],
    ['90101 Harder / Softer', [plugin(90101, '0|Harder >>|<Alice>', '<Alice>'), plugin(90101, '0|<< Softer|<Alice>', '<Alice>')]],
    ['90202 RLV present: [STOP] / Control... in the menu', [plugin(90202, '1', ''), touch('Alice'), plugin(90201, '', ''), touch('Alice')]],
  ]
  for (const [label, steps] of cases) {
    it(label, async () => {
      same(await both({ card, sitters: 2 }, ['Alice', 'Bob'], [...seated, ...steps]))
    })
  }
})

describe('diff AVsitter2 vs LuaSitter2: plugins', () => {
  const card = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
SYNC Hug|anim3
ANIM Sit2|express_smile|2|express_wink_emote|1
ANIM Hug|express_kiss|-
CAMERA DEFAULT|<-0.5,-2.5,1.5>|<0,-1.5,1>
CAMERA Sit2|<0.1,-1.6,3.3>|<0.1,-1.2,2.4>
PROP Sit2|ball|G1|<0,0,1>|<0,0,45>
PROP1 Hug|ball|G2|<0,0,1>|<0,0,0>|chest
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,0>
{Hug}<0,0,0.7><0,0,0>
SITTER 1
POSE Sit1|anim1
SYNC Hug|anim4
ANIM Hug|express_smile|3
{Sit1}<1,0,0.5><0,0,0>
{Hug}<1,0,0.7><0,0,0>`
  it('faces: ANIM expressions on pose changes', async () => {
    same(await both({ card, sitters: 2, extras: ['faces'] }, ['Alice', 'Bob'], [
      sit('Alice'), click('Alice', 'Sit2'), wait(5_000), sit('Bob'), click('Alice', 'Hug'), wait(5_000), click('Alice', 'Sit1'), stand('Alice'),
    ]), ['sitting', 'dialogs', 'linked', 'chat', 'calls'])
  })
  it('camera: CAMERA lines per pose', async () => {
    same(await both({ card, sitters: 1, extras: ['camera'] }, ['Alice'], [
      sit('Alice'), click('Alice', 'Sit2'), click('Alice', 'Sit1'), stand('Alice'),
    ]), ['sitting', 'dialogs', 'linked', 'chat', 'calls'])
  })
  it('props: PROP rezzed and removed with the pose', async () => {
    same(await both({ card, sitters: 1, extras: ['prop'], props: ['ball'] }, ['Alice'], [
      sit('Alice'), click('Alice', 'Sit2'), click('Alice', 'Sit1'), click('Alice', 'Sit2'), stand('Alice'),
    ]))
  })
  it('sequence: [AV]sequence_settings PLAY / WAIT / SAY / LOOP', async () => {
    const seqCard = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
SEQUENCE Show
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,0>`
    const settings = `SEQUENCE Show
PLAY Sit2
SAY /0 starts
WAIT 3
PLAY Sit1
WHISPER /0 goes on
WAIT 3
LOOP`
    same(await both({ card: seqCard, sitters: 1, extras: ['sequence'], notecards: { '[AV]sequence_settings': settings } }, ['Alice'], [
      sit('Alice'), click('Alice', 'Show'), wait(2_000), wait(4_000), wait(4_000), touch('Alice'), stand('Alice'),
    ]))
  })
})

// ---------------------------------------------------------------------------
// Incompatibilities found (it.fails: the test asserts AVsitter's behaviour)
// ---------------------------------------------------------------------------
describe('DIFF AVsitter2 vs LuaSitter2', () => {
  const linkedOf = (s: Snapshot[], num: number) => s.flatMap((x) => x.rawLinked.filter((l) => l.includes(`: ${num}|`)))

  // FIXED: vstr() writes list elements as LSL does (ll.DumpList2String).
  // Was DIFF: vectors in 90055 (and 90056, 90022 DUMP lines) are written with 5 decimals.
  // AVsitter: [AV]sitB builds the 90055 payload with llDumpList2String of list elements, and a
  //   vector taken from a list is written with 6 decimals: "<0.123456, 0.000000, 0.500000>".
  // LuaSitter: [LS]sit.luau:161 vstr() writes string.format("<%.5f, ...>"), the format of a
  //   (string) cast: "<0.12346, 0.00000, 0.50000>" (used by send_anim_info :768, dump :1074).
  // Severity: low. LSL plugins and [AV]adjuster read it back with a (vector) cast and get the
  //   same vector to 1e-5 m; only a plugin comparing the text, or a DUMP of a position with more
  //   than 5 decimals (moved by the adjuster's helper), sees a difference.
  // Fix: vstr with "%.6f" (what upstream sends); no compatibility impact (LSL reads both).
  it('90055 carries vectors with 6 decimals, as AVsitter (regression: 5 decimals)', async () => {
    const run = await both({ card: 'SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0.123456,0,0.5><0,0,12.345678>' }, ['Alice'], [sit('Alice')])
    expect(linkedOf(run.ls, 90055)).toEqual(linkedOf(run.av, 90055))
  })

  // FIXED: POS_LIST / ROT_LIST hold the number 0 for such a pose, sent as "0".
  // Was DIFF: 90055 for a pose without a {position} line.
  // AVsitter: [AV]sitB stores the integers 0, 0 in POS_ROT_LIST for a pose without a position
  //   line ([AV]sitB.lsl:558 llListInsertList(POS_ROT_LIST, [0, 0], ...)) and sends "...|0|0|1|0".
  // LuaSitter: [LS]sit.luau:766-769 sends "<0.00000, 0.00000, 0.00000>|<0.00000, ...>".
  // Severity: low: (vector)"0" is ZERO_VECTOR in LSL, so [AV]adjuster and plugins that cast get
  //   the same; a plugin testing the text ("0") would not.
  // Fix: send "0" for a ZERO_VECTOR that was never set (keep a flag per pose); no other impact.
  it('90055 for a pose without a position line sends 0|0, as AVsitter (regression: zero vectors)', async () => {
    const run = await both({ card: 'SITTER 0\nPOSE Sit1|anim1\nPOSE Sit2|anim2\n{Sit2}<0,0,0.5><0,0,0>' }, ['Alice'], [sit('Alice')])
    expect(linkedOf(run.ls, 90055).map((l) => l.split('|').slice(3, 5))).toEqual(linkedOf(run.av, 90055).map((l) => l.split('|').slice(3, 5)))
  })

  // FIXED for the swap: field 4 lists the seats' coming avatars (COMING) too.
  // The ETYPE 2 case is still open (see its test).
  // Was DIFF: the SITTERS field of 90045 is a frame older after a swap or an ETYPE 2 unsit.
  // AVsitter: the pose is applied in [AV]sitA after the 90055 round trip from [AV]sitB, a frame
  //   later, so the 90045 it sends lists the other sitters' changes of the same frame
  //   ("<Bob>@<Alice>" after a swap; "@<Bob>" after ETYPE 2 unseated Alice).
  // LuaSitter: [LS]sit.luau:692-696 sends 90045 in the frame of the 90030 / menu choice, before
  //   the other [LS]sit's 90070 (swap) or the unsit (ETYPE 2) is known: "<Bob>@" and "<Alice>@<Bob>".
  // Severity: low. [AV]root-RLV / [LS]root-RLV take SITTERS from the last 90045; after a swap the
  //   second sitter's 90045 comes last and is complete. A plugin reading SITTERS from the first
  //   90045 after a swap sees an empty seat.
  // Fix: send 90045 one frame later (a 0-second LLTimers:once), as the sitA/sitB hop did.
  it('90045 SITTERS after a [SWAP] lists both sitters, as AVsitter (regression: one frame older)', async () => {
    const run = await both({ card: twoSitterCard(), sitters: 2 }, ['Alice', 'Bob'], [sit('Alice'), sit('Bob'), click('Alice', '[SWAP]')])
    expect(linkedOf(run.ls, 90045)).toEqual(linkedOf(run.av, 90045))
  })
  it.fails('90045 SITTERS after ETYPE 2 unseats the SYNC partner, as AVsitter (DIFF: one frame older)', async () => {
    const run = await both({ card: twoSitterCard('ETYPE 2'), sitters: 2 }, ['Alice', 'Bob'], [
      sit('Alice'), sit('Bob'), click('Alice', 'Hug'), click('Bob', 'Sit3'),
    ])
    expect(linkedOf(run.ls, 90045)).toEqual(linkedOf(run.av, 90045))
  })

  // FIXED for 90000 / 90045 (string.sub); the menu button stays "P:" on purpose
  // (an empty label makes llDialog refuse the whole menu).
  // Was DIFF: a POSE line with an empty name ("POSE |anim1").
  // AVsitter: the menu item is "P:"; [AV]sitA.lsl:1110 llGetSubString("P:", 2, 99999) is "", so
  //   90000 / 90045 name the pose "" and the menu button is "" (llDialog refuses the menu:
  //   "all buttons must have label strings").
  // LuaSitter: [LS]sit.luau:686, :962 (and :1683, :2134; [LS]adjuster.luau:755) use
  //   ll.GetSubString(name, 3, -1). For "P:" the start (3) is past the end (2), and LSL's
  //   start > end rule returns the whole string: the pose is named "P:" in 90000 / 90045 and the
  //   button reads "P:" (the menu shows).
  // Severity: low (a malformed notecard line). The menu working is arguably better, but plugins
  //   get the pose name "P:" instead of "".
  // Fix: string.sub(name, 3) or a length check (the AGENTS.md warning about 99999 vs -1).
  it('a POSE line with an empty name: 90000 sends "", as AVsitter (regression: "P:")', async () => {
    const run = await both({ card: 'SITTER 0\nPOSE |anim1\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>' }, ['Alice'], [sit('Alice')])
    expect(linkedOf(run.ls, 90000)).toEqual(linkedOf(run.av, 90000))
  })
})
