// LSL plugins with LuaSitter2: the example LSL plugin scripts from the AVsitter2 docs
// (docs/avsitter/avsitter2_lsl_examples_*.md, read from the docs at test time) and real
// AVsitter2 LSL plugins (Archive (Original AVSitter Source)/AVsitter2/Plugins) next to the
// LuaSitter2 core scripts. Where it helps, the same furniture is also built with the
// original AVsitter2 LSL scripts and the two are compared (differential).
//
// Tests marked it.fails show a real incompatibility (DIFF): the comment above each says what
// AVsitter does, what LuaSitter does, the cause and the severity.
import { describe, it, expect } from 'vitest'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildFurniture, LS2_SCRIPTS, OWNER, REPO } from '../../helpers/furniture.js'
import type { Avatar, Furniture, FurnitureOptions } from '../../helpers/furniture.js'

// ---------------------------------------------------------------------------
// LSL sources
// ---------------------------------------------------------------------------
const AV2 = REPO + 'Archive (Original AVSitter Source)/AVsitter2/'
const TMP = path.join(os.tmpdir(), 'luasitter-compat-lsl-plugins')
mkdirSync(TMP, { recursive: true })

/**
 * An AVsitter2 LSL source from the archive, loaded as it is. ("string #version" is fine:
 * Second Life's compiler, like rezless, ignores the "#".)
 */
function lsl(rel: string): string {
  return path.normalize(AV2 + rel)
}
/** An inline LSL script (a docs example) as a temp file. */
function lslText(name: string, source: string): string {
  const out = path.join(TMP, 'plugin_' + name.replace(/[^\w-]/g, '_') + '.lsl')
  writeFileSync(out, source)
  return out
}

const AV2_SCRIPTS: Record<string, string> = {
  '[AV]sitA': lsl('[AV]sitA.lsl'),
  '[AV]sitB': lsl('[AV]sitB.lsl'),
  '[AV]adjuster': lsl('[AV]adjuster.lsl'),
  '[AV]select': lsl('[AV]select.lsl'),
  '[AV]root': lsl('[AV]root.lsl'),
  '[AV]root-security': lsl('[AV]root-security.lsl'),
  '[AV]prop': lsl('Plugins/AVprop/[AV]prop.lsl'),
  '[AV]object': lsl('Plugins/AVprop/[AV]object.lsl'),
  '[AV]menu': lsl('Plugins/AVprop/[AV]menu.lsl'),
  '[AV]sequence': lsl('Plugins/AVsequence/[AV]sequence.lsl'),
  '[AV]favs': lsl('Plugins/AVfavs/[AV]favs.lsl'),
  '[AV]faces': lsl('Plugins/AVfaces/[AV]faces.lsl'),
  '[AV]camera': lsl('Plugins/AVcamera/[AV]camera.lsl'),
  '[AV]root-control': lsl('Plugins/AVcontrol/[AV]root-control.lsl'),
  '[AV]root-RLV': lsl('Plugins/AVcontrol/[AV]root-RLV.lsl'),
  '[AV]root-RLV-extra': lsl('Plugins/AVcontrol/[AV]root-RLV-extra.lsl'),
  '[AV]Xcite!': lsl('Plugins/AVcontrol/Xcite!-Sensations/[AV]Xcite!.lsl'),
  '[AV]LockGuard': lsl('Plugins/AVcontrol/LockGuard/[AV]LockGuard.lsl'),
  '[AV]LockGuard-object': lsl('Plugins/AVcontrol/LockGuard/[AV]LockGuard-object.lsl'),
  '[AV]LockMeister': lsl('Plugins/AVcontrol/LockMeister/[AV]LockMeister.lsl'),
}

