// Shared by the float-format differential tests (luasitter1/compat, luasitter2/compat):
// run a piece of the original LSL and the same piece of a LuaSitter script on a sweep of
// float values, in rezless, and return what each says, one line per value.
//
// rezless's LSL VM works in 32-bit floats and writes (string)float as Second Life (Mono)
// does: the float rounded to 7 significant digits, then 6 decimals (5 inside a vector or a
// rotation). Checked in-world: AVsitter's FormatFloat(10.55, 1) is "10.6" in both, and
// (string)(10.55 * 10.0 - 105.5) is "0.000002".
import { readFileSync } from 'node:fs'
import { loadScript } from '@rezless/vitest'

/** The value as a 32-bit float, written with enough digits to give exactly that float back. */
const lit = (v: number) => (Object.is(v, -0) ? '-0.0' : Math.fround(v).toPrecision(17))

/**
 * The values of the sweep (32-bit floats): roundings at x.x5 / x.xx5 / x.xxx5, negatives, 0 and
 * -0.0, tiny values (1e-7), the 7-digit limit (1e6, 1e7, 123456.75), values only a 32-bit float
 * rounds (10.55 is 10.55000019...), and a fixed pseudo-random spread over 12 orders of magnitude.
 * No denormals (below 1.2e-38): SLua vectors flush them to zero, LSL floats keep them; that is
 * the input, not the formatting.
 */
export const VALUES: number[] = (() => {
  const base = [
    0, 0.05, 0.35, 0.45, 1.05, 10.55, 12.345, 45.05, 123.4565, 0.0005, 0.00005, 0.000005, 5e-7, 4.9e-7, 1e-7,
    1e-6, 1.5e-6, 2.5e-6, 0.1234565, 0.1234555, 0.12345, 0.999999, 0.9999995, 9.9999995, 99999.95, 999999.95,
    359.99, 1e6, 1e7, 123456.75, 1234567.5, 1234568.5, 9999999.5, 16777217, 3.4e38, 1e-30, 65.4321,
    98765.4321, 128.123459, 25.7, 0.7, 180, 90, 1, 2.5, 0.5,
  ]
  const out: number[] = []
  for (const b of base) out.push(b, -b)
  for (let k = 0; k < 100; k++) out.push(k / 10 + 0.05, -(k / 100 + 0.005), k * 1.37 + 0.0005)
  let seed = 12345
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  for (let i = 0; i < 300; i++) {
    const v = rnd() * 10 ** (Math.floor(rnd() * 12) - 5) * (rnd() < 0.5 ? -1 : 1)
    out.push(Number(v.toPrecision(1 + Math.floor(rnd() * 9))))
  }
  return out.map((v) => (Object.is(v, -0) ? v : Math.fround(v)))
})()

/**
 * Run LSL: `functions` (global functions), then for every value `f` (a float variable) say
 * `expr` (a string expression).
 */
export async function lslLines(functions: string, expr: string, values = VALUES): Promise<string[]> {
  const list = values.map((v) => `(float)"${lit(v)}"`).join(', ')
  const source = `${functions}
default { state_entry() {
  list L = [${list}];
  integer i;
  for (i = 0; i < llGetListLength(L); i++) { float f = llList2Float(L, i); llOwnerSay(${expr}); }
} }`
  const s = await loadScript({ source, language: 'lsl' })
  s.start()
  return s.chat.map((c) => c.text)
}

/**
 * Run SLua: `functions` (local functions), then for every value `f` (a 32-bit float, as an
 * LSL float variable or a vector component holds it) say `expr` (a string expression).
 */
export async function luauLines(functions: string, expr: string, values = VALUES): Promise<string[]> {
  const list = values.map((v) => (Object.is(v, -0) ? '-0.0' : lit(v))).join(', ')
  const source = `${functions}
for _, x in {${list}} do
    local f = vector(x, 0, 0).x
    ll.OwnerSay(${expr})
end`
  const s = await loadScript({ source, language: 'slua' })
  s.start()
  return s.chat.map((c) => c.text)
}

/** The source of `local function <name>` in a .luau file, up to its closing `end` (any indentation). */
export function luauFn(file: string, name: string): string {
  const lines = readFileSync(file, 'utf8').replace(/\r/g, '').split('\n')
  const start = lines.findIndex((l) => new RegExp(`^\\s*local function ${name}\\(`).test(l))
  if (start < 0) throw new Error(`no local function ${name} in ${file}`)
  const indent = /^\s*/.exec(lines[start]!)![0]
  const end = lines.findIndex((l, i) => i > start && l === `${indent}end`)
  return lines.slice(start, end + 1).map((l) => l.slice(indent.length)).join('\n')
}

/** The source of an LSL global function (its signature line, up to the matching brace). */
export function lslFn(file: string, signature: string): string {
  const text = readFileSync(file, 'utf8').replace(/\r/g, '')
  const start = text.indexOf(signature)
  if (start < 0) throw new Error(`no ${signature} in ${file}`)
  let depth = 0
  for (let i = text.indexOf('{', start); i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return text.slice(start, i + 1)
  }
  throw new Error(`unbalanced ${signature} in ${file}`)
}

/** The values whose lines differ, as "value: LSL | SLua" (at most 20). */
export function mismatches(lsl: string[], luau: string[], values = VALUES): string[] {
  const out: string[] = []
  if (lsl.length !== values.length || luau.length !== values.length) return [`${values.length} values, LSL said ${lsl.length} lines, SLua ${luau.length}`]
  for (let i = 0; i < values.length && out.length < 20; i++) {
    if (lsl[i] !== luau[i]) out.push(`${lit(values[i]!)}: ${lsl[i]} | ${luau[i]}`)
  }
  return out
}
