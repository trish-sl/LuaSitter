// Test harness: builds a piece of LuaSitter furniture in a rezless World (rezless
// 0.25), with avatars, and gives the tests short helpers to drive it.
//
// rezless models what LuaSitter relies on: seated avatars are links after the
// prims, the permissions of sitters and wearers are granted without a dialog,
// inventory edits send CHANGED_INVENTORY, and every script runs one event per
// simulator frame (1/45 s). The helpers move the clock on far enough for what
// they start to finish (dialog answers include llDialog's 1 s forced delay).
// The remaining differences from Second Life are listed in test/README.md.

import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  BUILT_IN_ANIMATIONS,
  loadLinkset,
  makeInventoryItem,
  seedRlvInventory,
  InventoryType,
  World,
} from '@rezless/vitest'
import type { Script, LoadedLinkset, Linkset, Experience, RezHold, Vector, MovementKey } from '@rezless/vitest'

export const REPO = fileURLToPath(new URL('../../', import.meta.url))
/** Where the scripts under test are: this checkout, or another commit's (run-tests.mjs --scripts-from). */
const SCRIPTS = process.env['LS_SCRIPTS_ROOT'] ?? REPO
export const LS2 = SCRIPTS + 'LuaSitter2/'
export const LS1 = SCRIPTS + 'LuaSitter1/'

export const OWNER = '00000000-0000-0000-0000-0000000000a1'
export const REGION = 'Test'
/** Two groups, for `setGroup` and `wearTag`. */
export const GROUP = '66666666-0000-0000-0000-000000000001'
export const OTHER_GROUP = '66666666-0000-0000-0000-000000000002'
/** Where the furniture stands in the region. */
export const FURNITURE_POS = { x: 128, y: 128, z: 25 }
/** Where avatars stand: 2 m from the furniture, in chat range. */
const NEAR = { x: 128, y: 126, z: 25 }
/** The terrain height: an avatar's centre is 0.975 m above it, so avatars at z 25 stand on the ground. */
const GROUND = NEAR.z - 0.975

/** Source files of the LuaSitter2 scripts, by inventory name. */
export const LS2_SCRIPTS: Record<string, string> = {
  '[LS]sit': LS2 + '[LS]sit.luau',
  '[LS]select': LS2 + '[LS]select.luau',
  '[LS]adjuster': LS2 + '[LS]adjuster.luau',
  '[LS]root-security': LS2 + '[LS]root-security.luau',
  '[LS]plugins': LS2 + 'Plugins/LSplugins/[LS]plugins.luau',
  '[LS]faces': LS2 + 'Plugins/LSfaces/[LS]faces.luau',
  '[LS]camera': LS2 + 'Plugins/LScamera/[LS]camera.luau',
  '[LS]root-control': LS2 + 'Plugins/LScontrol/[LS]root-control.luau',
  '[LS]root-RLV': LS2 + 'Plugins/LScontrol/[LS]root-RLV.luau',
  '[LS]Xcite!': LS2 + 'Plugins/LScontrol/Xcite!-Sensations/[LS]Xcite!.luau',
  '[LS]commands': LS2 + 'Plugins/LScommands/[LS]commands.luau',
  '[LS]chains': LS2 + 'Plugins/LScontrol/Chains/[LS]chains.luau',
  '[LS]options': LS2 + 'Plugins/LSoptions/[LS]options.luau',
  'LS-setup-checker': LS2 + 'Utilities/LS-setup-checker.luau',
  'LS-notecard-tools': LS2 + 'Utilities/LS-notecard-tools.luau',
  '[LS]object': LS2 + 'Plugins/LSplugins/[LS]object.luau',
  '[LS]menu': LS2 + 'Plugins/LSplugins/[LS]menu.luau',
  '[LS]root': LS2 + '[LS]root.luau',
  '[LS]helperscript': LS2 + '[LS]helperscript.luau',
  '[LS]LockGuard': LS2 + 'Plugins/LScontrol/LockGuard/[LS]LockGuard.luau',
  '[LS]LockMeister': LS2 + 'Plugins/LScontrol/LockMeister/[LS]LockMeister.luau',
  'LS-update-sender': LS2 + 'Utilities/Updater/LS-update-sender.luau',
  'update receiver (auto removing)': LS2 + 'Utilities/Updater/LS-update-receiver.luau',
}