/** The LSL code blocks of a docs page, by the heading above each. */
function examples(file: string): Record<string, string> {
  const text = readFileSync(REPO + 'docs/avsitter/' + file, 'utf8').replace(/\r/g, '')
  const out: Record<string, string> = {}
  for (const m of text.matchAll(/^## (.+)\n+```js\n([\s\S]*?)```/gm)) out[m[1]!.trim()] = m[2]!
  return out
}
const BEGINNER = examples('avsitter2_lsl_examples_beginner.md')
const ADVANCED = examples('avsitter2_lsl_examples_advanced.md')
const AVPROP = examples('avsitter2_lsl_examples_avprop.md')

// ---------------------------------------------------------------------------
// Furniture: AVsitter2 ("av") or LuaSitter2 ("ls"), with generic script roles
// ---------------------------------------------------------------------------
type Kind = 'av' | 'ls'
const ROLE: Record<string, { av: string[]; ls: string[] }> = {
  select: { av: ['[AV]select'], ls: ['[LS]select'] },
  adjuster: { av: ['[AV]adjuster'], ls: ['[LS]adjuster'] },
  root: { av: ['[AV]root'], ls: ['[LS]root'] },
  security: { av: ['[AV]root-security'], ls: ['[LS]root-security'] },
  prop: { av: ['[AV]prop'], ls: ['[LS]plugins'] },
  sequence: { av: ['[AV]sequence'], ls: ['[LS]plugins'] },
  favs: { av: ['[AV]favs'], ls: ['[LS]plugins'] },
  menu: { av: ['[AV]menu'], ls: ['[LS]menu'] },
  faces: { av: ['[AV]faces'], ls: ['[LS]faces'] },
  camera: { av: ['[AV]camera'], ls: ['[LS]camera'] },
  control: { av: ['[AV]root-control'], ls: ['[LS]root-control'] },
  rlv: { av: ['[AV]root-RLV', '[AV]root-RLV-extra'], ls: ['[LS]root-RLV'] },
  xcite: { av: ['[AV]Xcite!'], ls: ['[LS]Xcite!'] },
  lockguard: { av: ['[AV]LockGuard'], ls: ['[LS]LockGuard'] },
  lockmeister: { av: ['[AV]LockMeister'], ls: ['[LS]LockMeister'] },
  object: { av: ['[AV]object'], ls: ['[LS]object'] },
}

interface Setup extends Partial<FurnitureOptions> {
  card: string
  sitters?: number
  /** roles (ROLE keys) or exact script names ("[AV]Xcite!", "[LS]plugins") or plugin names */
  use?: string[]
  /** LSL plugins (docs examples), same in both builds: name -> source */
  plugins?: Record<string, string>
  /** props: object name -> roles or exact script names inside */
  things?: Record<string, string[]>
}

function names(kind: Kind, list: string[]): string[] {
  const out: string[] = []
  for (const s of list) for (const n of ROLE[s]?.[kind] ?? [s]) if (!out.includes(n)) out.push(n)
  return out
}

async function build(kind: Kind, setup: Setup) {
  const { card, sitters = 1, use = [], plugins = {}, things = {}, ...opts } = setup
  const sources: Record<string, string> = { ...LS2_SCRIPTS, ...AV2_SCRIPTS }
  for (const [n, src] of Object.entries(plugins)) sources[n] = lslText(n, src)
  const scripts: string[] = []
  for (let i = 0; i < sitters; i++) {
    const sfx = i === 0 ? '' : ` ${i}`
    if (kind === 'av') scripts.push(`[AV]sitA${sfx}`, `[AV]sitB${sfx}`)
    else scripts.push(`[LS]sit${sfx}`)
  }
  scripts.push(...names(kind, use).filter((n) => !scripts.includes(n)))
  const objects: Record<string, string[]> = {}
  for (const [n, inside] of Object.entries(things)) objects[n] = names(kind, inside)
  const f = await buildFurniture({
    sources,
    scripts,
    prims: sitters,
    animations: ['anim1', 'anim2', 'anim3', 'anim4'],
    objects,
    ...opts,
    notecards: { AVpos: card, ...(opts.notecards ?? {}) },
  })
  f.start()
  // AVsitter2 reads the notecard a line per dataserver event
  f.settle(20_000)
  return f
}

// ---------------------------------------------------------------------------
// Traces
// ---------------------------------------------------------------------------
interface StepTrace { step: string; err: string; anims: Record<string, string[]>; dialog: string[]; linked: string[]; chat: string[]; calls: string[]; rezzed: string[] }
type Step = [string, (f: Furniture, av: (n: string) => Avatar, kind: Kind) => void]

/** Calls whose effect a user sees. */
const WATCHED = /^ll(GiveInventory|InstantMessage|PlaySound|LoopSound|StopSound|SetColor|SetAlpha|SetLinkAlpha|SetLinkColor|SetPrimitiveParams|SetLinkPrimitiveParams$|SetText|Die|DetachFromAvatar|AttachToAvatar|RegionSayTo|StartAnimation|StopAnimation|SetCameraParams|ClearCameraParams|LinkParticleSystem|ParticleSystem)/
/** Record chat on every channel (LockGuard, LockMeister, RLV), not only channel 0. */
let ALL_CHAT = false

function normaliser(names: Map<string, string>) {
  return (s: string) => {
    let out = s
    for (const [k, n] of names) out = out.split(k).join(n)
    return out
      .replace(/\[AV\]sit[AB]/g, '[XX]sit')
      .replace(/\[(AV|LS)\]/g, '[XX]')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'KEY')
      .replace(/-?\d{6,}/g, 'CH')
  }
}

async function run(kind: Kind, setup: Setup, steps: Step[], keepNum?: (n: number) => boolean): Promise<StepTrace[]> {
  const f = await build(kind, setup)
  const names = new Map<string, string>([[OWNER, 'Owner']])
  const av = (n: string) => {
    const a = n === 'Owner' ? { key: OWNER, name: 'Owner Resident' } : f.avatar(n)
    names.set(a.key, n)
    return a
  }
  const norm = normaliser(names)
  const out: StepTrace[] = []
  let linkedSeen = f.linked().length
  const seen = new Map<string, { chat: number; calls: number }>()
  for (const [n, s] of Object.entries(f.scripts)) seen.set(n, { chat: s.chat.length, calls: s.calls.length })
  const dialogsSeen = new Map<string, number>()
  for (const [label, act] of steps) {
    let err = ''
    try {
      act(f, av, kind)
    } catch (e) {
      err = norm(String((e as Error).message).replace(/\([^)]*\)/, ''))
    }
    const anims: Record<string, string[]> = {}
    for (const [k, n] of names) if (k !== OWNER || names.size === 1) anims[n] = f.playing({ key: k, name: n }).sort()
    const dialog: string[] = []
    for (const [k, n] of names) {
      const all = f.dialogsFor({ key: k, name: n })
      for (const d of all.slice(dialogsSeen.get(k) ?? 0)) dialog.push(`${n}: ${JSON.stringify(d.buttons.map(norm))}`)
      dialogsSeen.set(k, all.length)
    }
    const linked = f.linked().slice(linkedSeen).filter((m) => !keepNum || keepNum(m.num)).map((m) => norm(`${m.num}|${m.str}|${m.id}`))
    linkedSeen = f.linked().length
    const chat: string[] = []
    const calls: string[] = []
    for (const [n, s] of Object.entries(f.scripts)) {
      const was = seen.get(n) ?? { chat: 0, calls: 0 }
      for (const c of s.chat.slice(was.chat)) if (c.channel === 0 || ALL_CHAT) chat.push(norm(`${c.type}:${c.channel}:${c.text}`))
      for (const c of s.calls.slice(was.calls)) {
        if (WATCHED.test(c.name)) calls.push(norm(`${n.startsWith('ex ') ? n : 'core'}:${c.name}${JSON.stringify(c.args, (_k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))}`))
      }
      seen.set(n, { chat: s.chat.length, calls: s.calls.length })
    }
    const rezzed = f.rezzed().map((l) => l.prims[0]!.name).sort()
    out.push({ step: label, err, anims, dialog, linked, chat: chat.sort(), calls: calls.sort(), rezzed })
  }
  return out
}

