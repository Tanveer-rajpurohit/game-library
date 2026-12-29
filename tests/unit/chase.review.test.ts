import { describe, expect, it } from 'vitest'
import { rng } from '../../engine/core/math'
import { Chase, cityOf, type Level } from '../../games/chase/sim/chase'
import { CITY_IDS } from '../../games/chase/sim/city'
import { Pathfinder } from '../../games/chase/sim/cop'
import { DT, type Moves, Runner, still } from '../../games/chase/sim/runner'

/** Plays like a person who looks behind: heads for the goal, but round the officers. */
export class Dodger {
  private readonly mind: Pathfinder
  private wait = 0
  private to: { x: number; y: number; z: number; house: number } | null = null
  private kept = 0
  private readonly seen: number[] = []
  constructor(g: Chase, seed: number) {
    this.mind = new Pathfinder(g.me, rng(seed))
  }
  step(g: Chase): Moves {
    const goal = g.goal()!
    const { me, city } = g
    this.wait -= DT
    const here = city.houseAt(me.x, me.z)
    this.kept -= DT
    if (here >= 0 && me.ground && this.seen[0] !== here) this.seen.unshift(here)
    this.seen.length = Math.min(this.seen.length, 7)
    // Once decided, go: dithering is how people get caught.
    if (this.to && this.kept > 0 && here !== this.to.house) return this.mind.step(city, this.to, DT)
    if (this.wait < 0 && me.ground && here >= 0) {
      this.wait = 0.2
      const up = g.cops.filter((c) => c.wait <= 0.4).map((c) => c.body)
      const near = Math.min(99, ...up.map((b) => Math.hypot(b.x - me.x, b.z - me.z)))
      this.to = null
      const far = Math.hypot(goal.x - me.x, goal.z - me.z)
      if (near < 8 && far > 3.5) {
        const fear = (x: number, z: number) =>
          up.reduce((s, b) => s + Math.max(0, 8.5 - Math.hypot(b.x - x, b.z - z)) ** 1.5, 0)
        let best = 1e9
        for (const a of city.links[here])
          for (const b of [a, ...city.links[a.to]]) {
            const h = city.houses[b.to]
            const [x, z] = [(h.x0 + h.x1) / 2, (h.z0 + h.z1) / 2]
            const s =
              Math.hypot(goal.x - x, goal.z - z) +
              (this.seen.includes(a.to) ? 14 : 0) +
              a.cost * 0.4 +
              fear(a.land[0], a.land[1]) * 1.4 +
              fear(x, z) * 1.2
            if (s < best) {
              best = s
              const t = city.houses[a.to]
              this.to = { x: (t.x0 + t.x1) / 2, y: t.y1, z: (t.z0 + t.z1) / 2, house: a.to }
              this.kept = 1.8
            }
          }
      }
    }
    return this.mind.step(city, this.to ?? goal, DT)
  }
}