/** Source files of the LuaSitter1 scripts, by inventory name. */
export const LS1_SCRIPTS: Record<string, string> = {
  LSsit: LS1 + 'LSsit.luau',
  LSselect: LS1 + 'LSselect.luau',
  LSplus: LS1 + 'LSplus.luau',
  LSadjuster: LS1 + 'LSadjuster.luau',
  LSprop: LS1 + 'LSprop.luau',
  LSroot: LS1 + 'LSroot.luau',
  'LSroot-security': LS1 + 'LSroot-security.luau',
}

/** The built-in expressions by the number (0 to 18) that ANIM lines store, in both AVsitters: never reorder. */
export const EXPRESSIONS = [
  'express_afraid_emote', 'express_anger_emote', 'express_laugh_emote', 'express_bored_emote', 'express_cry_emote',
  'express_embarrassed_emote', 'express_sad_emote', 'express_toothsmile', 'express_smile', 'express_surprise_emote',
  'express_worry_emote', 'express_repulsed_emote', 'express_shrug_emote', 'express_wink_emote', 'express_disdain',
  'express_frown', 'express_kiss', 'express_open_mouth', 'express_tongue_out',
]

/** An inline script that does nothing: stands in for scripts whose presence is all that matters. */
export const INERT = { source: '-- placeholder', filename: 'inert.luau' }

export interface FurnitureOptions {
  /** Scripts in the root prim: inventory name -> source file. Copies like "[LS]sit 1" use the base script's file. */
  scripts: string[]
  /** Script sources to use, LS2_SCRIPTS or LS1_SCRIPTS. */
  sources: Record<string, string>
  /** Notecards in the root prim: name -> text. */
  notecards?: Record<string, string>
  /** Animation names in the root prim. */
  animations?: string[]
  /** Number of prims (one sit target per sitter needs one prim per sitter). Default: 1. */
  prims?: number
  /** Scripts that are only present (inert placeholders), for example extra "[LS]sit N" copies. */
  placeholders?: string[]
  /** Objects in the root prim that can be rezzed (props): object name -> scripts inside it (from `sources`). */
  objects?: Record<string, string[]>
  /**
   * Scripts in a child prim instead of the root (the root prim then holds `scripts`): link number -> script names.
   * The same name may be in several prims (a set of sit scripts per prim, as AVsitter allows): read such a
   * script with `f.script(name, link)`.
   */
  childScripts?: Record<number, string[]>
  /**
   * Notecards and animations of other prims (a second set of sit scripts with its own `LSpos`): link number ->
   * contents. `notecards` and `animations` go to `contentsLink` as before.
   */
  primContents?: Record<number, { notecards?: Record<string, string>; animations?: string[] }>
  /** Put the notecards and animations in this link instead of the root (with `childScripts`). */
  contentsLink?: number
  /** Put the `objects` (props) in this link (or these links) instead of the root, e.g. with [LS]plugins in a child prim. */
  objectsLink?: number | number[]
  /**
   * Linkset data in the furniture before any script runs (rezless's linkset definition): a string is
   * an unprotected value, `{ value, password }` a protected one. As a creator leaves it in the furniture.
   */
  linksetData?: Record<string, string | { value: string; password?: string }>
  /** Names of prims by link number (default "Furniture", "Prim 2", ...), for example LockGuard rings. */
  primNames?: Record<number, string>
  /**
   * Creator of every script, in the furniture and in its objects (llGetInventoryCreator).
   * Default: none (NULL_KEY).
   */
  scriptCreator?: string
  /** Creator of the furniture's prims (llGetCreator). Default: the owner. */
  primCreator?: string
  /** The experience the scripts of the objects (props) are compiled with. Default: none. */
  objectExperience?: Experience
  /** Count statement hits of the furniture's scripts (`script.coverage`), e.g. to measure work. */
  coverage?: boolean
  /**
   * Scripts run out of memory at their limit (SLua 128 KiB) and crash, as in Second Life. It is
   * the world's setting, so it also applies to props, helpers and relays loaded into its world.
   * Default: true. (rezless's memory count is an estimate: see test/README.md.)
   */
  memoryLimit?: boolean
}

