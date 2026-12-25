// Work (a stand-in for CPU time) of the main scripts in a fixed scenario, compared with
// the saved baseline (test/perf-baseline.json, "work"). Work = the number of statements
// the scripts ran, counted by rezless's coverage instrumentation: deterministic, so a
// change that makes the scripts do more work is noticed. After an intended change:
//   node test/run-tests.mjs work --update-baseline
// The functions and lines that run the most statements, per script:
//   node test/run-tests.mjs work --profile
import { describe, it, expect } from 'vitest'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { buildFurniture, LS1_SCRIPTS, LS2_SCRIPTS, REPO } from '../helpers/furniture.js'
import type { Furniture } from '../helpers/furniture.js'

const BASELINE = path.join(REPO, 'test', 'perf-baseline.json')
const UPDATE = process.env['LS_UPDATE_BASELINE'] === '1'
const PROFILE = process.env['LS_PROFILE'] === '1'
/** Allowed growth before the test fails: 2 % or 50 statements, whichever is larger. */
const tolerance = (n: number) => Math.max(50, Math.round(n * 0.02))

type Baseline = { code?: Record<string, number>; work?: Record<string, number> }

/** Statements each script ran (summed over its coverage report). */
function work(f: Furniture, prefix: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [name, s] of Object.entries(f.scripts)) {
    const report = s.coverage
    if (!report) continue
    out[`${prefix} ${name}`] = report.statements.reduce((n, st) => n + st.hits, 0)
    if (PROFILE) console.log(profile(`${prefix} ${name}`, report.source, report.statements))
  }
  return out
}

/** The busiest functions (a statement counts for the last named function or handler opened above it) and lines. */
function profile(title: string, source: string, statements: readonly { line: number; hits: number }[]): string {
  const lines = source.split('\n')
  const owner: string[] = []
  let current = '(top level)'
  for (const [i, l] of lines.entries()) {
    const m = /^(?:local )?function ([\w.:]+)|^(\w+) = function|^(LLEvents:on\("\w+")/.exec(l)
    if (m) current = `${m[1] ?? m[2] ?? m[3]} :${i + 1}`
    owner[i + 1] = current
    if (l.startsWith('end')) current = '(top level)'
  }
  const byFunction = new Map<string, number>()
  const byLine = new Map<number, number>()
  let total = 0
  for (const st of statements) {
    total += st.hits
    byFunction.set(owner[st.line]!, (byFunction.get(owner[st.line]!) ?? 0) + st.hits)
    byLine.set(st.line, (byLine.get(st.line) ?? 0) + st.hits)
  }
  const top = <K>(m: Map<K, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n)
  return [`== ${title}: ${total} statements`,
    ...top(byFunction, 12).map(([k, h]) => `  ${String(h).padStart(6)} ${(100 * h / total).toFixed(1).padStart(5)}%  ${k}`),
    ...top(byLine, 12).map(([k, h]) => `  ${String(h).padStart(6)}  line ${k}: ${lines[k - 1]!.trim().slice(0, 90)}`)].join('\n')
}

const LS2_CARD = `SITTER 0|Left
SYNC Cuddle|cud_a
SYNC Talk|talk_a
POSE Sit1|anim1
POSE Sit2|anim2
TOMENU More
PROP Sit1|ball|0|<0,0,1>|<0,0,0>
ANIM Cuddle|smile|5
CAMERA Talk|<1,0,1>|<0,0,0>
MENU More
POSE Sit3|anim3
{Cuddle}<0,0.3,0.5><0,0,0>
{Talk}<0,0.3,0.5><0,0,45>
{Sit1}<0,0.3,0.5><0,0,0>
{Sit2}<0,0.3,0.6><0,0,0>
{Sit3}<0,0.3,0.7><0,0,0>
SITTER 1|Right
SYNC Cuddle|cud_b
SYNC Talk|talk_b
POSE Sit1|anim1
ANIM Cuddle|smile|5
CAMERA Cuddle|<1,0,1>|<0,0,0>
{Cuddle}<0,-0.3,0.5><0,0,0>
{Talk}<0,-0.3,0.5><0,0,-45>
{Sit1}<0,-0.3,0.5><0,0,0>`

/** Two sitters: sit, poses (SYNC, POSE, a submenu, a prop), a swap, stand. */
async function ls2Scenario(): Promise<Record<string, number>> {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]sit 1', '[LS]plugins', '[LS]faces', '[LS]camera', '[LS]camera 1'],
    prims: 2,
    notecards: { LSpos: LS2_CARD },
    animations: ['anim1', 'anim2', 'anim3', 'cud_a', 'cud_b', 'talk_a', 'talk_b', 'smile'],
    objects: { ball: ['[LS]object'] },
    coverage: true,
  })
  f.start()
  const alice = f.avatar('Alice')
  const bob = f.avatar('Bob')
  f.sit(alice)
  f.sit(bob)
  for (let round = 0; round < 3; round++) {
    f.touch(alice)
    f.click(alice, 'Cuddle')
    f.touch(alice)
    f.click(alice, 'Talk')
    f.touch(alice)
    f.click(alice, 'Sit1')
    f.touch(alice)
    f.click(alice, 'More*')
    f.click(alice, 'Sit3')
    f.touch(alice)
    f.click(alice, '[BACK]')
  }
  f.broadcast(90030, '0', '1')
  f.settle(3_000)
  f.stand(alice)
  f.stand(bob)
  f.settle(3_000)
  return work(f, 'LuaSitter2')
}

