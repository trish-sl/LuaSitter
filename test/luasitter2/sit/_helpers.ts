// Helpers shared by the [LS]sit tests: furniture builders, pose notecards, simulator frames and checks.
import { OWNER } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'

export const posesCard = (n: number) => ['SITTER 0',
  ...Array.from({ length: n }, (_, i) => `POSE P${String(i + 1).padStart(2, '0')}|anim1`),
  ...Array.from({ length: n }, (_, i) => `{P${String(i + 1).padStart(2, '0')}}<0,0,0.5><0,0,0>`)].join('\n')

export interface Opts { scripts?: string[]; prims?: number; animations?: string[]; placeholders?: string[]; objects?: Record<string, string[]> }

export const linked = (f: Furniture, num: number) => f.linked().filter((m) => m.num === num)

export const DEBUG_CHANNEL = 2147483647

/** llDialog errors on DEBUG_CHANNEL of a script ("llDialog: button labels must be ..."). */
export const dialogErrors = (f: Furniture, script: string) =>
  f.script(script).chat.filter((c) => c.channel === DEBUG_CHANNEL && c.text.includes('llDialog')).map((c) => c.text)

/** Script errors and llDialog errors said on DEBUG_CHANNEL. */
export const debugChat = (f: Furniture) => Object.values(f.scripts).flatMap((s) => s.chat.filter((c) => c.channel === 2147483647).map((c) => c.text))

export const owner: Avatar = { key: OWNER, name: 'Owner Resident' }

/** The pose animations (not the hip fix) an avatar plays. */
export const poses = (f: Furniture, av: Avatar) => f.playing(av).filter((a) => a !== 'LShipfix')

export const wa = (f: Furniture, av: Avatar) => f.world.avatars.find((a) => a.key === av.key)!

export const plugin = (f: Furniture, num: number, str: string, id: string) => f.linkset.deliverLinkMessage(1, -1, num, str, id)

/** Every seated avatar plays exactly one animation, no two the same; avatars who stood play none. */
export function problems(f: Furniture, avs: Avatar[]): string[] {
  const out: string[] = []
  const seated = f.linkset.sitters().map((w) => w.key)
  const all: string[] = []
  for (const av of avs) {
    const p = f.playing(av)
    if (seated.includes(av.key)) {
      if (p.length !== 1) out.push(`${av.name} is seated and plays ${p.join(', ') || 'nothing'}`)
      all.push(...p)
    } else if (p.length) out.push(`${av.name} stood up and still plays ${p.join(', ')}`)
  }
  if (new Set(all).size !== all.length) out.push('two avatars play the same animation')
  return out
}

/** One simulator frame (1/45 s). */
export const FRAME = 1000 / 45

export const sitNow = (f: Furniture, av: Avatar, link: number) => f.world.sitAvatar(wa(f, av), f.prims[link - 1]!)

export const standNow = (f: Furniture, av: Avatar) => f.world.standAvatar(wa(f, av))

export const align = (f: Furniture) => {
  const now = f.linkset.clock.now
  f.advance(Math.ceil(now / FRAME) * FRAME + 1 - now)
}
