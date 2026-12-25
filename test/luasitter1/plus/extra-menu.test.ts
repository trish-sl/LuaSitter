// LuaSitter1 LSplus [EXTRA] menu: camera, props, sounds, items, faces, [CLEAR], [BACK], paging, owner only.
import { describe, it, expect } from 'vitest'
import { makeInventoryItem, InventoryType, loadLinkset } from '@rezless/vitest'
import { buildFurniture, OWNER, REGION, LS1_SCRIPTS } from '../../helpers/furniture.js'
import type { Avatar, Furniture, FurnitureOptions } from '../../helpers/furniture.js'
import { addSound, CARD, faces, furniture, ims, printed, SILENCE, sound, sources } from './_helpers.js'

const owner: Avatar = { key: OWNER, name: 'Owner Resident' }

const helperObject = (f: Furniture) => f.rezzed().find((l) => l.prims[0]!.name === 'LShelper 0')!

const touchHelper = (f: Furniture, av: Avatar) => {
  helperObject(f).touch(1, { avatar: { key: av.key, name: av.name } })
  f.settle(2_000)
}

/**
 * Helper mode, as in-world: the avatar sits, [ADJUST] > [HELPER] (LSadjuster stands it up), sits
 * on the helper (its LSsit asks for permissions: granted here, as the helper is
 * not a link of the furniture) and touches it for the menu.
 */
function helperMode(f: Furniture, av: Avatar = owner) {
  f.sit(av)
  f.touch(av)
  f.click(av, '[ADJUST]')
  f.click(av, '[HELPER]')
  f.settle(3_000)
  const wa = f.world.avatars.find((a) => a.key === av.key)!
  if (!f.world.sitAvatar(wa, helperObject(f).prims[0]!)) throw new Error('rezless refused the sit')
  f.settle(2_000)
  f.script('LSsit').grantPermissions()
  f.settle(2_000)
  touchHelper(f, av)
}

/** Furniture with LSadjuster and its helper, in helper mode, with the [EXTRA] menu open. */
async function extras(sounds: string[] = [], card = CARD) {
  const f = await furniture({
    scripts: ['LSsit', 'LSplus', 'LSadjuster'],
    notecards: { LSpos: card },
    objects: { LShelper: ['LShelper-script'], ball: ['LSprop'], gift: [] },
  }, sounds)
  helperMode(f)
  expect(f.lastDialog(owner).buttons).toContain('[EXTRA]')
  f.click(owner, '[EXTRA]')
  return f
}

const menuText = (f: Furniture) => f.lastDialog(owner).message

/** [DUMP] from the helper-mode pose menu; LSplus prints its EXTRAS after the poses. */
function dump(f: Furniture) {
  touchHelper(f, owner)
  f.click(owner, '[DUMP]')
  f.settle(10_000)
  return printed(f).filter((l) => l.startsWith('◆')).map((l) => l.slice(1))
}

const plusSaid = (f: Furniture) => f.script('LSplus').chat.map((c) => c.text)

