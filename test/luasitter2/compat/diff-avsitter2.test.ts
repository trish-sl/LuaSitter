// Differential tests: AVsitter2 (the original LSL scripts in "Archive (Original AVSitter Source)/AVsitter2")
// against LuaSitter2 (SLua) on the same notecards, avatars and actions. rezless runs both.
//
// Each scenario builds the same furniture twice, once with the [AV] scripts and once with the
// [LS] scripts, runs the same steps on both, and after each step takes a snapshot of what users
// and plugins see: animations each avatar plays, where each avatar sits (position / rotation
// relative to the root), the sit target of each prim, dialogs (text and buttons in order),
// link messages (number, string, key; in order per sending script), chat (DUMP included),
// rezzed props and some calls (camera, sounds, rezzing, unsit).
//
// The snapshots are normalised for what differs on purpose or by nature: script names
// ([AV]sitA / [AV]sitB -> [LS]sit, [AV]prop / [AV]sequence -> [LS]plugins), product name and
// version, memory reports, avatar and random keys and channels, messages that only travelled
// between [AV]sitA and [AV]sitB (90299-90302), and the order between messages of different
// scripts sent in the same frame. Snapshot.rawLinked keeps the messages as sent.
//
// Loading the LSL: the sources are loaded from the archive as they are ("string #version" is
// fine: Second Life's compiler, like rezless, ignores the "#"). AVsitter reads its notecard a line
// per dataserver event, so each build waits until all scripts are quiet before the first step.
//
// Floats: rezless's LSL VM works in 32-bit floats and writes (string)float as Second Life (Mono)
// does (7 significant digits, then 6 decimals; checked in-world: AVsitter's FormatFloat(10.55, 1)
// is "10.6" in both). The DUMP tests use such values (10.55, 45.05, 0.35, 123.4565) and compare
// the chat text as it is (rawChat); float-format.test.ts compares the formatting itself.
//
// Tests marked it.fails show a real incompatibility (DIFF): the comment says what AVsitter does,
// what LuaSitter does, the cause and how much it matters for existing furniture and LSL plugins.
import { describe, it, expect } from 'vitest'
import path from 'node:path'
import { buildFurniture, LS2_SCRIPTS, OWNER, REPO } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'

// ---------------------------------------------------------------------------
// Loading the AVsitter2 LSL scripts
// ---------------------------------------------------------------------------
const AV2 = REPO + 'Archive (Original AVSitter Source)/AVsitter2/'

/** An LSL source from the archive, loaded as it is. */
function lsl(rel: string): string {
  return path.normalize(AV2 + rel)
}

const AV2_SCRIPTS: Record<string, string> = {
  '[AV]sitA': lsl('[AV]sitA.lsl'),
  '[AV]sitB': lsl('[AV]sitB.lsl'),
  '[AV]adjuster': lsl('[AV]adjuster.lsl'),
  '[AV]select': lsl('[AV]select.lsl'),
  '[AV]root-security': lsl('[AV]root-security.lsl'),
  '[AV]prop': lsl('Plugins/AVprop/[AV]prop.lsl'),
  '[AV]menu': lsl('Plugins/AVprop/[AV]menu.lsl'),
  '[AV]sequence': lsl('Plugins/AVsequence/[AV]sequence.lsl'),
  '[AV]faces': lsl('Plugins/AVfaces/[AV]faces.lsl'),
  '[AV]camera': lsl('Plugins/AVcamera/[AV]camera.lsl'),
  '[AV]object': lsl('Plugins/AVprop/[AV]object.lsl'),
}

// ---------------------------------------------------------------------------
// The two builds
// ---------------------------------------------------------------------------
type Kind = 'av' | 'ls'

/** Optional scripts, by role: the AVsitter2 script(s) and the LuaSitter2 one. */
const EXTRAS: Record<string, { av: string[]; ls: string[] }> = {
  adjuster: { av: ['[AV]adjuster'], ls: ['[LS]adjuster'] },
  select: { av: ['[AV]select'], ls: ['[LS]select'] },
  security: { av: ['[AV]root-security'], ls: ['[LS]root-security'] },
  prop: { av: ['[AV]prop'], ls: ['[LS]plugins'] },
  sequence: { av: ['[AV]sequence'], ls: ['[LS]plugins'] },
  menu: { av: ['[AV]menu'], ls: ['[LS]menu'] },
  faces: { av: ['[AV]faces'], ls: ['[LS]faces'] },
  camera: { av: ['[AV]camera'], ls: ['[LS]camera'] },
}

interface Setup {
  /** The AVpos notecard. */
  card?: string
  /** Number of sitters (sit scripts) and prims. Default 1. */
  sitters?: number
  prims?: number
  animations?: string[]
  extras?: string[]
  /** Other notecards. */
  notecards?: Record<string, string>
  /** Props (objects in the root prim) with the prop script inside ([AV]object / [LS]object). */
  props?: string[]
  /** Turn the furniture around Z by this many degrees. */
  turnZ?: number
}

interface Rig {
  kind: Kind
  f: Furniture
  /** Avatars of this build by short name ("Alice"). */
  av(name: string): Avatar
  names: Map<string, string>
  /** What was already reported. */
  seenLinked: number
  seenDialogs: Map<string, number>
  seenChat: Map<string, number>
  /** llMessageLinked calls of each script already matched to the linkset's log. */
  seenCalls: Map<string, number>
  seenAllCalls: Map<string, number>
  /** Notes from the steps (a button that was not there). */
  notes: string[]
}

const DEFAULT_ANIMS = ['anim1', 'anim2', 'anim3', 'anim4', 'animM', 'animF', 'anim5', 'anim6']

