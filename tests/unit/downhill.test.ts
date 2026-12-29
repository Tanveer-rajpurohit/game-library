import { describe, expect, it } from 'vitest'
import type { Land } from '../../engine/sim/land'
import { Route, STEP } from '../../engine/sim/route'
import { COUNTDOWN, formatTime, Ride } from '../../games/downhill/sim/ride'
import { type Controls, DT, idle, Rider } from '../../games/downhill/sim/rider'
import { Rival } from '../../games/downhill/sim/rival'
import { MAP_IDS } from '../../games/downhill/sim/roads'
import { Traffic } from '../../games/downhill/sim/traffic'
import { world } from './downhill.help'

/** An endless straight hill dropping 8 metres in every 100. */
const hill = {
  height: (_x: number, z: number) => -z * 0.08,
  slope: () => [0, -0.08],
  water: -1e4,
} as unknown as Land
const long = new Route({
  id: 't',
  name: '',
  line: '',
  half: 400,
  points: [
    [0, 0],
    [0, 3000],
    [0, 9000],
  ],
})
const start = (v = 0) => {
  const r = new Rider()
  r.place(hill, long, 60, 0, v)
  return r
}
const go = (r: Rider, secs: number, c: Partial<Controls> = {}, each?: () => void) => {
  for (let t = 0; t < secs; t += DT) {
    r.step(hill, long, 1, { ...idle(), ...c })
    each?.()
  }
}

describe('longboard', () => {
  it('rolls away on its own and settles at a speed set by the wind', () => {
    const r = start()
    go(r, 60)
    expect(r.speed).toBeGreaterThan(15)
    expect(r.speed).toBeLessThan(23)
  })
  it('goes much faster folded into a tuck', () => {
    const r = start()
    go(r, 60, { tuck: true })
    expect(r.speed).toBeGreaterThan(25)
    expect(r.speed).toBeLessThan(33)
    expect(r.down).toBe(false)
  })
  it('shakes and throws you when standing up too fast', () => {
    const r = start(33)
    go(r, 6)
    expect(r.moments.some((m) => m.kind === 'fall')).toBe(true)
  })
  it('turns the way you lean', () => {
    const a = start(14)
    go(a, 1, { steer: 1 })
    expect(a.x).toBeLessThan(-1)
    const b = start(14)
    go(b, 1, { steer: -1 })
    expect(b.x).toBeCloseTo(-a.x, 4)
  })
  it('slides to slow down and to turn tighter than grip allows', () => {
    const roll = start(22)
    go(roll, 1.2, { steer: 1 })
    const slide = start(22)
    go(slide, 1.2, { steer: 1, slide: true })
    expect(slide.speed).toBeLessThan(roll.speed - 3)
    expect(Math.abs(slide.yaw)).toBeGreaterThan(Math.abs(roll.yaw) * 1.2)
    expect(Math.abs(slide.skew)).toBeGreaterThan(1)
  })
  it('jumps higher the longer it is held, and lands', () => {
    const height = (hold: number) => {
      const r = start(12)
      go(r, hold, { jump: true })
      let up = 0
      go(r, 1.6, {}, () => {
        up = Math.max(up, r.y + r.z * 0.08)
      })
      expect(r.mood).toBe('ride')
      return up
    }
    expect(height(0.5)).toBeGreaterThan(height(0.05) + 0.2)
  })
  it('lands a kickflip done in time and falls on one begun too late', () => {
    const flip = (wait: number) => {
      const r = start(12)
      go(r, 0.6, { jump: true })
      go(r, wait)
      go(r, 0.05, { trick: 'kickflip' })
      go(r, 1.2)
      return r.moments.map((m) => m.kind)
    }
    expect(flip(0.08)).toContain('trick')
    expect(flip(0.08)).not.toContain('fall')
    expect(flip(0.8)).toContain('fall')
  })
  it('never leaves the numbers, whatever is pressed', () => {
    const r = start(20)
    let k = 0
    go(r, 40, {}, () => {
      k++
      r.step(hill, long, 1, {
        steer: Math.sin(k * 0.07) * 1.2,
        tuck: k % 300 < 150,
        slide: k % 170 < 60,
        jump: k % 230 < 40,
        trick: k % 90 < 20 ? 'kickflip' : null,
      })
      if (r.down && r.since > 1) r.place(hill, long, 200, 0, 10)
    })
    expect(Number.isFinite(r.x + r.y + r.z + r.vx + r.vz + r.yaw + r.skew)).toBe(true)
  })
})

