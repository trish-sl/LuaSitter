// LuaSitter1 expressions and the hip fix on [SWAP] and when a sitter stands up.
import { describe, it, expect } from 'vitest'
import { buildFurniture, LS1_SCRIPTS, LS1, REPO } from '../../helpers/furniture.js'
import type { FurnitureOptions } from '../../helpers/furniture.js'

const card = (anims: string[]) =>
  ['SITTER 0', 'POSE Solo|anim1', '{Solo}<0,0,0.5><0,0,0>', 'SITTER 1', 'POSE Duo|anim2', '{Duo}<1,0,0.5><0,0,0>', ...anims].join('\n')

const sources = {
  ...LS1_SCRIPTS,
  'LShelper-script': LS1 + 'LShelper-script.luau',
  'LSsittarget-add': LS1 + 'LSsittarget-add.luau',
}

const CARD = `SITTER 0
POSE Sit1|anim1
POSE Sit2|anim2
{Sit1}<0,0,0.5><0,0,0>
{Sit2}<0,0,0.5><0,0,0>`

async function furniture(opts: Partial<FurnitureOptions> = {}) {
  const f = await buildFurniture({
    sources,
    scripts: ['LSsit', 'LSplus'],
    notecards: { LSpos: CARD },
    animations: ['anim1', 'anim2', 'smile'],
    ...opts,
  })
  f.start()
  f.settle(5_000)
  return f
}

describe('LuaSitter1 expressions and hip fix on [SWAP] and stand-up', () => {
  const sources = { ...LS1_SCRIPTS, 'LSsittarget-add': LS1 + 'LSsittarget-add.luau' }

  async function furniture(card: string, opts: Partial<FurnitureOptions> = {}) {
    const f = await buildFurniture({
      sources,
      scripts: ['LSsit', 'LSsit 1', 'LSplus'],
      prims: 2,
      notecards: { LSpos: card },
      animations: ['anim1', 'anim2', 'smile', 'frown', 'LShipfix'],
      ...opts,
    })
    f.start()
    f.settle(5_000)
    return f
  }

  it('both seats hold the same expression: after [SWAP] both avatars still play it', async () => {
    const f = await furniture(card(['ANIM Solo|smile:-', 'ANIM Duo|smile:-']))
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(3_000)
    expect(f.playing(alice).sort()).toEqual(['LShipfix', 'anim1', 'smile'])
    expect(f.playing(bob).sort()).toEqual(['LShipfix', 'anim2', 'smile'])
    f.touch(alice)
    f.click(alice, '[SWAP]')
    f.settle(3_000)
    expect(f.playing(alice).sort()).toEqual(['LShipfix', 'anim2', 'smile'])
    expect(f.playing(bob).sort()).toEqual(['LShipfix', 'anim1', 'smile'])
  })

  it('[SWAP] changes each avatar to the expression of its new seat; the hip fix keeps playing', async () => {
    const f = await furniture(card(['ANIM Solo|smile:-', 'ANIM Duo|frown:-']))
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(3_000)
    f.touch(alice)
    f.click(alice, '[SWAP]')
    f.settle(3_000)
    expect(f.playing(alice).sort()).toEqual(['LShipfix', 'anim2', 'frown'])
    expect(f.playing(bob).sort()).toEqual(['LShipfix', 'anim1', 'smile'])
  })

  it('after a [SWAP], standing up stops the expression and hip fix the new seat started', async () => {
    const f = await furniture(card(['ANIM Solo|smile:-']))
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(3_000)
    f.touch(alice)
    f.click(alice, '[SWAP]')
    f.settle(3_000)
    expect(f.playing(bob).sort()).toEqual(['LShipfix', 'anim1', 'smile'])
    f.stand(bob)
    f.settle(2_000)
    expect(f.playing(bob)).toEqual([])
    expect(f.playing(alice).sort()).toEqual(['LShipfix', 'anim2'])
    f.stand(alice)
    f.settle(2_000)
    expect(f.playing(alice)).toEqual([])
  })

  it('a sitter standing up leaves the other sitter\'s expression playing', async () => {
    const f = await furniture(card(['ANIM Solo|smile:-', 'ANIM Duo|frown:-']))
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(3_000)
    f.stand(alice)
    f.settle(2_000)
    expect(f.playing(alice)).toEqual([])
    expect(f.playing(bob).sort()).toEqual(['LShipfix', 'anim2', 'frown'])
  })

  it('standing up within 0.5 s of a pose change also stops the previous pose', async () => {
    const f = await furniture(['SITTER 0', 'POSE Sit1|anim1', 'POSE Sit2|anim2', '{Sit1}<0,0,0.5><0,0,0>', '{Sit2}<0,0,0.5><0,0,0>'].join('\n'), {
      scripts: ['LSsit'],
      prims: 1,
    })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(2_000)
    f.touch(alice)
    f.click(alice, 'Sit2')
    f.stand(alice)
    f.settle(2_000)
    expect(f.playing(alice)).toEqual([])
  })
})

