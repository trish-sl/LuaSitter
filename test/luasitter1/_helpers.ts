// Helpers shared by the LuaSitter1 tests in this folder.
import { LS1_SCRIPTS, LS1, OWNER, REPO } from '../helpers/furniture.js'
import type { Avatar } from '../helpers/furniture.js'

export const owner: Avatar = { key: OWNER, name: 'Owner Resident' }

export const AV1 = REPO + 'Archive (Original AVSitter Source)/AVsitter1/'

export type Kind = 'av' | 'ls'

export const SOURCES: Record<Kind, Record<string, string>> = {
  av: {
    AVsit: AV1 + 'AVsit.lsl', AVselect: AV1 + 'AVselect.lsl', AVplus: AV1 + 'AVplus.lsl',
    AVadjuster: AV1 + 'AVadjuster.lsl', Helper: AV1 + 'Helper.lsl', 'Sittarget-Add': AV1 + 'Sittarget-Add.lsl',
  },
  ls: { ...LS1_SCRIPTS, 'LShelper-script': LS1 + 'LShelper-script.luau', 'LSsittarget-add': LS1 + 'LSsittarget-add.luau' },
}

export const sources = {
  ...LS1_SCRIPTS,
  'LShelper-script': LS1 + 'LShelper-script.luau',
  'LSsittarget-add': LS1 + 'LSsittarget-add.luau',
}
