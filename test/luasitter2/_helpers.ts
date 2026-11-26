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
  distinctRandom(f)
  f.start()
  return f
}

/**
 * rezless seeds every script's llFrand with the same seed (1), so "[LS]sit" and
 * "[LS]sit 1" draw the same "random" dialog channels. In Second Life each script gets
 * its own random numbers: give each script its own sequence, so that the channels
 * differ as they do in-world.
 */
export function distinctRandom(f: Furniture) {
  let seed = 7
  for (const s of Object.values(f.scripts)) {
    let state = (seed += 7919) >>> 0
    const next = () => {
      state = (state + 0x6d2b79f5) >>> 0
      let t = state
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    s.mock('llFrand', (_ctx: unknown, args: unknown[]) => Number(args[0]) * next())
  }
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

/** SLua's memory limit, as rezless models it (see robustness.test.ts). */
export const SLUA_LIMIT = 131072

export function enforce(f: Furniture) {
  for (const s of Object.values(f.scripts)) {
    const e = (s as any).slua
    e.memoryLimit = SLUA_LIMIT
    e.x.rz_set_memory_limit(e.s, SLUA_LIMIT)
  }
}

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
  })
  opts.descs?.forEach((d, i) => { f.prims[i]!.description = d })
  if (opts.memoryLimit) {
    // SLua's 128 KiB limit, as robustness.test.ts sets it (rezless only measures by default)
    for (const s of Object.values(f.scripts)) {
      const e = (s as any).slua
      e.memoryLimit = 131072
      e.x.rz_set_memory_limit(e.s, 131072)
    }
  }
  f.start()
  return f
}