export interface Furniture extends LoadedLinkset {
  world: World
  /** Avatars sitting on the object, in seating order (their link numbers follow the prims). */
  readonly seated: Avatar[]
  avatar(name: string): Avatar
  start(): void
  /** Every script of the furniture, prim by prim (also scripts whose name is in several prims). */
  allScripts(): Script[]
  advance(ms: number): void
  sit(av: Avatar, link?: number): void
  stand(av: Avatar): void
  /** Let time pass (default 1 s): queued events, timers and forced delays run. */
  settle(ms?: number): void
  /** A script by name; `link` picks the prim when the name is in several prims. */
  script(name: string, link?: number): Script
  /** Every dialog shown to an avatar, oldest first, across all scripts (`link`: the prim of the script). */
  dialogsFor(av: Avatar): Shown[]
  lastDialog(av: Avatar): Shown
  /** Click a button of the last dialog shown to an avatar; the answer finishes, then 1 s passes. */
  click(av: Avatar, button: string): void
  /** Every link message sent by any script. */
  linked(): { num: number; str: string; id: string }[]
  /** print() output of a script. */
  printed(name: string, link?: number): string[]
  /** Key of an inventory item of the root prim. */
  itemKey(name: string): string
  /**
   * Save, add (text) or delete (null) a notecard of the contents prim (or of prim `link`), as the
   * owner does; its scripts get CHANGED_INVENTORY.
   */
  setNotecard(name: string, text: string | null, link?: number): void
  setItem(name: string, type: 'animation' | 'notecard' | null): void
  /** An avatar says a message on a channel (like "/5 cleanup"); its listen handlers finish, then 1 s passes. */
  say(av: Avatar, channel: number, message: string): void
  /** Objects rezzed by the furniture (props) that still exist. */
  rezzed(): LoadedLinkset['linkset'][]
  /** Names of the inventory animations (of any prim of the furniture) an avatar is playing. */
  playing(av: Avatar): string[]
  /** Shove an avatar (rezless world.pushAvatar): its velocity changes by `change` (m/s). 1 s passes. */
  push(av: Avatar, change: Vector): void
  /** Names of the built-in animations (sit, express_smile, dance1, ...) an avatar is playing, as llGetAnimationList reads them. */
  playingBuiltIn(av: Avatar): string[]
  /** Send a link message to a script as if from its own prim. */
  sendLinked(script: string, num: number, str: string, id: string): void
  /** Click the furniture (link 1, or a given link) as an avatar; `hold` keeps the button down that long (ms). */
  touch(av: Avatar, link?: number, opts?: { hold?: number }): void
  /** Press an avatar's click and keep it held until `release` (rezless linkset.press / release). */
  press(av: Avatar, link?: number): void
  release(av: Avatar): void
  /** Set the furniture to a group (its General tab), as llSameGroup compares it. Default: no group. */
  setGroup(group: string): void
  /** The avatar's active group (its group tag); default none. */
  wearTag(av: Avatar, group: string): void
  /**
   * Log an avatar off (world.logOffAvatar): it leaves its seat (CHANGED_LINK), its worn objects go
   * to inventory, and scripts read it as no avatar at all (empty names) until it logs on. 1 s passes.
   */
  logOff(av: Avatar): void
  /**
   * Log an avatar on again (world.logOnAvatar), where it logged off or at `position` in the
   * furniture's region. It does not sit again; 2 s later its worn objects are worn again (on_rez,
   * then attach). 3 s pass.
   */
  logOn(av: Avatar, position?: { x: number; y: number; z: number }): void
  /**
   * Hold the furniture's next `count` rezzes (default: all until released), or those of the item
   * named `item`: a rez call returns at once, but the object, its scripts' start and the
   * furniture's object_rez wait for `release()`, as when an object turns up late on a lagging
   * region (linkset.holdRezzes). `hold.held` counts the rezzes waiting. With `scriptsOnly`, the
   * object turns up at the rez call and the furniture gets object_rez as usual; only the object's
   * scripts wait (state_entry, on_rez and what reaches them meanwhile), as when a prop is rezzed on
   * time on a busy region but its scripts start late.
   */
  holdRezzes(item?: string, count?: number, options?: { scriptsOnly?: boolean }): RezHold
  /** Release a hold and return the first object that turns up (within 200 frames). */
  turnUp(hold: RezHold): LoadedLinkset['linkset']
  /** Send a link message to every script (like llMessageLinked(LINK_SET, ...) from a plugin in the root prim). */
  broadcast(num: number, str: string, id: string): void
  /**
   * The avatar's viewer holds movement keys down (rezless world.holdKeys) until `releaseKeys`: a standing
   * avatar walks, turns, jumps or flies, and scripts that took its controls get `control` events.
   */
  holdKeys(av: Avatar, keys: MovementKey[]): void
  /** Let go of `keys`, or of every held key. */
  releaseKeys(av: Avatar, keys?: MovementKey[]): void
  /**
   * Walk a standing avatar to `to` in the region with its movement keys (rezless world.walkAvatar: turn,
   * hold forward, let go), moving the clock on until it stands there (at most 60 s). Chat and sensors
   * follow it as it goes.
   */
  walk(av: Avatar, to: Vector, opts?: { run?: boolean }): Promise<void>
  /** Where the avatar is in the region. */
  positionOf(av: Avatar): Vector
}

