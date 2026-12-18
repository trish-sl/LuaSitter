// LuaSitter1 vs AVsitter1: differential tests. The original AVsitter1 LSL scripts
// (Archive (Original AVSitter Source)/AVsitter1, run by rezless's LSL interpreter) and the
// LuaSitter1 scripts are put in two identical pieces of furniture with the same notecard,
// and the same actions are done on both. After each action the test takes a snapshot of
// what users and plugins see: animations, dialogs (text and buttons), link messages, chat
// (including DUMP lines), and calls with a visible effect (sitter positions, props, items,
// sounds, sit targets). Values that differ for each run (avatar keys, channels, the
// product name and version in dialog text, AV/LS script names) are normalised.
//
// The AVsitter1 LSL example plugins from docs/avsitter/avsitter1_lsl_examples_*.md are read
// from the docs at test time and run in both builds.
//
// Tests marked it.fails show a real incompatibility (DIFF): the comment above each one says
// what AVsitter1 does, what LuaSitter1 does, the cause and how much it matters. The scripts
// are not changed here.
import { describe, it, expect } from 'vitest'
import path from 'node:path'
import os from 'node:os'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { buildFurniture, LS1_SCRIPTS, LS1, REPO, OWNER } from '../../helpers/furniture.js'
import type { Avatar, Furniture, FurnitureOptions } from '../../helpers/furniture.js'

// ---------------------------------------------------------------------------
// The two builds
// ---------------------------------------------------------------------------
const AV1 = REPO + 'Archive (Original AVSitter Source)/AVsitter1/'
const AV1_SCRIPTS: Record<string, string> = {
  AVsit: AV1 + 'AVsit.lsl',
  AVselect: AV1 + 'AVselect.lsl',
  AVplus: AV1 + 'AVplus.lsl',
  AVadjuster: AV1 + 'AVadjuster.lsl',
  AVprop: AV1 + 'AVprop.lsl',
  Root: AV1 + 'Root.lsl',
  'Root-Security': AV1 + 'Root-Security.lsl',
  'Sittarget-Add': AV1 + 'Sittarget-Add.lsl',
  Helper: AV1 + 'Helper.lsl',
}
const LS1_ALL: Record<string, string> = {
  ...LS1_SCRIPTS,
  'LShelper-script': LS1 + 'LShelper-script.luau',
  'LSsittarget-add': LS1 + 'LSsittarget-add.luau',
}

type Kind = 'av' | 'ls'
/** Generic role -> AVsitter1 / LuaSitter1 name (copies keep their number: "sit 1"). */
const NAME: Record<Kind, Record<string, string>> = {
  av: { sit: 'AVsit', select: 'AVselect', plus: 'AVplus', adjuster: 'AVadjuster', prop: 'AVprop', root: 'Root', security: 'Root-Security', helper: 'AVhelper', helperscript: 'Helper', sittarget: 'Sittarget-Add' },
  ls: { sit: 'LSsit', select: 'LSselect', plus: 'LSplus', adjuster: 'LSadjuster', prop: 'LSprop', root: 'LSroot', security: 'LSroot-security', helper: 'LShelper', helperscript: 'LShelper-script', sittarget: 'LSsittarget-add' },
}
/** A generic name ("sit 1", "helper") to the AVsitter1 or LuaSitter1 name; other names (plugins) stay. */
const scriptName = (kind: Kind, s: string) => {
  const m = /^(\w+)( \d+)?$/.exec(s)
  const base = m ? NAME[kind][m[1]!] : undefined
  return base ? base + (m![2] ?? '') : s
}

/** LSL plugin scripts (docs examples) are written to the system temp folder. */
const PLUGIN_DIR = path.join(os.tmpdir(), 'luasitter-diff-avsitter1')
mkdirSync(PLUGIN_DIR, { recursive: true })
function pluginFile(name: string, source: string) {
  const file = path.join(PLUGIN_DIR, name.replace(/[^\w-]/g, '_') + '.lsl')
  writeFileSync(file, source)
  return file
}

