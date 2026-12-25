// Hostile and malformed input: link message payloads, notecard lines, other owners' objects on every channel.
import { describe, it, expect } from 'vitest'
import { loadLinkset } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER, REGION } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'
import { errors, survive } from '../_helpers.js'
import { FULL, SESSION_CARD, SESSION_ANIMS, fullFurniture, owner, ANIMS, GOOD, ROBUST_SCRIPTS } from './_helpers.js'

describe('LuaSitter2 hostile link messages (a buggy or malicious LSL plugin)', () => {
  const NUMS = [20001, 20014, 20020, 90000, 90001, 90002, 90003, 90004, 90005, 90006, 90007, 90008, 90009, 90010, 90011,
    90012, 90013, 90014, 90015, 90016, 90017, 90018, 90020, 90021, 90022, 90030, 90032, 90033, 90045, 90050, 90051, 90055,
    90056, 90057, 90060, 90065, 90070, 90075, 90076, 90100, 90101, 90150, 90171, 90172, 90173, 90174, 90200, 90201, 90202,
    90203, 90205, 90206, 90207, 90208, 90209, 90210, 90211, 90220, 90230, 90231, 90240, 90241, 90242, 90250, 90298, 90299,
    90300, 90301, 90302, 90401, 90402, 90403, 90500]

  it('long strings, separators, Unicode, odd numbers and keys that are not keys cause no run-time error', async () => {
    const f = await fullFurniture()
    const a = f.avatar('A')
    f.sit(a)
    f.sit(f.avatar('B'))
    const ak = a.key
    const SEP = '�'
    const long = 'x'.repeat(1000)
    // numbers that read as small sitter numbers (large ones: the tests below)
    const odd = ['nan', 'inf', '-inf', '1e309', '-0', '1e9', '-99999', '0x', '+5', '1.5', '']
    const payloads: [string, string][] = [
      [long, long], ['|'.repeat(300), '|'.repeat(50)], [SEP.repeat(100), ak], ['a' + SEP + 'b|c' + SEP, ak + SEP + ak],
      ['😀'.repeat(100), '😀'], ['é'.repeat(50) + '|' + 'é'.repeat(50), ak], ['◆'.repeat(20), ak],
      ['Hug', ak.toUpperCase()], ['Hug', ' ' + ak + ' '], ['Hug', 'not-a-key'], ['Hug', '00000000-0000-0000-0000-00000000000g'],
      ...odd.map((n) => [n + '|' + n + '|' + n, n] as [string, string]),
      ...odd.map((n) => [n + '|Hug|' + ak, ak] as [string, string]),
      ['Hug|' + '|'.repeat(50), ak], ['0|' + long, ak], ['0|Hug|' + long, ak],
    ]
    for (const num of NUMS) {
      for (const [str, id] of payloads) {
        for (const s of Object.values(f.scripts)) s.fire('link_message', { sender_num: s.host.linkNumber, num, str, id })
        f.advance(50)
      }
    }
    f.settle(10_000)
    expect(errors(f)).toEqual([])
  }, 120_000)

  // BUG (medium; LuaSitter only): [LS]plugins pads its seat lists up to the sitter number it
  // gets: pad() in the FAVS module ([LS]plugins.luau:1304, used for 90030/90032/90045/90065/
  // 90070) and the SEQUENCE module's 90070 loop ([LS]plugins.luau:1155), and the merged
  // [LS]faces's setSitter for 90070. A sitter number of a few thousand, or an
  // avatar key in the number field (int() reads its leading digits: "12345678-..." is
  // 12345678; ~15% of keys start with 4+ digits), fills the memory and crashes the script
  // (rezless without the limit loops for minutes). Props, sequences and favourites (or faces
  // and cameras) stop until a reset. Upstream used llListReplaceList, which does not pad.
  // Fix: ignore sitter numbers >= the number of sit scripts (or > 255) in these handlers.
  // No compatibility impact ([LS]sit only sends real sitter numbers).
  for (const [script, num, str, id] of [
    ['[LS]plugins', 90030, '0', '12345678-1234-4234-8234-123456789abc'],
    ['[LS]plugins', 90065, '3000', '3000'],
    ['[LS]plugins', 90045, '12345678-1234-4234-8234-123456789abc', ''],
    ['[LS]faces', 90070, '12345678-1234-4234-8234-123456789abc', ''],
    ['[LS]faces', 90045, '3000|Hug', '3000'],
    ['[LS]faces', 90172, '12345678-1234-4234-8234-123456789abc', 'smile'],
  ] as const) {
    // fixed: [LS]plugins ignores sitter numbers above 255, [LS]faces those without a sit script
    it(`${script} survives ${num} with sitter number "${str.slice(0, 8)}" / "${id.slice(0, 8)}" (was: padded its seat list to that size)`, async () => {
      const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: FULL, prims: 2, notecards: { LSpos: SESSION_CARD }, animations: SESSION_ANIMS })
      f.start()
      const s = f.script(script)
      expect(survive(() => {
        s.fire('link_message', { sender_num: s.host.linkNumber, num, str, id })
        f.settle(2_000)
      })).toBe('')
      expect(s.crashed).toBe(false)
    })
  }

  it('the other scripts ignore huge sitter numbers and keys in number fields', async () => {
    const others = FULL.filter((n) => n !== '[LS]plugins' && n !== '[LS]faces')
    const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts: others, prims: 2, notecards: { LSpos: SESSION_CARD }, animations: SESSION_ANIMS })
    f.start()
    const key = '12345678-1234-4234-8234-123456789abc'
    const err = survive(() => {
      for (const num of [90030, 90032, 90045, 90065, 90070, 90000, 90005, 90100, 90101, 90008, 90020, 90200, 90220, 90401, 90402, 90403]) {
        for (const [str, id] of [[key, ''], ['3000', '3000'], ['0', key], ['2147483648', '2147483647'], ['0x7FFFFFFF', '99999999999999999999']]) {
          for (const s of Object.values(f.scripts)) s.fire('link_message', { sender_num: s.host.linkNumber, num, str, id })
          f.advance(50)
        }
      }
      f.settle(5_000)
    })
    expect(err).toBe('')
    expect(errors(f)).toEqual([])
  }, 60_000)
})