/** A dialog shown to an avatar, with the script (and its prim) that showed it. */
export interface Shown { script: string; link: number; agent: string; message: string; buttons: string[]; channel: number }

export interface Avatar {
  key: string
  name: string
}

let avatarCounter = 0
function avatarKey(): string {
  avatarCounter += 1
  return `00000000-0000-0000-0000-${avatarCounter.toString(16).padStart(12, '0')}`
}

export function stripCR(text: string): string {
  return text.replace(/\r/g, '')
}

export function notecardFile(path: string): string {
  return stripCR(readFileSync(path, 'utf8'))
}

/** Every permission (PERM_ALL) in each mask an owner and a next owner have. */
export const FULL_PERMS = { base: 0x7fffffff, owner: 0x7fffffff, group: 0, everyone: 0, next: 0x7fffffff }

/**
 * Make an object item and the prims of the object it holds full permission, as a creator's own
 * props are (rezless 0.16 and later give an item made without `permMask` its root prim's next-owner mask,
 * by default move and transfer only).
 */
export function giveFullPermissions(item: ReturnType<typeof makeInventoryItem>): void {
  item.permMask = { ...FULL_PERMS }
  for (const prim of item.object?.prims ?? []) prim.permMask = { ...FULL_PERMS }
}

export async function buildFurniture(opts: FurnitureOptions): Promise<Furniture> {
  // As in Second Life, scripts run out of memory at their limit (SLua 128 KiB) instead of growing
  // without bound: every script loaded into this world, unless a test says otherwise.
  const world = new World({ startUnixTime: 1_700_000_000, memoryLimit: opts.memoryLimit ?? true, placedAvatarsFall: true })
  world.addRegion(REGION, { x: 0, y: 0 }, { ground: GROUND })
  world.addAvatar({ region: REGION, key: OWNER, username: 'owner.resident', name: 'Owner Resident', position: NEAR })

  const inventory = []
  for (const [name, text] of Object.entries(opts.notecards ?? {})) {
    inventory.push(makeInventoryItem({
      name,
      type: InventoryType.NOTECARD,
      key: `11111111-0000-0000-0000-${(inventory.length + 1).toString(16).padStart(12, '0')}`,
      notecardLines: text.split('\n'),
      creator: OWNER,
    }))
  }
  for (const name of opts.animations ?? []) {
    inventory.push(makeInventoryItem({
      name,
      type: InventoryType.ANIMATION,
      key: `22222222-0000-0000-0000-${(inventory.length + 1).toString(16).padStart(12, '0')}`,
      creator: OWNER,
    }))
  }

  // the contents of other prims (primContents): a second set of sit scripts with its own notecards
  let primItems = 0
  const primInventory = (link: number) => {
    const c = opts.primContents?.[link]
    if (!c) return []
    const out = []
    for (const [name, text] of Object.entries(c.notecards ?? {})) {
      out.push(makeInventoryItem({
        name, type: InventoryType.NOTECARD, creator: OWNER, notecardLines: text.split('\n'),
        key: `44444444-0000-0000-${link.toString(16).padStart(4, '0')}-${(++primItems).toString(16).padStart(12, '0')}`,
      }))
    }
    for (const name of c.animations ?? []) {
      out.push(makeInventoryItem({
        name, type: InventoryType.ANIMATION, creator: OWNER,
        key: `55555555-0000-0000-${link.toString(16).padStart(4, '0')}-${(++primItems).toString(16).padStart(12, '0')}`,
      }))
    }
    return out
  }

  const creator = opts.scriptCreator ? { creator: opts.scriptCreator } : {}
  // Each script has its own random sequence, as in Second Life: rezless seeds it from the
  // prim's key and the script's name, so copies ("[LS]sit 1") and copies of the furniture
  // draw their own "random" channels.
  const scriptOptions = () => (opts.coverage ? { coverage: true } : {})
  // A rule list (llSetLinkPrimitiveParamsFast, llSetCameraParams, ...) that holds one of its own rule
  // constants where a rule reads a value is a bug in the script (rezless 0.17 #968): LuaSitter's own
  // scripts fail to load with it instead of only warning. (The original AVsitter LSL scripts of the
  // compat tests keep the default warning.)
  const strictRules = (source: string) => (source.endsWith('.luau') ? { swallowedRules: 'throw' as const } : {})
  const scripts = opts.scripts.map((name) => {
    const base = name.replace(/ \d+$/, '')
    const source = opts.sources[base]
    if (!source) throw new Error(`no source for script ${name}`)
    // one spelling per file (mixed / and \ would split its coverage in two)
    return { name, source: path.normalize(source), ...creator, ...scriptOptions(), ...strictRules(source) }
  })
  const allScripts: { name: string; source: string | typeof INERT; creator?: string }[] = [...scripts]
  for (const name of opts.placeholders ?? []) allScripts.push({ name, source: INERT, ...creator })

  const objects: Record<string, { experience?: Experience; prims: { name: string; scripts: { name: string; source: string; creator?: string }[] }[] }> = {}
  for (const [name, inside] of Object.entries(opts.objects ?? {})) {
    objects[name] = {
      ...(opts.objectExperience ? { experience: opts.objectExperience } : {}),
      prims: [{ name, scripts: inside.map((s) => ({ name: s, source: path.normalize(opts.sources[s]!), ...creator })) }],
    }
  }

  const primCount = opts.prims ?? 1
  const objectLinks = [opts.objectsLink ?? 1].flat()
  const contentsLink = opts.contentsLink ?? 1
  const prims: { name: string; scripts: typeof allScripts; inventory: typeof inventory; objects?: typeof objects; creator?: string }[] = []
  for (let i = 1; i <= primCount; i++) {
    const child = (opts.childScripts?.[i] ?? []).map((name) => {
      const source = opts.sources[name.replace(/ \d+$/, '')]
      if (!source) throw new Error(`no source for script ${name}`)
      return { name, source: path.normalize(source), ...creator, ...scriptOptions(), ...strictRules(source) }
    })
    prims.push({
      name: opts.primNames?.[i] ?? (i === 1 ? 'Furniture' : `Prim ${i}`),
      scripts: i === 1 ? [...allScripts, ...child] : child,
      inventory: [...(i === contentsLink ? inventory : []), ...primInventory(i)],
      ...(opts.primCreator ? { creator: opts.primCreator } : {}),
      ...(objectLinks.includes(i) ? { objects } : {}),
    })
  }

  const loaded = await loadLinkset({
    world, region: REGION, owner: OWNER, prims, position: FURNITURE_POS,
    ...(opts.linksetData ? { linksetData: opts.linksetData } : {}),
  })
  // The creator's own props are full permission (copy, modify and transfer for the next owner too),
  // as the props a furniture maker puts in their furniture are. rezless gives an object item made
  // from a definition its root's next-owner mask, and a prim's default next-owner mask is move and
  // transfer only, which [LS]plugins (rightly) refuses to rez ("must be COPY-OK for NEXT owner").
  // Tests of no-copy or no-transfer props mock llGetInventoryPermMask or set the masks themselves.
  for (const link of objectLinks) {
    for (const item of loaded.prims[link - 1]!.inventory) {
      if (item.type === InventoryType.OBJECT) giveFullPermissions(item)
    }
  }
  // the world's avatar, logged on or off (world.avatars leaves out logged-off avatars)
  const worldAvatar = (av: Avatar) => {
    const wa = world.avatarByKey(av.key)
    if (!wa) throw new Error(`no avatar ${av.name}`)
    return wa
  }
  const avatars = new Map<string, Avatar>()
  // the avatars seated on the furniture, which rezless numbers as links after the prims
  const seated = (): Avatar[] => loaded.linkset.sitters().map((wa) =>
    [...avatars.values()].find((a) => a.key === wa.key) ?? { key: wa.key, name: wa.name })

  // (loaded.scripts throws for a name that is in several prims: go prim by prim)
  const all = (): Script[] => loaded.scriptsByPrim.flatMap((own) => Object.values(own))

  // All dialogs in the order they were shown (rezless keeps one list per script).
  const dialogLog: Shown[] = []
  const seen = new Map<Script, number>()
  const syncDialogs = () => {
    loaded.scriptsByPrim.forEach((own, i) => {
      for (const [name, s] of Object.entries(own)) {
        const list = s.dialogs
        for (let j = seen.get(s) ?? 0; j < list.length; j++) {
          const d = list[j]!
          dialogLog.push({ script: name, link: i + 1, agent: d.agent.toLowerCase(), message: d.message, buttons: [...d.buttons], channel: d.channel })
        }
        seen.set(s, list.length)
      }
    })
  }
  const inPrims = (name: string) => loaded.scriptsByPrim.flatMap((own, i) => (own[name] ? [i + 1] : []))

  let itemCounter = 0
  // The owner edits the contents prim: rezless sends changed(CHANGED_INVENTORY) to its scripts.
  const editInventory = (name: string, item: ReturnType<typeof makeInventoryItem> | null, link = contentsLink) => {
    const prim = loaded.prims[link - 1]!
    const old = prim.inventory.find((it) => it.name === name)
    if (!item) {
      if (old) prim.removeInventory(name)
    } else if (old && old.type === item.type) {
      prim.replaceInventory(name, { key: item.key, notecardLines: item.notecardLines })
    } else {
      if (old) prim.removeInventory(name)
      prim.addInventory({ ...item, acquireTimeMs: loaded.linkset.clock.now })
    }
    f.settle(2_000)
  }

  const f: Furniture = {
    ...loaded,
    world,
    get seated() {
      return seated()
    },
    avatar(name: string): Avatar {
      let av = avatars.get(name)
      if (!av) {
        av = { key: avatarKey(), name: `${name} Resident` }
        world.addAvatar({ region: REGION, key: av.key, username: `${name.toLowerCase()}.resident`, name: av.name, position: NEAR })
        avatars.set(name, av)
      }
      return av
    },
    allScripts: all,
    start() {
      // all scripts together, as in an object rezzed or reset in Second Life: each one
      // gets the link messages the others send from state_entry
      loaded.linkset.startAll()
      f.settle(2_000)
    },
    advance(ms: number) {
      world.advanceTime(ms)
    },
    sit(av: Avatar, link?: number) {
      const wa = world.avatars.find((a) => a.key === av.key)!
      let prim
      if (link !== undefined) {
        prim = loaded.prims[link - 1]!
      } else {
        // the first prim with an enabled, free sit target (as when clicking "Sit" on the object);
        // when every sit target is taken, Second Life still seats the avatar on the object
        // (AVsitter1 relies on this): a free prim without one, else the root
        const free = (p: (typeof loaded.prims)[number]) => !world.avatars.some((a) => a.sittingOn === p)
        prim = loaded.prims.find((p) => p.params.sitTarget.enabled && free(p))
          ?? loaded.prims.find(free)
          ?? loaded.prims[0]!
      }
      if (!world.sitAvatar(wa, prim)) {
        throw new Error(`rezless refused to seat ${av.name} on link ${prim.linkNumber}`)
      }
      f.settle()
    },
    stand(av: Avatar) {
      const wa = world.avatars.find((a) => a.key === av.key)!
      world.standAvatar(wa)
      f.settle()
    },
    settle(ms = 1_000) {
      world.advanceTime(ms)
      syncDialogs()
    },
    script(name: string, link?: number): Script {
      if (link === undefined) {
        const where = inPrims(name)
        if (where.length > 1) throw new Error(`script ${name} is in links ${where.join(', ')}: say which`)
        link = where[0]
      }
      const s = link === undefined ? undefined : loaded.scriptsByPrim[link - 1]?.[name]
      if (!s) throw new Error(`no script ${name}${link === undefined ? '' : ` in link ${link}`}`)
      return s
    },
    dialogsFor(av: Avatar) {
      syncDialogs()
      return dialogLog.filter((d) => d.agent === av.key)
    },
    lastDialog(av: Avatar) {
      const d = f.dialogsFor(av).at(-1)
      if (!d) throw new Error(`no dialog for ${av.name}`)
      return d
    },
    click(av: Avatar, button: string) {
      const d = f.lastDialog(av)
      if (!d.buttons.includes(button)) {
        throw new Error(`button "${button}" not in the last dialog of ${av.name} (${d.script}): ${JSON.stringify(d.buttons)}`)
      }
      const s = f.script(d.script, d.link)
      // answer this avatar's dialog: rezless answers the script's latest unanswered dialog unless told
      // which, and that may be another avatar's (a seat menu shown to the next sitter)
      const entry = [...s.dialogs].reverse().find((x) => x.agent.toLowerCase() === av.key)
      s.answerDialog(button, { name: av.name, ...(entry ? { dialog: entry } : {}) })
      // finish the answer, including a forced delay it sleeps in (llDialog 1 s)
      loaded.linkset.settle([s])
      f.settle()
    },
    linked() {
      return loaded.linkset.linkedMessages.map((m) => ({ num: m.num, str: String(m.str), id: String(m.id) }))
    },
    setNotecard(name: string, text: string | null, link?: number) {
      editInventory(name, text === null ? null : makeInventoryItem({
        name,
        type: InventoryType.NOTECARD,
        key: `33333333-0000-0000-0000-${(++itemCounter).toString(16).padStart(12, '0')}`,
        notecardLines: text.split(String.fromCharCode(10)),
        creator: OWNER,
      }), link)
    },
    setItem(name: string, type: 'animation' | 'notecard' | null) {
      editInventory(name, type === null ? null : makeInventoryItem({
        name,
        type: type === 'animation' ? InventoryType.ANIMATION : InventoryType.NOTECARD,
        key: `33333333-0000-0000-0000-${(++itemCounter).toString(16).padStart(12, '0')}`,
        notecardLines: [],
        creator: OWNER,
      }))
    },
    say(av: Avatar, channel: number, message: string) {
      const wa = world.avatars.find((a) => a.key === av.key)!
      world.sendAvatarChat(wa, channel, message)
      // finish the listen handlers, including a forced delay they sleep in (llDialog 1 s)
      loaded.linkset.settle(all())
      f.settle()
    },
    rezzed() {
      return world.linksets.filter((l) => l !== loaded.linkset)
    },
    itemKey(name: string) {
      const item = loaded.prims[contentsLink - 1]!.inventory.find((i) => i.name === name)
      if (!item) throw new Error(`no item ${name}`)
      return item.key
    },
    playing(av: Avatar) {
      const keys = new Set(all()[0]!.getPlayingAnimations(av.key))
      const names = loaded.prims.flatMap((p) => p.inventory.filter((i) => i.type === InventoryType.ANIMATION && keys.has(i.key)).map((i) => i.name))
      return [...new Set(names)]
    },
    push(av: Avatar, change: Vector) {
      world.pushAvatar(worldAvatar(av), change)
      f.settle()
    },
    playingBuiltIn(av: Avatar) {
      const keys = new Set(all()[0]!.getPlayingAnimations(av.key))
      return [...BUILT_IN_ANIMATIONS].filter(([, key]) => keys.has(key)).map(([name]) => name)
    },
    sendLinked(script: string, num: number, str: string, id: string) {
      const s = f.script(script)
      s.fire('link_message', { sender_num: s.host.linkNumber, num, str, id })
      f.settle()
    },
    touch(av: Avatar, link = 1, opts: { hold?: number } = {}) {
      loaded.linkset.touch(loaded.prims[link - 1]!.linkNumber, { avatar: { key: av.key, name: av.name }, ...opts })
      f.settle()
    },
    press(av: Avatar, link = 1) {
      loaded.linkset.press(loaded.prims[link - 1]!.linkNumber, { avatar: { key: av.key, name: av.name } })
      f.settle(100)
    },
    release(av: Avatar) {
      loaded.linkset.release(av)
      f.settle()
    },
    setGroup(group: string) {
      world.sensorProperties.set(loaded.linkset, { ...world.sensorProperties.get(loaded.linkset), group })
    },
    wearTag(av: Avatar, group: string) {
      worldAvatar(av).group = group
    },
    logOff(av: Avatar) {
      const wa = worldAvatar(av)
      if (!world.logOffAvatar(wa)) throw new Error(`${av.name} is logged off already`)
      f.settle()
    },
    logOn(av: Avatar, position?: { x: number; y: number; z: number }) {
      if (!world.logOnAvatar(worldAvatar(av), position ? { region: REGION, position } : {})) {
        throw new Error(`${av.name} is logged on already`)
      }
      f.settle(3_000)
    },
    holdRezzes(item?: string, count = Infinity, options: { scriptsOnly?: boolean } = {}) {
      // rezless asks a hold once per rez whether it takes it
      let taken = 0
      return loaded.linkset.holdRezzes((name) => (item === undefined || name === item) && taken < count && ++taken > 0, options)
    },
    turnUp(hold: RezHold) {
      const before = new Set(world.linksets)
      hold.release()
      for (let i = 0; i < 200; i++) {
        world.advanceTime(1000 / 45)
        const obj = world.linksets.find((l) => !before.has(l))
        if (obj) return obj
      }
      throw new Error('no held object turned up')
    },
    broadcast(num: number, str: string, id: string) {
      // one llMessageLinked(LINK_SET, ...) from the root prim: every script gets it in the same frame
      loaded.linkset.deliverLinkMessage(loaded.prims[0]!.linkNumber, -1, num, str, id)
      f.settle()
    },
    printed(name: string, link?: number) {
      return [...f.script(name, link).printed]
    },
    holdKeys(av: Avatar, keys: MovementKey[]) {
      world.holdKeys(worldAvatar(av), keys)
    },
    releaseKeys(av: Avatar, keys?: MovementKey[]) {
      world.releaseKeys(worldAvatar(av), keys)
    },
    async walk(av: Avatar, to: Vector, opts: { run?: boolean } = {}) {
      let done = false
      let failed: unknown
      world.walkAvatar(worldAvatar(av), to, opts).then(() => { done = true }, (e: unknown) => { failed = e; done = true })
      // the walk plays out on the clock: move it on a frame at a time until the avatar stands there
      for (let i = 0; i < 60 * 45 && !done; i++) {
        world.advanceTime(1000 / 45)
        await Promise.resolve()
      }
      syncDialogs()
      if (failed) throw failed
      if (!done) throw new Error(`${av.name} did not get to ${JSON.stringify(to)} within 60 s`)
    },
    positionOf(av: Avatar) {
      return { ...worldAvatar(av).position }
    },
  }
  return f
}

