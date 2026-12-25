// Many menus opened and never answered: the number of listens does not grow.
import { describe, it, expect } from 'vitest'
import { OWNER } from '../../helpers/furniture.js'
import { errors } from '../_helpers.js'
import { fullFurniture, listensOf } from './_helpers.js'

describe('LuaSitter2 long sessions', () => {
  it('300 menus opened and never answered keep the number of listens constant', async () => {
    const f = await fullFurniture()
    const a = f.avatar('A')
    const b = f.avatar('B')
    const c = f.avatar('C')
    f.sit(a)
    f.sit(b)
    let at10: Record<string, number> = {}
    for (let i = 0; i < 300; i++) {
      f.touch(i % 2 ? a : b)
      f.touch(c)
      f.broadcast(90005, '', a.key)
      f.broadcast(90100, '0|[ADJUST]', a.key)
      f.broadcast(90005, '', OWNER)
      f.say(a, 7, 'menu')
      f.say(a, 7, 'adjust')
      f.broadcast(90000, i % 2 ? 'Hug' : 'Kiss', a.key)
      if (i === 10) at10 = listensOf(f)
    }
    expect(listensOf(f)).toEqual(at10)
    for (const n of Object.values(listensOf(f))) expect(n).toBeLessThan(10)
    expect(errors(f)).toEqual([])
  }, 120_000)
})
