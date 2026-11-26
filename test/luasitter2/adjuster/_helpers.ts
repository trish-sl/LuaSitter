// Helpers shared by the [LS]adjuster tests.
import { buildFurniture, LS2_SCRIPTS, OWNER } from '../../helpers/furniture.js'
import type { Avatar, Furniture } from '../../helpers/furniture.js'

export const owner: Avatar = { key: OWNER, name: 'Owner Resident' }

export const ONE = 'SITTER 0\nPOSE Sit1|anim1\n{Sit1}<0,0,0.5><0,0,0>'

export async function workshop(opts: { card?: string; scripts?: string[]; animations?: string[]; objects?: Record<string, string[]>; sitters?: number } = {}) {
  const sitters = opts.sitters ?? 1
  const sits = ['[LS]sit']
  for (let i = 1; i < sitters; i++) sits.push(`[LS]sit ${i}`)
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: [...sits, '[LS]adjuster', ...(opts.scripts ?? [])],
    prims: sitters,
    notecards: { LSpos: opts.card ?? ONE },
    animations: opts.animations ?? ['anim1', 'anim2'],
    objects: { '[LS]helper': ['[LS]helperscript'], ...(opts.objects ?? {}) },
  })
  f.start()
  f.sit(owner)
  return f
}

export const adjuster = (f: Furniture) => f.script('[LS]adjuster')

export const said = (f: Furniture) => adjuster(f).chat.map((c) => c.text)

/** Owner: [ADJUST] > [HELPER] (helper mode), then [NEW]. */
export function newMenu(f: Furniture) {
  f.click(owner, '[ADJUST]')
  f.click(owner, '[HELPER]')
  f.settle(3_000)
  f.click(owner, '[NEW]')
}

export interface Opts { scripts?: string[]; prims?: number; animations?: string[]; placeholders?: string[]; objects?: Record<string, string[]> }

export async function build(card: string, opts: Opts = {}): Promise<Furniture> {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? ['[LS]sit'],
    prims: opts.prims ?? 1,
    notecards: { LSpos: card },
    animations: opts.animations ?? ['anim1', 'anim2', 'anim3', 'anim4', 'anim5', 'anim6'],
    placeholders: opts.placeholders,
    objects: opts.objects,
  })
  f.start()
  return f
}