const LS1_CARD = `SITTER 0
TOMENU SITS
MENU SITS
POSE Sit1|anim1
SYNC Cuddle|cud_a
{Sit1}<0,0.3,0.5><0,0,0>
{Cuddle}<0,0.3,0.5><0,0,0>
SITTER 1
TOMENU SITS
MENU SITS
POSE Sit1|anim2
SYNC Cuddle|cud_b
{Sit1}<0,-0.3,0.5><0,0,0>
{Cuddle}<0,-0.3,0.5><0,0,0>`

async function ls1Scenario(): Promise<Record<string, number>> {
  const f = await buildFurniture({
    sources: LS1_SCRIPTS,
    scripts: ['LSsit', 'LSsit 1', 'LSplus'],
    prims: 2,
    notecards: { LSpos: LS1_CARD },
    animations: ['anim1', 'anim2', 'cud_a', 'cud_b'],
    coverage: true,
  })
  f.start()
  f.settle(5_000)
  const alice = f.avatar('Alice')
  const bob = f.avatar('Bob')
  f.sit(alice)
  f.sit(bob)
  for (let round = 0; round < 3; round++) {
    f.touch(alice)
    if (!f.lastDialog(alice).buttons.includes('Cuddle')) f.click(alice, 'SITS*')
    f.click(alice, 'Cuddle')
    f.touch(alice)
    if (!f.lastDialog(alice).buttons.includes('Sit1')) f.click(alice, 'SITS*')
    f.click(alice, 'Sit1')
  }
  f.stand(alice)
  f.stand(bob)
  f.settle(3_000)
  return work(f, 'LuaSitter1')
}

describe('work of the main scripts in a fixed scenario (compared with test/perf-baseline.json)', () => {
  it('no script does more work than the tolerance', async () => {
    const counts = { ...(await ls2Scenario()), ...(await ls1Scenario()) }
    const base: Baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) as Baseline : {}
    const before = base.work ?? {}
    const rows: string[] = []
    const grew: string[] = []
    for (const [name, n] of Object.entries(counts).sort()) {
      const b = before[name]
      rows.push(`${name.padEnd(40)} ${String(n).padStart(8)}  ${b === undefined ? 'new' : `${n - b >= 0 ? '+' : ''}${n - b}`}`)
      if (b !== undefined && n - b > tolerance(b)) grew.push(`${name}: ${b} -> ${n}`)
    }
    console.log('Statements run in the scenario:\n' + rows.join('\n'))
    if (UPDATE) {
      writeFileSync(BASELINE, JSON.stringify({ ...base, work: counts }, null, 2) + '\n')
      return
    }
    expect(grew, 'scripts doing more work (run with --update-baseline after an intended change)').toEqual([])
  }, 120_000)
})
