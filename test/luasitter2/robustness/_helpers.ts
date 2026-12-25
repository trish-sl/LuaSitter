// Helpers shared by the robustness tests: big notecards, avatars with their own key digits, a full setup.
//
// Memory: rezless runs SLua in the real Luau VM and counts its heap (llGetUsedMemory). buildFurniture
// switches its memory limit on for every script (the world's `memoryLimit`), so running out of SLua's
// 128 KiB crashes the script with "not enough memory", as it stops the script in Second Life. Luau's heap count includes garbage the incremental collector has not freed
// yet, and Second Life's exact accounting may differ, so the limits measured here are estimates.
import { buildFurniture, LS2_SCRIPTS, OWNER, REGION } from '../../helpers/furniture.js'
import type { Furniture } from '../../helpers/furniture.js'

/** Pose names of a given length, with non-ASCII characters (2 bytes each in UTF-8). */
export function poseName(p: number, len: number) {
  return ('P' + p + '-' + 'ä'.repeat(40)).slice(0, len)
}

/** A pose notecard: `poses` SYNC poses per sitter in submenus of 20, plus `extra` lines per pose. */
export function bigCard(poses: number, sitters: number, len: number, extra: (name: string) => string[] = () => []): string {
  const lines: string[] = ['MTYPE 0', 'ETYPE 1']
  for (let s = 0; s < sitters; s++) {
    lines.push(`SITTER ${s}|Seat ${s}`)
    for (let p = 0; p < poses; p++) {
      if (p % 20 === 0) lines.push(`MENU Menu${Math.floor(p / 20)}`)
      const name = poseName(p, len)
      lines.push(`SYNC ${name}|anim${p % 5}`, ...extra(name))
    }
    for (let p = 0; p < poses; p++) {
      lines.push(`{${poseName(p, len)}}<0.1234,${(s * 0.3).toFixed(4)},0.5000><0.0,0.0,${p % 360}.0>`)
    }
  }
  return lines.join('\n')
}

export const ANIMS5 = ['anim0', 'anim1', 'anim2', 'anim3', 'anim4', 'smile']

export async function loaded(scripts: string[], card: string, sitters = 1) {
  const f = await buildFurniture({ sources: LS2_SCRIPTS, scripts, prims: sitters, notecards: { LSpos: card }, animations: ANIMS5 })
  return f
}

export const NEAR = { x: 128, y: 126, z: 25 }

let uniqueCount = 0

/**
 * A new avatar with its own first 8 key digits. The helper's avatars all start with
 * "00000000", and [LS]sit (as AVsitter) keys personal adjustments by those 8 digits.
 */
export function uniqueAvatar(f: Furniture, name: string) {
  uniqueCount += 1
  const key = `${(0x10000000 + uniqueCount * 7919).toString(16)}-0000-4000-8000-${uniqueCount.toString(16).padStart(12, '0')}`
  const av = { key, name: `${name} Resident` }
  f.world.addAvatar({ region: REGION, key, username: `${name.toLowerCase()}.resident`, name: av.name, position: NEAR })
  return av
}

export function usedKB(f: Furniture, name: string): number {
  return f.script(name).usedMemory / 1024
}

// A full LuaSitter2 setup for two sitters ([LS]menu removes itself next to [LS]sit).
export const FULL = ['[LS]sit', '[LS]sit 1', '[LS]select', '[LS]adjuster', '[LS]root-security', '[LS]plugins', '[LS]faces', '[LS]camera', '[LS]camera 1',
  '[LS]root-control', '[LS]root-RLV', '[LS]commands', '[LS]chains', '[LS]options', '[LS]Xcite!', '[LS]LockMeister', '[LS]LockGuard']

export const SESSION_CARD = `MTYPE 0
COMMANDS 7
ONSIT NONE
ROLES D|S
SITTER 0|Left
SYNC Hug|hug_a
SYNC Kiss|hug_a
POSE Solo|anim1
ANIM Hug|smile|5
CAMERA Hug|<1,0,1>|<0,0,0>
PROP Kiss|ball|G1|<0,0,1>|<0,0,0>
BUTTON Add Fav|90401
{Hug}<0,0.3,0.5><0,0,0>
{Kiss}<0,0.3,0.5><0,0,0>
{Solo}<0,0.3,0.5><0,0,0>
SITTER 1|Right
SYNC Hug|hug_b
SYNC Kiss|hug_b
POSE Solo|anim2
ANIM Kiss|smile|5
{Hug}<0,-0.3,0.5><0,0,0>
{Kiss}<0,-0.3,0.5><0,0,0>
{Solo}<0,-0.3,0.5><0,0,0>`

export const SESSION_ANIMS = ['hug_a', 'hug_b', 'anim1', 'anim2', 'smile']

export async function fullFurniture() {
  const f = await buildFurniture({
    sources: LS2_SCRIPTS, scripts: FULL, prims: 2,
    notecards: { LSpos: SESSION_CARD, '[LS]sequence_settings': 'SEQUENCE Show\nPLAY Hug\nWAIT 2\nPLAY Kiss\nLOOP', '[LS]Xcite_settings': 'Hug|0|1|0' },
    animations: SESSION_ANIMS,
    objects: { ball: ['[LS]object'] },
  })
  f.start()
  return f
}

export const memOf = (f: Furniture) => Object.fromEntries(Object.keys(f.scripts).map((n) => [n, usedKB(f, n)]))

export const listensOf = (f: Furniture) => Object.fromEntries(Object.entries(f.scripts).map(([n, s]) => [n, s.listens.length]))

export const owner = { key: OWNER, name: 'Owner Resident' }

export const ANIMS = ['sit_anim', 'anim1', 'anim2', 'hug_a', 'hug_b', 'smile']

// Uses every notecard command LuaSitter reads, in well-formed lines.
export const GOOD = `MTYPE 0
ETYPE 1
SELECT 0
SWAP 2
AMENU 2
HELPER 0
SET -1
KFM 0
LROT 0
DFLT 1
WARN 1
TEXT Welcome\\nto the bed
BRAND Acme
ROLES D|S
ONSIT ASK
RLV 1
TIMELOCK 10
COMMANDS 5
ADJUST Pillow|2
Notes for the bed: free text is ignored
// a comment
◆SITTER 0|Left|M
MENU Cuddles
POSE Sit|sit_anim
POSE Walk|anim1|2|anim2|3
POSE Female|anim1|F
POSE Builtin|sit_ground
SYNC Hug|hug_a
SYNC A pose with a very long name|hug_a
TOMENU Extras
BUTTON Lamp|97
BUTTON Rez
SEQUENCE Show
ANIM Hug|smile|5
CAMERA Hug|<1,0,1>|<0,0,0>
PROP Ball|ball|0|<0,0,1>|<0,0,0>
{Sit}<0,0,0.5><0,0,0>
{Walk}<0.000,0.000,0.500><0.0,0.0,90.0>
{Hug}<0, 0.3, 0.5> <0, 0, 0>
{A pose with a very long}<0,0,1><0,0,0>
SITTER 1|Right
SYNC Hug|hug_b
SYNC A pose with a very long name|hug_b
{Hug}<0,-0.3,0.5><0,0,0>`

export const ROBUST_SCRIPTS = ['[LS]sit', '[LS]sit 1', '[LS]select', '[LS]root-security', '[LS]faces', '[LS]camera', '[LS]camera 1',
  '[LS]root-control', '[LS]root-RLV', '[LS]Xcite!', '[LS]commands', '[LS]LockGuard', '[LS]LockMeister']
