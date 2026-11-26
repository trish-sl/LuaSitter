// Helpers shared by the utility tests (updater, Migrate, setup checker, notecard tools).
import { makeInventoryItem } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER, REPO } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'

export const RECEIVER = 'update receiver (auto removing)'

export const owner = { key: OWNER, name: 'Owner Resident' }

export const PIN = -29752

export const CARD = 'SITTER 0\nPOSE Old|anim1'

/** Furniture with the LuaSitter receiver and an old LSpos. */
export async function furniture(opts: { name?: string; placeholders?: string[]; objects?: Record<string, string[]>; lslReceiver?: boolean } = {}) {
  const f = await buildFurniture({
    sources: opts.lslReceiver ? { ...LS2_SCRIPTS, [RECEIVER]: REPO + 'Archive (Original AVSitter Source)/AVsitter2/Utilities/Updater/update-receiver.lsl' } : LS2_SCRIPTS,
    scripts: [RECEIVER],
    placeholders: opts.placeholders,
    notecards: { LSpos: CARD },
    objects: opts.objects,
    primNames: opts.name ? { 1: opts.name } : undefined,
  })
  f.start()
  return f
}

export type Item = ReturnType<typeof makeInventoryItem>

export const names = (f: Furniture) => f.prims[0]!.inventory.map((i) => i.name)

export const ARCHIVE = REPO + 'Archive (Original AVSitter Source)/AVsitter2/'

export const PERM_MODIFY = 0x4000