// What keeps playing after standing up
describe('LuaSitter1 animations after the sitter stands up', () => {
  // FIXED (bug in upstream AVsitter1 too): LSsit started the expressions LSplus sends with 90001
  // (LSsit.luau:836-839) but never remembers them; on standing up (changed, CHANGED_LINK,
  // LSsit.luau:705-717) it stops only the pose animation. A held ("-") or looping
  // expression from an ANIM line keeps playing on the avatar after it left the
  // furniture, until relog. LuaSitter2 fixed the same thing in [LS]sit (overlays list,
  // stopped on stand). Upstream AVsit.lsl has the same code. Severity: medium (visible
  // stuck face animation). Fix: track 90001 animations in LSsit and stop them (and the
  // hip fix) where the pose animation is stopped; LSplus could also send 90002 for its
  // sitter on 90065. No notecard or link message changes.
  it('a held expression (ANIM ...|smile:-) stops when the sitter stands up', async () => {
    const f = await furniture({ notecards: { LSpos: CARD + '\nANIM Sit1|smile:-' } })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(3_000)
    expect(f.playing(alice).sort()).toEqual(['anim1', 'smile'])
    f.stand(alice)
    f.settle(2_000)
    expect(f.playing(alice)).toEqual([])
  })

  // FIXED (bug in upstream AVsitter1 too): LSsit started the hip fix animation ("LShipfix" or
  // "AVhipfix") when it gets the permission (LSsit.luau:738-743) and never stops it:
  // after standing up the avatar keeps the hip fix animation. Same cause and fix as above;
  // LuaSitter2's [LS]sit stops it on stand. Severity: medium (a stuck animation on every
  // avatar who used furniture with a hip fix).
  it('the hip fix animation stops when the sitter stands up', async () => {
    const f = await furniture({ scripts: ['LSsit'], animations: ['anim1', 'anim2', 'LShipfix'] })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(2_000)
    expect(f.playing(alice).sort()).toEqual(['LShipfix', 'anim1'])
    f.stand(alice)
    f.settle(2_000)
    expect(f.playing(alice)).toEqual([])
  })

  it('a prop of the pose is removed when its only sitter stands up', async () => {
    const f = await furniture({
      notecards: { LSpos: CARD + '\nPROP Sit1|ball|<0,0,1>|<0,0,0>' },
      objects: { ball: ['LSprop'] },
    })
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(3_000)
    expect(f.rezzed().map((l) => l.prims[0]!.name)).toEqual(['ball'])
    f.stand(alice)
    f.settle(3_000)
    expect(f.rezzed()).toEqual([])
  })
})