interface Setup extends Partial<FurnitureOptions> {
  /** The AVpos notecard (both builds read "AVpos"). */
  card: string
  /** Generic script names in the root prim: sit, sit 1, select, plus, adjuster, root, security, or plugin names. */
  use: string[]
  /** LSL plugin scripts, the same in both builds: name -> source. */
  plugins?: Record<string, string>
  /** Objects in the root prim: name (generic "helper" allowed) -> generic script names. */
  things?: Record<string, string[]>
  /** Scripts in child prims: link -> generic names. */
  child?: Record<number, string[]>
}

async function build(kind: Kind, setup: Setup) {
  const { card, use, plugins = {}, things = {}, child, ...opts } = setup
  const sources = { ...(kind === 'av' ? AV1_SCRIPTS : LS1_ALL) }
  for (const [name, src] of Object.entries(plugins)) sources[name] = pluginFile(name, src)
  const objects: Record<string, string[]> = {}
  for (const [name, inside] of Object.entries(things)) objects[scriptName(kind, name)] = inside.map((s) => scriptName(kind, s))
  const childScripts: Record<number, string[]> = {}
  for (const [link, list] of Object.entries(child ?? {})) childScripts[Number(link)] = list.map((s) => scriptName(kind, s))
  const f = await buildFurniture({
    sources,
    scripts: use.map((s) => scriptName(kind, s)),
    objects,
    ...(child ? { childScripts } : {}),
    ...opts,
    notecards: { AVpos: card, ...(opts.notecards ?? {}) },
  })
  f.start()
  // AVsitter1 reads the notecard a line per dataserver event
  f.settle(10_000)
  return f
}

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------
interface Snap { step: string; err: string; anims: Record<string, string[]>; dialog: string[]; linked: string[]; chat: string[]; calls: string[]; rezzed: string[] }
type Trace = Snap[]
type Step = [string, (f: Furniture, av: (n: string) => Avatar, kind: Kind) => void]

/** Calls whose effect a user sees (positions, props, items, sounds, camera, sit targets, colours). */
const WATCHED = /^ll(SetLinkPrimitiveParams|SetPrimitiveParams|GiveInventory|InstantMessage|PlaySound|LoopSound|StopSound|TriggerSound|SetCameraParams|ClearCameraParams|RezObject|RezAtRoot|SitTarget|LinkSitTarget|SetSitText|SetColor|SetAlpha|SetLinkAlpha|SetLinkColor|SetText|UnSit|Die)/

function normaliser(names: Map<string, string>) {
  return (s: string) => {
    let out = s
    for (const [k, n] of names) out = out.split(k).join(n)
    return out
      .replace(/(AVsitter™|LuaSitter) (\S+) (1\.\d+|3\.0-lua1)/g, 'PRODUCT $2')
      .replace(/AVsitter™ 1\.29|LuaSitter 3\.0-lua1/g, 'PRODUCT')
      .replace(/\b(AV|LS)(sit|select|plus|adjuster|prop|helper)\b/g, 'X$2')
      .replace(/-?\d{7,}/g, 'CH')
      // the touch time AVsit / LSsit put in 90005 (llGetTime) can differ in the last digit
      .replace(/^90005\|\d+\.\d+\|/, '90005|TIME|')
  }
}

