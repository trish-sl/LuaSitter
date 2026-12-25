// Helpers shared by the utility tests (updater, Migrate, setup checker, notecard tools).
import path from 'node:path'
import { loadLinkset, makeInventoryItem } from '@rezless/vitest'
import { buildFurniture, INERT, LS2_SCRIPTS, OWNER, REGION, REPO } from '../../helpers/furniture.js'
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

/** A sender object `dx` m east of the furniture: the sender script, plus scripts (by source) and items. */
export async function senderNear(f: Furniture, opts: { dx?: number; scripts?: Record<string, string | typeof INERT>; items?: ReturnType<typeof makeInventoryItem>[] } = {}) {
  const scripts = [{ name: 'LS-update-sender', source: path.normalize(LS2_SCRIPTS['LS-update-sender']!) as string | typeof INERT }]
  for (const [name, source] of Object.entries(opts.scripts ?? {})) {
    scripts.push({ name, source: typeof source === 'string' ? path.normalize(source) : source })
  }
  const l = await loadLinkset({
    world: f.world, region: REGION, owner: OWNER, position: { x: 128 + (opts.dx ?? 0), y: 128, z: 25 },
    prims: [{ name: 'Sender', scripts, inventory: opts.items ?? [] }],
  })
  const s = l.scripts['LS-update-sender']!
  s.start()
  f.settle(1_000)
  const touch = () => {
    l.linkset.touch(1, { avatar: owner })
    f.settle(1_000)
  }
  const choose = (button: string, wait = 1_000) => {
    s.answerDialog(button, { name: owner.name })
    f.settle(wait)
  }
  const told = () => s.chat.filter((c) => c.channel === 0).map((c) => c.text)
  return { l, s, touch, choose, told }
}