describe.each(MAP_IDS)('%s', (map) => {
  const { land, solids, place, route } = world(map)
  it('is a real mountain road, downhill all the way', () => {
    let tight = 1e9
    let climb = -1
    let steep = 0
    let gap = 0
    for (let i = 3; i < route.n - 3; i++) {
      tight = Math.min(tight, 1 / Math.max(1e-6, Math.abs(route.bend[i])))
      const g = (route.y[i] - route.y[i + 1]) / STEP
      climb = Math.max(climb, -g)
      steep = Math.max(steep, g)
      gap = Math.max(gap, Math.abs(land.height(route.x[i], route.z[i]) - route.y[i]))
    }
    const drop = route.y[0] - route.y[route.n - 1]
    console.log(map, { km: route.length / 1000, drop, tight, steep, gap })
    expect(climb).toBeLessThan(0)
    expect(drop).toBeGreaterThan(200)
    expect(tight).toBeGreaterThan(15)
    expect(tight).toBeLessThan(45)
    expect(steep).toBeLessThan(0.15)
    expect(gap).toBeLessThan(0.5)
  })
  it('has the mountain on one side and the valley on the other', () => {
    let left = 0
    let right = 0
    for (let s = route.start; s < route.finish; s += 40) {
      const at = (d: number) => {
        const p = route.at(s, d)
        return land.height(p.x, p.z) - p.y
      }
      left += at(420)
      right += at(-420)
    }
    expect(left).toBeGreaterThan(right + 40 * 60)
  })
  it.each(['Medium', 'Hard'] as const)('%s riders all get down in a close race', (level) => {
    const ride = new Ride(land, place, solids, 0, level, 'race')
    const driver = new Rival(level, 0)
    const riders = ride.entries.map((e) => e.rider)
    const log = { falls: 0, why: [] as string[], off: 0, slide: 0, tricks: 0, top: 0, n: 0 }
    ride.onMoment = (e, m) => {
      if (m.kind === 'fall') {
        log.falls++
        log.why.push(
          `${e.who}@${e.rider.spot.s.toFixed(0)}/${e.rider.spot.side.toFixed(1)}/${m.size.toFixed(0)}`,
        )
      }
      if (m.kind === 'trick') log.tricks++
    }
    while (ride.entries.some((e) => !e.time) && ride.clock < 420) {
      driver.think(ride.player.rider, ride.line, route, riders, ride.traffic, DT)
      ride.step(driver.input)
      for (const e of ride.entries) {
        if (e.time) continue
        log.n++
        if (e.rider.offRoad) log.off++
        if (e.rider.mood === 'slide') log.slide++
        log.top = Math.max(log.top, e.rider.speed)
      }
    }
    const times = ride.entries.map((e) => e.time)
    console.log(
      map,
      level,
      times.map(formatTime).join(' '),
      `falls ${log.falls} off ${(log.off / log.n).toFixed(3)} slide ${(log.slide / log.n).toFixed(2)} tricks ${log.tricks} top ${(log.top * 3.6).toFixed(0)}km/h score ${ride.score} near ${ride.best.near}`,
      log.why.slice(0, 12).join(' '),
    )
    for (const t of times) expect(t).toBeGreaterThan(75)
    expect(Math.max(...times)).toBeLessThan(220)
    expect(log.falls).toBeLessThanOrEqual(8)
    expect(log.off / log.n).toBeLessThan(0.05)
  })
})

