// Floats as text: the original AVsitter2 LSL against the LuaSitter2 code that replaces it, on a
// sweep of values (test/helpers/float-format.ts). LSL's (string)float in Second Life (Mono)
// rounds to 7 significant digits before it writes 6 decimals (5 in a vector or rotation);
// string.format("%.6f") does not, so the ports wrote some DUMP lines and messages differently
// (FormatFloat(10.55, 1) was "10.5" instead of "10.6"). Every copy of the Mono formatting
// helper is checked, since the scripts are standalone. The DUMP differential tests
// (diff-avsitter2-notecards.test.ts) compare the same through the whole scripts.
import { describe, it, expect } from 'vitest'
import { LS2, REPO } from '../../helpers/furniture.js'
import { VALUES, lslLines, luauLines, luauFn, lslFn, mismatches } from '../../helpers/float-format.js'

const AV2 = REPO + 'Archive (Original AVSitter Source)/AVsitter2/'
const ADJUSTER = LS2 + '[LS]adjuster.luau'
const TOOLS = LS2 + 'Utilities/LS-notecard-tools.luau'

/** What LSL's casts write for each value: (string)float, (string)vector, (string)rotation, a vector from a list. */
const CASTS = '(string)f + "|" + (string)<f, -f, f * 0.5> + "|" + (string)<f, 1.0, -f, f> + "|" + llList2String([<f, -f, 0.0>], 0)'

/** The same with a script's monoStr(f, d) (and its vector formatter, if it has one). */
function monoCasts(mono: string, vec = (v: string) => `"<" .. ${mono}((${v}).x, 5) .. ", " .. ${mono}((${v}).y, 5) .. ", " .. ${mono}((${v}).z, 5) .. ">"`): string {
  return `${mono}(f, 6) .. "|" .. ${vec('vector(f, -f, f * 0.5)')} .. "|<" .. ${mono}(f, 5) .. ", 1.00000, " .. ${mono}(-f, 5) .. ", " .. ${mono}(f, 5) .. ">|<" .. ${mono}(f, 6) .. ", " .. ${mono}(-f, 6) .. ", 0.000000>"`
}

