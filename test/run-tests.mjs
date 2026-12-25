#!/usr/bin/env node
// Runs the LuaSitter test suite and prints a summary.
//
//   node test/run-tests.mjs            run every test
//   node test/run-tests.mjs sit        only test files whose path contains "sit"
//   node test/run-tests.mjs --install  (re)install the test dependencies first
//   node test/run-tests.mjs sizes --update-baseline  record the current script sizes
//   node test/run-tests.mjs work --profile  the script functions that do the most work
//   node test/run-tests.mjs swap --scripts-from HEAD  test the scripts of that commit: a new
//                                      regression test must fail there and pass without it
//   node test/run-tests.mjs --coverage which lines of the scripts ran: a table,
//                                      and test/coverage/html/index.html
//
// Installs the dependencies (rezless, vitest) on the first run. Results are also
// written to test/results.json (full runs only, so runs of different filters can overlap).

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, realpathSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// Vitest fails on Windows when the drive letter case of the working directory
// differs from the real path ("d:" vs "D:"), so use the real path.
const here = realpathSync.native(path.dirname(fileURLToPath(import.meta.url)))
const args = process.argv.slice(2)
// --scripts-from <commit>: the LuaSitter scripts as they were in that commit, in a temporary folder
let scriptsRoot = ''
const from = args.indexOf('--scripts-from')
if (from !== -1) {
  const commit = args.splice(from, 2)[1] ?? ''
  scriptsRoot = mkdtempSync(path.join(tmpdir(), 'luasitter-scripts-'))
  const tar = path.join(scriptsRoot, 'scripts.tar')
  const git = spawnSync('git', ['archive', '--format=tar', '-o', tar, commit, 'LuaSitter1', 'LuaSitter2'], { cwd: path.dirname(here), stdio: 'inherit' })
  const untar = git.status === 0 && spawnSync('tar', ['-xf', 'scripts.tar'], { cwd: scriptsRoot, stdio: 'inherit' })
  if (!untar || untar.status !== 0) {
    rmSync(scriptsRoot, { recursive: true })
    console.error(`--scripts-from: could not read the scripts of commit "${commit}"`)
    process.exit(2)
  }
  process.env.LS_SCRIPTS_ROOT = scriptsRoot.replace(/\\/g, '/') + '/'
  console.log(`Testing the scripts of ${commit}, not this checkout`)
}
const install = args.includes('--install')
const coverage = args.includes('--coverage')
// --update-baseline: record the current code sizes in test/perf-baseline.json (sizes.test.ts)
if (args.includes('--update-baseline')) process.env.LS_UPDATE_BASELINE = '1'
// --profile: work.test.ts also prints the functions that ran the most statements
if (args.includes('--profile')) process.env.LS_PROFILE = '1'
const OPTIONS = ['--install', '--coverage', '--update-baseline', '--profile']
const unknown = args.filter((a) => a.startsWith('--') && !OPTIONS.includes(a))
if (unknown.length) {
  console.error(`Unknown option: ${unknown.join(' ')} (known: ${OPTIONS.join(' ')})`)
  process.exit(2)
}
const filters = args.filter((a) => !a.startsWith('--'))
// A filtered run writes its results to a file of its own: two runs at once must not mix them.
const resultsFile = filters.length ? path.join(tmpdir(), `luasitter-results-${process.pid}.json`) : path.join(here, 'results.json')
if (existsSync(resultsFile)) rmSync(resultsFile) // never report an older run's results
const isWindows = process.platform === 'win32'
const npm = isWindows ? 'npm.cmd' : 'npm'
const npx = isWindows ? 'npx.cmd' : 'npx'

function run(cmd, cmdArgs) {
  const r = spawnSync(cmd, cmdArgs, { cwd: here, stdio: 'inherit', shell: isWindows })
  return r.status ?? 1
}

if (install || !existsSync(path.join(here, 'node_modules', '@rezless', 'vitest'))) {
  console.log('Installing test dependencies (rezless, vitest)...')
  const lock = existsSync(path.join(here, 'package-lock.json'))
  if (run(npm, [lock ? 'ci' : 'install', '--no-fund', '--no-audit']) !== 0) {
    console.error('npm install failed')
    process.exit(1)
  }
}

if (coverage) {
  process.env.LSL_COVERAGE = '1'
  process.env.LSL_COVERAGE_DIR = path.join(here, '.rezless-coverage')
}

const status = run(npx, ['vitest', 'run', '--reporter=default', '--reporter=json', isWindows ? `"--outputFile.json=${resultsFile}"` : `--outputFile.json=${resultsFile}`, ...filters])

try {
  const results = JSON.parse(readFileSync(resultsFile, 'utf8'))
  console.log('')
  console.log('LuaSitter test results')
  console.log('======================')
  for (const file of results.testResults) {
    const name = path.relative(here, file.name).replace(/\\/g, '/')
    const passed = file.assertionResults.filter((t) => t.status === 'passed').length
    const total = file.assertionResults.length
    console.log(`${passed === total && file.status === 'passed' ? 'PASS' : 'FAIL'}  ${name}  (${passed}/${total})`)
    for (const t of file.assertionResults) {
      if (t.status !== 'passed') console.log(`      x ${t.ancestorTitles.join(' > ')} > ${t.title}`)
    }
  }
  console.log('')
  // a file that fails to load has no tests, so it would not show in the counts
  const broken = results.testResults.filter((f) => f.status !== 'passed' && f.assertionResults.every((t) => t.status === 'passed'))
  for (const f of broken) console.log(`FAILED TO RUN: ${path.relative(here, f.name).replace(/\\/g, '/')}: ${(f.message ?? '').split('\n')[0]}`)
  console.log(`Tests: ${results.numPassedTests} passed, ${results.numFailedTests} failed, ${results.numTotalTests} total${broken.length ? `, ${broken.length} files failed to run` : ''}`)
  console.log('Note: these tests run the scripts in rezless, an offline simulator. They do not replace testing in-world.')
} catch {
  // vitest already printed what went wrong
}
if (filters.length && existsSync(resultsFile)) rmSync(resultsFile)

if (coverage) {
  console.log('')
  console.log('Script coverage (statements, branches, functions)')
  run(npx, ['rezless-coverage', '--slua-output', 'coverage'])
  console.log('Line by line: test/coverage/html/index.html')
}
if (scriptsRoot) rmSync(scriptsRoot, { recursive: true })
process.exit(status)