describe('LuaSitter1 LSplus [EXTRA] menu', () => {
  it('shows the EXTRAS of the current pose', async () => {
    const f = await extras()
    expect(menuText(f)).toContain('EXTRAS for Pose:Sit1')
    expect(menuText(f)).toContain('Camera:N/A\nProp:N/A\nSound:N/A\nItem:N/A\nFace:N/A')
    expect(f.lastDialog(owner).buttons).toEqual(expect.arrayContaining(['[TOP]', '[CAMERA]', '[PROPS]', '[SOUNDS]', '[ITEMS]', '[FACES]']))
    f.click(owner, '[TOP]') // back to the pose menu
    expect(f.lastDialog(owner).script).toBe('LSsit')
  })

  it('[CAMERA] > [SET] stores the owner\'s camera for the pose, [RELEASE] clears it', async () => {
    const f = await extras()
    f.click(owner, '[CAMERA]')
    const plus = f.script('LSplus')
    expect(plus.permissionRequests.at(-1)!.agent).toBe(OWNER)
    plus.grantPermissions() // PERMISSION_TRACK_CAMERA
    f.settle()
    expect(f.lastDialog(owner).buttons).toEqual(expect.arrayContaining(['[BACK]', '[SET]', '[RELEASE]']))
    plus.setCamera({ pos: { x: 130, y: 128, z: 26 }, rot: { x: 0, y: 0, z: 0, s: 1 } })
    f.click(owner, '[SET]')
    expect(plus.callsOf('llPlaySound').map((c) => String(c.args[0]))).toContain('3d09f582-3851-c0e0-f5ba-277ac5c73fb4')
    expect(menuText(f)).toContain('Camera:YES')
    // the camera menu again: the permission is kept
    f.click(owner, '[CAMERA]')
    expect(plus.permissionRequests).toHaveLength(1)
    f.click(owner, '[RELEASE]')
    expect(menuText(f)).toContain('Camera:N/A')
    f.click(owner, '[CAMERA]')
    f.click(owner, '[SET]')
    expect(dump(f)).toContain('CAMERA <2.00000, 0.00000, 1.00000>|<3.00000, 0.00000, 1.00000>')
  })

  it('[PROPS] rezzes the chosen prop, and [SAVE] stores where it was moved', async () => {
    const f = await extras()
    f.click(owner, '[PROPS]')
    expect(menuText(f)).toContain('1.ball\n2.gift') // helper objects are not listed
    expect(menuText(f)).not.toContain('LShelper')
    f.click(owner, '1')
    expect(f.script('LSplus').chat.map((c) => c.text)).toContain('Please position your prop and click [SAVE] when done.')
    const ball = f.rezzed().find((l) => l.prims[0]!.name === 'ball')!
    expect(ball.prims[0]!.params.position).toEqual({ x: 128, y: 128, z: 27 })
    ball.prims[0]!.params.position = { x: 128, y: 129, z: 26 } // the owner moves it
    f.click(owner, '[SAVE]') // the pose menu came back
    f.settle(2_000)
    expect(f.script('LSplus').chat.map((c) => c.text)).toContain("PROP for pose 'Sit1' saved to memory.")
    expect(dump(f)).toContain('PROP Sit1|ball|<0.00000, 1.00000, 1.00000>|<0.00000, 0.00000, 0.00000>')
  })

  it('[SOUNDS] plays the chosen sound; volume, loop and [OK] store it (FIX: with its volume)', async () => {
    const f = await extras(['chime'])
    f.click(owner, '[SOUNDS]')
    expect(menuText(f)).toContain('1.chime')
    f.click(owner, '1')
    expect(menuText(f)).toContain('Sound:chime\nVolume:100%')
    expect(sound(f)).toMatchObject({ volume: 1, loop: false })
    f.click(owner, '[VOLUME+]') // already at the top
    expect(menuText(f)).toContain('Volume:100%')
    f.click(owner, '[VOLUME-]')
    expect(menuText(f)).toContain('Volume:80%')
    f.click(owner, '[LOOP]')
    expect(f.lastDialog(owner).buttons).toContain('[NO LOOP]')
    expect(sound(f)).toMatchObject({ loop: true })
    expect(sound(f)!.volume).toBeCloseTo(0.8, 5)
    f.click(owner, '[OK]')
    expect(menuText(f)).toContain('Sound:chime')
    expect(dump(f)).toContain('SOUND Sit1|chime|1|0.8')
  })

  it('[CLEAR] removes the pose\'s sound and stops it', async () => {
    const f = await extras(['chime'])
    f.click(owner, '[SOUNDS]')
    f.click(owner, '1')
    f.click(owner, '[OK]')
    f.click(owner, '[SOUNDS]')
    f.click(owner, '[CLEAR]')
    expect(menuText(f)).toContain('Sound:N/A')
    expect(String(sound(f)?.sound ?? '')).toBe(SILENCE)
  })

  it('[ITEMS] stores an item given to whoever plays the pose', async () => {
    const f = await extras()
    f.click(owner, '[ITEMS]')
    f.click(owner, '2')
    expect(menuText(f)).toContain('Item:gift')
    expect(dump(f)).toContain('ITEM Sit1|gift|')
  })

  it('[FACES] pages through the expressions; the chosen one plays and is stored, [CLEAR] stops it', async () => {
    const f = await extras()
    f.click(owner, '[FACES]')
    expect(menuText(f)).toContain('1.express_afraid_emote')
    expect(menuText(f)).toContain('8.express_toothsmile')
    f.click(owner, '[PAGE-]') // from the first page to the last
    expect(menuText(f)).toContain('1.express_kiss\n2.express_open_mouth\n3.express_tongue_out')
    f.click(owner, '[PAGE+]') // from the last page to the first
    expect(menuText(f)).toContain('1.express_afraid_emote')
    f.click(owner, '[PAGE+]')
    expect(menuText(f)).toContain('1.express_smile')
    f.click(owner, '1')
    f.settle(3_000)
    expect(menuText(f)).toContain('Face:express_smile')
    expect(faces(f, owner)).toContain('express_smile')
    f.click(owner, '[FACES]')
    f.click(owner, '[CLEAR]')
    expect(menuText(f)).toContain('Face:N/A')
    const count = faces(f, owner).length
    f.settle(5_000)
    expect(faces(f, owner)).toHaveLength(count) // stopped
  })

  it('choosing another face stops the previous one (FIX)', async () => {
    const f = await extras()
    f.click(owner, '[FACES]')
    f.click(owner, '1') // express_afraid_emote
    f.settle(2_000)
    f.click(owner, '[FACES]')
    f.click(owner, '2') // express_anger_emote
    f.settle(1_500)
    const before = faces(f, owner).length
    f.settle(5_000)
    const after = faces(f, owner).slice(before)
    expect(after.length).toBeGreaterThan(0)
    expect(new Set(after)).toEqual(new Set(['express_anger_emote']))
  })

  it('[BACK] in a list returns to the EXTRAS menu', async () => {
    const f = await extras()
    f.click(owner, '[ITEMS]')
    f.click(owner, '[BACK]')
    expect(menuText(f)).toContain('EXTRAS for Pose:Sit1')
  })

  it('a list with nothing to choose says so', async () => {
    const f = await extras()
    f.click(owner, '[SOUNDS]')
    expect(menuText(f)).toBe('\nNo items of that type in the prim inventory.')
    expect(f.lastDialog(owner).buttons).toEqual(['[BACK]'])
  })

  it('is for the owner only', async () => {
    const f = await furniture({
      scripts: ['LSsit', 'LSplus', 'LSadjuster'],
      objects: { LShelper: ['LShelper-script'] },
    })
    const alice = f.avatar('Alice')
    helperMode(f, alice)
    const before = f.dialogsFor(alice).length
    f.click(alice, '[EXTRA]')
    f.settle(3_000)
    expect(ims(f)).toContain('Sorry, the [EXTRAS] menu is for Owner only.')
    expect(f.dialogsFor(alice).length).toBe(before + 1) // the pose menu again
    expect(f.lastDialog(alice).script).toBe('LSsit')
  })

  it('[CLEAR] removes the prop and the item of the pose', async () => {
    const card = CARD + '\nPROP Sit1|ball|<0,0,1>|<0,0,0>\nITEM Sit1|gift'
    const f = await extras([], card)
    expect(menuText(f)).toContain('Prop:ball')
    expect(menuText(f)).toContain('Item:gift')
    f.click(owner, '[PROPS]')
    f.click(owner, '[CLEAR]')
    expect(menuText(f)).toContain('Prop:N/A')
    f.click(owner, '[ITEMS]')
    f.click(owner, '[CLEAR]')
    expect(menuText(f)).toContain('Item:N/A')
    const out = dump(f)
    expect(out.some((l) => l.startsWith('PROP') || l.startsWith('ITEM'))).toBe(false)
  })

  it('[DUMP] writes the EXTRAS of the notecard back, numbered expressions by name', async () => {
    const card = CARD + `
◆PROP Sit1|ball|<0,0,1>|<0,0,0>
SOUND Sit1|chime|0|1
ITEM Sit1|gift|anim1
ANIM Sit1|8:2:express_wink_emote:-
CAMERA <2,0,1>|<3,0,1>`
    const f = await extras(['chime'], card)
    expect(dump(f)).toEqual(expect.arrayContaining([
      '-----EXTRAS------------',
      'PROP Sit1|ball|<0,0,1>|<0,0,0>',
      'SOUND Sit1|chime|0|1',
      'ITEM Sit1|gift|anim1',
      'ANIM Sit1|express_smile:2:express_wink_emote:-',
      'CAMERA <2.00000, 0.00000, 1.00000>|<3.00000, 0.00000, 1.00000>',
    ]))
  })

  it('standing up from the helper stops the sound', async () => {
    const f = await extras(['chime'])
    f.click(owner, '[SOUNDS]')
    f.click(owner, '1')
    f.click(owner, '[LOOP]')
    expect(sound(f)).toMatchObject({ loop: true })
    f.world.standAvatar(f.world.avatars.find((a) => a.key === OWNER)!)
    f.settle(2_000)
    expect(String(sound(f)!.sound)).toBe(SILENCE)
  })

  it('asks for a pose to be chosen first when none was played yet', async () => {
    const f = await furniture()
    f.sendLinked('LSplus', 90140, '', OWNER)
    expect(printed(f)).toContain('LSplus:Please select an animation first.')
  })

  it('keeps working after the furniture is rezzed again (FIX: it listened on the old channels)', async () => {
    const f = await extras()
    f.script('LSplus').fire('on_rez', { start_param: 0 })
    f.settle()
    touchHelper(f, owner)
    f.click(owner, '[EXTRA]')
    const channel = f.lastDialog(owner).channel
    expect(f.script('LSplus').listens.some((l) => l.channel === channel && l.active)).toBe(true)
    f.click(owner, '[ITEMS]')
    expect(menuText(f)).toContain('Please choose your item')
  })
})