describe('floats as text: LuaSitter2 = AVsitter2 (LSL (string) casts in Second Life)', () => {
  it(`the sweep has ${VALUES.length} values, the special ones included`, () => {
    expect(VALUES.length).toBeGreaterThan(600)
    for (const v of [10.55, -10.55, 45.05, 0.35, 1e-7, 1e6, 1e7, 123456.75]) expect(VALUES).toContain(Math.fround(v))
    expect(VALUES.some((v) => Object.is(v, -0))).toBe(true)
  })

  it('LSL itself (rezless = Second Life): 7 significant digits, then 6 or 5 decimals', async () => {
    const said = await lslLines('', CASTS, [10.55, 45.05, 123456.75, 1e7, 1e-7, -1e-7, -0])
    expect(said).toEqual([
      '10.550000|<10.55000, -10.55000, 5.27500>|<10.55000, 1.00000, -10.55000, 10.55000>|<10.550000, -10.550000, 0.000000>',
      '45.050000|<45.05000, -45.05000, 22.52500>|<45.05000, 1.00000, -45.05000, 45.05000>|<45.050000, -45.050000, 0.000000>',
      '123456.800000|<123456.80000, -123456.80000, 61728.38000>|<123456.80000, 1.00000, -123456.80000, 123456.80000>|<123456.800000, -123456.800000, 0.000000>',
      '10000000.000000|<10000000.00000, -10000000.00000, 5000000.00000>|<10000000.00000, 1.00000, -10000000.00000, 10000000.00000>|<10000000.000000, -10000000.000000, 0.000000>',
      '0.000000|<0.00000, 0.00000, 0.00000>|<0.00000, 1.00000, 0.00000, 0.00000>|<0.000000, 0.000000, 0.000000>',
      '0.000000|<0.00000, 0.00000, 0.00000>|<0.00000, 1.00000, 0.00000, 0.00000>|<0.000000, 0.000000, 0.000000>',
      '-0.000000|<-0.00000, 0.00000, -0.00000>|<-0.00000, 1.00000, 0.00000, -0.00000>|<-0.000000, 0.000000, 0.000000>',
    ])
    // and in AVsitter's FormatFloat (as measured in-world)
    const ff = await lslLines(lslFn(AV2 + '[AV]adjuster.lsl', 'string FormatFloat(float f, integer num_decimals)'),
      'FormatFloat(f, 1) + " " + FormatFloat(f, 3) + " " + (string)(f * 10.0 - 105.5)', [10.55])
    expect(ff).toEqual(['10.6 10.55 0.000002'])
  })

  const copies: [string, string, string?][] = [
    ['[LS]adjuster (monoStr, lslVec)', ADJUSTER, 'lslVec'],
    ['[LS]helperscript (monoStr)', LS2 + '[LS]helperscript.luau'],
    ['[LS]plugins (monoStr)', LS2 + 'Plugins/LSplugins/[LS]plugins.luau'],
  ]
  for (const [label, file, vecFn] of copies) {
    it(`${label}: (string)float, (string)vector, (string)rotation as LSL writes them`, async () => {
      const lsl = await lslLines('', CASTS)
      const fns = luauFn(file, 'monoStr') + (vecFn ? '\n' + luauFn(file, vecFn) : '')
      const luau = await luauLines(fns, monoCasts('monoStr', vecFn ? (v) => `${vecFn}(${v})` : undefined))
      expect(mismatches(lsl, luau)).toEqual([])
    })
  }

  it('[LS]adjuster listStr (90300 / 90301 / "Saved to memory") = llList2String of a vector, and "0"', async () => {
    const lsl = await lslLines('', 'llList2String([<f, -f, f * 0.5>], 0) + "|" + llList2String([0], 0)')
    const luau = await luauLines(['monoStr', 'listStr'].map((n) => luauFn(ADJUSTER, n)).join('\n'),
      'listStr({ vector(f, -f, f * 0.5) }, 0) .. "|" .. listStr({ 0 }, 0)')
    expect(mismatches(lsl, luau)).toEqual([])
  })

  it('LS-notecard-tools (monoFloatStr, lslVecStr): (string)float, (string)vector, (string)rotation', async () => {
    const lsl = await lslLines('', CASTS)
    const fns = ['addOne', 'monoFloatStr', 'lslVecStr'].map((n) => luauFn(TOOLS, n)).join('\n')
    const luau = await luauLines(fns, monoCasts('monoFloatStr', (v) => `lslVecStr(${v})`))
    expect(mismatches(lsl, luau)).toEqual([])
  })

  it('[LS]adjuster FormatFloat = [AV]adjuster FormatFloat (DUMP positions with 3 decimals, rotations with 1)', async () => {
    const expr = (cat: string) => `FormatFloat(f, 0) ${cat} " " ${cat} FormatFloat(f, 1) ${cat} " " ${cat} FormatFloat(f, 2) ${cat} " " ${cat} FormatFloat(f, 3)`
    const lsl = await lslLines(lslFn(AV2 + '[AV]adjuster.lsl', 'string FormatFloat(float f, integer num_decimals)'), expr('+'))
    const luau = await luauLines(['monoStr', 'f32', 'FormatFloat'].map((n) => luauFn(ADJUSTER, n)).join('\n'), expr('..'))
    expect(mismatches(lsl, luau)).toEqual([])
    // the values of the in-world finding
    const at = (v: number) => luau[VALUES.indexOf(Math.fround(v))]!.split(' ')
    expect(at(10.55)[1]).toBe('10.6')
    expect(at(-10.55)[1]).toBe('-10.6')
    expect(at(12.345)[2]).toBe('12.35')
    expect(at(0.35)[1]).toBe('0.4')
    expect(at(0.45)[1]).toBe('0.5')
    expect(at(45.05)[1]).toBe('45.1')
    expect(at(123.4565)[3]).toBe('123.457')
  })

  for (const tool of ['AVpos-shifter.lsl', 'MLP-converter.lsl']) {
    it(`LS-notecard-tools FormatFloat = ${tool} FormatFloat`, async () => {
      const expr = (cat: string) => `FormatFloat(f, 0) ${cat} " " ${cat} FormatFloat(f, 1) ${cat} " " ${cat} FormatFloat(f, 3)`
      const lsl = await lslLines(lslFn(AV2 + 'Utilities/' + tool, 'string FormatFloat(float f, integer num_decimals)'), expr('+'))
      const luau = await luauLines(['sub0', 'f32', 'addOne', 'monoFloatStr', 'FormatFloat'].map((n) => luauFn(TOOLS, n)).join('\n'), expr('..'))
      expect(mismatches(lsl, luau)).toEqual([])
    })
  }

  it('[LS]plugins sequence DEBUG: (string)float of a number read from the notecard (fstr)', async () => {
    const lsl = await lslLines('', '(string)f')
    const luau = await luauLines(luauFn(LS2 + 'Plugins/LSplugins/[LS]plugins.luau', 'monoStr') + '\n'
      + luauFn(LS2 + 'Plugins/LSplugins/[LS]plugins.luau', 'fstr'), 'fstr(f)')
    expect(mismatches(lsl, luau)).toEqual([])
  })
})