async function run(kind: Kind, setup: Setup, steps: Step[]): Promise<Trace> {
  const f = await build(kind, setup)
  const names = new Map<string, string>()
  const av = (n: string) => {
    const a = n === 'Owner' ? { key: OWNER, name: 'Owner Resident' } : f.avatar(n)
    names.set(a.key, n)
    return a
  }
  const norm = normaliser(names)
  const trace: Trace = []
  let linkedSeen = f.linked().length
  const seen = new Map<string, { chat: number; calls: number }>()
  for (const [n, s] of Object.entries(f.scripts)) seen.set(n, { chat: s.chat.length, calls: s.calls.length })
  const dialogsSeen = new Map<string, number>()
  for (const [label, act] of steps) {
    let err = ''
    try {
      act(f, av, kind)
    } catch (e) {
      err = norm(String((e as Error).message).replace(/ \([^)]*\)/, ''))
    }
    const anims: Record<string, string[]> = {}
    for (const [k, n] of names) anims[n] = f.playing({ key: k, name: n }).sort()
    const dialog: string[] = []
    for (const [k, n] of names) {
      const all = f.dialogsFor({ key: k, name: n })
      for (const d of all.slice(dialogsSeen.get(k) ?? 0)) dialog.push(`${n}: ${norm(d.message)} ${JSON.stringify(d.buttons.map(norm))}`)
      dialogsSeen.set(k, all.length)
    }
    // the order of messages sent by different scripts in one step is scheduling detail: sorted
    const linked = f.linked().slice(linkedSeen).map((m) => norm(`${m.num}|${m.str}|${m.id}`)).sort()
    linkedSeen = f.linked().length
    const chat: string[] = []
    const calls: string[] = []
    for (const [n, s] of Object.entries(f.scripts)) {
      const was = seen.get(n) ?? { chat: 0, calls: 0 }
      for (const c of s.chat.slice(was.chat)) chat.push(norm(`${c.type}:${c.channel === 0 ? 0 : 'n'}:${c.text}`))
      for (const c of s.calls.slice(was.calls)) {
        if (WATCHED.test(c.name)) calls.push(norm(c.name.replace(/Fast$/, '') + JSON.stringify(c.args, (_k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))))
      }
      seen.set(n, { chat: s.chat.length, calls: s.calls.length })
    }
    const rezzed = f.rezzed().map((l) => norm(l.prims[0]!.name)).sort()
    trace.push({ step: label, err, anims, dialog, linked, chat: chat.sort(), calls: calls.sort(), rezzed })
  }
  return trace
}

async function both(setup: Setup, steps: Step[]) {
  return { av: await run('av', setup, steps), ls: await run('ls', setup, steps) }
}

const ALL = ['err', 'anims', 'dialog', 'linked', 'chat', 'calls', 'rezzed']
/** Every difference between the two traces: "[step] label / field", AV and LS values. */
function diffs(t: { av: Trace; ls: Trace }, fields = ALL, ignore: (field: string, value: string) => boolean = () => false) {
  const out: string[] = []
  t.av.forEach((a, i) => {
    const l = t.ls[i]!
    for (const k of fields) {
      const clean = (v: unknown) => (Array.isArray(v) ? v.filter((x) => !ignore(k, String(x))) : v)
      const x = clean((a as unknown as Record<string, unknown>)[k])
      const y = clean((l as unknown as Record<string, unknown>)[k])
      if (JSON.stringify(x) !== JSON.stringify(y)) out.push(`[${i}] ${a.step} / ${k}\n   AV: ${JSON.stringify(x)}\n   LS: ${JSON.stringify(y)}`)
    }
  })
  return out
}

const sit = (n: string, link?: number): Step => [`${n} sits`, (f, av) => f.sit(av(n), link)]
/** Sit, then let the 0.5 s stop of the old animation (AVsit sleeps, LSsit uses a timer) finish. */
const sitWait = (n: string): Step => [`${n} sits`, (f, av) => {
  f.sit(av(n))
  f.settle(2_000)
}]
const stand = (n: string): Step => [`${n} stands`, (f, av) => f.stand(av(n))]
const touch = (n: string): Step => [`${n} touches`, (f, av) => f.touch(av(n))]
const touchLink = (n: string, link: number): Step => [`${n} touches link ${link}`, (f, av) => f.touch(av(n), link)]
const click = (n: string, b: string): Step => [`${n} clicks ${b}`, (f, av) => f.click(av(n), b)]
const wait = (ms: number): Step => [`wait ${ms}`, (f) => f.settle(ms)]
const linkmsg = (num: number, str: string, id = ''): Step => [`link ${num} ${str} ${id}`, (f, av) => f.broadcast(num, str, id.startsWith('@') ? av(id.slice(1)).key : id)]

