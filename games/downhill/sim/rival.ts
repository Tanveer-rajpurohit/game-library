import { clamp, damp, wrapAngle } from '../../../engine/core/math'
import { type Route, STEP } from '../../../engine/sim/route'
import { type Controls, HOLD, idle, type Rider, type Trick } from './rider'
import { type Traffic, VEHICLES } from './traffic'

export const LEVELS = ['Easy', 'Medium', 'Hard'] as const
export type Level = (typeof LEVELS)[number]
const NERVE: Record<Level, readonly number[]> = {
  Easy: [0.74, 0.7, 0.67, 0.63],
  Medium: [0.86, 0.83, 0.8, 0.76],
  Hard: [0.95, 0.92, 0.89, 0.86],
}

/** Quickest way down the road and how fast each metre can be taken. */
export class Line {
  readonly side: Float32Array
  readonly speed: Float32Array

  constructor(route: Route, grip: number) {
    const n = route.n
    const side = new Float32Array(n)
    const most = route.half - 0.9
    const px = (i: number) => route.x[i] + route.tz[i] * side[i]
    const pz = (i: number) => route.z[i] - route.tx[i] * side[i]
    for (const gap of [10, 6, 3, 1]) {
      for (let pass = 0; pass < 50; pass++) {
        for (let i = gap; i < n - gap; i++) {
          const mx = (px(i - gap) + px(i + gap)) / 2 - route.x[i]
          const mz = (pz(i - gap) + pz(i + gap)) / 2 - route.z[i]
          side[i] = clamp(mx * route.tz[i] - mz * route.tx[i], -most, most)
        }
      }
    }
    this.side = side
    this.speed = new Float32Array(n).fill(60)
    for (let i = 3; i < n - 3; i++) {
      const h0 = Math.atan2(px(i) - px(i - 3), pz(i) - pz(i - 3))
      const h1 = Math.atan2(px(i + 3) - px(i), pz(i + 3) - pz(i))
      const bend = Math.abs(wrapAngle(h1 - h0)) / (3 * STEP)
      this.speed[i] = Math.min(60, Math.sqrt((HOLD * grip * 0.94) / Math.max(bend, 1e-4)))
    }
    // How hard a slide can slow down on this slope
    for (let i = n - 2; i >= 0; i--) {
      this.speed[i] = Math.min(
        this.speed[i],
        Math.sqrt(this.speed[i + 1] ** 2 + 2 * 3.6 * grip * STEP),
      )
    }
  }
  at(a: Float32Array, s: number) {
    const f = clamp(s / STEP, 0, a.length - 1.001)
    const i = Math.floor(f)
    return a[i] + (a[i + 1] - a[i]) * (f - i)
  }
}

/** A computer rider with the same body, board and buttons as the player. */
export class Rival {
  readonly input: Controls = idle()
  private readonly nerve: number
  private readonly habit: number
  private lane = 0
  private hold = 0
  private show = 0

  constructor(level: Level, n: number) {
    this.nerve = NERVE[level][n % 4]
    this.habit = n * 1.9
  }

  think(
    me: Rider,
    line: Line,
    route: Route,
    others: readonly Rider[],
    traffic: Traffic | null,
    dt: number,
  ) {
    const c = this.input
    const { s, side } = me.spot
    const v = me.speed
    const room = route.half - 0.55
    const want = Math.sin(s / 90 + this.habit) * 0.45

    // --- Read the road: every lane is judged against everything that will be there when we are ---
    const threats: { t: number; side: number; gap: number }[] = []
    const see = (os: number, oside: number, wide: number, long: number, ov: number) => {
      const ds = os - s
      const rel = v - ov
      if (ds < -long - 1 || rel < 0.8) return
      const t = Math.max(0, ds - long) / rel
      if (t < 4) threats.push({ t, side: oside, gap: wide + 0.62 })
    }
    if (traffic) {
      for (const o of traffic.vehicles) {
        const k = VEHICLES[o.kind]
        see(o.s, o.side, k.wide, k.long, o.up ? -o.v : o.v)
      }
      for (const a of traffic.animals) see(a.s, a.side, a.kind === 'cow' ? 0.85 : 0.5, 0.8, 0)
    }
    for (const o of others) {
      if (o !== me) see(o.spot.s, o.spot.side, o.down ? 0.8 : 0.15, 0.5, o.speed)
    }
    const reach = 5 + v * 0.62
    const ideal = clamp(line.at(line.side, s + reach) + want, -room, room)
    let lane = ideal
    let calmer = 99
    if (threats.length) {
      let best = 1e9
      for (let q = -room; q <= room + 0.01; q += room / 7) {
        let cost = Math.abs(q - ideal) * 0.35 + Math.abs(q - this.lane) * 0.5
        for (const o of threats) {
          const over = o.gap + 0.35 - Math.abs(q - o.side)
          if (over > 0) cost += (4.4 - o.t) * (3 + over * 6)
          // Crossing in front of something takes time we may not have.
          else if ((q - o.side) * (side - o.side) < 0 && o.t < 0.35 + Math.abs(q - side) / 2.6)
            cost += 14
        }
        if (cost < best) {
          best = cost
          lane = q
        }
      }
      if (best > 4) calmer = Math.max(5, v - 5)
    }
    this.lane = damp(this.lane, lane, threats.length ? 9 : 3, dt)
    const to = route.at(s + reach * (threats.length ? 0.8 : 1), this.lane)
    const err = wrapAngle(Math.atan2(to.x - me.x, to.z - me.z) - me.yaw)
    c.steer = clamp(-err * 4.4, -1, 1)

    let limit = 99
    for (let d = 0; d <= v * 0.5; d += 4)
      limit = Math.min(limit, line.at(line.speed, s + v * 0.3 + d))
    limit = Math.min(limit * this.nerve, calmer)
    if (Math.abs(side) > route.half - 0.2) limit = Math.min(limit, 13)
    this.hold -= dt
    if (v > limit + 0.9) this.hold = 0.35
    c.slide = this.hold > 0 && v > 5.5 && v > limit
    c.tuck = v < limit - 0.8 && !c.slide && me.wobble < 0.6
    // Shows off on quiet straights.
    this.show -= dt
    const calm = limit > 24 && Math.abs(err) < 0.05 && v > 11 && v < 23
    c.jump = calm && this.show < 0 && this.show > -0.35
    if (this.show < -0.35) this.show = 7 + ((this.habit * 37 + s) % 9)
    const tricks: Trick[] = ['kickflip', 'grab', 'shuvit']
    c.trick =
      me.mood === 'air' && me.air > 0.05 && me.air < 0.32
        ? tricks[Math.floor(this.habit) % 3]
        : null
    if (me.mood === 'air') c.steer = 0
  }
}
