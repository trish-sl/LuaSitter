// Helpers shared by the [LS]root-RLV tests: furniture with [LS]root-RLV, the relay channel and relay
// answers, a minimal RLV relay worn by avatars with rezless's RLV viewer, and the [LS]root-RLV dialogs.
import { loadLinkset } from '@rezless/vitest'
import { buildFurniture, LS2_SCRIPTS, REGION } from '../../helpers/furniture.js'
import type { Furniture, Avatar } from '../../helpers/furniture.js'

export const RELAY_CHANNEL = -1812221819

/** RLV relay commands said by the furniture to an avatar (the part after "RLV,<key>,"). */
export function relayed(f: Furniture, av: Avatar): string[] {
  return f.script('[LS]root-RLV').chat
    .filter((c) => c.channel === RELAY_CHANNEL && c.text.startsWith(`RLV,${av.key},`))
    .map((c) => c.text.slice(`RLV,${av.key},`.length))
}

/**
 * Answer the furniture's @getstatus like an RLV relay worn by the avatar would,
 * which confirms the capture. (The reply comes from the avatar's key here; for an
 * avatar, llGetOwnerKey returns the avatar itself.)
 */
export function relayAnswers(f: Furniture, av: Avatar) {
  const ask = relayed(f, av).map((c) => /@getstatus=(-?\d+)/.exec(c)).filter(Boolean).at(-1)
  if (!ask) throw new Error(`no @getstatus sent to ${av.name}`)
  f.say(av, Number(ask[1]), '/unsit')
  f.settle(2_000)
}

export const NAK = '\n\x15\n'

export interface Options {
  seats?: number
  extra?: string[]
  /** Read the notecard with the dataserver reader (the fast reader answers NAK). */
  nak?: boolean
  scripts?: string[]
  /** Name of the pose notecard (default LSpos). */
  cardName?: string
}

/** Place every avatar of the world next to the furniture (the sensor finds them; the harness puts them 2 m away already). */
export function near(f: Furniture) {
  for (const a of f.world.avatars) a.position = { x: 128, y: 130, z: 25 }
}

/** The channel of the last relay command to an avatar matching `re` (with a "(\d+)" group). */
export function channelOf(f: Furniture, av: Avatar, re: RegExp): number {
  const m = relayed(f, av).map((c) => re.exec(c)).filter(Boolean).at(-1)
  if (!m) throw new Error(`no ${re} sent to ${av.name}`)
  return Number(m[1])
}

/** The avatar's relay answers the capture check (@getstatus), which confirms the capture. */
export function relayConfirms(f: Furniture, av: Avatar) {
  f.say(av, channelOf(f, av, /^@getstatus=(-?\d+)$/), '/unsit')
  f.settle(2_000)
}

export const rlvDialogs = (f: Furniture, av: Avatar) => f.dialogsFor(av).filter((d) => d.script === '[LS]root-RLV')

export const lastRlv = (f: Furniture, av: Avatar) => {
  const d = rlvDialogs(f, av).at(-1)
  if (!d) throw new Error(`no [LS]root-RLV dialog for ${av.name}`)
  return d
}

export const saidLocal = (f: Furniture) => f.script('[LS]root-RLV').chat.filter((c) => c.channel === 0).map((c) => c.text)

export const hover = (f: Furniture) => f.script('[LS]root-RLV').callsOf('llSetText').map((c) => String(c.args[0])).at(-1) ?? ''

/**
 * A minimal RLV relay (ORG 1.100), as in scenarios.test.ts: commands for its wearer go to
 * the viewer, "!release" clears what it set, every command is acknowledged.
 * mode "refuse": the wearer declined the request (a relay in ask mode): only the version
 * query is passed on, everything else is answered "ko" (nothing reaches the viewer).
 */
export const relaySource = (mode: 'auto' | 'refuse') => `
local owner = tostring(ll.GetOwner())
local refuse = ${mode === 'refuse' ? 'true' : 'false'}
ll.Listen(${RELAY_CHANNEL}, "", NULL_KEY, "")
LLEvents:on("listen", function(_ch: number, _name: string, id: uuid, msg: string)
    local parts = string.split(msg, ",")
    if #parts < 3 or parts[2] ~= owner then
        return
    end
    local ident = parts[1]
    for _, cmd in string.split(parts[3], "|") do
        local answer = "ok"
        if refuse and string.sub(cmd, 1, 8) ~= "@version" then
            answer = "ko"
        elseif string.sub(cmd, 1, 1) == "@" then
            ll.OwnerSay(cmd)
        elseif cmd == "!release" then
            ll.OwnerSay("@clear")
        end
        ll.RegionSayTo(id, ${RELAY_CHANNEL}, ident .. "," .. tostring(id) .. "," .. cmd .. "," .. answer)
    end
end)
`