async function build(kind: Kind, s: Setup): Promise<Rig> {
  const n = s.sitters ?? 1
  const scripts: string[] = []
  for (let i = 0; i < n; i++) {
    const suffix = i === 0 ? '' : ` ${i}`
    if (kind === 'av') scripts.push(`[AV]sitA${suffix}`, `[AV]sitB${suffix}`)
    else scripts.push(`[LS]sit${suffix}`)
  }
  for (const e of s.extras ?? []) {
    for (const name of EXTRAS[e]![kind]) if (!scripts.includes(name)) scripts.push(name)
  }
  const f = await buildFurniture({
    sources: kind === 'av' ? AV2_SCRIPTS : LS2_SCRIPTS,
    scripts,
    prims: s.prims ?? n,
    notecards: { ...(s.card !== undefined ? { AVpos: s.card } : {}), ...(s.notecards ?? {}) },
    animations: s.animations ?? DEFAULT_ANIMS,
    objects: Object.fromEntries((s.props ?? []).map((p) => [p, [kind === 'av' ? '[AV]object' : '[LS]object']])),
  })
  const names = new Map<string, string>([[OWNER, 'Owner']])
  const avatars = new Map<string, Avatar>()
  const rig: Rig = {
    kind,
    f,
    names,
    seenLinked: 0,
    seenDialogs: new Map(),
    seenChat: new Map(),
    seenCalls: new Map(),
    seenAllCalls: new Map(),
    notes: [],
    av(name: string) {
      if (name === 'Owner') return { key: OWNER, name: 'Owner Resident' }
      let a = avatars.get(name)
      if (!a) {
        a = f.avatar(name)
        avatars.set(name, a)
        names.set(a.key, name)
      }
      return a
    },
  }
  if (s.turnZ) {
    // the furniture turned around Z (degrees), before the scripts start
    const h = (s.turnZ * Math.PI) / 360
    f.prims[0]!.params.rotation = { x: 0, y: 0, z: Math.sin(h), s: Math.cos(h) }
  }
  f.start()
  // AVsitter reads the notecard a line per dataserver event: wait until every script is quiet
  quiet(rig)
  return rig
}

// ---------------------------------------------------------------------------
// Normalising what each build shows
// ---------------------------------------------------------------------------
/** Script names: [AV]sitA / [AV]sitB -> [LS]sit, [AV]prop / [AV]sequence -> [LS]plugins, [AV]x -> [LS]x. */
function scriptName(name: string): string {
  return name
    .replace(/\[AV\]sit[AB]/g, '[LS]sit')
    .replace(/\[AV\](prop|sequence|favs)/g, '[LS]plugins')
    .replace(/\[AV\]/g, '[LS]')
}

function normText(r: Rig, text: string): string {
  let t = text
  for (const [key, name] of r.names) t = t.split(key).join(`<${name}>`)
  // other keys (rezzed props, generated keys) are random
  t = t.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (k) => (k === '00000000-0000-0000-0000-000000000000' ? k : '<uuid>'))
  t = t.replace(/\[(2\.2p0\d|3\.0-lua1)\]/g, '[VER]').replace(/\] LuaSitter (faces|camera) loading\.\.\./, '] Loading...')
    .replace(/AVsitter™?( [A-Za-z ]+?)? ?2\.2p0\d/g, 'PRODUCT$1').replace(/AVmenu™ 2\.2p0\d/g, 'PRODUCT menu').replace(/LuaSitter( [A-Za-z ]+?)? ?3\.0-lua1/g, 'PRODUCT$1')
  return scriptName(t)
}

/**
 * Vectors as text: LSL writes a vector taken from a list with 6 decimals ("<0.000000, ...>"),
 * a (string) cast with 5; compare the numbers only (the format has its own test below).
 */
function normVectors(t: string): string {
  return t.replace(/<(-?[\d.]+(?:e-?\d+)?), ?(-?[\d.]+(?:e-?\d+)?), ?(-?[\d.]+(?:e-?\d+)?)>/g, (_, a: string, b: string, c: string) =>
    `<${[a, b, c].map((v) => { const n = Math.round(Number(v) * 1000) / 1000; return n === 0 ? '0' : String(n) }).join(',')}>`)
}

/** Messages that only travelled between [AV]sitA and [AV]sitB (LINK_MESSAGES.md: no longer sent). */
const INTERNAL = new Set([90299, 90300, 90301, 90302])

interface Snapshot {
  step: string
  sitting: Record<string, { anims: string[]; pos: string; rot: string } | null>
  dialogs: { to: string; script: string; text: string; buttons: string[] }[]
  linked: string[]
  /** The link messages as sent (no vector or 90045 SITTERS normalisation). */
  rawLinked: string[]
  chat: string[]
  /** The chat as said (no vector normalisation): DUMP lines, compared byte for byte. */
  rawChat: string[]
  /** Rezzed props: name, position relative to the furniture, rotation, attachment. */
  props: string[]
  /** Calls of some functions, per script: camera, touch text, sounds, rezzing, unsit. */
  calls: string[]
  /** The sit target of each prim. */
  targets: string[]
}

/** Functions whose calls are compared (with their arguments). */
const WATCHED = new Set(['llSetLinkCamera', 'llSetCameraParams', 'llClearCameraParams', 'llSetCameraEyeOffset', 'llSetCameraAtOffset',
  'llSetSitText', 'llSetTouchText', 'llPlaySound', 'llLoopSound', 'llStopSound', 'llPreloadSound', 'llTriggerSound',
  'llSetKeyframedMotion', 'llUnSit', 'llRezObject', 'llRezAtRoot'])