/**
 * Take an object into its owner's inventory and rez it again from there, as `newOwner` (a gift or
 * a sale of a copy: the item is put in their inventory as it was taken) or as the owner, through
 * the avatars' viewers (rezless world.attemptAvatarTake / attemptAvatarRez). As in Second Life,
 * the take stands its sitters up; the rezzed copy has new keys, its scripts get on_rez (and
 * changed(CHANGED_OWNER) for a new owner, and CHANGED_LINK for a seat someone sat on), and keep
 * their state. Both avatars must be in the world, near enough to reach `position`.
 */
export function takeAndRezObject(world: World, linkset: Linkset, newOwner = linkset.owner, position = FURNITURE_POS): Linkset {
  const owner = world.avatarByKey(linkset.owner)
  const rezzer = world.avatarByKey(newOwner)
  if (!owner || !rezzer) throw new Error('takeAndRezObject: the owner and the new owner must be avatars of the world')
  const take = world.attemptAvatarTake(owner, linkset.prims[0]!)
  if (take.status !== 'taken') throw new Error(`take refused: ${take.reason ?? take.status}`)
  seedRlvInventory(rezzer, {
    sharedRootId: null,
    entries: [{ id: 'taken', kind: 'item', parentId: null, name: linkset.prims[0]!.name, object: take.object!, assetType: 'object' }],
  })
  const rez = world.attemptAvatarRez(rezzer, 'taken', { ...position })
  if (rez.status !== 'rezzed') throw new Error(`rez refused: ${rez.reason ?? rez.status}`)
  return rez.object!
}

/** Button labels of a dialog in reading order (rezless gives them in llDialog order). */
export function buttonsOf(d: { buttons: string[] }): string[] {
  return d.buttons
}
