// Helpers shared by the LuaSitter1 LSadjuster and LShelper-script tests.
import { LS1_SCRIPTS, LS1, OWNER } from '../../helpers/furniture.js'
import type { Avatar, Furniture } from '../../helpers/furniture.js'

export const owner: Avatar = { key: OWNER, name: 'Owner Resident' }

export const sources = { ...LS1_SCRIPTS, 'LShelper-script': LS1 + 'LShelper-script.luau' }

export const CARD = `SITTER 0
POSE Sit1|anim1
SYNC Hug|anim1
{Sit1}<0,0,0.5><0,0,0>
{Hug}<0,0,0.5><0,0,0>
SITTER 1
POSE Sit1|anim1
SYNC Hug|anim2
{Sit1}<1,0,0.5><0,0,0>
{Hug}<1,0,0.5><0,0,0>`

export const helpers = (f: Furniture) => f.rezzed().map((l) => l.prims[0]!.name).sort()

export const helper = (f: Furniture, n: number) => f.rezzed().find((l) => l.prims[0]!.name === `LShelper ${n}`)!