export const wa = (f: Furniture, av: Avatar) => f.world.avatars.find((a) => a.key === av.key)!

/** The RLV restrictions in force on the avatar's viewer. */
export const rules = (f: Furniture, av: Avatar) => wa(f, av).viewer!.restrictions.snapshot().map((r) => r.rule)

export const rlv = (f: Furniture) => f.script('[LS]root-RLV')

/** "RLV ▸" in a sitter's pose menu, for the RLV menu of `target` (90100 "Control..."). */
export function openControl(f: Furniture, controller: Avatar, target: Avatar) {
  f.broadcast(90100, `0|Control...|${target.key}`, controller.key)
  f.settle(3_000) // the relay check: answered by the viewer, or a 2 s timeout
}

/** Answer the last [LS]root-RLV dialog of an avatar (even if another script's dialog came later). */
export function answer(f: Furniture, av: Avatar, button: string) {
  const d = lastRlv(f, av)
  if (!d.buttons.includes(button)) throw new Error(`button "${button}" not in ${JSON.stringify(d.buttons)}`)
  f.say(av, d.channel, button)
}

export const SEAT = (n: number) => `SITTER ${n}
POSE Wait|wait
POSE Dom1|dom
POSE Sub1|sub
POSE Other|other
{Wait}<0,0.3,0.5><0,0,0>
{Dom1}<0,0.3,0.5><0,0,0>
{Sub1}<0,0.3,0.5><0,0,0>
{Other}<0,0.3,0.5><0,0,0>`

/** A pose notecard with RLV settings and one SITTER section per role. */
export const card = (settings: string, seats = 2) =>
  [settings, ...Array.from({ length: seats }, (_, i) => SEAT(i))].join('\n')

/**
 * [LS]sit per seat, [LS]root-RLV, [LS]root-control and [LS]root-security (touches go
 * through it, as in every RLV build). The avatars stand 2 m from the furniture, in
 * range of the relay search (20 m).
 */
export async function furniture(settings: string, opts: Options = {}) {
  const seats = opts.seats ?? 2
  const sits = ['[LS]sit', ...Array.from({ length: seats - 1 }, (_, i) => `[LS]sit ${i + 1}`)]
  const f = await buildFurniture({
    sources: LS2_SCRIPTS,
    scripts: opts.scripts ?? [...sits, '[LS]root-RLV', '[LS]root-control', '[LS]root-security', ...(opts.extra ?? [])],
    prims: seats,
    notecards: { [opts.cardName ?? 'LSpos']: card(settings, seats) },
    animations: ['wait', 'dom', 'sub', 'other'],
  })
  if (opts.nak) f.script('[LS]root-RLV').mock('llGetNotecardLineSync', () => NAK)
  f.start()
  return f
}

let n = 0

/** An avatar with an RLVa viewer, wearing `relays` relays, 2 m from the furniture. */
export async function rlvAvatar(f: Furniture, name: string, opts: { relays?: number; mode?: 'auto' | 'refuse' } = {}): Promise<Avatar> {
  n += 1
  const av = { key: `00000000-0000-0000-0000-0000000f${n.toString(16).padStart(4, '0')}`, name: `${name} Resident` }
  f.world.addAvatar({
    region: REGION, key: av.key, username: `${name.toLowerCase()}.resident`, name: av.name,
    position: { x: 128, y: 126, z: 25 }, viewer: { profile: 'rlva' },
  })
  for (let i = 0; i < (opts.relays ?? 1); i++) {
    const relay = await loadLinkset({
      world: f.world,
      region: REGION,
      owner: av.key,
      position: { x: 128, y: 126, z: 25 },
      prims: [{ name: `Relay ${i + 1}`, scripts: [{ name: 'relay', source: { source: relaySource(opts.mode ?? 'auto'), filename: `rlv-relay-${opts.mode ?? 'auto'}.luau` } }] }],
    })
    relay.linkset.attachToAvatar(av.key, i === 0 ? 39 : 2) // neck, skull
    relay.linkset.startAll()
  }
  f.settle(500)
  return av
}

/** Bob sits and is captured (ONSIT CAPTURE, in the S seat); Alice sits in the D seat and opens Bob's RLV menu. */
export async function aliceControlsBob(settings = 'ROLES D|S', opts: Options = {}) {
  const f = await furniture(settings, opts)
  const bob = f.avatar('Bob')
  const alice = f.avatar('Alice')
  f.sit(bob)
  f.settle(5_000)
  relayConfirms(f, bob)
  f.sit(alice)
  f.settle(3_000)
  const open = () => {
    f.broadcast(90100, `0|Control...|${bob.key}`, alice.key) // "RLV ▸" in Alice's pose menu, with Bob's menu
    f.settle(3_000) // no answer to the relay check: the menu comes after 2 s
  }
  open()
  return { f, bob, alice, open }
}
