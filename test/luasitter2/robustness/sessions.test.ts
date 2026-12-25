// Long sessions of a full setup: memory, listens and timers do not grow.
import { describe, it, expect } from 'vitest'
import { errors } from '../_helpers.js'
import { fullFurniture, memOf, listensOf } from './_helpers.js'

describe('LuaSitter2 long sessions', () => {
  it('120 couples sitting, changing poses, swapping and standing: no memory growth, no listens left', async () => {
    const f = await fullFurniture()
    let at20: Record<string, number> = {}
    for (let i = 0; i < 120; i++) {
      const a = f.avatar('A' + i)
      const b = f.avatar('B' + i)
      f.sit(a)
      f.sit(b)
      f.touch(a)
      f.broadcast(90000, i % 2 ? 'Hug' : 'Kiss', a.key)
      f.settle(3_000)
      f.touch(b)
      f.broadcast(90030, '0', '1')
      f.settle(2_000)
      f.say(a, 7, 'next')
      f.stand(a)
      f.stand(b)
      f.settle(5_000)
      if (i === 20) at20 = memOf(f)
    }
    f.settle(200_000)
    expect(errors(f)).toEqual([])
    const now = memOf(f)
    for (const [name, kb] of Object.entries(now)) expect(kb - at20[name]!, name).toBeLessThan(3)
    // nobody sits: only the permanent listens ([LS]select menu, [LS]adjuster chat/comm, [LS]root-RLV relay)
    const open = Object.values(listensOf(f)).reduce((a, b) => a + b, 0)
    expect(open).toBeLessThanOrEqual(5)
    expect(f.rezzed()).toEqual([])
  }, 120_000)
})
