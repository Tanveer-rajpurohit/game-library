import { describe, expect, it } from 'vitest'
import { rng } from '../../engine/core/math'
import { clean } from '../../games/chase/save'
import { Chase, cityOf, LEVELS, type Level, STICKERS } from '../../games/chase/sim/chase'
import { CITY_IDS } from '../../games/chase/sim/city'
import { Pathfinder } from '../../games/chase/sim/cop'
import { DT, type Moves, Runner, still } from '../../games/chase/sim/runner'

describe.each(CITY_IDS)('the city %s', (id) => {
  const city = cityOf(id)
  it('is dense, and the same every time', () => {
    expect(city.houses.length).toBeGreaterThan(90)
    expect(city.zips.length).toBeGreaterThan(3)
    expect(city.doors.length).toBeGreaterThan(25)
    for (const a of city.houses)
      for (const b of city.houses)
        if (a.id < b.id)
          expect(
            a.x1 <= b.x0 + 1e-6 ||
              b.x1 <= a.x0 + 1e-6 ||
              a.z1 <= b.z0 + 1e-6 ||
              b.z1 <= a.z0 + 1e-6,
          ).toBe(true)
  })
  it('nearly every roof can be reached over the others, the way out too', () => {
    const seen = new Set([city.start.house])
    const open = [city.start.house]
    while (open.length)
      for (const l of city.links[open.pop()!])
        if (!seen.has(l.to)) seen.add(l.to) && open.push(l.to)
    expect(seen.size / city.houses.length).toBeGreaterThan(0.85)
    expect(seen.has(city.exit.house)).toBe(true)
    expect(Math.hypot(city.start.x - city.exit.x, city.start.z - city.exit.z)).toBeGreaterThan(
      city.plan.size * 0.7,
    )
  })
  it('has room for stickers, spread out', () => {
    for (const seed of [1, 2, 3]) {
      const s = city.pickSpots(STICKERS, seed)
      expect(s).toHaveLength(STICKERS)
      for (const a of s)
        for (const b of s) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(12)
    }
  })
  it('somebody running at random never falls through or gets stuck inside a wall', () => {
    const rand = rng(9)
    const me = new Runner(city)
    me.place(city.start.x, city.start.y, city.start.z, 0)
    const c = still()
    let a = 0
    for (let k = 0; k < 120 * 90; k++) {
      if (k % 40 === 0) {
        a += (rand() - 0.5) * 2.4
        if (Math.max(Math.abs(me.x), Math.abs(me.z)) > city.plan.size / 2 - 4)
          a = Math.atan2(-me.x, -me.z)
        c.jump = rand() < 0.6
        c.slide = rand() < 0.15
      }
      c.x = Math.sin(a)
      c.z = Math.cos(a)
      me.step(c)
      me.feats.length = 0
      expect(Number.isFinite(me.x + me.y + me.z)).toBe(true)
      expect(me.y).toBeGreaterThan(city.ground(me.x, me.z) - 0.7)
      if (me.mood === 'run') {
        const inHouse = city
          .near(me.x - 0.05, me.x + 0.05, me.z - 0.05, me.z + 0.05)
          .some((b) => b.kind === 'house' && b.y1 > me.y + 0.6)
        expect(inHouse).toBe(false)
      }
    }
  })
})

