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
import { it, expect } from 'vitest'
import path from 'node:path'
import { buildFurniture, LS2_SCRIPTS, OWNER, REPO } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'

// ---------------------------------------------------------------------------
// Loading the AVsitter2 LSL scripts
// ---------------------------------------------------------------------------
export const AV2 = REPO + 'Archive (Original AVSitter Source)/AVsitter2/'

/** An LSL source from the archive, loaded as it is. */
export function lsl(rel: string): string {
  return path.normalize(AV2 + rel)
}

export const AV2_SCRIPTS: Record<string, string> = {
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
export type Kind = 'av' | 'ls'

/** Optional scripts, by role: the AVsitter2 script(s) and the LuaSitter2 one. */
export const EXTRAS: Record<string, { av: string[]; ls: string[] }> = {
  adjuster: { av: ['[AV]adjuster'], ls: ['[LS]adjuster'] },
  select: { av: ['[AV]select'], ls: ['[LS]select'] },
  security: { av: ['[AV]root-security'], ls: ['[LS]root-security'] },
  prop: { av: ['[AV]prop'], ls: ['[LS]plugins'] },
  sequence: { av: ['[AV]sequence'], ls: ['[LS]plugins'] },
  menu: { av: ['[AV]menu'], ls: ['[LS]menu'] },
  faces: { av: ['[AV]faces'], ls: ['[LS]faces'] },
  camera: { av: ['[AV]camera'], ls: ['[LS]camera'] },
}

export interface Setup {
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

export interface Rig {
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

export const DEFAULT_ANIMS = ['anim1', 'anim2', 'anim3', 'anim4', 'animM', 'animF', 'anim5', 'anim6']

export async function build(kind: Kind, s: Setup): Promise<Rig> {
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
export function scriptName(name: string): string {
  return name
    .replace(/\[AV\]sit[AB]/g, '[LS]sit')
    .replace(/\[AV\](prop|sequence|favs)/g, '[LS]plugins')
    .replace(/\[AV\]/g, '[LS]')
}

export function normText(r: Rig, text: string): string {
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
export function normVectors(t: string): string {
  return t.replace(/<(-?[\d.]+(?:e-?\d+)?), ?(-?[\d.]+(?:e-?\d+)?), ?(-?[\d.]+(?:e-?\d+)?)>/g, (_, a: string, b: string, c: string) =>
    `<${[a, b, c].map((v) => { const n = Math.round(Number(v) * 1000) / 1000; return n === 0 ? '0' : String(n) }).join(',')}>`)
}

/** Messages that only travelled between [AV]sitA and [AV]sitB (LINK_MESSAGES.md: no longer sent). */
export const INTERNAL = new Set([90299, 90300, 90301, 90302])

export interface Snapshot {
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
export const WATCHED = new Set(['llSetLinkCamera', 'llSetCameraParams', 'llClearCameraParams', 'llSetCameraEyeOffset', 'llSetCameraAtOffset',
  'llSetSitText', 'llSetTouchText', 'llPlaySound', 'llLoopSound', 'llStopSound', 'llPreloadSound', 'llTriggerSound',
  'llSetKeyframedMotion', 'llUnSit', 'llRezObject', 'llRezAtRoot'])

/** JSON with numbers rounded to 3 decimals. */
export const json = (a: unknown) => JSON.stringify(a, (_k, v) => (typeof v === 'number' ? r3(v) : v))

export const r3 = (x: number) => (Math.abs(x) < 0.0005 ? 0 : Math.round(x * 1000) / 1000)

export function euler(q: { x: number; y: number; z: number; s: number }): string {
  // ZYX as llRot2Euler
  const { x, y, z, s } = q
  const ex = Math.atan2(2 * (s * x + y * z), 1 - 2 * (x * x + y * y))
  const sinp = 2 * (s * y - z * x)
  const ey = Math.abs(sinp) >= 1 ? Math.sign(sinp) * Math.PI / 2 : Math.asin(sinp)
  const ez = Math.atan2(2 * (s * z + x * y), 1 - 2 * (y * y + z * z))
  const d = (v: number) => { const a = Math.round(v * 180 / Math.PI * 10) / 10; return a === 0 ? 0 : a }
  return `<${d(ex)},${d(ey)},${d(ez)}>`
}

export function snapshot(r: Rig, step: string, who: string[]): Snapshot {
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
export function quiet(r: Rig) {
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

export type Step = [label: string, run: (r: Rig) => void]

export interface Run { av: Snapshot[]; ls: Snapshot[] }

/** Build both, run the steps on each, snapshot after each step. */
export async function both(setup: Setup, who: string[], steps: Step[]): Promise<Run> {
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

export type Aspect = 'sitting' | 'dialogs' | 'linked' | 'rawLinked' | 'chat' | 'rawChat' | 'props' | 'calls' | 'targets'
export const pick = (s: Snapshot[], aspects: Aspect[]) => s.map((x) => {
  const o: Record<string, unknown> = { step: x.step }
  for (const a of aspects) o[a] = x[a]
  return o
})

/** Expect both builds to show the same (in the given aspects). */
export function same(run: Run, aspects: Aspect[] = ['sitting', 'dialogs', 'linked', 'chat', 'props', 'targets', 'calls']) {
  // a step that clicked a button AVsitter did not show tests nothing
  expect(run.av.flatMap((x) => x.chat.filter((c) => c.startsWith('click failed')))).toEqual([])
  expect(pick(run.ls, aspects)).toEqual(pick(run.av, aspects))
}

// ---------------------------------------------------------------------------
// Step helpers
// ---------------------------------------------------------------------------
export const sit = (name: string, link?: number): Step => [`${name} sits${link ? ` on ${link}` : ''}`, (r) => r.f.sit(r.av(name), link)]
export const stand = (name: string): Step => [`${name} stands`, (r) => r.f.stand(r.av(name))]
export const click = (name: string, button: string): Step => [`${name} clicks ${button}`, (r) => {
  try { r.f.click(r.av(name), button) } catch (e) { r.notes.push(`click failed: ${name} ${button}: ${String(e).replace(/[da-f-]{36}/g, '<key>').replace(/[AV]sitB|[LS]sit/g, 'SIT')}`) }
}]
export const touch = (name: string, link?: number): Step => [`${name} touches`, (r) => r.f.touch(r.av(name), link)]
/** A plugin's llMessageLinked(LINK_SET, num, str, id); "<Alice>" in str/id becomes Alice's key. */
export const plugin = (num: number, str: string, id: string): Step => [`plugin ${num} ${str} ${id}`, (r) => {
  const sub = (t: string) => t.replace(/<(\w+)>/g, (_, n: string) => r.av(n).key)
  r.f.broadcast(num, sub(str), sub(id))
}]
export const wait = (ms: number): Step => [`wait ${ms}`, (r) => r.f.settle(ms)]

// ---------------------------------------------------------------------------
// Notecards
// ---------------------------------------------------------------------------
/** docs/avsitter/avsitter2_avpos.md: two sitters, POSE and SYNC, nested TOMENU / MENU. */
export const COUPLES = `SITTER 0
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

export function twoSitterCard(head = ''): string {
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

export function manyPoses(n: number, head = ''): string {
  const lines = [head, 'SITTER 0']
  for (let i = 0; i < n; i++) lines.push(`POSE P${i}|anim${(i % 4) + 1}`)
  for (let i = 0; i < n; i++) lines.push(`{P${i}}<0,0,${(i / 100).toFixed(2)}><0,0,${i}>`)
  return lines.join('\n')
}

/** Give an avatar a male shape (llGetObjectDetails OBJECT_BODY_SHAPE_TYPE reads visual param 80). */
export const male = (name: string): Step => [`${name} is male`, (r) => {
  const wa = r.f.world.avatars.find((a) => a.key === r.av(name).key)!
  wa.visualParams[80] = 1
}]