/** JSON with numbers rounded to 3 decimals. */
const json = (a: unknown) => JSON.stringify(a, (_k, v) => (typeof v === 'number' ? r3(v) : v))

const r3 = (x: number) => (Math.abs(x) < 0.0005 ? 0 : Math.round(x * 1000) / 1000)

function euler(q: { x: number; y: number; z: number; s: number }): string {
  // ZYX as llRot2Euler
  const { x, y, z, s } = q
  const ex = Math.atan2(2 * (s * x + y * z), 1 - 2 * (x * x + y * y))
  const sinp = 2 * (s * y - z * x)
  const ey = Math.abs(sinp) >= 1 ? Math.sign(sinp) * Math.PI / 2 : Math.asin(sinp)
  const ez = Math.atan2(2 * (s * z + x * y), 1 - 2 * (y * y + z * z))
  const d = (v: number) => { const a = Math.round(v * 180 / Math.PI * 10) / 10; return a === 0 ? 0 : a }
  return `<${d(ex)},${d(ey)},${d(ez)}>`
}

function snapshot(r: Rig, step: string, who: string[]): Snapshot {
  const f = r.f
  f.settle(0)
  const sitting: Snapshot['sitting'] = {}
  for (const name of who) {
    const a = r.av(name)
    const wa = f.world.avatars.find((x) => x.key === a.key)!
    if (!wa.sittingOn || !wa.sitPlacement) { sitting[name] = null; continue }
    const p = wa.sitPlacement.position
    sitting[name] = {
      anims: [...f.playing(a)].sort(),
      pos: `<${r3(p.x)},${r3(p.y)},${r3(p.z)}>`,
      rot: euler(wa.sitPlacement.rotation),
    }
  }
  const dialogs: Snapshot['dialogs'] = []
  for (const [name, s] of Object.entries(f.scripts)) {
    const from = r.seenDialogs.get(name) ?? 0
    for (const d of s.dialogs.slice(from)) {
      dialogs.push({ to: r.names.get(d.agent.toLowerCase()) ?? d.agent, script: scriptName(name), text: normText(r, d.message), buttons: [...d.buttons].map((b) => normText(r, b)) })
    }
    r.seenDialogs.set(name, s.dialogs.length)
  }
  dialogs.sort((a, b) => (a.to + a.script).localeCompare(b.to + b.script))
  const all = f.linkset.linkedMessages
  // Who sent each message: match the linkset's log with each script's llMessageLinked calls.
  const pending = new Map<string, { num: number; str: string; id: string }[]>()
  for (const [name, s] of Object.entries(f.scripts)) {
    const calls = s.calls.filter((c) => c.name === 'llMessageLinked')
    pending.set(name, calls.slice(r.seenCalls.get(name) ?? 0).map((c) => ({ num: Number(c.args[1]), str: String(c.args[2]), id: String(c.args[3]) })))
    r.seenCalls.set(name, calls.length)
  }
  const streams = new Map<string, string[]>()
  const raw = new Map<string, string[]>()
  for (const m of all.slice(r.seenLinked)) {
    let sender = '?'
    for (const [name, list] of pending) {
      const c = list[0]
      if (c && c.num === m.num && c.str === String(m.str) && c.id === String(m.id)) { sender = name; list.shift(); break }
    }
    if (INTERNAL.has(m.num)) continue
    const key = scriptName(sender)
    if (!streams.has(key)) streams.set(key, [])
    if (!raw.has(key)) raw.set(key, [])
    raw.get(key)!.push(`${m.num}|${normText(r, String(m.str))}|${normText(r, String(m.id))}`)
    let id = normVectors(normText(r, String(m.id)))
    if (m.num === 90055) {
      // a pose without a {position} line: AVsitter sends "0|0", LuaSitter "<0,0,0>|<0,0,0>" (own test)
      const p = id.split('|')
      for (const i of [2, 3]) if (p[i] === '0') p[i] = '<0,0,0>'
      id = p.join('|')
    }
    let str = normVectors(normText(r, String(m.str)))
    if (m.num === 90045) {
      // the SITTERS field is a snapshot taken a frame earlier or later (own tests)
      const p = str.split('|')
      if (p.length > 4) p[4] = 'SITTERS'
      str = p.join('|')
    }
    streams.get(key)!.push(`${m.num}|${str}|${id}`)
  }
  r.seenLinked = all.length
  // Messages of different scripts in the same frame have no fixed order between them
  // ([AV]sitA/[AV]sitB pairs interleave differently from one [LS]sit): compare per sender.
  // [AV]sitA and [AV]sitB of one sitter are one stream; their messages interleave by timing: compare them as a set
  const ordered = (k: string, list: string[]) => (k.startsWith('[LS]sit') ? [...list].sort() : list)
  const linked = [...streams.keys()].sort().flatMap((k) => ordered(k, streams.get(k)!).map((x) => `${k}: ${x}`))
  const rawLinked = [...raw.keys()].sort().flatMap((k) => raw.get(k)!.map((x) => `${k}: ${x}`))
  const chat: string[] = []
  const rawChat: string[] = []
  for (const [name, s] of Object.entries(f.scripts)) {
    const from = r.seenChat.get(name) ?? 0
    for (const c of s.chat.slice(from)) {
      // memory reports differ by nature (LSL 64 KB, SLua 128 KiB)
      if (/Items Ready, Mem=|Mem=\d+|Memory: /.test(c.text)) continue
      // deliberate, documented: the adjuster reminds the creator on every rez (whats-new.md)
      if (c.text.startsWith('NOTICE: "[LS]adjuster" is a setup tool')) continue
      // owner notes while loading ("Loading..."): [AV]prop says one, [LS]plugins none
      if (/^\S+\[(2\.2p0\d|3\.0-lua1)\] (LuaSitter \w+ l|L)oading\.\.\.$/.test(c.text)) continue
      // random channels (props, helpers, adjuster)
      const ch = Math.abs(c.channel) > 1000 && c.channel !== 2147483647 ? 'CHANNEL' : c.channel
      chat.push(`${scriptName(name)}|${c.type}|${ch}|${normVectors(normText(r, c.text))}`)
      rawChat.push(`${scriptName(name)}|${c.type}|${ch}|${normText(r, c.text)}`)
    }
    r.seenChat.set(name, s.chat.length)
  }
  chat.sort()
  rawChat.sort()
  chat.push(...r.notes)
  rawChat.push(...r.notes.splice(0))
  const props = r.f.rezzed().map((l) => {
    const root = l.prims[0]!
    const p = root.regionPosition()
    const at = l.attachment ? ` worn by <${r.names.get(l.attachment.avatar) ?? '?'}> on ${l.attachment.point}` : ''
    return `${root.name} <${r3(p.x - 128)},${r3(p.y - 128)},${r3(p.z - 25)}> ${euler(root.regionRotation())}${at}`
  }).sort()
  const calls: string[] = []
  for (const [name, s] of Object.entries(f.scripts)) {
    const all = s.calls
    const from = r.seenAllCalls.get(name) ?? 0
    for (const c of all.slice(from)) {
      if (!WATCHED.has(c.name)) continue
      calls.push(`${scriptName(name)}: ${c.name}(${c.args.map((a) => normVectors(normText(r, typeof a === 'object' ? json(a) : typeof a === 'number' && Math.abs(a) > 1_000_000 ? 'RANDOM' : String(a)))).join(', ')})`)
    }
    r.seenAllCalls.set(name, all.length)
  }
  const targets = f.prims.map((pr) => {
    const t = pr.params.sitTarget
    return t.enabled ? `${pr.linkNumber}: ${json(t.offset)} ${euler(t.rotation)}` : `${pr.linkNumber}: none`
  })
  return { step, sitting, dialogs, linked, rawLinked, chat, rawChat, props, calls, targets }
}

