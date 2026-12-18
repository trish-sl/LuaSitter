// Helpers shared by the [LS]plugins, [LS]object and [LS]menu tests.
import { loadLinkset } from '@rezless/vitest'
import type { RezHold, World } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, OWNER, REGION } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'

export const POSES = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
POSE Sit3|anim3
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.5><0,0,0>
{Sit3}<0,0,0.5><0,0,0>`

export async function furniture(card: string, notecards: Record<string, string> = {}, objects?: Record<string, string[]>) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]plugins'],
    notecards: { LSpos: card, ...notecards },
    animations: ['anim1', 'anim2', 'anim3'],
    objects,
  })
  f.start()
  return f
}

export const PROPS = { ball: ['[LS]object'], cube: ['[LS]object'] }

export const plugins = (f: Furniture) => f.script('[LS]plugins')

export const owner: Avatar = { key: OWNER, name: 'Owner Resident' }

export const LAMP = `TEXT Lamp controls\\nPick one
BUTTON On|5001
BUTTON Off|5002|off|key-1
TOMENU Colours
MENU Colours
BUTTON Red|5003|red
BUTTON Blue|5003|blue`

export const menu = (f: Furniture) => f.script('[LS]menu')

/** An avatar types a reply on the menu's dialog channel (as if from a dialog button). */
export function reply(f: Furniture, av: Avatar, message: string) {
  const d = f.lastDialog(av)
  menu(f).deliverChat({ channel: d.channel, name: av.name, key: av.key, message })
  f.settle()
}

export const balls = (world: World) => world.linksets.filter((l) => !l.dead && l.prims[0]!.name === 'ball')

export async function propChair(card: string, extra: Partial<Parameters<typeof buildFurniture>[0]> = {}) {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: ['[LS]sit', '[LS]plugins'],
    notecards: { LSpos: card },
    animations: ['anim1', 'anim2', 'anim3'],
    objects: { ball: ['[LS]object'] },
    ...extra,
  })
  f.start()
  return f
}

/** Another object of the same owner that says what it is sent (link_message num = channel). */
export async function talker(f: Furniture, position = { x: 129, y: 128, z: 25 }) {
  const l = await loadLinkset({
    world: f.world, region: REGION, owner: f.linkset.owner, position,
    prims: [{ name: 'Other furniture', scripts: [{ name: 'talk', language: 'slua', source: { source: 'LLEvents:on("link_message", function(_s, num, str, _id) ll.RegionSay(num, str) ll.Say(num, str) end)', filename: 'talk.luau' } }] }],
  })
  const s = l.scripts['talk']!
  s.start()
  return (channel: number, text: string) => {
    s.fire('link_message', { sender_num: 0, num: channel, str: text, id: '' })
    f.settle(2_000)
  }
}

export const propChannel = (f: Furniture) => f.script('[LS]plugins').listens[0]!.channel

export const said = (f: Furniture) => plugins(f).chat.filter((c) => c.channel === 0).map((c) => c.text)

export const names = (f: Furniture) => f.rezzed().map((l) => l.prims[0]!.name).sort()

export const FRAME = 1000 / 45

export const propNames = (f: Furniture) => f.rezzed().map((l) => l.prims[0]!.name).sort()

/**
 * Play a pose by link message, holding the prop it rezzes: the prop turns up late, as on a lagging
 * region, when the test calls f.turnUp(hold). Returns the hold once the rez waits in it.
 */
export function rezLate(f: Furniture, pose: string): RezHold {
  const hold = f.holdRezzes(undefined, 1)
  const sit = f.script('[LS]sit')
  sit.fire('link_message', { sender_num: sit.host.linkNumber, num: 90000, str: pose, id: '' })
  for (let i = 0; i < 200 && hold.held === 0; i++) f.advance(FRAME)
  if (hold.held !== 1) throw new Error(`pose ${pose} rezzed no prop`)
  return hold
}

/** Let a held prop turn up; returns its script ([LS]object). */
export function lateProp(f: Furniture, hold: RezHold) {
  return f.turnUp(hold).allScripts()[0]!
}
