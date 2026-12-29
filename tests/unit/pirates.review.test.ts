import { describe, expect, it } from 'vitest'
import { DT, quiet, type Voyage } from '../../games/pirates/sim/voyage'
import { ISLANDS, island } from '../../games/pirates/sim/world'
import { voyage } from './pirates.help'

const run = (v: Voyage, secs: number, more: Partial<ReturnType<typeof quiet>> = {}) => {
  for (let t = 0; t < secs; t += DT) v.step({ ...quiet(), ...more })
}
const foe = (v: Voyage, role: 'raider' | 'vixen' | 'boss' | 'trader' = 'raider', off = 25) => {
  v.spawnIn = 1e9
  v.captains.length = 0
  return v.enlist(
    role === 'boss' ? 'galleon' : 'sloop',
    role,
    v.ship.x + off,
    v.ship.z,
    { x: 0, z: 0 },
    0.2,
  )
}

describe('saving', () => {
  it('a save at anchor near any island comes back to the same place', () => {
    for (const i of ISLANDS)
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2
        const v = voyage()
        let d = i.r * 2.5
        const at = (q: number) => [i.x + Math.sin(a) * q, i.z + Math.cos(a) * q] as const
        while (d > 0 && v.depth(...at(d - 2)) > v.ship.def.deep + 1) d -= 2
        const [x, z] = at(d)
        const w = voyage({ x, z })
        expect(Math.hypot(w.ship.x - x, w.ship.z - z), i.id).toBeLessThan(1)
      }
  })
  it('a save on dry land goes to the nearest water, not across the map', () => {
    const i = island('hog')
    const v = voyage({ x: i.x, z: i.z })
    expect(v.depth(v.ship.x, v.ship.z)).toBeGreaterThan(v.ship.def.deep)
    expect(Math.hypot(v.ship.x - i.x, v.ship.z - i.z)).toBeLessThan(i.r * 2)
  })
  it('leaving while the ship goes down does not save it', () => {
    const v = voyage({ gold: 1000 })
    v.ship.hit(1e5)
    run(v, 1)
    const saved = v.keep()
    expect(saved.gold).toBe(750)
    expect(v.keep().gold).toBe(750)
    run(v, 7)
    expect(v.progress.gold).toBe(750)
    expect(v.ship.afloat).toBe(true)
  })
})

describe('taking ships', () => {
  it('a ship cannot sink while its deck is being fought over', () => {
    const v = voyage()
    const o = foe(v)
    o.ship.hull = 12
    v.board(o)
    o.ship.hit(500)
    v.ship.hit(5000)
    run(v, 0.5)
    expect(o.ship.afloat).toBe(true)
    expect(v.ship.afloat).toBe(true)
    expect(v.crates).toHaveLength(0)
  })
  it('the last ship can only be taken by hand, however it is hit', () => {
    const v = voyage()
    const o = foe(v, 'boss', 200)
    for (let k = 0; k < 50; k++) o.ship.hit(500)
    expect(o.ship.afloat).toBe(true)
    expect(v.weak(o)).toBe(true)
  })
  it('the marker leads to the chart piece the Vixen dropped, and no second Vixen comes', () => {
    const v = voyage({ pieces: ['hog'] })
    const o = foe(v, 'vixen', 90)
    o.ship.hit(1e5)
    v.shots.balls.length = 0
    ;(v as unknown as { fallen(): void }).fallen()
    const c = v.crates.find((q) => q.piece)!
    expect(v.goal().x).toBeCloseTo(c.x)
    v.spawnIn = 0.1
    run(v, 10)
    expect(v.captains.filter((q) => q.role === 'vixen' && q.ship.afloat)).toHaveLength(0)
  })
  it('those already beaten stay beaten when you come back', () => {
    const v = voyage()
    const o = foe(v)
    v.board(o)
    const before = v.fight!.left(1)
    v.fight!.all.filter((g) => g.team === 1)[0].set('out')
    v.fight!.me.set('out')
    run(v, 5)
    expect(v.mode).toBe('sail')
    v.board(o)
    expect(v.fight!.left(1)).toBe(before - 1)
  })
})

describe('the crew', () => {
  const down = (v: Voyage) => {
    v.board(foe(v))
    v.fight!.me.set('out')
    run(v, 1.5)
    return v.fight?.me.up
  }
  it('Doctor Wren gets you up, as captain too, but only once', () => {
    expect(down(voyage({ crew: ['wren'] }))).toBe(true)
    const v = voyage({ captain: 'wren', crew: [] })
    expect(down(v)).toBe(true)
    v.fight!.me.set('out')
    run(v, 1.5)
    expect(v.fight?.me.up ?? false).toBe(false)
  })
  it('Pike always goes along, however late he joined', () => {
    const v = voyage({ crew: ['marrow', 'tom', 'ash', 'juno', 'pike'] })
    v.board(foe(v))
    const with4 = v.fight!.all.filter((g) => g.team === 0).map((g) => g.who)
    expect(with4).toHaveLength(4)
    const w = voyage({ crew: ['pike'] })
    w.board(foe(w))
    expect(with4).toContain(w.fight!.all.filter((g) => g.team === 0)[1].who)
  })
  it('chain shot is for sails, round shot for hulls', () => {
    const hurt = (swap: boolean) => {
      const v = voyage()
      const o = foe(v, 'trader', 60)
      if (swap) v.step({ ...quiet(), swap: true })
      v.ship.yaw = 0
      o.ship.yaw = 0
      for (let k = 0; k < 4; k++) {
        v.guns.wait.left = v.guns.wait.right = 0
        v.step({ ...quiet(), left: true, right: true })
        run(v, 1.5)
      }
      return { hull: 1 - o.ship.hull / o.ship.most, canvas: 1 - o.ship.canvas }
    }
    const [round, chain] = [hurt(false), hurt(true)]
    expect(round.hull).toBeGreaterThan(chain.hull * 2)
    expect(chain.canvas).toBeGreaterThan(round.canvas * 2)
  })
})