/** Let time pass until no script says or sends anything for 3 s (at most 120 s). */
function quiet(r: Rig) {
  const f = r.f
  const count = () => f.linkset.linkedMessages.length + Object.values(f.scripts).reduce((n, s) => n + s.chat.length + s.dialogs.length, 0)
  let last = -1
  let still = 0
  for (let t = 0; t < 120 && still < 3; t++) {
    f.settle(1_000)
    const c = count()
    still = c === last ? still + 1 : 0
    last = c
  }
}

type Step = [label: string, run: (r: Rig) => void]

interface Run { av: Snapshot[]; ls: Snapshot[] }

/** Build both, run the steps on each, snapshot after each step. */
async function both(setup: Setup, who: string[], steps: Step[]): Promise<Run> {
  const out: Run = { av: [], ls: [] }
  for (const kind of ['av', 'ls'] as Kind[]) {
    const r = await build(kind, setup)
    for (const name of who) r.av(name)
    out[kind].push(snapshot(r, 'start', who))
    for (const [label, run] of steps) {
      run(r)
      r.f.settle(3_000)
      out[kind].push(snapshot(r, label, who))
    }
  }
  return out
}

type Aspect = 'sitting' | 'dialogs' | 'linked' | 'rawLinked' | 'chat' | 'rawChat' | 'props' | 'calls' | 'targets'
const pick = (s: Snapshot[], aspects: Aspect[]) => s.map((x) => {
  const o: Record<string, unknown> = { step: x.step }
  for (const a of aspects) o[a] = x[a]
  return o
})

/** Expect both builds to show the same (in the given aspects). */
function same(run: Run, aspects: Aspect[] = ['sitting', 'dialogs', 'linked', 'chat', 'props', 'targets', 'calls']) {
  // a step that clicked a button AVsitter did not show tests nothing
  expect(run.av.flatMap((x) => x.chat.filter((c) => c.startsWith('click failed')))).toEqual([])
  expect(pick(run.ls, aspects)).toEqual(pick(run.av, aspects))
}

// ---------------------------------------------------------------------------
// Step helpers
// ---------------------------------------------------------------------------
const sit = (name: string, link?: number): Step => [`${name} sits${link ? ` on ${link}` : ''}`, (r) => r.f.sit(r.av(name), link)]
const stand = (name: string): Step => [`${name} stands`, (r) => r.f.stand(r.av(name))]
const click = (name: string, button: string): Step => [`${name} clicks ${button}`, (r) => {
  try { r.f.click(r.av(name), button) } catch (e) { r.notes.push(`click failed: ${name} ${button}: ${String(e).replace(/[da-f-]{36}/g, '<key>').replace(/[AV]sitB|[LS]sit/g, 'SIT')}`) }
}]
const touch = (name: string, link?: number): Step => [`${name} touches`, (r) => r.f.touch(r.av(name), link)]
/** A plugin's llMessageLinked(LINK_SET, num, str, id); "<Alice>" in str/id becomes Alice's key. */
const plugin = (num: number, str: string, id: string): Step => [`plugin ${num} ${str} ${id}`, (r) => {
  const sub = (t: string) => t.replace(/<(\w+)>/g, (_, n: string) => r.av(n).key)
  r.f.broadcast(num, sub(str), sub(id))
}]
const wait = (ms: number): Step => [`wait ${ms}`, (r) => r.f.settle(ms)]


