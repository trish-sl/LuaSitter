// LuaSitter1 LSplus expression sequences when the sitters swap.
import { describe, it, expect } from 'vitest'
import { buildFurniture } from '../../helpers/furniture.js'
import { sources } from './_helpers.js'

describe('LuaSitter1: LSplus expression sequences on a swap', () => {
  const CARD2 = ['SITTER 0', 'POSE Solo|anim1', '{Solo}<0,0,0.5><0,0,0>', 'SITTER 1', 'POSE Duo|anim2', '{Duo}<1,0,0.5><0,0,0>'].join('\n')
  async function seated(extra: string[]) {
    const f = await buildFurniture({
      sources: sources,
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
      sources: sources,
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