describe('LuaSitter1 LSplus: [EXTRA] menu', () => {
  function addSound(f: Furniture, name: string) {
    f.prims[0]!.addInventory(makeInventoryItem({ name, type: InventoryType.SOUND, key: '44444444-0000-0000-0000-000000000001', creator: OWNER }))
  }

  async function furniture(opts: Partial<FurnitureOptions> = {}, sounds: string[] = []) {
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

  /** Helper mode and the [EXTRA] menu. */
  async function extras(opts: { sounds?: string[]; objects?: Record<string, string[]>; turned?: boolean } = {}) {
    const f = await furniture({
      scripts: ['LSsit', 'LSplus', 'LSadjuster'],
      objects: { LShelper: ['LShelper-script'], ball: ['LSprop'], gift: [], ...(opts.objects ?? {}) },
    }, opts.sounds ?? [])
    if (opts.turned) f.prims[0]!.params.rotation = { x: 0, y: 0, z: Math.SQRT1_2, s: Math.SQRT1_2 } // 90 degrees around Z
    f.sit(owner)
    f.touch(owner)
    f.click(owner, '[ADJUST]')
    f.click(owner, '[HELPER]')
    f.settle(3_000)
    const wa = f.world.avatars.find((a) => a.key === owner.key)!
    if (!f.world.sitAvatar(wa, helperObject(f).prims[0]!)) throw new Error('rezless refused the sit')
    f.settle(2_000)
    f.script('LSsit').grantPermissions()
    f.settle(2_000)
    touchHelper(f, owner)
    f.click(owner, '[EXTRA]')
    return f
  }

  function dump(f: Furniture) {
    touchHelper(f, owner)
    f.click(owner, '[DUMP]')
    f.settle(10_000)
    return f.printed('LSplus').filter((l) => l.startsWith('◆')).map((l) => l.slice(1))
  }

  it('[OK] stores the volume shown: 100 % as 1, 60 % as 0.6, 40 % as 0.4, 0 % as 0', async () => {
    const f = await extras({ sounds: ['chime'] })
    const stored: string[] = []
    const choose = (downs: number, shown: string) => {
      f.click(owner, '[SOUNDS]')
      f.click(owner, '1')
      for (let i = 0; i < downs; i++) f.click(owner, '[VOLUME-]')
      expect(menuText(f)).toContain(`Sound:chime\nVolume:${shown}`)
      f.click(owner, '[OK]')
      stored.push(dump(f).filter((l) => l.startsWith('SOUND ')).at(-1)!) // the DUMP read-outs add up: the latest
      touchHelper(f, owner)
      f.click(owner, '[EXTRA]')
    }
    choose(0, '100%')
    choose(2, '60%')
    choose(1, '40%')
    choose(2, '0%')
    expect(stored).toEqual([
      'SOUND Sit1|chime|0|1',
      'SOUND Sit1|chime|0|0.6',
      'SOUND Sit1|chime|0|0.4',
      'SOUND Sit1|chime|0|0',
    ])
  })

  it('[PROPS] with more than 8 objects: pages, wrapping both ways, and a number on page 2 rezzes from page 2', async () => {
    const more: Record<string, string[]> = {}
    for (let i = 1; i <= 9; i++) more[`p${i}`] = []
    const f = await extras({ objects: more })
    f.click(owner, '[PROPS]')
    expect(menuText(f)).toBe('\nPlease choose your item:\n\n1.ball\n2.gift\n3.p1\n4.p2\n5.p3\n6.p4\n7.p5\n8.p6\n')
    f.click(owner, '[PAGE+]')
    expect(menuText(f)).toBe('\nPlease choose your item:\n\n1.p7\n2.p8\n3.p9\n')
    expect(f.lastDialog(owner).buttons).toEqual(['[BACK]', '[PAGE-]', '[PAGE+]', '~', '~', '[CLEAR]', '~', '~', '~', '1', '2', '3'])
    f.click(owner, '[PAGE+]') // past the last page: the first
    expect(menuText(f)).toBe('\nPlease choose your item:\n\n1.ball\n2.gift\n3.p1\n4.p2\n5.p3\n6.p4\n7.p5\n8.p6\n')
    f.click(owner, '[PAGE-]') // before the first page: the last
    f.click(owner, '2')
    expect(f.rezzed().map((l) => l.prims[0]!.name).filter((n) => n !== 'LShelper 0')).toEqual(['p8'])
  })

  it('[FACES]: a number on the last page chooses from that page', async () => {
    const f = await extras()
    f.click(owner, '[FACES]')
    f.click(owner, '[PAGE-]')
    expect(menuText(f)).toBe('\nPlease choose your item:\n\n1.express_kiss\n2.express_open_mouth\n3.express_tongue_out\n')
    f.click(owner, '2')
    f.settle(2_000)
    expect(menuText(f)).toContain('Face:express_open_mouth')
    expect(faces(f, owner)).toContain('express_open_mouth')
    expect(dump(f).filter((l) => l.startsWith('ANIM '))).toEqual(['ANIM Sit1|express_open_mouth:1|'])
  })

  it('SAVEPROP: a turned furniture stores the prop relative to its rotation', async () => {
    const f = await extras({ turned: true })
    f.click(owner, '[PROPS]')
    f.click(owner, '1') // ball
    const ball = f.rezzed().find((l) => l.prims[0]!.name === 'ball')!
    ball.prims[0]!.params.position = { x: 128, y: 129, z: 26 } // 1 m along the furniture's X (turned to world +Y), 1 m up
    f.click(owner, '[SAVE]')
    f.settle(2_000)
    expect(plusSaid(f)).toContain("PROP for pose 'Sit1' saved to memory.")
    expect(dump(f).filter((l) => l.startsWith('PROP '))).toEqual(['PROP Sit1|ball|<1.00000, 0.00000, 1.00000>|<0.00000, 0.00000, 0.00000>'])
  })

  it('SAVEPROP from an object of another owner is ignored', async () => {
    const f = await extras()
    f.click(owner, '[PROPS]')
    f.click(owner, '1') // the comm listen is open now
    const comm = f.script('LSplus').listens.find((l) => l.message === 'SAVEPROP')!.channel
    const other = '00000000-0000-0000-0000-00000000b0b0'
    const t = await loadLinkset({
      world: f.world, region: REGION, owner: other, position: { x: 129, y: 128, z: 25 },
      prims: [{ name: 'Stranger', scripts: [{ name: 'talk', language: 'slua', source: { source: 'LLEvents:on("link_message", function(_s, num, str, _id) ll.RegionSay(num, str) end)', filename: 'talk.luau' } }] }],
    })
    t.scripts['talk']!.start()
    t.scripts['talk']!.fire('link_message', { sender_num: 0, num: comm, str: 'SAVEPROP', id: '' })
    f.settle(2_000)
    expect(plusSaid(f).filter((t) => t.includes('saved to memory'))).toEqual([])
  })
})

describe('LuaSitter1 LSplus: more menus and lines', () => {
  async function furniture(opts: Partial<FurnitureOptions> = {}, sounds: string[] = []) {
    const f = await buildFurniture({
      sources,
      scripts: ['LSsit', 'LSplus'],
      notecards: { LSpos: CARD },
      animations: ['anim1', 'anim2'],
      objects: { ball: ['LSprop'], gift: [] },
      ...opts,
    })
    for (const s of sounds) {
      f.prims[0]!.addInventory(makeInventoryItem({ name: s, type: InventoryType.SOUND, key: '44444444-0000-0000-0000-000000000001', creator: OWNER }))
    }
    f.start()
    f.settle(5_000)
    return f
  }

  const helperObject = (f: Furniture, n = 0) => f.rezzed().find((l) => l.prims[0]!.name === `LShelper ${n}`)!

  function touchHelper(f: Furniture, av: Avatar, n = 0) {
    helperObject(f, n).touch(1, { avatar: { key: av.key, name: av.name } })
    f.settle(2_000)
  }

  function sitOnHelper(f: Furniture, av: Avatar, n = 0) {
    const wa = f.world.avatars.find((a) => a.key === av.key)!
    if (!f.world.sitAvatar(wa, helperObject(f, n).prims[0]!)) throw new Error('rezless refused the sit')
    f.settle(2_000)
  }

  /** Helper mode as in-world: sit, [ADJUST] > [HELPER], sit on the helper (permissions granted by hand) and touch it. */
  function helperMode(f: Furniture, av: Avatar = owner) {
    f.sit(av)
    f.touch(av)
    f.click(av, '[ADJUST]')
    f.click(av, '[HELPER]')
    f.settle(3_000)
    sitOnHelper(f, av)
    f.script('LSsit').grantPermissions()
    f.settle(2_000)
    touchHelper(f, av)
  }

  /** LSplus with LSadjuster and its helper, in helper mode, with the [EXTRA] menu open. */
  async function extras(sounds: string[] = [], card = CARD) {
    const f = await furniture({
      scripts: ['LSsit', 'LSplus', 'LSadjuster'],
      notecards: { LSpos: card },
      objects: { LShelper: ['LShelper-script'], ball: ['LSprop'], gift: [] },
    }, sounds)
    helperMode(f)
    f.click(owner, '[EXTRA]')
    return f
  }

  it('a [SWAP] in a SYNC with a prop keeps the prop, which goes when both stand', async () => {
    const card = `SITTER 0
SYNC Hug|anim1
{Hug}<0,0,0.5><0,0,0>
SITTER 1
SYNC Hug|anim2
{Hug}<1,0,0.5><0,0,0>
PROP S:Hug|ball|<0,0,1>|<0,0,0>`
    const f = await furniture({ scripts: ['LSsit', 'LSsit 1', 'LSplus'], prims: 2, notecards: { LSpos: card } })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(2_000)
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['ball'])
    f.touch(alice)
    f.click(alice, '[SWAP]')
    f.settle(3_000)
    expect(f.playing(alice)).toEqual(['anim2'])
    expect(f.linked()).toContainEqual({ num: 90030, str: '0', id: '1' })
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['ball'])
    f.stand(alice)
    f.stand(bob)
    f.settle(2_000)
    expect(f.rezzed()).toHaveLength(0)
  })

  it('an ANIM line with an animation that is not an expression number is dumped as it is', async () => {
    const card = CARD + '\nANIM Sit1|myface:2:8:-'
    const f = await extras([], card)
    touchHelper(f, owner)
    f.click(owner, '[DUMP]')
    f.settle(10_000)
    const lines = f.printed('LSplus').filter((l) => l.startsWith('◆')).map((l) => l.slice(1))
    expect(lines).toContain('ANIM Sit1|myface:2:express_smile:-')
  })

  it('an ANIM line for another animation plays no expression', async () => {
    const card = CARD + '\nANIM Sit2|express_smile:1|anim1'
    const f = await furniture({ notecards: { LSpos: card } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2') // plays anim2, the ANIM line is for anim1
    f.settle(5_000)
    expect(faces(f, alice)).toEqual([])
  })

  it('a PROP line whose object is not in the prim rezzes nothing', async () => {
    const f = await furniture({ notecards: { LSpos: CARD + '\nPROP Sit2|nothing|<0,0,1>|<0,0,0>' } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(f.script('LSplus').callsOf('llRezAtRoot')).toHaveLength(0)
    expect(f.rezzed()).toHaveLength(0)
  })

  it('an inventory change that leaves the notecard and the sit scripts alone does not reset it', async () => {
    const f = await furniture()
    const reads = () => f.printed('LSplus').filter((l) => l.includes('Reading LSpos')).length
    expect(reads()).toBe(1)
    f.setItem('anim3', 'animation')
    expect(reads()).toBe(1)
    f.setNotecard('LSpos', CARD + '\n')
    expect(reads()).toBe(2)
  })

  it('without a pose notecard it reads nothing', async () => {
    const f = await furniture({ notecards: {} })
    expect(f.printed('LSplus').filter((l) => l.includes('Reading'))).toEqual([])
  })

  it('[NO LOOP] turns the loop off again; [OK] stores the sound without it', async () => {
    const f = await extras(['chime'])
    f.click(owner, '[SOUNDS]')
    f.click(owner, '1')
    f.click(owner, '[LOOP]')
    f.click(owner, '[NO LOOP]')
    expect(f.lastDialog(owner).buttons).toContain('[LOOP]')
    expect(f.prims[0]!.sound.current).toMatchObject({ loop: false })
    f.click(owner, '[OK]')
    expect(menuText(f)).toContain('Sound:chime')
  })

  it('[CLEAR] with no sound or face stored keeps the sound and the expressions as they are', async () => {
    const f = await extras(['chime'])
    const stops = () => f.script('LSplus').callsOf('llPlaySound').length
    f.click(owner, '[SOUNDS]')
    const before = stops()
    f.click(owner, '[CLEAR]')
    expect(stops()).toBe(before) // no stopSound: nothing was stored
    expect(menuText(f)).toContain('Sound:N/A')
    f.click(owner, '[FACES]')
    f.click(owner, '[CLEAR]')
    expect(menuText(f)).toContain('Face:N/A')
  })

  it('[PAGE-] from the second page of expressions goes back to the first', async () => {
    const f = await extras()
    f.click(owner, '[FACES]')
    f.click(owner, '[PAGE+]')
    expect(menuText(f)).toContain('1.express_smile')
    f.click(owner, '[PAGE-]')
    expect(menuText(f)).toContain('1.express_afraid_emote')
  })
})

describe('LSplus and LSadjuster: choosers with long item names', () => {
  it('the chooser opens with 9 names of 60 characters (FIX)', async () => {
    const names = Array.from({ length: 9 }, (_, i) => `${i} animation with a rather long name to show the limit of it.`)
    const boss = { key: OWNER, name: 'Owner Resident' }
    const f = await buildFurniture({
      sources: LS1_SCRIPTS, scripts: ['LSsit', 'LSplus', 'LSadjuster'], notecards: { LSpos: 'SITTER 0\nPOSE A|anim1' },
      animations: ['anim1', ...names], objects: Object.fromEntries(names.map((n) => [n, []])),
    })
    f.start()
    f.sit(boss)
    f.settle(2_000)
    f.sendLinked('LSadjuster', 90160, '0', OWNER)
    f.click(boss, '[POSE]')
    expect(f.lastDialog(boss)).toMatchObject({ script: 'LSadjuster' })
    expect(f.lastDialog(boss).message).toContain('0 animation with a rather long name')
    f.sendLinked('LSplus', 90140, '', OWNER)
    f.click(boss, '[PROPS]')
    expect(f.lastDialog(boss)).toMatchObject({ script: 'LSplus' })
    expect(f.lastDialog(boss).message).toContain('0 animation with a rather long name')
  })
})
