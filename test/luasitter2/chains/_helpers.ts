// Helpers shared by the chain plugin tests ([LS]chains, [LS]LockGuard, [LS]LockMeister).
import path from 'node:path'
import { buildFurniture, LS2_SCRIPTS, LS2 } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'

export const LG = -9119

export const LM = -8888

export const NAK = '\n\x15\n'

export const CARD_NAME = '[LS]chains_settings'

export const LG_OBJECT_FILE = path.normalize(LS2 + 'Plugins/LScontrol/LockGuard/[LS]LockGuard-object.luau')

export const LG_DEFAULT = 'size 0.12 0.12 life 1 gravity 0.3 texture d7277e78-06f4-58ae-9f7c-7499e50de18a'

export const POSITIONS = `SITTER 0
POSE arms|anim1
POSE cross|anim2
POSE free|anim3
{arms}<0,0,0.5><0,0,0>
{cross}<0,0,0.5><0,0,0>
{free}<0,0,0.5><0,0,0>`

/** Prims: 1 Furniture, 2 ring1, 3 ring2, 4 ring10, 5 "post ring4 left". */
export const PRIMS = { 2: 'ring1', 3: 'ring2', 4: 'ring10', 5: 'post ring4 left' }

export interface Opts {
  nak?: boolean
  placeholders?: string[]
  plugins?: boolean
  lspos?: string
  props?: Record<string, string[]>
  primNames?: Record<number, string>
}

/** [LS]sit + [LS]chains (with the settings card, or none when `card` is null). */
export async function build(card: string | null, opts: Opts = {}) {
  const notecards: Record<string, string> = { LSpos: opts.lspos ?? POSITIONS }
  if (card !== null) notecards[CARD_NAME] = card
  const f = await buildFurniture({
    sources: { ...LS2_SCRIPTS, '[LS]LockGuard-object': LG_OBJECT_FILE },
    scripts: ['[LS]sit', ...(opts.plugins ? ['[LS]plugins'] : []), '[LS]chains'],
    prims: 5,
    primNames: opts.primNames ?? PRIMS,
    notecards,
    animations: ['anim1', 'anim2', 'anim3'],
    placeholders: opts.placeholders,
    objects: opts.props,
  })
  if (opts.nak) f.script('[LS]chains').mock('llGetNotecardLineSync', () => NAK)
  f.start()
  return f
}

export const chains = (f: Furniture) => f.script('[LS]chains')

export const said = (f: Furniture, channel = LG) => chains(f).chat.filter((c) => c.channel === channel).map((c) => c.text)

export const key = (f: Furniture, link: number) => f.prims[link - 1]!.key

/** [LS]sit tells the plugins a pose is played (90045) for a sitter number. */
export function pose(f: Furniture, sc: number, name: string, av: Avatar) {
  f.sendLinked('[LS]chains', 90045, `${sc}|${name}|anim1|0|${av.key}||0`, av.key)
}

export function standUp(f: Furniture, sc: number, av: Avatar) {
  f.sendLinked('[LS]chains', 90065, String(sc), av.key)
}

export const link = (av: Avatar, cuff: string, ringKey: string, params = LG_DEFAULT) =>
  `lockguard ${av.key} ${cuff} link ${ringKey}${params ? ' ' + params : ''}`

export const unlink = (av: Avatar, cuff: string) => `lockguard ${av.key} ${cuff} unlink`

export const COMM = -57841689

export const printed = (f: Furniture) => f.printed('[LS]chains')

export const whispers = (f: Furniture, script: string, channel: number) =>
  f.script(script).chat.filter((c) => c.channel === channel).map((c) => c.text)