describe('LuaSitter2 pathological notecards', () => {
  it('BOM, CRLF, tabs, 1000-character lines, separators only and odd Unicode load without a run-time error', async () => {
    const bad = [
      '﻿MTYPE 0', 'SITTER 0|A\r', '\tPOSE Tab|anim1', 'POSE\tTabbed|anim1', 'SYNC Crlf|anim1\r', '{Crlf}<0,0,1><0,0,0>\r',
      'POSE ' + 'y'.repeat(1000) + '|anim1', '{' + 'y'.repeat(1000) + '}<0,0,1><0,0,0>', 'ANIM Crlf|' + 'smile|1|'.repeat(120),
      'CAMERA Crlf|' + '<1,2,3>|'.repeat(100), 'PROP Crlf|' + 'ball|'.repeat(200), '|'.repeat(1000), '◆'.repeat(300), '�'.repeat(300),
      '{}'.repeat(300), '<'.repeat(500), 'BUTTON ' + '😀'.repeat(200) + '|90200', 'MENU ' + 'é'.repeat(100), 'TEXT ' + '\\n'.repeat(400),
      'SEQUENCE ' + 'x'.repeat(500), 'ADJUST ' + 'a|90100|'.repeat(100), 'ROLES ' + 'D|S|'.repeat(200), 'SITTER 0|' + 'z'.repeat(500),
      'POSE Last|anim1', '{Last}<0,0,1><0,0,0>',
    ].join('\n')
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: [...FULL, 'LS-setup-checker'], prims: 2,
      notecards: { LSpos: bad, 'LSpos sitter 1': bad, '[LS]sequence_settings': bad, '[LS]Xcite_settings': bad, '[LS]chains_settings': bad },
      animations: ['anim1', 'smile'],
      objects: { ball: ['[LS]object'] },
    })
    const err = survive(() => {
      f.start()
      f.click(owner, 'NOTECARD')
      f.settle(5_000)
      const a = f.avatar('A')
      f.sit(a)
      f.sit(f.avatar('B'))
      f.touch(a)
      f.broadcast(90020, '', '')
      f.settle(10_000)
      f.stand(a)
      f.settle(3_000)
    })
    expect(err).toBe('')
    expect(errors(f)).toEqual([])
  }, 60_000)
})