describe('ride', () => {
  it('waits for the countdown', () => {
    const { land, solids, place } = world('coast')
    const ride = new Ride(land, place, solids, 2, 'Easy', 'race')
    const s = ride.player.rider.spot.s
    for (let t = 0; t < COUNTDOWN - 0.1; t += DT) ride.step({ ...idle(), tuck: true })
    expect(ride.phase).toBe('ready')
    expect(ride.player.rider.spot.s).toBe(s)
    expect(new Set(ride.entries.map((e) => e.who)).size).toBe(5)
  })
})

it.each(MAP_IDS)('%s never puts two herds in one place', (map) => {
  const { land, route, place } = world(map)
  for (let seed = 1; seed < 12; seed++) {
    const lots = new Map<string, number[]>()
    for (const a of new Traffic(land, route, place, seed).animals) {
      const near = [...lots.keys()].find(
        (k) => k.startsWith(a.kind) && Math.abs(+k.slice(5) - a.s) < 20,
      )
      lots.set(near ?? `${a.kind.padEnd(5)}${a.s}`, [])
    }
    const at = [...lots.keys()].map((k) => +k.slice(5)).sort((p, q) => p - q)
    for (let k = 1; k < at.length; k++) expect(at[k] - at[k - 1]).toBeGreaterThan(60)
  }
})

it('goats stay off the road once scared', () => {
  const { land, route, place } = world('himalaya')
  const traffic = new Traffic(land, route, place, 5)
  const goats = traffic.animals.filter((a) => a.kind === 'goat')
  const s = goats[0].s - 30
  const herd = goats.filter((a) => Math.abs(a.s - goats[0].s) < 10)
  for (let t = 0; t < 2; t += DT) traffic.step(DT, [s])
  for (let t = 0; t < 1; t += DT) {
    traffic.step(DT, [s])
    for (const g of herd) expect(Math.abs(g.side)).toBeGreaterThan(route.half - 0.6)
  }
})

it.each(MAP_IDS)('%s traffic steers round cows and stays on the road', (map) => {
  const { land, route, place } = world(map)
  const traffic = new Traffic(land, route, place, 7)
  for (let t = 0; t < 120; t += 1 / 60) {
    traffic.step(1 / 60)
    for (const v of traffic.vehicles) {
      expect(Math.abs(v.side)).toBeLessThan(route.half)
      for (const a of traffic.animals) {
        if (a.kind === 'cow' && Math.abs(a.s - v.s) < 1)
          expect(Math.abs(a.side - v.side)).toBeGreaterThan(1.2)
      }
    }
  }
})

it('scoring stops at the finish line', () => {
  const { land, solids, place, route } = world('desert')
  const ride = new Ride(land, place, solids, 0, 'Easy', 'free')
  ride.clock = 0
  ride.phase = 'riding'
  ride.player.rider.place(land, route, route.finish - 4, 0, 18)
  const c = idle()
  while (!ride.player.time) ride.step(c)
  const { score } = ride
  c.slide = true
  c.steer = 1
  for (let t = 0; t < 5; t += DT) ride.step(c)
  expect(ride.score).toBe(score)
  expect(ride.player.rider.speed).toBeLessThan(2)
  expect(ride.player.rider.spot.s).toBeLessThan(route.length)
})

it.each(MAP_IDS)('%s has a clear start, whatever the traffic', (map) => {
  const { land, route, place } = world(map)
  for (let seed = 1; seed < 40; seed++) {
    const traffic = new Traffic(land, route, place, seed, 1.2)
    for (const v of traffic.vehicles) {
      expect(v.s).toBeGreaterThan(route.start + 150)
      expect(v.s).toBeLessThan(route.length)
    }
    // Nobody reaches the line while the riders are still pushing off.
    for (let t = 0; t < 5; t += 1 / 60) traffic.step(1 / 60)
    for (const v of traffic.vehicles) expect(Math.abs(v.s - route.start)).toBeGreaterThan(60)
  }
})