describe.each(CITY_IDS)('%s', (id) => {
  const city = cityOf(id)
  it('every pipe can be climbed', () => {
    let bad = 0
    for (const p of city.pipes) {
      const me = new Runner(city)
      const [x, z] = [p.x - Math.sin(p.yaw) * 0.7, p.z - Math.cos(p.yaw) * 0.7]
      me.place(x, city.ground(x, z), z, p.yaw)
      let high = -1e9
      for (let t = 0; t < 6 && !(me.mood === 'run' && me.y > p.y1 - 0.5); t += DT) {
        me.step({
          x: Math.sin(p.yaw),
          z: Math.cos(p.yaw),
          jump: Math.floor(t * 5) % 2 === 1,
          slide: false,
        })
        high = Math.max(high, me.y)
      }
      if (high < p.y1 - 0.5) bad++
    }
    expect(bad).toBe(0)
  })
  it('every cable carries you across without touching anything on the way', () => {
    for (const q of city.zips) {
      const l = Math.hypot(q.x1 - q.x0, q.y1 - q.y0, q.z1 - q.z0)
      for (let s = 1; s < l - 1.4; s += 0.15) {
        const t = s / l
        const [x, z] = [q.x0 + (q.x1 - q.x0) * t, q.z0 + (q.z1 - q.z0) * t]
        const y = q.y0 + (q.y1 - q.y0) * t - Math.sin(Math.PI * t) * l * 0.015 - 2.05
        const hit = city
          .near(x - 0.2, x + 0.2, z - 0.2, z + 0.2)
          .filter((b) => b.y1 > y + 0.05 && b.y0 < y + 1.8)
        expect(
          hit.map((b) => b.kind),
          `at ${s.toFixed(1)} of ${l.toFixed(0)} m`,
        ).toEqual([])
      }
    }
  })
  it('running into a springy pad throws you up', () => {
    let up = 0
    const pads = city.boxes.filter((b) => b.kind === 'bounce')
    for (const b of pads) {
      const me = new Runner(city)
      me.place((b.x0 + b.x1) / 2, b.y0, b.z0 - 0.45, 0)
      let high = b.y0
      for (let t = 0; t < 2; t += DT) {
        me.step({ x: 0, z: 1, jump: false, slide: false })
        high = Math.max(high, me.y)
      }
      if (high > b.y1 + 1.5) up++
    }
    expect(up / pads.length).toBeGreaterThan(0.95)
  })
  it('hanging on a pipe is no way to stay free', () => {
    let longest = 0
    for (let n = 0; n < 4; n++) {
      const g = new Chase(city, 'endless', 'Normal', n + 1)
      const p = city.pipes[(n * 37 + 5) % city.pipes.length]
      g.me.place(
        p.x - Math.sin(p.yaw) * 0.6,
        city.ground(p.x - Math.sin(p.yaw) * 0.6, p.z - Math.cos(p.yaw) * 0.6),
        p.z - Math.cos(p.yaw) * 0.6,
        p.yaw,
      )
      while (g.phase !== 'over' && g.clock < 200) {
        const half = g.me.y > (p.y0 + p.y1) / 2
        g.step(
          g.clock < 4 && !half
            ? {
                x: Math.sin(p.yaw),
                z: Math.cos(p.yaw),
                jump: Math.floor(g.clock * 8) % 2 === 0,
                slide: false,
              }
            : still(),
        )
        g.events.length = 0
      }
      longest = Math.max(longest, g.clock)
    }
    expect(longest).toBeLessThan(100)
  })
})
describe('fair play', () => {
  const wins = (id: (typeof CITY_IDS)[number], level: Level, seeds: number) => {
    let won = 0
    let left = 0
    for (let s = 1; s <= seeds; s++) {
      const g = new Chase(cityOf(id), 'stick', level, s)
      const d = new Dodger(g, s)
      while (g.phase !== 'won' && g.phase !== 'over' && g.clock < 480) {
        g.step(d.step(g))
        g.events.length = 0
      }
      if (g.phase === 'won') won++
      left += g.left
    }
    return { won, left: left / seeds }
  }
  it.each(CITY_IDS)('%s can be won with officers about by somebody who looks behind', (id) => {
    const chill = wins(id, 'Chill', 4)
    const wild = wins(id, 'Wild', 4)
    expect(chill.won, `${chill.left} stickers left on average`).toBeGreaterThanOrEqual(2)
    // And harder officers are harder.
    expect(wild.won).toBeLessThan(chill.won)
  })
  it('the clock stops when the run is over', () => {
    const g = new Chase(cityOf('hill'), 'stick', 'Chill', 1)
    g.cops.length = 0
    while (g.phase !== 'run') g.step(still())
    for (const s of g.stickers) s.done = true
    const e = g.city.exit
    g.me.place(e.x, e.y, e.z, 0)
    g.step(still())
    expect(g.phase).toBe('won')
    const t = g.clock
    for (let k = 0; k < 240; k++) g.step(still())
    expect(g.clock).toBe(t)
  })
})
