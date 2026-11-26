// Helpers shared by the LuaSitter1 LSplus tests.
import { makeInventoryItem, InventoryType } from '@rezless/vitest'
import { buildFurniture, LS1_SCRIPTS, LS1, OWNER } from '../../helpers/furniture.js'
import type { Avatar, Furniture, FurnitureOptions } from '../../helpers/furniture.js'

export const sources = { ...LS1_SCRIPTS, 'LShelper-script': LS1 + 'LShelper-script.luau' }

export const CARD = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.5><0,0,0>`

export const SILENCE = 'ed124764-705d-d497-167a-182cd9fa2e6c'

/** Add a sound to the root prim (the harness only adds notecards and animations). */
export function addSound(f: Furniture, name: string) {
  f.prims[0]!.addInventory(makeInventoryItem({
    name,
    type: InventoryType.SOUND,
    key: '44444444-0000-0000-0000-000000000001',
    creator: OWNER,
  }))
}

export async function furniture(opts: Partial<FurnitureOptions> = {}, sounds: string[] = []) {
  const f = await buildFurniture({
    sources,
    scripts: ['LSsit', 'LSplus'],
    notecards: { LSpos: CARD },
    animations: ['anim1', 'anim2'],
    objects: { ball: ['LSprop'], gift: [] },
    ...opts,
  })
  for (const s of sounds) addSound(f, s)
  f.start()
  f.settle(5_000)
  return f
}

export const printed = (f: Furniture) => f.printed('LSplus')

export const ims = (f: Furniture) => f.script('LSplus').callsOf('llInstantMessage').map((c) => String(c.args[1]))

export const faces = (f: Furniture, av: Avatar) => f.linked().filter((m) => m.num === 90001 && m.id === av.key).map((m) => m.str)

export const sound = (f: Furniture) => f.prims[0]!.sound.current