// ---------------------------------------------------------------------------
// Notecards
// ---------------------------------------------------------------------------
/** docs/avsitter/avsitter2_avpos.md: two sitters, POSE and SYNC, nested TOMENU / MENU. */
const COUPLES = `SITTER 0
TOMENU Singles
TOMENU Couples
MENU Singles
POSE Sit1|anim1
POSE Sit2|anim2
MENU Couples
TOMENU Laying
TOMENU Kissing
MENU Laying
SYNC Lay1|anim3
SYNC Lay2|anim4
MENU Kissing
SYNC Kiss1|anim5
SITTER 1
TOMENU Singles
TOMENU Couples
MENU Singles
POSE Sit1|anim1
POSE Sit2|anim2
MENU Couples
TOMENU Laying
TOMENU Kissing
MENU Laying
SYNC Lay1|anim6
SYNC Lay2|animM
MENU Kissing
SYNC Kiss1|animF
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0.1,0,0.5><0,0,45>
{Lay1}<0,0.2,0.3><0,90,0>
{Lay2}<0,0.3,0.3><0,90,180>
{Kiss1}<0.2,0,0.6><0,0,90>
`

function twoSitterCard(head = ''): string {
  return `${head}
SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
SYNC Hug|anim3
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.7><0,0,90>
{Hug}<0.3,0,0.5><0,0,180>
SITTER 1
POSE Sit1|anim1
POSE Sit3|anim4
SYNC Hug|anim5
{Sit1}<1,0,0.5><0,0,0>
{Sit3}<1,0,0.4><0,0,-90>
{Hug}<-0.3,0,0.5><0,0,0>
`
}

function manyPoses(n: number, head = ''): string {
  const lines = [head, 'SITTER 0']
  for (let i = 0; i < n; i++) lines.push(`POSE P${i}|anim${(i % 4) + 1}`)
  for (let i = 0; i < n; i++) lines.push(`{P${i}}<0,0,${(i / 100).toFixed(2)}><0,0,${i}>`)
  return lines.join('\n')
}

describe('diff AVsitter2 vs LuaSitter2: sitting and the pose menu', () => {
  it('one sitter: sit, choose a pose, stand', async () => {
    same(await both({ card: 'SITTER 0\nPOSE Sit1|anim1\nPOSE Sit2|anim2\n{Sit1}<0,0,0.5><0,0,0>\n{Sit2}<0,0,0.7><0,0,90>' },
      ['Alice'], [sit('Alice'), click('Alice', 'Sit2'), stand('Alice')]))
  })

  it('docs couples notecard: nested menus, SYNC across sitters, [BACK]', async () => {
    same(await both({ card: COUPLES, sitters: 2 }, ['Alice', 'Bob'], [
      sit('Alice'), sit('Bob'),
      click('Alice', 'Couples*'), click('Alice', 'Laying*'), click('Alice', 'Lay2'),
      click('Bob', 'Couples*'), click('Bob', 'Kissing*'), click('Bob', 'Kiss1'),
      click('Bob', '[BACK]'), click('Bob', '[BACK]'), click('Bob', 'Singles*'), click('Bob', 'Sit2'),
      click('Alice', '[BACK]'), click('Alice', '[BACK]'),
      stand('Bob'), stand('Alice'),
    ]))
  })

  it('two sitters: SYNC, swap with [SWAP], stand', async () => {
    same(await both({ card: twoSitterCard(), sitters: 2 }, ['Alice', 'Bob'], [
      sit('Alice'), sit('Bob'), click('Alice', 'Hug'), click('Bob', 'Sit3'), click('Alice', '[SWAP]'),
      stand('Alice'), sit('Carol'), stand('Bob'),
    ]))
  })

  it('paging: 30 poses, [>>] round the pages and [<<]', async () => {
    same(await both({ card: manyPoses(30) }, ['Alice'], [
      sit('Alice'), click('Alice', '[>>]'), click('Alice', '[>>]'), click('Alice', '[>>]'), click('Alice', '[<<]'), click('Alice', '[<<]'),
      click('Alice', 'P10'),
    ]))
  })

  for (const mtype of [0, 1, 2, 3, 4]) {
    it(`MTYPE ${mtype}: sit, touch, choose`, async () => {
      same(await both({ card: twoSitterCard(`MTYPE ${mtype}`), sitters: 2 }, ['Alice', 'Bob'], [
        sit('Alice'), touch('Alice'), ...(mtype < 3 ? [click('Alice', 'Sit2')] : []), sit('Bob'), touch('Bob'), touch('Owner'),
      ]))
    })
  }

  for (const etype of [0, 1, 2]) {
    it(`ETYPE ${etype}: SYNC, then the partner leaves or picks a POSE`, async () => {
      same(await both({ card: twoSitterCard(`ETYPE ${etype}`), sitters: 2 }, ['Alice', 'Bob'], [
        sit('Alice'), sit('Bob'), click('Alice', 'Hug'), click('Bob', 'Sit3'), click('Alice', 'Hug'), stand('Bob'),
      ]))
    })
  }

  for (const sw of [0, 1, 2]) {
    it(`SWAP ${sw}: the [SWAP] button`, async () => {
      same(await both({ card: COUPLES.replace('SITTER 0', `SWAP ${sw}\nSITTER 0`), sitters: 2 }, ['Alice', 'Bob'], [
        sit('Alice'), sit('Bob'), click('Alice', 'Couples*'),
      ]))
    })
  }

  for (const am of [0, 1, 2, 3]) {
    it(`AMENU ${am}: the [ADJUST] button`, async () => {
      same(await both({ card: COUPLES.replace('SITTER 0', `AMENU ${am}\nSITTER 0`), sitters: 2 }, ['Alice'], [
        sit('Alice'), click('Alice', 'Singles*'),
      ]))
    })
  }

  it('TEXT, BRAND and SITTER names in the menu text', async () => {
    same(await both({ card: twoSitterCard('TEXT Hello\nWorld\nBRAND My Bench').replace('SITTER 0', 'SITTER 0|Lefty').replace('SITTER 1', 'SITTER 1|Righty'), sitters: 2 }, ['Alice', 'Bob'], [
      sit('Alice'), sit('Bob'), click('Bob', 'Sit3'),
    ]))
  })

  it('SET: each avatar goes to a set sitter', async () => {
    const card = twoSitterCard().replace('SITTER 1\n', 'SITTER 1\nSET 0\n')
    same(await both({ card, sitters: 2 }, ['Alice', 'Bob'], [sit('Alice'), sit('Bob'), stand('Alice'), sit('Carol')]))
  })

  it('sitting on a given prim (sit target per prim)', async () => {
    same(await both({ card: twoSitterCard(), sitters: 2 }, ['Alice', 'Bob'], [sit('Alice', 2), sit('Bob', 1), stand('Alice'), sit('Carol', 2)]))
  })

  it('more sitters than prims (WARN)', async () => {
    same(await both({ card: twoSitterCard(), sitters: 2, prims: 1 }, ['Alice', 'Bob'], [sit('Alice'), sit('Bob')]))
  })
})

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

