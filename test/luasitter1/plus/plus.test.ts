// LuaSitter1 LSplus notecard settings (PROP, SOUND, ITEM, ANIM, CAMERA lines), LSprop, link messages
// from other prims, and expression sequences on a swap.
import { describe, it, expect } from 'vitest'
import { makeInventoryItem, InventoryType, NULL_KEY } from '@rezless/vitest'
import { buildFurniture, LS1_SCRIPTS, LS1, OWNER, REPO } from '../../helpers/furniture.js'
import type { Furniture, FurnitureOptions } from '../../helpers/furniture.js'
import { addSound, CARD, faces, furniture, ims, printed, SILENCE, sound, sources } from './_helpers.js'

const NAK = '\n\x15\n'

const AV1 = REPO + 'Archive (Original AVSitter Source)/AVsitter1/'

type Kind = 'av' | 'ls'

const SOURCES: Record<Kind, Record<string, string>> = {
  av: {
    AVsit: AV1 + 'AVsit.lsl', AVselect: AV1 + 'AVselect.lsl', AVplus: AV1 + 'AVplus.lsl',
    AVadjuster: AV1 + 'AVadjuster.lsl', Helper: AV1 + 'Helper.lsl', 'Sittarget-Add': AV1 + 'Sittarget-Add.lsl',
  },
  ls: { ...LS1_SCRIPTS, 'LShelper-script': LS1 + 'LShelper-script.luau', 'LSsittarget-add': LS1 + 'LSsittarget-add.luau' },
}

