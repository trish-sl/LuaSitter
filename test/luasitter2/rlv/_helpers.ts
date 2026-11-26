// Helpers shared by the [LS]root-RLV tests: furniture with [LS]root-RLV, the relay channel and relay
// answers, a minimal RLV relay worn by avatars with rezless's RLV viewer, and the [LS]root-RLV dialogs.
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