// Swapping with expressions
describe('LuaSitter1 [SWAP] with expressions', () => {
  const SWAP_CARD = [
    'SITTER 0', 'POSE Solo|anim1', '{Solo}<0,0,0.5><0,0,0>',
    'SITTER 1', 'POSE Duo|anim2', '{Duo}<1,0,0.5><0,0,0>',
    'ANIM Solo|smile:-',
  ].join('\n')

  // FIXED (bug in upstream AVsitter1 too): same cause as the stand-up case above. Now the seat
  // the avatar swaps to stops the tracked 90001 animations before starting its pose. On [SWAP] (90030)
  // LSsit stops only the pose animation (LSsit.luau:816-835, stopCurrentAnimation at :490); the
  // held expression of the old pose (ANIM Solo|smile:-) stays on the avatar that moved to
  // a pose without expressions. Severity: low-medium (wrong face until the avatar stands,
  // and then it stays, see above). Fix with the stand-up one (stop the tracked 90001
  // animations when the sitter changes).
  it('after [SWAP], the held expression of the old pose stops on the avatar who left it', async () => {
    const f = await furniture({ scripts: ['LSsit', 'LSsit 1', 'LSplus'], prims: 2, notecards: { LSpos: SWAP_CARD } })
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(3_000)
    expect(f.playing(alice).sort()).toEqual(['anim1', 'smile'])
    f.touch(alice)
    f.click(alice, '[SWAP]')
    f.settle(3_000)
    expect(f.playing(bob).sort()).toEqual(['anim1', 'smile'])
    expect(f.playing(alice).sort()).toEqual(['anim2'])
  })
})

describe('LuaSitter1 expressions and hip fix', () => {
  const sources = {
    ...LS1_SCRIPTS,
    'LSsittarget-add': LS1 + 'LSsittarget-add.luau',
    'Sittarget-Add': REPO + 'Archive (Original AVSitter Source)/AVsitter1/Sittarget-Add.lsl',
  }

  async function furniture(card: string, opts: Partial<FurnitureOptions> = {}) {
    const f = await buildFurniture({
      sources,
      scripts: ['LSsit', 'LSsit 1', 'LSplus'],
      prims: 2,
      notecards: { LSpos: card },
      animations: ['anim1', 'anim2', 'anim3', 'smile', 'frown', 'LShipfix'],
      ...opts,
    })
    f.start()
    f.settle(5_000)
    return f
  }

  const CARD = ['SITTER 0', 'POSE Solo|anim1', 'POSE Solo2|anim3', '{Solo}<0,0,0.5><0,0,0>', '{Solo2}<0,0,0.5><0,0,0>',
    'SITTER 1', 'POSE Duo|anim2', '{Duo}<1,0,0.5><0,0,0>'].join('\n')

  it('[SWAP] 0.1 s after a pose change: the previous pose stops on the avatar who moved', async () => {
    const f = await furniture(CARD)
    const alice = f.avatar('Alice')
    const bob = f.avatar('Bob')
    f.sit(alice)
    f.sit(bob)
    f.settle(3_000)
    f.linkset.deliverLinkMessage(1, -1, 90000, 'Solo2', '')
    f.advance(100)
    expect(f.playing(alice)).toContain('anim1') // still waiting for its 0.5 s stop
    f.broadcast(90030, '0', '1')
    f.settle(3_000)
    expect(f.playing(alice).sort()).toEqual(['LShipfix', 'anim2'])
    expect(f.playing(bob).sort()).toEqual(['LShipfix', 'anim3']) // seat 0's pose is Solo2 now
  })

  it('[SWAP] to the empty seat: the held expression of the old pose stops, standing up stops everything', async () => {
    const f = await furniture(CARD + '\nANIM Solo|smile:-')
    const alice = f.avatar('Alice')
    f.sit(alice)
    f.settle(3_000)
    expect(f.playing(alice).sort()).toEqual(['LShipfix', 'anim1', 'smile'])
    f.broadcast(90030, '0', '1')
    f.settle(3_000)
    expect(f.playing(alice).sort()).toEqual(['LShipfix', 'anim2'])
    f.stand(alice)
    f.settle(2_000)
    expect(f.playing(alice)).toEqual([])
  })

  it('standing up and sitting again: the expression plays again and stops again', async () => {
    const f = await furniture(CARD + '\nANIM Solo|smile:-')
    const alice = f.avatar('Alice')
    for (let i = 0; i < 2; i++) {
      f.sit(alice)
      f.settle(3_000)
      expect(f.playing(alice).sort()).toEqual(['LShipfix', 'anim1', 'smile'])
      f.stand(alice)
      f.settle(2_000)
      expect(f.playing(alice)).toEqual([])
    }
  })
})