describe('LuaSitter1 LSplus notecard settings', () => {
  it('a SOUND line plays (or loops) its sound with the pose, and stops on another pose', async () => {
    const card = CARD + '\nSOUND Sit2|chime|1|0.5'
    const f = await furniture({ notecards: { LSpos: card } }, ['chime'])
    expect(printed(f)).toContain("LSplus:Read settings for Sound 'chime'")
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(sound(f)).toMatchObject({ sound: f.itemKey('chime'), loop: true })
    expect(sound(f)!.volume).toBeCloseTo(0.5, 5)
    f.touch(alice)
    f.click(alice, 'Sit1')
    expect(String(sound(f)!.sound)).toBe(SILENCE)
  })

  it('a sound stops when its sitter stands up', async () => {
    const f = await furniture({ notecards: { LSpos: CARD + '\nSOUND Sit2|chime|0|1' } }, ['chime'])
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(sound(f)).toMatchObject({ sound: f.itemKey('chime'), loop: false })
    f.stand(alice)
    expect(String(sound(f)!.sound)).toBe(SILENCE)
  })

  it('an ITEM line gives the item a second after the pose starts, only for its animation', async () => {
    const card = CARD + '\nITEM Sit2|gift|anim2\nITEM Sit1|ball|other_anim'
    const f = await furniture({ notecards: { LSpos: card } })
    expect(printed(f)).toContain("LSplus:Read settings for Item 'gift'")
    const alice = f.avatar('Alice')
    f.sit(alice) // Sit1: its ITEM is for another animation
    f.touch(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    const given = f.script('LSplus').callsOf('llGiveInventory').map((c) => c.args.map(String))
    expect(given).toEqual([[alice.key, 'gift']])
  })

  it('an ANIM line plays numbered expressions, and "-" holds the last one', async () => {
    const card = CARD + '\nANIM Sit2|8:1:express_wink_emote:-'
    const f = await furniture({ notecards: { LSpos: card } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2')
    f.settle(10_000)
    // number 8 is AVsitter1's express_smile; the wink is held, so not sent again
    expect(faces(f, alice)).toEqual(['express_smile', 'express_wink_emote'])
    expect(f.script('LSsit').callsOf('llStartAnimation').map((c) => String(c.args[0]))).toContain('express_wink_emote')
  })

  it('an ANIM sequence loops, and 1125 switches the expressions off and on', async () => {
    const card = CARD + '\nANIM Sit2|express_smile:1:express_frown:1'
    const f = await furniture({ notecards: { LSpos: card } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2')
    f.settle(4_000)
    expect(faces(f, alice).slice(0, 4)).toEqual(['express_smile', 'express_frown', 'express_smile', 'express_frown'])
    f.sendLinked('LSplus', 1125, '', alice.key)
    expect(ims(f)).toContain('Facial Expressions OFF')
    const count = faces(f, alice).length
    f.settle(4_000)
    expect(faces(f, alice)).toHaveLength(count)
    f.sendLinked('LSplus', 1125, '', alice.key)
    expect(ims(f)).toContain('Facial Expressions ON')
    f.settle(3_000)
    expect(faces(f, alice).length).toBeGreaterThan(count)
  })

  it('expressions stop when their sitter stands up', async () => {
    const f = await furniture({ notecards: { LSpos: CARD + '\nANIM Sit2|express_smile:1' } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    f.stand(alice)
    const count = faces(f, alice).length
    f.settle(5_000)
    expect(faces(f, alice)).toHaveLength(count)
  })

  it('a CAMERA line sets the camera of the first sitter and sends it on for the second (90150)', async () => {
    const card = `CAMERA <2,0,1>|<3,0,1>\n${CARD}\nSITTER 1\nPOSE Sit1|anim1\n{Sit1}<1,0,0.5><0,0,0>`
    const f = await furniture({ scripts: ['LSsit', 'LSsit 1', 'LSplus'], prims: 2, notecards: { LSpos: card } })
    expect(printed(f)).toContain('LSplus:Read settings for Camera')
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    const params = f.script('LSplus').cameraParams
    expect(params.get(13)).toEqual({ x: 130, y: 128, z: 26 }) // CAMERA_POSITION
    expect(params.get(17)).toEqual({ x: 131, y: 128, z: 26 }) // CAMERA_FOCUS
    f.sit(bob)
    expect(f.linked()).toContainEqual({ num: 90150, str: `${bob.key}|<2.00000, 0.00000, 1.00000>|<3.00000, 0.00000, 1.00000>`, id: '1' })
  })

  it('the props are removed when the last sitter stands up', async () => {
    const f = await furniture({ notecards: { LSpos: CARD + '\nPROP Sit2|ball|<0,0,1>|<0,0,0>' } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['ball'])
    f.stand(alice)
    f.settle(2_000)
    expect(f.rezzed()).toHaveLength(0)
  })

  it('a prop rezzed by a BUTTON stays when the pose changes', async () => {
    const card = CARD.replace('POSE Sit2|anim2', 'POSE Sit2|anim2\nBUTTON Ball|90200') + '\nPROP Ball|ball|<0,0,1>|<0,0,0>'
    const f = await furniture({ notecards: { LSpos: card } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Ball')
    f.settle(2_000)
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['ball'])
    f.touch(alice)
    f.click(alice, 'Sit2')
    f.settle(2_000)
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['ball'])
  })

  it('a BUTTON without a PROP line removes the props and opens the menu again', async () => {
    const card = CARD.replace('POSE Sit2|anim2', 'POSE Sit2|anim2\nBUTTON Nothing|90200') + '\nPROP Sit2|ball|<0,0,1>|<0,0,0>'
    const f = await furniture({ notecards: { LSpos: card } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(f.rezzed()).toHaveLength(1)
    f.touch(alice)
    const before = f.dialogsFor(alice).length
    f.click(alice, 'Nothing')
    f.settle(2_000)
    expect(f.rezzed()).toHaveLength(0)
    expect(f.dialogsFor(alice).length).toBe(before + 1)
  })

  it('a SYNC with a PROP line rezzes the prop once for both sitters, and keeps it while one stays', async () => {
    const card = `SITTER 0
POSE Sit1|anim1
SYNC Hug|anim1
{Sit1}<0,0,0.5><0,0,0>
{Hug}<0,0,0.5><0,0,0>
SITTER 1
POSE Sit1|anim2
SYNC Hug|anim2
{Sit1}<1,0,0.5><0,0,0>
{Hug}<1,0,0.5><0,0,0>
PROP S:Hug|ball|<0,0,1>|<0,0,0>`
    const f = await furniture({ scripts: ['LSsit', 'LSsit 1', 'LSplus'], prims: 2, notecards: { LSpos: card } })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.touch(alice)
    f.click(alice, 'Hug')
    f.settle(2_000)
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['ball'])
    expect(f.script('LSplus').callsOf('llRezAtRoot')).toHaveLength(1)
    f.stand(bob)
    f.settle(2_000)
    expect(f.rezzed()).toHaveLength(1) // Alice is still sitting
    f.stand(alice)
    f.settle(2_000)
    expect(f.rezzed()).toHaveLength(0)
  })

  it('two sitters in a pose with an ANIM line both get the expressions', async () => {
    const card = `SITTER 0
POSE Sit1|anim1
{Sit1}<0,0,0.5><0,0,0>
SITTER 1
POSE Sit1|anim2
{Sit1}<1,0,0.5><0,0,0>
ANIM Sit1|express_smile:1`
    const f = await furniture({ scripts: ['LSsit', 'LSsit 1', 'LSplus'], prims: 2, notecards: { LSpos: card } })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(3_000)
    expect(faces(f, alice)).toContain('express_smile')
    expect(faces(f, bob)).toContain('express_smile')
  })

  it('falls back to the dataserver reader when the fast reader answers NAK', async () => {
    const f = await buildFurniture({
      sources,
      scripts: ['LSsit', 'LSplus'],
      notecards: { LSpos: CARD + '\nPROP Sit2|ball|<0,0,1>|<0,0,0>' },
      animations: ['anim1', 'anim2'],
      objects: { ball: ['LSprop'] },
    })
    f.script('LSplus').mock('llGetNotecardLineSync', () => NAK)
    f.start()
    f.settle(5_000)
    expect(f.script('LSplus').callsOf('llGetNotecardLine').length).toBeGreaterThan(0)
    expect(printed(f)).toContain("LSplus:Read settings for Prop 'ball'")
    expect(printed(f).some((l) => l.startsWith('LSplus:Ready'))).toBe(true)
  })

  it('reads AVpos when there is no LSpos', async () => {
    const f = await furniture({ notecards: { AVpos: CARD + '\nPROP Sit2|ball|<0,0,1>|<0,0,0>' } })
    expect(printed(f)).toContain('LSplus:Reading AVpos')
    expect(printed(f)).toContain("LSplus:Read settings for Prop 'ball'")
  })

  it('editing the notecard removes the props and reads it again', async () => {
    const card = CARD + '\nPROP Sit2|ball|<0,0,1>|<0,0,0>'
    const f = await furniture({ notecards: { LSpos: card } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(f.rezzed()).toHaveLength(1)
    f.setNotecard('LSpos', card + '\nSOUND Sit1|chime|0|1')
    f.settle(3_000)
    expect(f.rezzed()).toHaveLength(0)
    expect(printed(f)).toContain("LSplus:Read settings for Sound 'chime'")
  })

  it('a numbered copy ("LSplus 1") does nothing', async () => {
    const f = await furniture({ scripts: ['LSsit', 'LSplus', 'LSplus 1'] })
    expect(f.printed('LSplus 1')).toEqual([])
    expect(f.script('LSplus 1').listens).toEqual([])
  })
})

describe('LuaSitter1 LSplus', () => {
  const card = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.5><0,0,0>
PROP Sit2|ball|<0,0,1>|<0,0,0>
ANIM Sit2|express_smile:2:express_wink_emote:2`

  async function plus() {
    const f = await buildFurniture({
      sources: LS1_SCRIPTS,
      scripts: ['LSsit', 'LSplus'],
      notecards: { LSpos: card },
      animations: ['anim1', 'anim2'],
      objects: { ball: ['LSprop'] },
    })
    f.start()
    f.settle(5_000)
    return f
  }

  it('reads PROP and ANIM lines', async () => {
    const f = await plus()
    const out = f.printed('LSplus').join('\n')
    expect(out).toContain("Read settings for Prop 'ball'")
    expect(out).toContain("Read settings for Expressions for 'Sit2'")
  })

  it('a pose with a PROP line rezzes the prop, another pose removes it', async () => {
    const f = await plus()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['ball'])
    f.touch(alice)
    f.click(alice, 'Sit1')
    f.settle(5_000)
    expect(f.rezzed()).toHaveLength(0)
  })

  it('a pose with an ANIM line plays its facial expressions in turn', async () => {
    const f = await plus()
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.touch(alice)
    f.click(alice, 'Sit2')
    f.settle(5_000)
    const started = f.linked().filter((m) => m.num === 90001 && m.id === alice.key).map((m) => m.str)
    expect(started).toContain('express_smile')
    expect(started).toContain('express_wink_emote')
  })
})

describe('LuaSitter1 LSprop', () => {
  it('rezzed by hand (start parameter 0), a prop does not listen', async () => {
    const f = await buildFurniture({ sources, scripts: ['LSprop'] })
    f.start()
    f.script('LSprop').fire('on_rez', { start_param: 0 })
    f.settle()
    expect(f.script('LSprop').listens).toEqual([])
  })

  it('a rezzed prop answers PROPSEARCH and dies on REMPROPS, from any prim', async () => {
    const f = await buildFurniture({ sources, scripts: ['LSprop'] })
    f.start()
    const prop = f.script('LSprop')
    prop.fire('on_rez', { start_param: -42 })
    f.settle()
    prop.deliverChat({ channel: -42, name: 'x', key: NULL_KEY, message: 'PROPSEARCH' })
    f.settle()
    expect(prop.chat).toContainEqual(expect.objectContaining({ channel: -42, text: 'SAVEPROP', type: 'shout' }))
    prop.deliverChat({ channel: -42, name: 'x', key: NULL_KEY, message: 'REMPROPS' })
    f.settle()
    expect(prop.dead).toBe(true)
  })
})

describe('LuaSitter1 LSplus: link messages from other prims', () => {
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

  const fromLink = (f: Furniture, sender: number, num: number, str: string, id: string) => {
    f.script('LSplus').fire('link_message', { sender_num: sender, num, str, id })
    f.settle(1_000)
  }

  it('1125 from another prim does not switch the expressions off; from its own prim it does', async () => {
    const f = await furniture({ prims: 2, notecards: { LSpos: CARD + '\nANIM Sit2|express_smile:1:express_frown:1' } })
    const alice = f.avatar('Alice')
    f.sit(alice, 1)
    f.touch(alice)
    f.click(alice, 'Sit2')
    const own = f.script('LSplus').host.linkNumber
    fromLink(f, own + 1, 1125, '', alice.key)
    expect(ims(f)).toEqual([])
    const n = faces(f, alice).length
    f.settle(3_000)
    expect(faces(f, alice).length).toBeGreaterThan(n)
    fromLink(f, own, 1125, '', alice.key)
    expect(ims(f)).toEqual(['Facial Expressions OFF'])
  })

  it('a pose (90045) from another prim starts no expression, prop or sound', async () => {
    const card = CARD + '\nANIM Sit2|express_smile:1\nPROP Sit2|ball|<0,0,1>|<0,0,0>\nSOUND Sit2|chime|0|1'
    const f = await furniture({ prims: 2, notecards: { LSpos: card } }, ['chime'])
    const alice = f.avatar('Alice')
    f.sit(alice, 1)
    const own = f.script('LSplus').host.linkNumber
    fromLink(f, own + 1, 90045, 'Sit2|anim2', alice.key)
    f.settle(2_000)
    expect(faces(f, alice)).toEqual([])
    expect(f.rezzed()).toEqual([])
    expect(String(sound(f)?.sound ?? SILENCE)).toBe(SILENCE)
  })

  it('90075 (old helper: stop animating) is taken from any prim: it stops the sitter\'s sound', async () => {
    const f = await furniture({ prims: 2, notecards: { LSpos: CARD + '\nSOUND Sit2|chime|1|1' } }, ['chime'])
    const alice = f.avatar('Alice')
    f.sit(alice, 1)
    f.touch(alice)
    f.click(alice, 'Sit2')
    expect(sound(f)).toMatchObject({ sound: f.itemKey('chime'), loop: true })
    fromLink(f, f.script('LSplus').host.linkNumber + 1, 90075, '0', alice.key)
    expect(String(sound(f)!.sound)).toBe(SILENCE)
  })
})

describe('LuaSitter1: LSplus expression sequences on a swap', () => {
  const CARD2 = ['SITTER 0', 'POSE Solo|anim1', '{Solo}<0,0,0.5><0,0,0>', 'SITTER 1', 'POSE Duo|anim2', '{Duo}<1,0,0.5><0,0,0>'].join('\n')
  async function seated(extra: string[]) {
    const f = await buildFurniture({
      sources: SOURCES.ls,
      scripts: ['LSsit', 'LSsit 1', 'LSplus'],
      prims: 2,
      notecards: { LSpos: [CARD2, ...extra].join('\n') },
      animations: ['anim1', 'anim2', 'smile', 'frown'],
    })
    f.start()
    f.settle(5_000)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(3_000)
    return { f, alice, bob }
  }

  // The 1 s tick can fall between the new seat taking the avatar (run_time_permissions,
  // which stops the old seat's expressions) and LSplus hearing that seat's 90045: it then
  // sent the old seat's expression again, now to the new seat. Swaps at every frame of
  // the tick's second: never the old expression on the avatar who moved.
  it('a looping expression of the old seat never plays on the avatar who moved, whatever the frame of the swap', async () => {
    for (let frame = 0; frame < 46; frame += 1) {
      const { f, alice, bob } = await seated(['ANIM Solo|smile:1:frown:1'])
      f.settle(Math.round(frame * 1000 / 45))
      f.broadcast(90030, '0', '1')
      f.settle(4_000)
      expect(f.playing(alice).sort(), `swap at frame ${frame}`).toEqual(['anim2'])
      expect(f.playing(bob).filter((a) => a === 'anim1')).toEqual(['anim1'])
      // the new seat's avatar gets the sequence of its new pose
      const sent = f.linked().filter((m) => m.num === 90001)
      expect(sent.at(-1)!.id).toBe(bob.key)
    }
  })

  it('each avatar gets the expressions of its new seat after a swap, the sequence going on', async () => {
    const { f, alice, bob } = await seated(['ANIM Solo|smile:1:frown:1', 'ANIM Duo|frown:-'])
    f.broadcast(90030, '0', '1')
    f.settle(4_000)
    const after = f.linked().length
    f.settle(3_000)
    const sent = f.linked().slice(after).filter((m) => m.num === 90001)
    expect(sent.map((m) => m.id).every((k) => k === bob.key)).toBe(true)
    expect(sent.map((m) => m.str)).toContain('smile')
    expect(sent.map((m) => m.str)).toContain('frown')
    expect(f.playing(alice).sort()).toEqual(['anim2', 'frown'])
  })

  it('a swap with an empty seat: the moving avatar loses the old sequence and gets the new one', async () => {
    const f = await buildFurniture({
      sources: SOURCES.ls,
      scripts: ['LSsit', 'LSsit 1', 'LSplus'],
      prims: 2,
      notecards: { LSpos: [CARD2, 'ANIM Solo|smile:1:frown:1', 'ANIM Duo|frown:-'].join('\n') },
      animations: ['anim1', 'anim2', 'smile', 'frown'],
    })
    f.start()
    f.settle(5_000)
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(3_000)
    f.broadcast(90030, '0', '1')
    f.settle(4_000)
    expect(f.playing(alice).sort()).toEqual(['anim2', 'frown'])
    const after = f.linked().length
    f.settle(3_000)
    expect(f.linked().slice(after).filter((m) => m.num === 90001)).toEqual([])
  })
})