async function both(setup: Setup, steps: Step[], keepNum?: (n: number) => boolean) {
  return { av: await run('av', setup, steps, keepNum), ls: await run('ls', setup, steps, keepNum) }
}

const ALL = ['err', 'anims', 'dialog', 'linked', 'chat', 'calls', 'rezzed']
/**
 * Every difference between the two traces ("[step] label / field", AV and LS values).
 * `ignore` drops single entries of list fields (a call, a link message).
 */
function diffs(t: { av: StepTrace[]; ls: StepTrace[] }, fields = ALL, ignore: (field: string, value: string) => boolean = () => false) {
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
/**
 * What only the sit scripts do differently, not the plugin under test: the core's own
 * animation calls (the LuaSitter fixes stop animations and expressions on stand), and the
 * avatars' animations (rezless keeps an [AV]sitA animation playing after a stand).
 */
const PLUGIN_FIELDS = ['err', 'dialog', 'linked', 'chat', 'calls', 'rezzed']
const coreAnim = (k: string, v: string) => k === 'calls' && /^core:ll(Start|Stop)Animation/.test(v)
/** 90055 / 90056 travelled between [AV]sitB and [AV]sitA (internal; [LS]sit still sends 90055). */
const notInternal = (n: number) => n !== 90055 && n !== 90056

const sit = (n: string, link?: number): Step => [`${n} sits`, (f, av) => f.sit(av(n), link)]
const stand = (n: string): Step => [`${n} stands`, (f, av) => f.stand(av(n))]
const touch = (n: string): Step => [`${n} touches`, (f, av) => f.touch(av(n))]
const click = (n: string, b: string): Step => [`${n} clicks ${b}`, (f, av) => f.click(av(n), b)]
const wait = (ms: number): Step => [`wait ${ms}`, (f) => f.settle(ms)]
const linkmsg = (num: number, str: string, id = ''): Step => [`link ${num} ${str} ${id}`, (f, av) => f.broadcast(num, str, id.startsWith('@') ? av(id.slice(1)).key : id)]

async function pair(a: Setup, l: Setup, steps: Step[], keepNum?: (n: number) => boolean) {
  return { av: await run('av', a, steps, keepNum), ls: await run('ls', l, steps, keepNum) }
}
const grantProp = (name: string, perm?: number): Step => [`grant prop ${name}`, (f) => {
  const p = f.rezzed().find((l) => l.prims[0]!.name === name)
  if (!p) throw new Error('no prop ' + name)
  const s = p.allScripts()[0]!
  const req = s.permissionRequests.at(-1)
  if (!req || req.answered) throw new Error('no request')
  s.grantPermissions(perm)
  f.settle(2_000)
}]
const touchProp = (who: string, name: string): Step => [`${who} touches prop ${name}`, (f, av) => {
  const p = f.rezzed().find((l) => l.prims[0]!.name === name)!
  const a = av(who)
  p.touch(1, { avatar: { key: a.key, name: a.name } })
  f.settle(2_000)
}]
const attached = (f: Furniture) => f.rezzed().map((l) => `${l.prims[0]!.name}@${l.attachment ? l.attachment.point : '-'}`)

const ex = (names: string[], from: Record<string, string>) => Object.fromEntries(names.map((n) => ['ex ' + n, from[n]!]))

// ---------------------------------------------------------------------------
// Docs examples (AVsitter2)
// ---------------------------------------------------------------------------
describe('AVsitter2 docs LSL examples with LuaSitter2', () => {
  it('every example of the three examples pages is found', () => {
    expect(Object.keys(BEGINNER)).toHaveLength(10)
    expect(Object.keys(ADVANCED)).toEqual(['Autoplay', 'Looped Sound by Button', 'Move a Prim by Pose', 'Show/Hide Prim by Button', 'Show/Hide Prim by Pose', 'Show/Hide Prim by Sit', 'Show/Hide Prim by SitTarget'])
    expect(Object.keys(AVPROP)).toEqual(['Animated Attachment', 'Prop Kill Script', 'Re-Rez Detached Prop', 'Rez Same Prop for Several Poses', 'Shared Props by Button', 'Shared Props by Pose', 'Show/Hide Prim by Prop Group'])
  })

  it('beginner examples (all ten together): the same as with AVsitter2, and they do what the docs say', async () => {
    const card = `SITTER 0\nPOSE Sit1|anim1\nPOSE Eat Cake|anim2\nPOSE Propose|anim3\nPOSE Drink Coffee|anim1\nPOSE Dine|anim2\nBUTTON Give Items|0\nBUTTON Coffee|0\nBUTTON Donut|0\nTOMENU Colors\nMENU Colors\nBUTTON Red|0\nBUTTON White|0\nBUTTON Blue|0`
    const plugins = ex(Object.keys(BEGINNER), BEGINNER)
    const t = await both({ card, use: Object.keys(plugins), plugins }, [
      sit('Alice'), click('Alice', 'Eat Cake'), click('Alice', 'Propose'), wait(3000), click('Alice', 'Dine'), click('Alice', 'Coffee'),
      touch('Alice'), click('Alice', 'Colors*'), click('Alice', 'Red'), stand('Alice'),
      sit('Owner'), click('Owner', 'Colors*'), click('Owner', 'White'), stand('Owner'),
    ], notInternal)
    expect(diffs(t, PLUGIN_FIELDS, coreAnim)).toEqual([])
    expect(t.ls.map((s) => s.err).filter((e) => e)).toEqual([])
    const ls = t.ls.flatMap((s) => [...s.chat, ...s.calls])
    expect(ls).toEqual(expect.arrayContaining([
      'say:0:Welcome, Alice Resident', 'say:0:Goodbye, Alice Resident', 'regionSayTo:0:Playing pose Eat Cake', 'say:0:Eating Cake! Yum Yum!',
      'ex Pose Gives Single Item:llGiveInventory["Alice","Cake"]',
      'ex Pose Gives Folder of Items:llGiveInventoryList["Alice","Proposal Gear",["Flowers","Ring"]]',
      'ex Pose Gives Multiple Items:llGiveInventory["Alice","Knife"]', 'ex Button Gives Single Item:llGiveInventory["Alice","Coffee Cup"]',
      'regionSayTo:0:Sorry this is owner only.', 'ex Simple Colorchange Example:llSetColor[{"x":1,"y":1,"z":1},-1]',
    ]))
  })

  it('advanced examples: Autoplay, looped sound, moving and hiding a child prim by pose / button / sit: the same as with AVsitter2', async () => {
    const card = `SITTER 0\nPOSE Pose1|anim1\nPOSE Pose2|anim2\nSYNC Couples1|anim3\nBUTTON Fire Crackle|0\nBUTTON Blanket|0\nADJUST Fire Crackle|0\n{Pose1}<0,0,0.5><0,0,0>\nSITTER 1\nPOSE Pose3|anim1\nSYNC Couples1|anim4`
    const root = ex(['Autoplay', 'Looped Sound by Button'], ADVANCED)
    const child = ex(['Move a Prim by Pose', 'Show/Hide Prim by Button', 'Show/Hide Prim by Pose', 'Show/Hide Prim by Sit'], ADVANCED)
    const t = await both({ card, sitters: 2, prims: 3, use: Object.keys(root), plugins: { ...root, ...child }, childScripts: { 3: Object.keys(child) } }, [
      sit('Alice'), sit('Bob'), wait(2000), click('Alice', 'Pose1'), click('Alice', 'Fire Crackle'), touch('Alice'), click('Alice', 'Blanket'),
      touch('Alice'), click('Alice', 'Pose2'), click('Alice', '[ADJUST]'), click('Alice', 'Fire Crackle'), stand('Bob'), wait(2000), stand('Alice'), wait(2000),
    ], notInternal)
    expect(diffs(t, PLUGIN_FIELDS, coreAnim)).toEqual([])
    expect(t.ls[2]!.anims).toEqual({ Alice: ['anim3'], Bob: ['anim4'] }) // Autoplay
    const all = t.ls.flatMap((s) => [...s.calls, ...s.linked, ...s.chat])
    expect(all).toEqual(expect.arrayContaining([
      '90000|Couples1|', 'ex Looped Sound by Button:llLoopSound["fire_crackle",1]', 'regionSayTo:0:Sound switched off.',
      'ex Move a Prim by Pose:llSetPrimitiveParams[[33,{"x":0,"y":0,"z":2.341},29,{"x":-0.707,"y":0,"z":0,"s":0.707}]]',
      'ex Show/Hide Prim by Button:llSetAlpha[0,-1]', 'ex Show/Hide Prim by Pose:llSetAlpha[0,-1]', 'ex Show/Hide Prim by Sit:llSetAlpha[1,-1]',
    ]))
  })

  it('AVprop examples: one prop for several poses (90220 / remprop_), prop group hide/show (90500), shared props by button: the same as with AVsitter2', async () => {
    const card = `SITTER 0\nPOSE Sit1|anim1\nPOSE Sit2|anim2\nPOSE cuddle|anim3\nPOSE Other|anim4\nPOSE Grp|anim1\nBUTTON myprop|555\nBUTTON [CLEAR]|555\nBUTTON remprop_myprop|555\nPROP PicnicProp|picnic|G2|<0,0,1>|<0,0,0>\nPROP3 myprop|ball|0|<0,0,0>|<0,0,0>\nPROP Grp|ball2|GROUP1|<0,0,1>|<0,0,0>`
    const plugins = ex(['Rez Same Prop for Several Poses', 'Show/Hide Prim by Prop Group'], AVPROP)
    plugins['ex Shared Props by Button'] = AVPROP['Shared Props by Button']!
    const t = await both({ card, use: ['prop', ...Object.keys(plugins)], plugins, things: { picnic: ['object'], ball: ['object'], ball2: ['object'] } }, [
      sit('Alice'), click('Alice', 'Sit2'), click('Alice', 'cuddle'), click('Alice', 'Other'), click('Alice', 'Sit1'),
      click('Alice', 'myprop'), click('Alice', 'remprop_myprop'), click('Alice', 'myprop'), click('Alice', '[CLEAR]'),
      click('Alice', 'Grp'), click('Alice', 'Other'), stand('Alice'), wait(2000),
    ], (n) => n >= 90200 || n === 555 || n === 90045)
    expect(diffs(t, PLUGIN_FIELDS, coreAnim)).toEqual([])
    expect(t.ls.map((s) => s.rezzed)).toEqual([
      ['picnic'], ['picnic'], ['picnic'], [], ['picnic'], ['ball', 'picnic'], ['picnic'], ['ball', 'picnic'], [], ['ball2'], [], [], [],
    ])
    expect(t.ls[9]!.calls).toContain('ex Show/Hide Prim by Prop Group:llSetLinkAlpha[-4,0,-1]')
    expect(t.ls[10]!.calls).toContain('ex Show/Hide Prim by Prop Group:llSetLinkAlpha[-4,1,-1]')
  })

  it('AVprop examples in an attachment prop: Animated Attachment, Prop Kill Script; Re-Rez Detached Prop re-rezzes on DETACHED (90500)', async () => {
    const card = `SITTER 0\nPOSE Sit1|anim1\nPOSE Drink|anim2\nPROP1 Drink|cup|G1|<0,0,1>|<0,0,0>|right hand`
    const plugins = ex(['Re-Rez Detached Prop', 'Animated Attachment', 'Prop Kill Script'], AVPROP)
    const userDetach: Step = ['the sitter detaches the cup', (f) => {
      f.rezzed().find((l) => l.prims[0]!.name === 'cup')!.detachFromAvatar()
      f.settle(3_000)
    }]
    const t = await both({ card, plugins, things: { cup: ['object', 'ex Animated Attachment', 'ex Prop Kill Script'] }, use: ['prop', 'ex Re-Rez Detached Prop'] }, [
      sit('Alice'), click('Alice', 'Drink'), grantProp('cup'), userDetach, wait(5000), click('Alice', 'Sit1'), stand('Alice'),
    ], (n) => n >= 90200)
    expect(diffs(t, PLUGIN_FIELDS, coreAnim)).toEqual([])
    expect(t.ls[3]!.linked).toEqual(['90500|DETACHED|0|Drink|cup|G1|KEY|Alice', '90220|Drink|', '90500|REZ|0|Drink|cup|G1|KEY|Alice'])
    expect(t.ls[4]!.rezzed).toEqual(['cup'])
  })

  // The swap DIFF below changes the sitter list this example reads from 90045; in this run
  // the props come out the same.
  it('AVprop example Shared Props by Pose (PROP3 shared props, swaps, stands): the same props as with AVsitter2', async () => {
    const card = `SITTER 0\nPOSE sit1|anim1\nPOSE sit2|anim2\nPOSE sit4|anim2\nSYNC sync1|anim1\nSYNC sync2|anim2\nPOSE weights1|anim3\nPROP3 prop1|p1|A|<0,0,1>|<0,0,0>\nPROP3 prop2|p2|B|<0,0,1>|<0,0,0>\nPROP3 prop3|p3|C|<0,0,1>|<0,0,0>\nPROP hat|hat|D|<0,0,1>|<0,0,0>\nPROP weights|w|E|<0,0,1>|<0,0,0>\nSITTER 1\nPOSE sit1|anim1\nPOSE sit3|anim2\nSYNC sync1|anim2\nSYNC sync2|anim1\nPOSE weights1|anim3\nPROP weights|w|E|<0,0,1>|<0,0,0>`
    const plugins = ex(['Shared Props by Pose'], AVPROP)
    const t = await both({ card, sitters: 2, plugins, use: ['prop', ...Object.keys(plugins)], things: { p1: ['object'], p2: ['object'], p3: ['object'], hat: ['object'], w: ['object'] } }, [
      sit('Alice'), sit('Bob'), click('Alice', 'sync1'), click('Bob', '[SWAP]'), wait(2000), click('Alice', 'weights1'), click('Bob', 'weights1'), stand('Bob'), stand('Alice'), wait(2000),
    ], (n) => n === 90220)
    expect(diffs(t, ['err', 'linked', 'rezzed'])).toEqual([])
    expect(t.ls.map((s) => s.rezzed)).toEqual([['hat', 'p1'], ['hat', 'p1'], ['hat', 'p3'], ['hat', 'p3'], ['hat', 'p3'], ['hat', 'p1', 'w'], ['hat', 'w', 'w'], ['w'], [], []])
  })

  // FIXED (DOCS, upstream docs too): "Shared Props by Button" had `if (num != 555) return`
  // without a semicolon, so the next line became `return llMessageLinked(...)`, which
  // Second Life's compiler refuses. The docs now have `if (num != 555) return;`.
  it('DOCS: the "Shared Props by Button" example returns after its 555 check', () => {
    expect(AVPROP['Shared Props by Button']).toContain('if (num != 555) return;')
  })

  // FIXED (DOCS, upstream docs too): the same example sent 90220 with NULL_KEY as the key.
  // [AV]prop and [LS]plugins (the same rule) only act on a 90220 for every sitter when the
  // key is "" ([AV]prop.lsl:388 / :406 `id == ""`); NULL_KEY only matches empty seats, so
  // with someone seated the button rezzed nothing. Its PROP3 line also missed the "|"
  // between position and rotation. The docs now send "" and write
  // `PROP3 myprop|object|0|<0,0,0>|<0,0,0>`.
  it('DOCS: the "Shared Props by Button" example rezzes its prop', async () => {
    const card = `SITTER 0\nPOSE Sit1|anim1\nBUTTON myprop|555\nPROP3 myprop|ball|0|<0,0,0>|<0,0,0>`
    const plugins = { 'ex Shared Props by Button': AVPROP['Shared Props by Button']! }
    const t = await run('ls', { card, plugins, use: ['prop', 'ex Shared Props by Button'], things: { ball: ['object'] } }, [sit('Alice'), click('Alice', 'myprop'), wait(2000)])
    expect(t.at(-1)!.rezzed).toEqual(['ball'])
    expect(AVPROP['Shared Props by Button']).toContain('PROP3 myprop|object|0|<0,0,0>|<0,0,0>')
    expect(AVPROP['Shared Props by Button']).not.toContain('NULL_KEY')
  })
})

// ---------------------------------------------------------------------------
// The link messages of avsitter2_scripting.md, sent by an LSL plugin
// ---------------------------------------------------------------------------
describe('avsitter2_scripting.md link messages: LuaSitter2 = AVsitter2', () => {
  it('90000 (all, by avatar key, by SITTER #), 90005 (submenu, controller|sitter), 90004, 90030 and BUTTON SWAP F|90030|0|1', async () => {
    const card = `SITTER 0\nPOSE Sit1|anim1\nPOSE Eat|anim2\nSYNC Cuddle|anim3\nTOMENU My Submenu\nMENU My Submenu\nPOSE Sleep|anim4\nBUTTON SWAP F|90030|0|1\nSITTER 1\nPOSE Sit1|anim1\nSYNC Cuddle|anim4\nPOSE Eat|anim2\nPOSE Sleep|anim3`
    const t = await both({ card, sitters: 2 }, [
      sit('Alice'), sit('Bob'), linkmsg(90000, 'Cuddle', ''), linkmsg(90000, 'Sleep', '@Bob'), linkmsg(90000, 'Eat', '0'), linkmsg(90000, 'Sit1', '1'),
      linkmsg(90005, '', '@Alice'), linkmsg(90005, 'My Submenu', '@Alice'), click('Alice', 'Sleep'), linkmsg(90004, '', '@Alice'),
      ['90005 controller|sitter', (f, av) => f.broadcast(90005, '', av('Owner').key + '|' + av('Bob').key)], click('Owner', 'Eat'),
      linkmsg(90030, '0', '1'), linkmsg(90005, 'My Submenu', '@Bob'), click('Bob', 'SWAP F'), wait(2000), linkmsg(90000, 'Nope', ''),
    ], notInternal)
    // 90045 during a swap: see the DIFF below
    expect(diffs(t, PLUGIN_FIELDS, (k, v) => coreAnim(k, v) || (k === 'linked' && v.startsWith('90045|')))).toEqual([])
    // the animations (who plays what) are the same while seated
    expect(t.ls.map((s) => s.anims)).toEqual(t.av.map((s) => s.anims))
  })

  // FIXED: [LS]sit lists the seats' coming avatars (COMING) in field 4.
  // Was DIFF (LuaSitter2 only, low): during a swap, the first 90045 lists only one sitter.
  // AVsitter2: on a swap (90030, [SWAP], BUTTON ...|90030) both sitters' 90045 list every
  // seated avatar in field 4 ("Bob@Alice"): [AV]sitA sends 90045 after a round trip to
  // [AV]sitB (90055), by when the other seat's 90070 has arrived.
  // LuaSitter2: [LS]sit applies the pose with a direct call ([LS]sit.luau:663-697,
  // apply_current_anim, merged sitA + sitB), so the first seat's 90045 goes out before the
  // other seat's 90070 and says "Bob@" (the seat Alice is moving to still empty).
  // Severity: low. Plugins that read the sitter list from 90045 (the docs' "Shared Props by
  // Pose" example compares it to spot swaps) briefly see an empty seat; the second 90045 of
  // the swap is right. Fix: build field 4 after the swap partner is known (for a 90030 swap,
  // put the partner's key in SITTERS before applying the pose), or send 90045 a frame later.
  it('a swap (link message 90030) sends 90045 with both sitters in the sitter list (regression: first 90045 listed one sitter)', async () => {
    const card = `SITTER 0\nPOSE Sit1|anim1\nSITTER 1\nPOSE Sit2|anim2`
    const t = await both({ card, sitters: 2 }, [sit('Alice'), sit('Bob'), linkmsg(90030, '0', '1')], (n) => n === 90045)
    expect(t.av[2]!.linked).toEqual(['90045|0|Sit1|anim1|-1|Bob@Alice||0|Bob', '90045|1|Sit2|anim2|-1|Bob@Alice||0|Alice'])
    expect(t.ls[2]!.linked).toEqual(t.av[2]!.linked)
  })
})

// ---------------------------------------------------------------------------
// Original AVsitter2 LSL plugins next to the LuaSitter2 core
// ---------------------------------------------------------------------------
// Each plugin runs once with the full AVsitter2 core ([AV]sitA + [AV]sitB) and once with
// [LS]sit, and must do the same. migrating-from-avsitter.md says not to mix AVsitter and
// LuaSitter scripts in a prim; these are the plugins a creator might keep anyway.
describe('AVsitter2 LSL plugins with [LS]sit: the same as with [AV]sitA / [AV]sitB', () => {
  const XCITE = readFileSync(AV2 + 'Plugins/AVcontrol/Xcite!-Sensations/[AV]Xcite_settings.notecard', 'utf8').replace(/\r/g, '')
  const card = `SITTER 0|Her\nPOSE Couples1|anim1\nPOSE arms|anim2\nPOSE cross|anim3\nPOSE Rest|anim2\nPOSE Happy|anim4\nSEQUENCE Scene\nBUTTON Rez Guitar|90220\nBUTTON [CLEAR]\nPROP Happy|ball|G1|<0,0,1>|<0,0,0>\nPROP Rez Guitar|guitar|G2|<0,1,1>|<0,0,0>\nPROP1 Rest|cup|G3|<0,0,1>|<0,0,0>|right hand\nANIM Happy|express_laugh_emote|2|express_smile|1\nCAMERA Happy|<-0.02579, -2.34928, 1.61621>|<-0.00772, -1.49104, 1.10328>\nSITTER 1|Him\nPOSE Couples1|anim1\nPOSE Other|anim2\nCAMERA DEFAULT|<0,-2,1>|<0,-1,1>`
  const seq = 'SEQUENCE Scene\nPLAY Happy\nWAIT 3\nSAY /0 and /1 relax\nPLAY Couples1\nWAIT 3\nLOOP'
  const rings = { prims: 4, primNames: { 3: 'ring1', 4: 'ring2' } }
  const chains: Step[] = [sit('Alice'), sit('Bob'), click('Alice', 'arms'), wait(2000), click('Alice', 'cross'), click('Alice', 'Rest'), click('Alice', 'arms'), stand('Alice'), wait(2000)]
  const props = { things: { ball: ['[AV]object'], guitar: ['[AV]object'], cup: ['[AV]object'] } }
  /** The 90045 of a swap (see the DIFF on 90045 during a swap above). */
  const swap90045 = (k: string, v: string) => k === 'linked' && v.startsWith('90045|')
  const cases: [string, string[], Partial<Setup>, Step[], ((k: string, v: string) => boolean)?][] = [
    ['[AV]Xcite! (20001 / 20014 / 20020, the re-send timer)', ['[AV]Xcite!'], { notecards: { '[AV]Xcite_settings': XCITE } }, [sit('Alice'), sit('Bob'), click('Alice', 'arms'), click('Alice', 'Couples1'), wait(31000), stand('Bob'), wait(31000)]],
    ['[AV]LockGuard (lockguard chat on -9119)', ['[AV]LockGuard'], rings, chains],
    ['[AV]LockMeister (chat on -8888, particles)', ['[AV]LockMeister'], rings, chains],
    ['[AV]faces (ANIM expressions)', ['[AV]faces'], {}, [sit('Alice'), click('Alice', 'Happy'), wait(2500), wait(1000), click('Alice', 'arms'), click('Alice', 'Happy'), wait(3000)]],
    ['[AV]camera (CAMERA lines, [SWAP])', ['[AV]camera', '[AV]camera 1'], {}, [sit('Alice'), sit('Bob'), click('Alice', 'Happy'), click('Alice', 'arms'), click('Alice', '[SWAP]'), stand('Bob'), stand('Alice')], swap90045],
    ['[AV]sequence (SEQUENCE, PLAY, WAIT, SAY, LOOP)', ['[AV]sequence'], { notecards: { '[AV]sequence_settings': seq } }, [sit('Alice'), sit('Bob'), click('Alice', 'Scene'), wait(3500), wait(3500), wait(3500), click('Alice', '[BACK]'), click('Alice', 'arms'), stand('Bob'), stand('Alice')]],
    ['[AV]favs', ['[AV]favs'], {}, [sit('Alice'), click('Alice', 'Happy'), click('Alice', '[ADJUST]'), stand('Alice')]],
    ['[AV]root-control', ['[AV]root-control'], { card: `ROLES D|S\n${card}` }, [sit('Alice'), sit('Bob'), touch('Owner'), touch('Carol'), stand('Bob'), stand('Alice'), touch('Owner')]],
    ['[AV]root-RLV + [AV]root-RLV-extra (ONSIT ASK)', ['[AV]root-RLV', '[AV]root-RLV-extra'], { card: `ROLES D|S\nONSIT ASK\n${card}` }, [sit('Alice'), click('Alice', 'Dominant'), sit('Bob'), click('Bob', 'Submissive'), wait(5000), touch('Alice'), touch('Owner'), stand('Bob'), stand('Alice'), touch('Owner'), wait(5000)]],
  ]
  for (const [label, plugins, extra, steps, ignore] of cases) {
    it(label, async () => {
      ALL_CHAT = true
      try {
        const base: Setup = { card, sitters: 2, ...extra }
        const t = await pair({ ...base, use: plugins }, { ...base, use: plugins }, steps, notInternal)
        expect(diffs(t, PLUGIN_FIELDS, (k, v) => coreAnim(k, v) || (ignore?.(k, v) ?? false))).toEqual([])
        expect(t.ls.map((s) => s.err).filter((e) => e)).toEqual([])
      } finally {
        ALL_CHAT = false
      }
    })
  }

  // Documented limitation (migrating-from-avsitter.md: "Don't mix AVsitter and LuaSitter
  // scripts in the same prim: they find each other by name"): [AV]prop next to [LS]sit does
  // not find "[AV]sitA" (llGetInventoryType(main_script), [AV]prop.lsl:223, :288, :379, :411)
  // and runs as if launched from [AV]menu: it removes props with REM_WORLD plus a private
  // REM_INDEX to SITTERS cast to one string (a bad key with two sitters, so worn props of a
  // second sitter are not told), and sends no REM_ALL when the last sitter stands. In these
  // runs the props still end up the same; use [LS]plugins instead of keeping [AV]prop.
  it('[AV]prop kept next to [LS]sit: the same props, but it runs in its [AV]menu mode (REM_WORLD; documented: do not mix)', async () => {
    ALL_CHAT = true
    try {
      const base: Setup = { card, sitters: 2, ...props, use: ['[AV]prop'] }
      const t = await pair(base, base, [sit('Alice'), click('Alice', 'Happy'), click('Alice', 'Rez Guitar'), click('Alice', 'Rest'), grantProp('cup'), click('Alice', '[CLEAR]'), click('Alice', 'Rez Guitar'), sit('Bob'), click('Alice', '[SWAP]'), stand('Alice'), stand('Bob'), wait(2000)], notInternal)
      expect(diffs(t, ['err', 'dialog', 'linked', 'rezzed'])).toEqual([])
      // what [AV]prop says on its prop channel (a random channel: llFrand, its own in each object)
      const said = (tr: StepTrace[]) => tr.flatMap((st) => st.chat).filter((c) => c.startsWith('say:-'))
        .map((c) => c.replace(/^say:-\d+:/, 'say:<channel>:'))
      expect(said(t.av)).toContain('say:<channel>:REM_ALL')
      expect(said(t.ls)).not.toContain('say:<channel>:REM_ALL')
      expect(said(t.ls)).toContain('say:<channel>:REM_WORLD|0')
    } finally {
      ALL_CHAT = false
    }
  })

  it('[AV]object props rezzed by [LS]plugins: PROP, PROP1 attach, PROP2 touch-attach, BUTTON 90200, removal (migrating-from-avsitter.md)', async () => {
    const card2 = `SITTER 0\nPOSE Sit1|anim1\nPOSE Sit2|anim2\nPOSE Sit3|anim3\nPOSE Sit4|anim4\nBUTTON Hat|90200\nPROP Sit2|ball|G1|<0,0,1>|<0,0,0>\nPROP1 Sit3|cup|G1|<0,0,1>|<0,0,0>|right hand\nPROP2 Sit4|ball|G1|<0,0,1>|<0,0,0>|left hand\nPROP Hat|hat|G2|<0,1,1>|<0,0,0>`
    const setup: Setup = { card: card2, use: ['prop'], things: { ball: ['[AV]object'], cup: ['[AV]object'], hat: ['[AV]object'] } }
    const wear: string[] = []
    const worn: Step = ['worn', (f) => wear.push(attached(f).join())]
    const steps: Step[] = [
      sit('Alice'), click('Alice', 'Sit2'), click('Alice', 'Sit3'), grantProp('cup'), worn,
      click('Alice', 'Sit4'), touchProp('Bob', 'ball'), grantProp('ball'), worn, click('Alice', 'Hat'), click('Alice', 'Sit1'), stand('Alice'), wait(3000), worn,
    ]
    // [AV]prop + [AV]sitA/B + [AV]object against [LS]plugins + [LS]sit + [AV]object
    const t = await pair(setup, setup, steps, (n) => n >= 90200)
    expect(diffs(t, PLUGIN_FIELDS, coreAnim)).toEqual([])
    expect(wear).toEqual(['cup@6', 'ball@5', '', 'cup@6', 'ball@5', ''])
  })
})