describe('diff AVsitter2 vs LuaSitter2: personal [ADJUST] menu', () => {
  const card = twoSitterCard()
  it('position and rotation steps, [DEFAULT], [SAVE], another pose and back', async () => {
    same(await both({ card, sitters: 2 }, ['Alice', 'Bob'], [
      sit('Alice'), click('Alice', '[ADJUST]'),
      click('Alice', 'X+'), click('Alice', 'Z-'), click('Alice', '0.05m'), click('Alice', 'Y+'), click('Alice', '0.25m'), click('Alice', 'X-'),
      click('Alice', 'Position'), click('Alice', 'Z+'), click('Alice', '1°'), click('Alice', 'X+'),
      click('Alice', '[SAVE]'), click('Alice', '[BACK]'), click('Alice', 'Sit2'), click('Alice', 'Sit1'),
      click('Alice', '[ADJUST]'), click('Alice', '[DEFAULT]'), click('Alice', '[BACK]'),
    ]))
  })

  it('[ADJUST] with the adjuster present (owner and sitter)', async () => {
    same(await both({ card, sitters: 2, extras: ['adjuster'] }, ['Alice', 'Owner'], [
      sit('Alice'), click('Alice', '[ADJUST]'), sit('Owner'), click('Owner', '[ADJUST]'),
    ]))
  })

  it('ADJUST line buttons from another avatar than the sitter (AMENU 4 flag)', async () => {
    for (const am of [2, 6]) {
      same(await both({ card: `AMENU ${am}\nADJUST Extra|90310\n` + card, sitters: 2 }, ['Alice'], [
        sit('Alice'), click('Alice', '[ADJUST]'), click('Alice', 'Extra'),
      ]))
    }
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

/** Give an avatar a male shape (llGetObjectDetails OBJECT_BODY_SHAPE_TYPE reads visual param 80). */
const male = (name: string): Step => [`${name} is male`, (r) => {
  const wa = r.f.world.avatars.find((a) => a.key === r.av(name).key)!
  wa.visualParams[80] = 1
}]

describe('diff AVsitter2 vs LuaSitter2: genders', () => {
  const card = `SITTER 0|Her|F
POSE Sit1|anim1
POSE SitF|animF|F
POSE SitM|animM|M
{Sit1}<0,0,0.5><0,0,0>
{SitF}<0,0,0.6><0,0,0>
{SitM}<0,0,0.7><0,0,0>
SITTER 1|Him|M
POSE Sit1|anim1
POSE SitM|animM|M
{Sit1}<1,0,0.5><0,0,0>
{SitM}<1,0,0.7><0,0,0>`
  it('a male sitter takes the M seat first and gets the M pose', async () => {
    same(await both({ card, sitters: 2 }, ['Alice', 'Bob'], [male('Bob'), sit('Bob'), sit('Alice'), stand('Bob'), stand('Alice'), sit('Alice')]))
  })
  it('one seat with M / F poses', async () => {
    same(await both({ card: card.split('SITTER 1')[0], sitters: 1 }, ['Alice', 'Bob'], [male('Bob'), sit('Bob'), stand('Bob'), sit('Alice')]))
  })
})

describe('diff AVsitter2 vs LuaSitter2: [AV]select / [LS]select', () => {
  const card = (select: number) => `SELECT ${select}
TEXT Pick a seat\\n
SITTER 0|Left
POSE Sit1|anim1
SYNC Hug|anim3
{Sit1}<0,0,0.5><0,0,0>
{Hug}<0,0,0.5><0,0,0>
SITTER 1|Right
POSE Sit1|anim1
SYNC Hug|anim4
{Sit1}<1,0,0.5><0,0,0>
{Hug}<1,0,0.5><0,0,0>
SITTER 2|Middle
POSE Sit1|anim1
{Sit1}<2,0,0.5><0,0,0>`
  for (const sel of [0, 1, 2]) {
    it(`SELECT ${sel}: seat menu, move to a free seat, swap with a sitter`, async () => {
      same(await both({ card: card(sel), sitters: 3, extras: ['select'] }, ['Alice', 'Bob'], [
        sit('Alice'), click('Alice', 'Middle'), sit('Bob'), touch('Bob'), click('Bob', '[BACK]'),
      ]))
    })
  }
  it('SELECT 0 with a SYNC playing: the partner seat shows the name', async () => {
    same(await both({ card: card(0), sitters: 3, extras: ['select'] }, ['Alice', 'Bob'], [
      // (choosing your own seat is a deliberate change, AVsitter PR #158: not compared)
      sit('Alice'), touch('Alice'), sit('Bob'), touch('Bob'), click('Bob', 'Hug'), click('Alice', '[BACK]'),
    ]))
  })
})

describe('diff AVsitter2 vs LuaSitter2: [AV]root-security / [LS]root-security', () => {
  it('touch by a sitter, a stranger and the owner; the [SECURITY] menu', async () => {
    same(await both({ card: twoSitterCard(), sitters: 2, extras: ['security'] }, ['Alice', 'Bob'], [
      sit('Alice'), touch('Alice'), touch('Bob'), touch('Owner'), click('Alice', '[ADJUST]'), sit('Owner'), click('Owner', '[ADJUST]'),
      click('Owner', '[SECURITY]'),
    ]))
  })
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

describe('diff AVsitter2 vs LuaSitter2: more menus and poses', () => {
  const three = `SITTER 0
POSE Sit1|anim1
SYNC Trio|anim3
SYNC Duo|anim5
{Sit1}<0,0,0.5><0,0,0>
{Trio}<0,0,0.5><0,0,30>
{Duo}<0,0,0.5><0,0,60>
SITTER 1
POSE Sit1|anim1
SYNC Trio|anim4
SYNC Duo|anim6
{Sit1}<1,0,0.5><0,0,0>
{Trio}<1,0,0.5><0,0,30>
{Duo}<1,0,0.5><0,0,60>
SITTER 2
POSE Sit1|anim1
SYNC Trio|anim2
{Sit1}<2,0,0.5><0,0,0>
{Trio}<2,0,0.5><0,0,30>`
  it('three sitters: SYNC for all, SYNC for two, [SWAP] round the seats', async () => {
    same(await both({ card: three, sitters: 3 }, ['Alice', 'Bob', 'Carol'], [
      sit('Alice'), sit('Bob'), sit('Carol'), click('Bob', 'Trio'), click('Carol', 'Sit1'), click('Alice', 'Duo'),
      click('Alice', '[SWAP]'), click('Carol', '[SWAP]'), stand('Bob'), click('Alice', '[SWAP]'), plugin(90008, 'Trio', '2'),
    ]))
  })

  it('submenus: paging inside a submenu, [BACK] from page 2, TOMENU without MENU, MENU without TOMENU', async () => {
    const lines = ['SITTER 0', 'TOMENU Big', 'TOMENU Ghost', 'POSE Top|anim1', 'MENU Hidden', 'POSE InHidden|anim2', 'MENU Big']
    for (let i = 0; i < 20; i++) lines.push(`POSE B${i}|anim${(i % 3) + 1}`)
    lines.push('{Top}<0,0,0.5><0,0,0>')
    same(await both({ card: lines.join('\n') }, ['Alice'], [
      sit('Alice'), click('Alice', 'Big*'), click('Alice', '[>>]'), click('Alice', 'B15'), click('Alice', '[<<]'), click('Alice', '[BACK]'),
      click('Alice', 'Ghost*'), plugin(90005, 'Hidden', '<Alice>'), click('Alice', 'InHidden'), click('Alice', '[BACK]'),
    ]))
  })

  it('names that look like numbers, buttons or menus', async () => {
    same(await both({ card: `SITTER 0
POSE 1|anim1
POSE 0|anim2
POSE Same|anim3
TOMENU Same
MENU Same
BUTTON Same|90111
POSE Deep|anim4
{1}<0,0,0.5><0,0,0>
{0}<0,0,0.6><0,0,0>` }, ['Alice'], [
      sit('Alice'), click('Alice', '0'), click('Alice', 'Same'), click('Alice', 'Same*'), click('Alice', 'Same'), touch('Alice'),
      plugin(90000, '1', ''), plugin(90000, '0', '0'), plugin(90000, 'Same', '0'),
    ]))
  })

  it('soft / hard animation variants (anim+ / anim-) in a V submenu', async () => {
    same(await both({ card: `SITTER 0
TOMENU Love
MENU Love|V
POSE Slow|anim1
POSE Fast|anim2
{Slow}<0,0,0.5><0,0,0>`, animations: ['anim1', 'anim1+', 'anim1-', 'anim2'] }, ['Alice'], [
      sit('Alice'), click('Alice', 'Love*'), click('Alice', 'Slow'), click('Alice', 'Harder >>'), click('Alice', 'Harder >>'),
      click('Alice', '<< Softer'), click('Alice', '<< Softer'), click('Alice', '<< Softer'), click('Alice', 'Fast'), click('Alice', 'Slow'),
    ]))
  })

  it('a stranger, then the owner, touches while someone sits (Menu for ...)', async () => {
    same(await both({ card: twoSitterCard(), sitters: 2 }, ['Alice', 'Bob'], [
      sit('Alice'), touch('Bob'), touch('Owner'), plugin(90005, '', '<Bob>|<Alice>'), click('Bob', 'Sit2'),
    ]))
  })
})

describe('diff AVsitter2 vs LuaSitter2: turned furniture, LROT, KFM', () => {
  for (const head of ['', 'LROT 1', 'KFM 1']) {
    it(`furniture turned 90°${head ? `, ${head}` : ''}: sit and move with the [ADJUST] arrows`, async () => {
      same(await both({ card: twoSitterCard(head), sitters: 2, turnZ: 90 }, ['Alice', 'Bob'], [
        sit('Alice'), sit('Bob', 2), click('Alice', '[ADJUST]'), click('Alice', 'X+'), click('Alice', 'Y-'), click('Alice', 'Position'),
        click('Alice', 'Z+'), click('Bob', 'Sit3'), click('Alice', '[DEFAULT]'),
      ]), ['sitting', 'dialogs', 'linked', 'chat', 'targets', 'calls'])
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

describe('diff AVsitter2 vs LuaSitter2: upstream races LuaSitter does not have', () => {
  it('stand in the same frame as a pose change: LuaSitter resets the seat to the first pose, AVsitter keeps the new one', async () => {
    // AVsitter: [AV]sitA resets to the first pose when the last sitter stands, then [AV]sitB's
    // 90055 for the pose chosen in the same frame arrives and sets it again: the next sitter
    // gets that pose (DFLT 1 says: the first pose). LuaSitter applies the choice at once, so
    // the reset comes last. Not a compatibility problem: the documented DFLT behaviour.
    const run = await both({ card: twoSitterCard(), sitters: 2 }, ['Alice'], [
      sit('Alice'), ['click Sit2 and stand in the same frame', (r) => {
        const a = r.av('Alice')
        r.f.script(r.f.lastDialog(a).script).answerDialog('Sit2', { name: a.name })
        r.f.stand(a)
      }], sit('Alice'),
    ])
    expect(run.av.at(-1)!.sitting['Alice']!.pos).toBe('<0,0,0.7>')
    expect(run.ls.at(-1)!.sitting['Alice']!.pos).toBe('<0,0,0.5>')
    expect(run.ls.at(-1)!.sitting['Alice']!.anims).toEqual(['anim1'])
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

describe('DIFF AVsitter2 vs LuaSitter2: text after a number inside a vector', () => {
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

describe('diff AVsitter2 vs LuaSitter2: [AV]menu / [LS]menu (a menu prim without sitters)', () => {
  const card = `TEXT Choose something\\n
TOMENU Lights
TOMENU Props
BUTTON Bell|90460|ding
BUTTON Who|90461|x|<C>
MENU Lights
BUTTON On|90470|on
BUTTON Off|90470|off
MENU Props
BUTTON Ball
BUTTON Clear
PROP Ball|ball|G1|<0,0,1>|<0,0,0>
PROP Clear||G1
BUTTON Shared|90480`
  it('touch, submenus, buttons, [BACK], props', async () => {
    const run = await both({ card, sitters: 0, prims: 1, extras: ['menu', 'prop'], props: ['ball'] }, ['Alice'], [
      touch('Alice'), click('Alice', 'Bell'), touch('Alice'), click('Alice', 'Lights*'), click('Alice', 'On'), touch('Alice'), click('Alice', 'Lights*'), click('Alice', '[BACK]'),
      click('Alice', 'Props*'), click('Alice', 'Ball'), touch('Alice'), click('Alice', 'Props*'), click('Alice', 'Clear'), touch('Alice'), click('Alice', 'Who'),
    ])
    // Deliberate (the [LS]menu header, PR #78): the menu [AV]prop / [LS]plugins sends back after a
    // prop button (90005 "") re-shows the submenu the avatar was in; [AV]menu went to the top menu.
    const after = (s: Snapshot[], step: string) => s.find((x) => x.step === step)!.dialogs.map((d) => d.buttons)
    expect(after(run.av, 'Alice clicks Ball')).toEqual([['Bell', 'Who', '[OWNER]', 'Lights*', 'Props*']])
    expect(after(run.ls, 'Alice clicks Ball')).toEqual([['Clear', 'Shared', '[OWNER]', '[BACK]', 'Ball']])
    for (const s of [...run.av, ...run.ls]) if (s.step === 'Alice clicks Ball' || s.step === 'Alice clicks Clear') s.dialogs = []
    same(run)
  })
  // (90004 / 90005 with a submenu name: deliberate change, AVsitter PR #78)
  it('90005 from a plugin', async () => {
    same(await both({ card, sitters: 0, prims: 1, extras: ['menu'] }, ['Alice'], [
      plugin(90005, '', '<Alice>'),
    ]))
  })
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

describe('diff AVsitter2 vs LuaSitter2: a controller using a sitter\'s menu', () => {
  for (const am of [2, 6]) {
    it(`AMENU ${am}: the owner controls Alice's menu: poses, [ADJUST], ADJUST buttons, BUTTON <C> / <S>`, async () => {
      const card = `AMENU ${am}\nADJUST Extra|90490\n` + twoSitterCard().replace('SYNC Hug|anim3\n', 'SYNC Hug|anim3\nBUTTON Ctl|90491|hi|<C>\nBUTTON Sit|90492|hi|<S>\nBUTTON Plain|90493\n')
      same(await both({ card, sitters: 2 }, ['Alice'], [
        sit('Alice'), plugin(90005, '', '<Owner>|<Alice>'), click('Owner', 'Sit2'), click('Owner', 'Ctl'),
        plugin(90005, '', '<Owner>|<Alice>'), click('Owner', 'Sit'), plugin(90005, '', '<Owner>|<Alice>'), click('Owner', 'Plain'),
        plugin(90005, '', '<Owner>|<Alice>'), click('Owner', '[ADJUST]'), click('Owner', 'Extra'),
      ]))
    })
  }
})