const helperObj = (f: Furniture, n: number) => f.rezzed().find((l) => new RegExp(`helper ${n}$`).test(l.prims[0]!.name))
/** An avatar sits on a rezzed helper (not a link of the furniture: the sit script's request is answered by hand). */
const sitHelper = (who: string, n: number): Step => [`${who} sits on helper ${n}`, (f, av, kind) => {
  const wa = f.world.avatars.find((a) => a.key === av(who).key)!
  const h = helperObj(f, n)
  if (!h) throw new Error('no helper ' + n)
  if (!f.world.sitAvatar(wa, h.prims[0]!)) throw new Error('refused')
  f.settle(2_000)
  f.script(scriptName(kind, n === 0 ? 'sit' : `sit ${n}`)).grantPermissions()
  f.settle(2_000)
}]
const touchHelper = (who: string, n: number): Step => [`${who} touches helper ${n}`, (f, av) => {
  const a = av(who)
  helperObj(f, n)!.touch(1, { avatar: { key: a.key, name: a.name } })
  f.settle(2_000)
}]

/** The LSL code blocks of a docs page, by the heading above each. */
function examples(file: string): Record<string, string> {
  const text = readFileSync(REPO + 'docs/avsitter/' + file, 'utf8').replace(/\r/g, '')
  const out: Record<string, string> = {}
  for (const m of text.matchAll(/^## (.+)\n+```js\n([\s\S]*?)```/gm)) out[m[1]!.trim()] = m[2]!
  return out
}
const EX1 = { ...examples('avsitter1_lsl_examples_beginner.md'), ...examples('avsitter1_lsl_examples_advanced.md') }

// ---------------------------------------------------------------------------
// Notecards
// ---------------------------------------------------------------------------
const ANIMS = ['anim1', 'anim2', 'anim3']
const CARD1 = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
TOMENU Sub
MENU Sub
POSE Sit3|anim3
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.6><0,0,90>
{Sit3}<0,0,0.7><0,0,0>`

/** The couples example notecard of docs/avsitter/avsitter1_home.md. */
const DOCS_CARD = `SITTER 0
BUTTON Press Me!|0
TOMENU SITS
MENU SITS
POSE Sit1|animation1
SYNC Cuddle|hug_female
{Sit1}<0.000000, -0.000050, 0.582960><0.000000, 0.000000, 0.000000>
{Cuddle}<0.000000, -0.000050, 0.538680><0.000000, 0.000000, 0.000000>
SITTER 1
TOMENU SITS
MENU SITS
POSE Sit1|animation1
SYNC Cuddle|hug_male
{Sit1}<1.000000, -0.000050, 0.582960><0.000000, 0.000000, 0.000000>
{Cuddle}<1.000000, -0.000050, 0.538680><0.000000, 0.000000, 0.000000>`
const DOCS_ANIMS = ['animation1', 'hug_female', 'hug_male']

/** [ADJUST] > [HELPER], sit on the helper, [DUMP]: the ◆ lines of the two sitter scripts and the extras script. */
async function helperDump() {
  // (SITTER 1's Cuddle position: values whose text depends on LSL's float format, 7 significant digits)
  const card = 'MTYPE 1\n' + DOCS_CARD.replace('{Cuddle}<1.000000, -0.000050, 0.538680><0.000000, 0.000000, 0.000000>',
    '{Cuddle}<10.55,-0.35,123.4565><45.05,0.45,-10.55>') + '\nPROP Sit1|guitar|<1,0,0>|<0,0,0>'
  const lines: Record<Kind, string[]> = { av: [], ls: [] }
  for (const kind of ['av', 'ls'] as Kind[]) {
    const f = await build(kind, { card, use: ['sit', 'sit 1', 'adjuster', 'plus'], animations: DOCS_ANIMS, prims: 2, things: { helper: ['helperscript'], guitar: [] } })
    const owner = { key: OWNER, name: 'Owner Resident' }
    const steps: Step[] = [sit('Owner'), touch('Owner'), click('Owner', '[ADJUST]'), click('Owner', '[HELPER]'), wait(3000), sitHelper('Owner', 0), touchHelper('Owner', 0), click('Owner', '[DUMP]'), wait(15000)]
    for (const [, act] of steps) act(f, () => owner, kind)
    for (const sc of [scriptName(kind, 'sit'), scriptName(kind, 'sit 1'), scriptName(kind, 'plus')]) {
      lines[kind].push(...f.script(sc).chat.filter((c) => c.text.startsWith('◆')).map((c) => c.text))
    }
  }
  return lines
}

// ---------------------------------------------------------------------------
// Same behaviour
// ---------------------------------------------------------------------------
describe('LuaSitter1 = AVsitter1', () => {
  // MTYPE 1: no menu on sit (the menu given on sit is compared below).
  it('one sitter, MTYPE 1: touch menu, poses, submenu and [BACK], [ADJUST], positions, stand', async () => {
    const t = await both({ card: 'MTYPE 1\n' + CARD1, use: ['sit'], animations: ANIMS }, [
      sit('Alice'), touch('Alice'), click('Alice', 'Sit2'), click('Alice', 'Sub*'), click('Alice', 'Sit3'), click('Alice', '[BACK]'),
      click('Alice', '[ADJUST]'), click('Alice', 'Z+'), click('Alice', 'ROT'), click('Alice', '[SAVE]'), linkmsg(90005, '', '@Alice'),
      stand('Alice'), sit('Alice'), touch('Alice'), click('Alice', 'Sit2'), stand('Alice'),
    ])
    expect(diffs(t)).toEqual([])
  })

  it('MTYPE 2 (touch cycles the poses) with LOOP', async () => {
    const t = await both({ card: 'MTYPE 2\nSITTER 0\nPOSE Sit1|anim1\nPOSE Sit2|anim2\nLOOP\nPOSE Sit3|anim3\nPOSE Sit4|anim1', use: ['sit'], animations: ANIMS }, [
      sit('Alice'), touch('Alice'), touch('Alice'), touch('Alice'), touch('Alice'), touch('Alice'), linkmsg(90005, '', '@Alice'), stand('Alice'),
    ])
    expect(diffs(t)).toEqual([])
  })

  it('MTYPE 3: no menu on touch, 90005 with a number > 2 gives it', async () => {
    const t = await both({ card: 'MTYPE 3\n' + CARD1, use: ['sit'], animations: ANIMS }, [
      sit('Alice'), touch('Alice'), linkmsg(90005, '', '@Alice'), linkmsg(90005, '3', '@Alice'), click('Alice', 'Sit2'), stand('Alice'),
    ])
    expect(diffs(t)).toEqual([])
  })

  it('docs couples notecard (MTYPE 1): SYNC, [SWAP], BUTTON, 90000 POSE / S:SYNC, 90005, standing', async () => {
    const t = await both({ card: 'MTYPE 1\n' + DOCS_CARD, use: ['sit', 'sit 1'], animations: DOCS_ANIMS, prims: 2 }, [
      sit('Alice'), sit('Bob'), touch('Alice'), click('Alice', 'SITS*'), click('Alice', 'Cuddle'),
      touch('Bob'), click('Bob', '[SWAP]'), touch('Bob'), click('Bob', 'Press Me!'),
      linkmsg(90000, 'Sit1'), linkmsg(90000, 'S:Cuddle'), linkmsg(90005, '', '@Bob'), stand('Bob'), wait(2000), stand('Alice'), wait(2000),
    ])
    expect(diffs(t)).toEqual([])
  })

  it('ETYPE 1: the partner of a SYNC returns to its first pose', async () => {
    const t = await both({ card: 'ETYPE 1\nMTYPE 1\n' + DOCS_CARD, use: ['sit', 'sit 1'], animations: DOCS_ANIMS, prims: 2 }, [
      sit('Alice'), sit('Bob'), touch('Alice'), click('Alice', 'SITS*'), click('Alice', 'Cuddle'), click('Alice', 'Sit1'),
      touch('Bob'), click('Bob', 'SITS*'), click('Bob', 'Cuddle'), click('Bob', '[SWAP]'),
    ])
    expect(diffs(t)).toEqual([])
  })

  it('AVselect / LSselect: seat menu on sit, named seats, ⊘ for a taken seat, SYNC swaps', async () => {
    const card = `SITTER 0|Green Pillow\nPOSE Sit1|anim1\nSYNC Hug|anim2\nSITTER 1\nPOSE Lean|anim3\nSYNC Hug|anim1\nSITTER 2\nPOSE Solo|anim2`
    const t = await both({ card, use: ['sit', 'sit 1', 'sit 2', 'select'], animations: ANIMS, prims: 3 }, [
      sit('Alice'), touch('Alice'), sit('Bob'), touch('Bob'), click('Bob', '[SELECT]'), touch('Alice'), click('Alice', 'Hug'),
      touch('Bob'), click('Bob', '[SELECT]'), click('Bob', 'Solo'), touch('Alice'), stand('Bob'), touch('Alice'), click('Alice', '[SELECT]'),
    ])
    expect(diffs(t)).toEqual([])
  })

  // (ANIM expression sequences are left out: AVplus plays them with llSleep, which holds
  // back its other events for seconds, LSplus with a timer, so the timing differs.)
  it('AVplus / LSplus: props by pose and BUTTON 90200, items (ITEM and BUTTON 90045), sounds, clearing props', async () => {
    const card = `MTYPE 1\nSITTER 0\nPOSE Sing1|anim1\nPOSE Sit2|anim2\nBUTTON Rez Guitar|90200\nBUTTON ClearProps|90200\nBUTTON Give Item|90045\nPROP Sing1|guitar|<1,0,0>|<0,0,0>\nPROP Rez Guitar|guitar|<0,1,0>|<0,0,90>\nSOUND Sit2|snd|1|0.5\nITEM Give Item|Object\nITEM Sit2|Object`
    const t = await both({ card, use: ['sit', 'plus'], animations: ANIMS, things: { guitar: ['prop'], Object: [] } }, [
      sit('Alice'), touch('Alice'), click('Alice', 'Sing1'), click('Alice', 'Sit2'), touch('Alice'), click('Alice', 'Rez Guitar'),
      touch('Alice'), click('Alice', 'Give Item'), touch('Alice'), click('Alice', 'ClearProps'), touch('Alice'), click('Alice', 'Sing1'), stand('Alice'), wait(3000),
    ])
    // LSplus waits 1 s before giving an item on a timer, AVplus in llSleep: the give can land
    // in the next step. Compared over the whole run instead.
    const gives = (tr: Trace) => tr.flatMap((st) => st.calls.filter((c) => c.startsWith('llGiveInventory')))
    expect(diffs(t, ALL, (k, v) => k === 'calls' && v.startsWith('llGiveInventory'))).toEqual([])
    expect(gives(t.ls)).toEqual(gives(t.av))
    expect(gives(t.ls)).toHaveLength(2)
  })

  it('Root in the root prim, sit script in a child prim: touching anywhere gives the menu', async () => {
    const t = await both({ card: 'MTYPE 1\n' + CARD1, use: ['root'], child: { 2: ['sit'] }, contentsLink: 2, animations: ANIMS, prims: 2 }, [
      sit('Alice', 2), touch('Alice'), click('Alice', 'Sit2'), touchLink('Alice', 2), stand('Alice'),
    ])
    expect(diffs(t)).toEqual([])
  })

  it('Root-Security (MTYPE 3, BUTTON [SECURITY]): menus by touch, the security cycle', async () => {
    const t = await both({ card: 'MTYPE 3\n' + CARD1 + '\nBUTTON [SECURITY]|0', use: ['sit', 'security'], animations: ANIMS }, [
      sit('Owner'), touch('Owner'), click('Owner', '[SECURITY]'), touch('Owner'), click('Owner', '[SECURITY]'), sit('Alice'), touch('Alice'), stand('Owner'),
    ])
    expect(diffs(t)).toEqual([])
  })

  it('[HELPER] mode DUMP: the same notecard lines in the same order (sitters, then the extras)', async () => {
    const lines = await helperDump()
    // numbers compared by value (their exact text is compared below)
    const value = (l: string) => l.replace(/-?\d+\.\d+/g, (n) => String(Number(n)))
    expect(lines.ls.length).toBeGreaterThan(10)
    expect(lines.ls.map(value)).toEqual(lines.av.map(value))
  })
})

// ---------------------------------------------------------------------------
// AVsitter1 LSL example plugins from the docs
// ---------------------------------------------------------------------------
describe('AVsitter1 docs LSL examples: the same with LuaSitter1 as with AVsitter1', () => {
  it('every example of avsitter1_lsl_examples_beginner.md and _advanced.md is found', () => {
    expect(Object.keys(EX1)).toEqual([
      'Basic Color Change', 'Custom Greeting', 'Pose Gives Folder', 'Button Gives Folder', 'Button Gives Item',
      'Pose Gives Item', 'Perform any Script Action with a Pose', 'Animation Sequence', 'Autoplay',
    ])
  })

  // All the examples at once in one couch: colour buttons, greetings, items by pose and
  // button (90055 / BUTTON), the 90000 sequence player and the Autoplay script. MTYPE 1
  // keeps the menu given on sit out of this comparison.
  it('all examples together: same messages, chat, items, colours and poses', async () => {
    const card = `MTYPE 1\nSITTER 0\nPOSE Sit1|anim1\nPOSE Sit2|anim2\nPOSE Drink|anim1\nPOSE PaintNails|anim2\nSYNC Close|anim1\nSYNC Couples1|anim2\nSYNC couples1|anim1\nSYNC couples2|anim2\nTOMENU Extras\nMENU Extras\nBUTTON Red|0\nBUTTON Coffee|0\nBUTTON Give Items|0\nBUTTON Sequence1|99\nSITTER 1\nPOSE Sit1|anim1\nPOSE Sit2|anim2\nSYNC Close|anim2\nSYNC Couples1|anim1\nSYNC couples1|anim2\nSYNC couples2|anim1`
    const plugins: Record<string, string> = {}
    for (const [k, v] of Object.entries(EX1)) plugins['ex ' + k] = v
    const t = await both({ card, use: ['sit', 'sit 1', ...Object.keys(plugins)], plugins, animations: ['anim1', 'anim2'], prims: 2 }, [
      sit('Alice'), wait(2000), touch('Alice'), click('Alice', 'Sit2'), touch('Alice'), click('Alice', 'Extras*'), click('Alice', 'Red'),
      click('Alice', 'Coffee'), wait(3000), click('Alice', 'Give Items'), wait(3000), click('Alice', '[BACK]'), click('Alice', 'Drink'), wait(3000), click('Alice', 'PaintNails'), wait(3000),
      sitWait('Bob'), wait(3000), touch('Bob'), click('Bob', 'Couples1'), touch('Alice'), click('Alice', 'Extras*'), click('Alice', 'Sequence1'), wait(6000), wait(6000), stand('Bob'), wait(3000), stand('Alice'), wait(3000),
    ])
    expect(diffs(t)).toEqual([])
    expect(t.ls.map((s) => s.err).filter((e) => e)).toEqual([])
    // and the examples did what their docs say
    const all = t.ls.flatMap((s) => [...s.chat, ...s.calls, ...s.linked])
    expect(all).toEqual(expect.arrayContaining([
      'im:0:Welcome!', 'im:0:Goodbye!', 'say:0:Sit2 selected!', 'say:0:Couples1 selected!',
      'whisper:0:Sequence \'Sequence1\' Started!', '90000|S:couples1|', '90000|S:Close|',
      'llSetColor[{"x":1,"y":0,"z":0},-1]',
    ]))
  })
})

// ---------------------------------------------------------------------------
// Differences
// ---------------------------------------------------------------------------
describe('LuaSitter1 vs AVsitter1: differences', () => {
  // FIXED (LuaSitter1 only, medium-high): a new sitter got no menu when sitting down.
  // AVsitter1 (MTYPE 0, the default, no AVselect): the pose menu opens when the avatar
  // sits. AVsit.lsl:101 is
  //   if (return_pages == 2 || llGetListLength(MENU_LIST) < 2 && (!helper_mode) && llGetInventoryType("AVselect") == INVENTORY_SCRIPT)
  // and in LSL && and || have the SAME precedence and group left to right, so this is
  //   ((return_pages == 2 || MENU_LIST < 2) && !helper_mode) && AVselect present.
  // LSsit used Lua precedence (`and` binds tighter), so every new sitter sent 99899 to an
  // LSselect that was not there and got no menu. LSsit now groups the condition as LSL does.
  it('a new sitter gets the pose menu on sit (regression: LSL && / || precedence in animation_menu)', async () => {
    const t = await both({ card: CARD1, use: ['sit'], animations: ANIMS }, [sit('Alice'), touch('Alice'), click('Alice', 'Sit2')])
    expect(t.av[0]!.dialog).toEqual(['Alice: \nPRODUCT\n ["Sit2","Sub*","[ADJUST]","Sit1"]'])
    expect(diffs(t)).toEqual([])
  })

  // FIXED (LuaSitter1 only, low-medium): the same precedence mistake in the [BACK] button.
  // AVsit.lsl:315 `if (menu_type == 3 || llGetListLength(MENU_LIST) == 1 && AVselect)`
  // is, in LSL, `(menu_type == 3 || MENU_LIST == 1) && AVselect present`: with MTYPE 3
  // and no AVselect, [BACK] in a submenu goes back to the top of the pose menu. LSsit
  // sent 99899 instead (nobody answered: the menu closed); it now groups as LSL does.
  it('MTYPE 3: [BACK] in a submenu returns to the pose menu (regression: LSL && / || precedence in the [BACK] handler)', async () => {
    const t = await both({ card: 'MTYPE 3\n' + CARD1, use: ['sit'], animations: ANIMS }, [
      sit('Alice'), linkmsg(90005, '3', '@Alice'), click('Alice', 'Sub*'), click('Alice', '[BACK]'), click('Alice', 'Sit2'),
    ])
    expect(t.av[3]!.dialog).toEqual(['Alice: \nPRODUCT\n ["Sit2","Sub*","[ADJUST]","Sit1"]'])
    expect(diffs(t)).toEqual([])
  })

  // FIXED (LuaSitter1 only, low; side effect of a FIX): after [ADJUST] > [HELPER] the
  // owner was unseated but kept playing the pose animation, and no 90065 (stand) was sent.
  // AVsitter1: AVadjuster unseats the sitters while handling 90100, before AVsit is in
  // helper mode, so AVsit sees a normal stand. LuaSitter1's LSadjuster unseats 2 s later
  // (its FIX waits for the poses), when LSsit is already in helper mode, and LSsit's
  // helper-mode CHANGED_LINK cleared the sitter silently. LSsit now handles an avatar that
  // was seated on the furniture and is gone as a normal stand (pose stopped, 90065), also
  // in helper mode. More cases in luasitter1/adjuster/sync-helper.test.ts.
  it('[HELPER] unseats the owner like a stand: animation stopped, 90065 sent (regression: LSadjuster unseats after helper mode started)', async () => {
    const t = await both({ card: 'MTYPE 1\n' + DOCS_CARD, use: ['sit', 'sit 1', 'adjuster', 'plus'], animations: DOCS_ANIMS, prims: 2, things: { helper: ['helperscript'] } }, [
      sit('Owner'), touch('Owner'), click('Owner', '[ADJUST]'), click('Owner', '[HELPER]'), wait(3000),
    ])
    expect(t.av[4]!.anims.Owner).toEqual([])
    expect(t.ls[4]!.anims.Owner).toEqual([])
    expect([...t.ls[3]!.linked, ...t.ls[4]!.linked]).toContain('90065||Owner')
  })

  // FIXED (LuaSitter1 only, cosmetic): DUMP wrote the position lines with 5 decimals.
  // AVsitter1 keeps the {name} positions and rotations as vectors in lists and DUMP says
  // them with llList2String, which writes 6 decimals ("<0.000000, -0.000050, 0.582960>"),
  // for adjusted and unadjusted lines alike (not the notecard's own text). LSsit used
  // (string)vector's 5 decimals; it now writes 6 decimals as AVsitter1.
  // Also FIXED: the 6 decimals were string.format("%.6f"), which rounds the binary value
  // (45.05 -> "45.049999"); LSL writes 7 significant digits ("45.050000", "123.456500").
  it('DUMP repeats unadjusted position lines as written in the notecard (regression: re-formatted with 5 decimals)', async () => {
    const lines = await helperDump()
    expect(lines.av.join('\n')).toContain('{Cuddle}<10.550000, -0.350000, 123.456500><45.050000, 0.450000, -10.550000>')
    expect(lines.ls).toEqual(lines.av)
  })
})