describe('LuaSitter2 chat from another owner\'s object', () => {
  const STRANGER = '00000000-0000-0000-0000-0000000000b2'
  /** An object of another owner next to the furniture; the returned function makes it chat. */
  async function strangerObject(f: Furniture) {
    const l = await loadLinkset({
      world: f.world, region: REGION, owner: STRANGER, position: { x: 129, y: 128, z: 25 },
      prims: [{ name: 'Spoofer', scripts: [{ name: 'spoof', language: 'slua', source: { source: 'LLEvents:on("link_message", function(_s, num, str, _id) ll.Say(num, str) end)', filename: 'spoof.luau' } }] }],
    })
    const s = l.scripts['spoof']!
    s.start()
    return (channel: number, text: string) => {
      s.fire('link_message', { sender_num: 0, num: channel, str: text, id: '' })
      f.settle(1_000)
    }
  }

  async function withProp() {
    const f = await buildFurniture({
      sources: LS2_SCRIPTS, scripts: ['[LS]sit', '[LS]plugins', '[LS]chains'],
      notecards: { LSpos: 'SITTER 0\nPOSE Sit|anim1\nPOSE Ball|anim1\nPROP Ball|ball|G1|<0,0,1>|<0,0,0>\n{Sit}<0,0,0.5><0,0,0>' },
      animations: ['anim1'],
      objects: { ball: ['[LS]object'] },
    })
    f.start()
    const a = f.avatar('A')
    f.sit(a)
    f.click(a, 'Ball')
    f.settle(3_000)
    expect(f.rezzed().length).toBe(1)
    // the props' channel: one of 9000 values, open while props are out
    const channel = f.script('[LS]plugins').listens[0]!.channel
    return { f, channel, say: await strangerObject(f) }
  }

  // BUG (low; upstream has it too): the props' chat channel of [LS]plugins accepts SAVEPROP,
  // REZ, ATTACHED, DETACHED and DEREZ from any object ([LS]plugins.luau:758, no owner check;
  // upstream [AV]prop.lsl listen() the same). The channel is one of only 9000 (-1000 to
  // -9999) and open while a prop is out, so another resident's object can find it:
  // "SAVEPROP|0" moves the prop's saved position to that object (said in chat, used for the
  // next rez and written by DUMP), and "REZ|n" sends fake 90500 prop events (chains /
  // LockGuard plugins draw to the spoofer). Fix: ignore the message unless
  // ll.GetOwnerKey(id) == ll.GetOwner() (props rezzed by the furniture have its owner).
  // Compatibility: none for props rezzed by the furniture.
  it('SAVEPROP from another owner\'s object does not change the prop position (BUG: no owner check)', async () => {
    const { f, channel, say } = await withProp()
    say(channel, 'SAVEPROP|0')
    expect(f.script('[LS]plugins').chat.some((c) => c.text.startsWith('PROP Saved to memory'))).toBe(false)
  })

  it('REZ from another owner\'s object sends no 90500 prop event (BUG: no owner check)', async () => {
    const { f, channel, say } = await withProp()
    const before = f.linked().filter((m) => m.num === 90500).length
    say(channel, 'REZ|0')
    expect(f.linked().filter((m) => m.num === 90500).length).toBe(before)
  })

  it('the menu, adjuster and helper channels ignore another owner\'s object', async () => {
    const f = await fullFurniture()
    const say = await strangerObject(f)
    const a = f.avatar('A')
    f.sit(a)
    f.touch(a)
    const menu = f.lastDialog(a)
    const posesBefore = f.playing(a)
    const linkedBefore = f.linked().length
    // dialog answers and helper / adjuster commands on every channel a furniture script listens on
    const channels = new Set<number>([menu.channel])
    for (const s of Object.values(f.scripts)) for (const l of s.listens) channels.add(l.channel)
    for (const ch of channels) {
      for (const msg of ['Kiss', '[ADJUST]', '[SWAP]', 'Left', 'Right', '[STOP]', 'DONEA', 'cleanup', 'POS|0|<1,1,1>|<0,0,0,1>|0|' + a.key,
        'MENU|0|' + OWNER, 'ANIMA|' + a.key, 'GETUP', 'DUMP']) say(ch, msg)
    }
    f.settle(3_000)
    expect(f.playing(a)).toEqual(posesBefore)
    expect(Object.keys(f.scripts).filter((n) => !f.script(n).dead)).toEqual(FULL) // nothing removed itself ("cleanup")
    // no link message caused by the stranger's chat (a pose, a swap, a menu button, a helper move)
    expect(f.linked().slice(linkedBefore).filter((m) => [90000, 90030, 90100, 90101, 90075, 90076].includes(m.num))).toEqual([])
    expect(errors(f)).toEqual([])
  }, 60_000)
})

