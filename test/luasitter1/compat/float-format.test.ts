// Floats as text: AVsitter1's LSL casts against the LuaSitter1 code that replaces them, on a
// sweep of values (test/helpers/float-format.ts). LSL's (string)float in Second Life (Mono)
// rounds to 7 significant digits before it writes 6 decimals (5 in a vector or rotation);
// string.format("%.5f") / ("%.6f") did not, so LSadjuster (90090, POS), LSplus (props, CAMERA,
// 90150), LSsit (DUMP, 90130, 90180, 90005) and LSroot (90005) wrote some numbers differently.
// The DUMP differential test (diff-avsitter1.test.ts) compares the same through the scripts.
import { describe, it, expect } from 'vitest'
import { LS1 } from '../../helpers/furniture.js'
import { VALUES, lslLines, luauLines, luauFn, mismatches } from '../../helpers/float-format.js'

/** (string)vector, (string)rotation (AVadjuster's POS), llList2String of a vector (AVsit's DUMP). */
const CASTS = '(string)<f, -f, f * 0.5> + "|" + (string)<f, 1.0, -f, f> + "|" + llList2String([<f, -f, 0.0>], 0)'

describe('floats as text: LuaSitter1 = AVsitter1 (LSL (string) casts in Second Life)', () => {
  for (const script of ['LSadjuster', 'LSplus', 'LSsit']) {
    it(`${script} (monoStr, fmtV): (string)vector, (string)rotation, a vector from a list`, async () => {
      const lsl = await lslLines('', CASTS)
      const fns = ['monoStr', 'fmtV'].map((n) => luauFn(LS1 + script + '.luau', n)).join('\n')
      const luau = await luauLines(fns, 'fmtV(vector(f, -f, f * 0.5)) .. "|<" .. monoStr(f, 5) .. ", 1.00000, " .. monoStr(-f, 5) .. ", " .. monoStr(f, 5)'
        + ' .. ">|<" .. monoStr(f, 6) .. ", " .. monoStr(-f, 6) .. ", 0.000000>"')
      expect(mismatches(lsl, luau)).toEqual([])
    })
  }

  it('LSsit 90005: (string)llGetTime() as LSL writes it', async () => {
    const lsl = await lslLines('', '(string)f')
    const luau = await luauLines(luauFn(LS1 + 'LSsit.luau', 'monoStr'), 'monoStr(vector(f, 0, 0).x, 6)')
    expect(mismatches(lsl, luau)).toEqual([])
  })

  it('LSroot 90005: a time (0 or more) through ll.DumpList2String, as (string)llGetTime()', async () => {
    const times = VALUES.filter((v) => v >= 0 && !Object.is(v, -0))
    const lsl = await lslLines('', '(string)f', times)
    const luau = await luauLines('', 'll.DumpList2String({ vector(f, 0, 0).x }, "")', times)
    expect(mismatches(lsl, luau, times)).toEqual([])
    expect(luau[times.indexOf(Math.fround(45.05))]).toBe('45.050000') // string.format("%.6f"): "45.049999"
  })
})