describe('free running', () => {
  // A made-up course: flat ground with whatever is put on it
  const course = (boxes: { x0: number; x1: number; z0: number; z1: number; y1: number }[]) => {
    const list = boxes.map((b) => ({ ...b, y0: 0, kind: 'house' as const, on: 0 }))
    const near = (x0: number, x1: number, z0: number, z1: number) =>
      list.filter((b) => b.x1 > x0 && b.x0 < x1 && b.z1 > z0 && b.z0 < z1)
    return {
      near,
      zips: [],
      pipes: [],
      ground: () => 0,
      floor: (x: number, z: number, from: number, r = 0) => {
        let y = 0
        let on = null
        for (const b of near(x - r - 0.01, x + r + 0.01, z - r - 0.01, z + r + 0.01))
          if (b.y1 <= from && b.y1 > y) {
            y = b.y1
            on = b
          }
        return { y, on }
      },
    } as unknown as ConstructorParameters<typeof Runner>[0]
  }
  const go = (r: Runner, secs: number, c: Partial<Moves> | ((t: number) => Partial<Moves>)) => {
    const seen: string[] = []
    for (let t = 0; t < secs; t += DT) {
      r.step({ ...still(), ...(typeof c === 'function' ? c(t) : c) })
      seen.push(...r.feats.map((f) => f.kind))
      r.feats.length = 0
    }
    return seen
  }
  it('runs up to speed and stops', () => {
    const r = new Runner(course([]))
    r.place(0, 0, 0, 0)
    go(r, 1, { z: 1 })
    expect(r.speed).toBeGreaterThan(7)
    go(r, 0.8, {})
    expect(r.speed).toBeLessThan(0.3)
  })
  it('clears a five metre gap at a run, with a jump', () => {
    const roofs = course([
      { x0: -5, x1: 5, z0: -5, z1: 8, y1: 6 },
      { x0: -5, x1: 5, z0: 13, z1: 30, y1: 6 },
    ])
    const r = new Runner(roofs)
    r.place(0, 6, 0, 0)
    go(r, 2.2, () => ({ z: 1, jump: r.z > 7.5 }))
    expect(r.z).toBeGreaterThan(13)
    expect(r.y).toBeCloseTo(6)
  })
  it('vaults a low wall without a button, climbs a high one with a jump', () => {
    const low = new Runner(course([{ x0: -5, x1: 5, z0: 5, z1: 5.2, y1: 0.8 }]))
    low.place(0, 0, 0, 0)
    expect(go(low, 1.4, { z: 1 })).toContain('vault')
    expect(low.z).toBeGreaterThan(7)
    const high = new Runner(course([{ x0: -5, x1: 5, z0: 5, z1: 15, y1: 2.9 }]))
    high.place(0, 0, 0, 0)
    go(high, 1.5, { z: 1 })
    expect(high.y).toBe(0)
    go(high, 0.2, { z: -1 })
    go(high, 1.6, (t) => ({ z: 1, jump: t > 0.35 }))
    expect(high.y).toBeCloseTo(2.9)
  })
  it('runs along a wall and kicks off it', () => {
    const r = new Runner(course([{ x0: 1, x1: 3, z0: -4, z1: 30, y1: 12 }]))
    r.place(0, 0, 0, 0)
    const seen = go(r, 1.5, (t) => ({ x: 0.45, z: 0.9, jump: t > 0.45 }))
    expect(seen).toContain('wall')
    expect(r.z).toBeGreaterThan(8)
  })
  it('a roll saves a long drop, without one it hurts', () => {
    const roofs = () => course([{ x0: -5, x1: 5, z0: -5, z1: 4, y1: 7.5 }])
    const a = new Runner(roofs())
    a.place(0, 7.5, 0, 0)
    expect(go(a, 2.2, { z: 1, slide: true })).toContain('roll')
    const b = new Runner(roofs())
    b.place(0, 7.5, 0, 0)
    expect(go(b, 2.2, { z: 1 })).toContain('fall')
  })
})

/** Plays the whole game the way an officer would: straight to the goal. */
const play = (id: (typeof CITY_IDS)[number], level: Level, seed: number, most = 420) => {
  const g = new Chase(cityOf(id), 'stick', level, seed)
  const mind = new Pathfinder(g.me, rng(seed))
  const count: Record<string, number> = {}
  let near = 0
  while (g.phase !== 'won' && g.phase !== 'over' && g.clock < most) {
    g.step(mind.step(g.city, g.goal()!, DT))
    for (const e of g.events)
      if (e.kind === 'feat' && e.mine) count[e.feat.kind] = (count[e.feat.kind] ?? 0) + 1
    g.events.length = 0
    near = Math.max(
      near,
      g.cops.filter((c) => Math.hypot(c.body.x - g.me.x, c.body.z - g.me.z) < 12).length,
    )
  }
  return { g, count, near }
}
describe('a chase', () => {
  it.each(CITY_IDS)('%s: all stickers and the way out can be reached', (id) => {
    for (const seed of [1, 2, 3]) {
      const g = new Chase(cityOf(id), 'stick', 'Chill', seed)
      g.cops.length = 0
      const mind = new Pathfinder(g.me, rng(seed))
      while (g.phase !== 'won' && g.clock < 420) g.step(mind.step(g.city, g.goal()!, DT))
      expect(
        g.phase,
        `${id} ${seed}: ${g.left} left, at ${g.me.x.toFixed(0)} ${g.me.y.toFixed(0)} ${g.me.z.toFixed(0)} ${g.me.mood}, goal ${JSON.stringify(g.goal())}`,
      ).toBe('won')
    }
  })
  it.each(CITY_IDS)('%s: officers keep up and can catch', (id) => {
    const { g, near } = play(id, 'Wild', 4)
    expect(near).toBeGreaterThan(0)
    expect(g.lives).toBeLessThan(3)
  })
  it.each(LEVELS)('standing still is no way to win (%s)', (level) => {
    const g = new Chase(cityOf('delhi'), 'stick', level, 2)
    while (g.phase !== 'over' && g.clock < 90) g.step(still())
    expect(g.phase).toBe('over')
    expect(g.lives).toBe(0)
  })
  it('free running has nobody after you and never ends by itself', () => {
    const g = new Chase(cityOf('hill'), 'free', 'Wild')
    for (let k = 0; k < 120 * 20; k++) g.step(still())
    expect(g.cops).toHaveLength(0)
    expect(g.phase).toBe('run')
  })
})

describe('what is stored', () => {
  it('takes only what makes sense', () => {
    const bad = clean({
      settings: { volume: 9, quality: 'Ultra', look: 'x' },
      pick: { city: 'x', who: -3 },
      best: { 'delhi-stick-Normal': { score: 'x', time: -4 }, nonsense: { score: 1, time: 1 } },
    })
    expect(bad.settings).toMatchObject({ volume: 1, quality: 'auto', look: 1 })
    expect(bad.pick).toEqual({ city: 'delhi', mode: 'stick', level: 'Normal', who: 0 })
    expect(bad.best).toEqual({ 'delhi-stick-Normal': { score: 0, time: 0 } })
    expect(clean(null).pick.city).toBe('delhi')
  })
})