describe('LuaSitter2 robustness', () => {
  it('malformed lines of every command are read without a run-time error', async () => {
    const bad = [
      'SITTER', 'SITTER ', 'SITTER x', 'SITTER 0|', 'SITTER -1', 'SITTER 99', 'POSE', 'POSE |', 'POSE a|', 'POSE a|nope|x|nope2',
      'SYNC |', 'MENU', 'TOMENU |', 'BUTTON |', 'BUTTON x|abc', '{', '{}', '{a}<', '{nope}<1,2,3><4,5,6>', '}{',
      'ANIM |', 'ANIM a|x|y', 'ANIM a|1|x|', 'CAMERA a|<1|', 'PROP |', 'PROP1 a|b|c|<1>|<2>|x', 'MTYPE 99', 'ETYPE -5',
      'AMENU 7', 'KFM 9', 'TEXT |', 'ADJUST a|b|c', 'ROLES x|y', 'RLV x', 'TIMELOCK x|y', 'ONSIT x', 'COMMANDS x',
      'LMSOURCE x', 'SEQUENCE |', '◆', 'x◆POSE z|anim1', '|||', 'é', 'POSE ' + 'é'.repeat(40) + '|anim1', 'SYNC ' + 'x'.repeat(300) + '|anim1',
    ].join('\n')
    const good = 'SITTER 0|A\nPOSE p|anim1\n{p}<0,0,1><0,0,0>\nSITTER 1|B\nPOSE q|anim1'
    for (const card of [bad + '\n' + good, good + '\n' + bad]) {
      const f = await buildFurniture({
        sources: LS2_SCRIPTS,
        scripts: [...ROBUST_SCRIPTS, '[LS]adjuster', 'LS-setup-checker'],
        prims: 2,
        notecards: { LSpos: card, 'LSpos sitter 1': card, '[LS]Xcite_settings': bad },
        animations: ['anim1', 'smile'],
      })
      f.start()
      f.click(owner, 'NOTECARD')
      const a = f.avatar('Alice')
      const b = f.avatar('Bob')
      f.sit(a)
      f.sit(b)
      f.touch(a)
      f.broadcast(90020, '', '')
      f.settle(10_000)
      f.stand(a)
      f.settle(3_000)
      expect(errors(f)).toEqual([])
    }
  }, 60_000)

  it('malformed link messages 90000-90500 (as from a third-party LSL plugin) cause no run-time error', async () => {
    for (const seated of [false, true]) {
      const f = await buildFurniture({
        sources: LS2_SCRIPTS,
        scripts: ROBUST_SCRIPTS,
        prims: 2,
        notecards: { LSpos: GOOD, '[LS]Xcite_settings': 'Hug|0|1|0' },
        animations: ANIMS,
      })
      f.start()
      const alice = f.avatar('Alice')
      if (seated) f.sit(alice)
      const ak = alice.key
      const payloads: [string, string][] = [
        ['', ''], ['|', '|'], ['x', 'x'], ['0', ''], ['-1', '-1'], ['99', '99'], ['a|b|c|d|e|f|g|h|i|j', 'a|b|c'],
        ['Hug', ak], [ak, ak], ['0', ak], ['Hug', ak + '|' + ak], [ak + '|x', ''], ['Hug|' + ak, ak], ['', ak + '|' + ak + '|' + ak],
      ]
      for (let n = 90000; n <= 90500; n++) {
        for (const [str, id] of payloads) {
          for (const s of Object.values(f.scripts)) s.fire('link_message', { sender_num: s.host.linkNumber, num: n, str, id })
          f.advance(20)
        }
      }
      f.settle(5_000)
      expect(errors(f)).toEqual([])
    }
  }, 120_000)
})
