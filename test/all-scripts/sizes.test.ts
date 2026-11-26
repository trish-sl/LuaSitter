// Code memory of every LuaSitter script, compared with a saved baseline
// (test/perf-baseline.json). The size is what SLua charges a script for its compiled
// code before it runs: the memory right after loading, minus an empty script's.
// A script that grows by more than the tolerance fails the test, so a change that
// makes scripts bigger is noticed. After an intended change, record the new sizes:
//   node test/run-tests.mjs sizes --update-baseline
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { Script } from '@rezless/vm'
import { REPO } from '../helpers/furniture.js'

const BASELINE = path.join(REPO, 'test', 'perf-baseline.json')
const UPDATE = process.env['LS_UPDATE_BASELINE'] === '1'
/** Allowed growth before the test fails: 1 % or 64 bytes, whichever is larger. */
const tolerance = (bytes: number) => Math.max(64, Math.round(bytes * 0.01))

function luauFiles(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...luauFiles(p))
    else if (e.name.endsWith('.luau')) out.push(p)
  }
  return out
}

/** Memory right after loading (private in rezless: `slua.usedMemory()`). */
function loadedMemory(source: string, filename: string): number {
  const s = Script.fromSlua(source, { filename }) as unknown as { slua: { usedMemory(): number } }
  return s.slua.usedMemory()
}

type Baseline = { code: Record<string, number>; work?: Record<string, number> }

function readBaseline(): Baseline {
  return existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) as Baseline : { code: {} }
}

describe('code memory of every script (compared with test/perf-baseline.json)', () => {
  it('no script grew beyond the tolerance', () => {
    const empty = loadedMemory('', 'empty.luau')
    const files = [...luauFiles(path.join(REPO, 'LuaSitter1')), ...luauFiles(path.join(REPO, 'LuaSitter2'))]
    const sizes: Record<string, number> = {}
    for (const f of files) {
      const rel = path.relative(REPO, f).replace(/\\/g, '/')
      sizes[rel] = loadedMemory(readFileSync(f, 'utf8'), rel) - empty
    }
    const base = readBaseline()
    const rows: string[] = []
    const grew: string[] = []
    let total = 0
    let baseTotal = 0
    for (const [name, bytes] of Object.entries(sizes).sort()) {
      const before = base.code[name]
      total += bytes
      if (before !== undefined) baseTotal += before
      const diff = before === undefined ? 'new' : `${bytes - before >= 0 ? '+' : ''}${bytes - before}`
      rows.push(`${name.padEnd(64)} ${String(bytes).padStart(7)}  ${diff}`)
      if (before !== undefined && bytes - before > tolerance(before)) grew.push(`${name}: ${before} -> ${bytes}`)
    }
    rows.push(`${'TOTAL'.padEnd(64)} ${String(total).padStart(7)}  ${baseTotal ? `${total - baseTotal >= 0 ? '+' : ''}${total - baseTotal}` : ''}`)
    console.log('Code memory (bytes after loading, minus an empty script):\n' + rows.join('\n'))
    if (UPDATE) {
      writeFileSync(BASELINE, JSON.stringify({ ...base, code: sizes }, null, 2) + '\n')
      return
    }
    expect(grew, 'scripts that grew (run with --update-baseline after an intended change)').toEqual([])
  })
})
