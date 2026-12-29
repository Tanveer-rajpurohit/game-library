import { clamp, rng, wrapAngle } from '../../../engine/core/math'
import type { Land } from '../../../engine/sim/land'
import { type Route, STEP } from '../../../engine/sim/route'
import type { Place } from './roads'

export const VEHICLES = {
  truck: { long: 3.6, wide: 1.15, v: 7.5 },
  bus: { long: 4.6, wide: 1.2, v: 9 },
  auto: { long: 1.35, wide: 0.66, v: 7 },
  jeep: { long: 1.95, wide: 0.82, v: 10.5 },
} as const
export type VehicleKind = keyof typeof VEHICLES
export interface Vehicle {
  kind: VehicleKind
  /** Along the road, metres. Moves every step */
  s: number
  /** Coming up the hill towards the riders */
  up: boolean
  v: number
  x: number
  y: number
  z: number
  yaw: number
  /** Horn already sounded at the player */
  /** Metres left of the middle */
  side: number
  warned: boolean
  id: number
}
export interface Animal {
  kind: 'cow' | 'goat'
  x: number
  y: number
  z: number
  yaw: number
  s: number
  side: number
  /** Walking speed across the road, m/s */
  walk: number
  scared: number
  id: number
}

export const WALL = 1.05

/** Everyone else who uses the road. India drives on the left. */
export class Traffic {
  readonly vehicles: Vehicle[] = []
  readonly animals: Animal[] = []
  private readonly route: Route
  private readonly land: Land

  constructor(land: Land, route: Route, place: Place, seed: number, busy = 1) {
    this.land = land
    this.route = route
    const rand = rng(seed)
    const km = (route.finish - route.start) / 1000
    const { kinds } = place
    let id = 0
    for (const up of [true, false]) {
      const n = Math.round(place.traffic * km * busy * (up ? 1.35 : 0.8))
      for (let k = 0; k < n; k++) {
        const kind = kinds[Math.floor(rand() * kinds.length)]
        const v = VEHICLES[kind].v * (0.9 + rand() * 0.2)
        // Spread over the whole road, with the first stretch kept free for the start
        const from = route.start + 170
        const s = from + ((k + 0.2 + rand() * 0.6) / n) * (route.length - 20 - from)
        this.vehicles.push({
          kind,
          s,
          up,
          v,
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
          side: up ? -route.half * 0.5 : route.half * 0.5,
          warned: false,
          id: id++,
        })
      }
    }
    const herd = (kind: Animal['kind'], n: number, size: number) => {
      for (let k = 0; k < n; k++) {
        // Never two lots in one place, or nobody could get past.
        let s = 0
        for (let tries = 0; tries < 30; tries++) {
          s = route.start + 260 + rand() * (km * 1000 - 420)
          if (this.animals.every((a) => Math.abs(a.s - s) > 90)) break
        }
        const side = (rand() - 0.5) * route.half * 1.5
        const heading = rand() * 6.28
        for (let q = 0; q < size; q++) {
          this.animals.push({
            kind,
            s: s + (rand() - 0.5) * size * 1.2,
            side: side + (rand() - 0.5) * size * 0.9,
            yaw: heading + (rand() - 0.5) * 1.2,
            x: 0,
            y: 0,
            z: 0,
            walk: kind === 'goat' ? 0.5 + rand() * 0.5 : 0,
            scared: 0,
            id: id++,
          })
        }
      }
    }
    herd('cow', Math.round(place.cows * km), 1)
    herd('goat', Math.round(place.goats * km), 5)
    this.step(0)
  }

  /** `riders`: how far down the road each one is, so goats can hear them coming. */
  step(dt: number, riders: readonly number[] = []) {
    const { route, land } = this
    for (const c of this.vehicles) {
      c.s += (c.up ? -c.v : c.v) * dt
      // Off one end of the road, back on at the other
      if (c.up && c.s < 2) c.s += route.length - 4
      else if (!c.up && c.s > route.length - 2) c.s -= route.length - 4
      // Drivers swing round a cow and drift back; nobody honks at a cow for long.
      const lane = c.up ? -route.half * 0.5 : route.half * 0.5
      let side = lane
      for (const a of this.animals) {
        if (a.kind !== 'cow' || Math.abs(a.s - c.s) > 26) continue
        const need = VEHICLES[c.kind].wide + 1.1
        if (Math.abs(a.side - lane) >= need) continue
        const to = a.side > lane ? a.side - need : a.side + need
        const fits = Math.abs(to) < route.half - VEHICLES[c.kind].wide * 0.6
        side = fits ? to : a.side > 0 ? a.side - need : a.side + need
      }
      const was = c.side
      c.side += clamp(side - c.side, -2.6 * dt, 2.6 * dt)
      const p = route.at(c.s, c.side)
      c.x = p.x
      c.z = p.z
      c.y = land.height(p.x, p.z)
      c.yaw = wrapAngle(
        Math.atan2(p.tx, p.tz) +
          (c.up ? Math.PI : 0) +
          (dt > 0 ? Math.atan2(c.side - was, dt * c.v) * (c.up ? -1 : 1) : 0),
      )
    }
    for (const a of this.animals) {
      a.scared = Math.max(0, a.scared - dt * 0.4)
      if (
        a.kind === 'goat' &&
        a.scared < 0.5 &&
        (riders.some((s) => a.s - s > -2 && a.s - s < 46) ||
          this.vehicles.some((c) => Math.abs(a.s - c.s) < 24))
      ) {
        // Off to the nearer side, in a hurry
        a.scared = 1
        const to = Math.abs(a.side) < 0.5 ? (a.id % 2 ? 1 : -1) : Math.sign(a.side)
        a.yaw = to * (Math.PI / 2 + ((a.id * 37) % 10) * 0.05 - 0.25)
      }
      const pace = a.walk * (1 + a.scared * 4)
      a.side += Math.sin(a.yaw) * pace * dt
      if (Math.abs(a.side) > route.half + 1.5) {
        a.side = Math.sign(a.side) * (route.half + 1.5)
        // Safe on the verge: wait there until the road is quiet, then wander back.
        a.yaw = a.scared > 0.05 ? Math.sign(a.side) * (Math.PI / 2) : -a.yaw
      }
      const p = route.at(a.s, a.side)
      a.x = p.x
      a.z = p.z
      a.y = land.height(p.x, p.z)
    }
  }
  /** World heading of an animal */
  heading(a: Animal) {
    const i = Math.min(this.route.n - 1, Math.max(0, Math.round(a.s / STEP)))
    return Math.atan2(this.route.tx[i], this.route.tz[i]) + a.yaw
  }
}
