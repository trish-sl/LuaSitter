// Helpers shared by the LuaSitter2 tests in this folder (seated avatars, memory limits, script errors).
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../helpers/furniture.js'
import type { Furniture, Avatar } from '../helpers/furniture.js'

export const POSES = `SITTER 0
POSE Sit1|sit1
POSE Sit2|sit2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.5><0,0,0>`

export const NAK = '\n\x15\n'

export async function twoSitters(card: string, extra: string[] = [], animations = ['anim1', 'anim2', 'anim3']) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]sit 1', ...extra],
    prims: 2,
    notecards: { LSpos: card },
    animations,
  })
  f.start()
  return f
}

export const CARD = `SITTER 0
SYNC Sit1|cud_a
SYNC Sit2|talk_a
ANIM Sit1|smile|2|grin|3
{Sit1}<0,0.3,0.5><0,0,0>
{Sit2}<0,0.3,0.5><0,0,0>
SITTER 1
SYNC Sit1|cud_b
SYNC Sit2|talk_b
ANIM Sit2|grin|-
{Sit1}<0,-0.3,0.5><0,0,0>
{Sit2}<0,-0.3,0.5><0,0,0>`

export async function furniture(card = CARD, opts: { sitters?: number; notecards?: Record<string, string>; scripts?: string[] } = {}) {
  const sitters = opts.sitters ?? 2
  const sits = ['[LS]sit']
  for (let i = 1; i < sitters; i++) sits.push(`[LS]sit ${i}`)
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: [...sits, ...(opts.scripts ?? ['[LS]faces'])],
    prims: sitters,
    notecards: { LSpos: card, ...(opts.notecards ?? {}) },
    animations: ['cud_a', 'cud_b', 'talk_a', 'talk_b', 'sit1', 'sit2', 'smile', 'grin'],
  })
  f.start()
  return f
}

/** Expressions started (+) and stopped (-) for an avatar, in order. */
export function expressions(f: Furniture, av: Avatar): string[] {
  return f.linked().filter((m) => (m.num === 90001 || m.num === 90002) && m.id === av.key)
    .map((m) => `${m.num === 90001 ? '+' : '-'}${m.str}`)
}

export const FRAME = 1000 / 45

/** SLua's memory limit (128 KiB), which buildFurniture switches on for every script by default. */
export const SLUA_LIMIT = 131072

/** Run `fn`; a script crashing on its memory limit makes rezless throw: return the error instead. */
export function survive(fn: () => void): string {
  try {
    fn()
    return ''
  } catch (e) {
    return String(e)
  }
}

export const owner: Avatar = { key: OWNER, name: 'Owner Resident' }

export const DEBUG_CHANNEL = 2147483647

// Second Life's own notices on DEBUG_CHANNEL (the script goes on); anything else there is a run-time error.
export const SL_NOTICES = [
  'Could not find animation',
  'Unable to find specified agent to request permissions.',
  'Camera control currently only supported for attachments and objects on which you are sitting.',
  'Too many errors... dropping further messages until the flood stops',
]

export function errors(f: Furniture): string[] {
  const out: string[] = []
  for (const [name, s] of Object.entries(f.scripts)) {
    for (const c of s.chat) {
      if (c.channel === DEBUG_CHANNEL && !SL_NOTICES.some((n) => c.text.startsWith(n))) out.push(`${name}: ${c.text}`)
    }
    if (!s.running || s.crashed) out.push(`${name}: not running`)
  }
  return out
}

export function seatsCard(n: number): string {
  const lines: string[] = []
  for (let i = 0; i < n; i++) {
    lines.push(`SITTER ${i}|Seat${i}`, `POSE Sit|anim1`, `{Sit}<0,0,0.5><0,0,0>`)
  }
  return lines.join('\n')
}

export async function build(card: string, opts: { scripts?: string[]; prims?: number; animations?: string[]; descs?: string[]; memoryLimit?: boolean } = {}) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? ['[LS]sit'],
    prims: opts.prims ?? 1,
    notecards: { LSpos: card },
    animations: opts.animations ?? ['anim1', 'anim2', 'anim3'],
    ...(opts.memoryLimit !== undefined ? { memoryLimit: opts.memoryLimit } : {}),
  })
  opts.descs?.forEach((d, i) => { f.prims[i]!.description = d })
  f.start()
  return f
}

/**
 * A pose notecard for one set of a furniture with several sets ("Multiple Setups"): `SET <set>`, two
 * sitters, poses Sit and Other playing `<a>1`..`<a>4`. `extra` goes before the first SITTER line.
 */
export const setCard = (set: number, a: string, extra = '') => `SET ${set}
${extra}SITTER 0
POSE Sit|${a}1
POSE Other|${a}3
{Sit}<0,0,0.5><0,0,0>
{Other}<0,0,0.6><0,0,0>
SITTER 1
POSE Sit|${a}2
POSE Other|${a}4
{Sit}<0.5,0,0.5><0,0,0>
{Other}<0.5,0,0.6><0,0,0>`

/** The links of the two sets of `twoSets`: the prim holding each set's scripts and notecard, and its second seat. */
export const SET1 = 2
export const SET2 = 4

/**
 * Furniture with two couples setups in different prims, as AVsitter's "Multiple Setups": prim 2 holds
 * "[LS]sit", "[LS]sit 1" (and `set`) with an LSpos of SET 1 and animations a1-a4, prim 4 the same scripts
 * with SET 2 and b1-b4. The sit targets are given by prim descriptions: 1-0 and 1-1 on links 2 and 3,
 * 2-0 and 2-1 on links 4 and 5, -1 on the root. Same script names in two prims (rezless 0.20): read
 * them with `f.script(name, SET1)`. `variants` adds animations to both sets, named a<variant> and b<variant>
 * ("1+": a1+ and b1+).
 */
export async function twoSets(opts: { set?: string[]; root?: string[]; cards?: [string, string]; variants?: string[]; objects?: Record<string, string[]>; start?: boolean } = {}) {
  const scripts = ['[LS]sit', '[LS]sit 1', ...(opts.set ?? [])]
  const anims = (a: string) => [1, 2, 3, 4].map(String).concat(opts.variants ?? []).map((v) => `${a}${v}`)
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.root ?? [],
    prims: 5,
    childScripts: { [SET1]: scripts, [SET2]: scripts },
    primContents: {
      [SET1]: { notecards: { LSpos: opts.cards?.[0] ?? setCard(1, 'a') }, animations: anims('a') },
      [SET2]: { notecards: { LSpos: opts.cards?.[1] ?? setCard(2, 'b') }, animations: anims('b') },
    },
    ...(opts.objects ? { objects: opts.objects, objectsLink: [SET1, SET2] } : {}),
  })
  ;['-1', '1-0', '1-1', '2-0', '2-1'].forEach((d, i) => { f.prims[i]!.description = d })
  if (opts.start ?? true) f.start()
  return f
}
