import { clamp, wrapAngle } from '../../../engine/core/math'
import type { Sea } from './sea'
import { halfWidth, type Ship } from './ship'

export type Shot = 'round' | 'chain'
export const GRAVITY = 9.8
export const MUZZLE = 62
/** Furthest worth firing at, metres */
export const RANGE = 230
export interface Ball {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  shot: Shot
  from: Ship
  power: number
  life: number
  id: number
}
export interface Hit {
  x: number
  y: number
  z: number
  /** What it struck */
  on: Ship | 'water' | 'land'
  ball: Ball
}
export type Side = 'left' | 'right'

/** How much to raise a gun to drop a ball `far` metres away, `up` metres higher or lower. */
export function raise(far: number, up = 0) {
  const v = MUZZLE
  const g = GRAVITY
  const k = v ** 4 - g * (g * far * far + 2 * up * v * v)
  if (k < 0) return Math.PI / 4
  return Math.atan2(v * v - Math.sqrt(k), g * far)
}

/** The guns down both sides of one ship. */
export class Battery {
  readonly ship: Ship
  /** Seconds until each side is ready */
  readonly wait = { left: 0, right: 0 }
  reload = 6
  power = 1
  /** Spread, radians: a good crew keeps it small */
  spread = 0.022
  private queue: { t: number; gun: number; side: Side; shot: Shot; up: number; turn: number }[] = []
  private readonly rand: () => number

  constructor(ship: Ship, rand: () => number) {
    this.ship = ship
    this.rand = rand
  }
  ready(side: Side) {
    return this.wait[side] <= 0
  }
  /** Is a point far enough round to that side to be shot at? Returns the angle off the beam, or null. */
  bearing(side: Side, x: number, z: number) {
    const { ship } = this
    const beam = ship.yaw + (side === 'left' ? Math.PI / 2 : -Math.PI / 2)
    const off = wrapAngle(Math.atan2(x - ship.x, z - ship.z) - beam)
    return Math.abs(off) < 0.62 ? off : null
  }
  /** Fires one side, gun after gun. Aims at `at` if given, otherwise straight out. */
  fire(side: Side, shot: Shot, at: { x: number; z: number; vx: number; vz: number } | null) {
    if (!this.ready(side) || !this.ship.afloat) return false
    let turn = 0
    let far = 130
    if (at) {
      // Aim where it will be when the balls arrive.
      let x = at.x
      let z = at.z
      for (let k = 0; k < 3; k++) {
        far = Math.hypot(x - this.ship.x, z - this.ship.z)
        const t = far / (MUZZLE * 0.96)
        x = at.x + (at.vx - this.ship.vx) * t
        z = at.z + (at.vz - this.ship.vz) * t
      }
      turn = clamp(this.bearing(side, x, z) ?? 0, -0.5, 0.5)
    }
    const up = raise(clamp(far, 15, RANGE), 1 - this.ship.def.deck)
    const n = this.ship.def.guns
    for (let k = 0; k < n; k++)
      this.queue.push({ t: (k / n) * 0.75 + this.rand() * 0.09, gun: k, side, shot, up, turn })
    this.wait[side] = this.reload + 0.75
    return true
  }
  /** Where gun k points out of the hull: metres left, up, forward. */
  muzzle(k: number, side: Side) {
    const c = this.ship.def
    const a = c.aft + 0.035
    const t = a + ((0.86 - a) * (k + 0.5)) / c.guns
    const w = halfWidth(c, t) + 0.5
    return {
      left: side === 'left' ? w : -w,
      up: this.ship.kind === 'galleon' ? c.deck * 0.78 : c.deck + 0.42,
      on: (t - 0.5) * c.long,
    }
  }
  step(dt: number, shoot: (b: Omit<Ball, 'id'>, side: Side) => void) {
    this.wait.left = Math.max(0, this.wait.left - dt)
    this.wait.right = Math.max(0, this.wait.right - dt)
    if (!this.queue.length) return
    const { ship, rand } = this
    this.queue = this.queue.filter((g) => {
      g.t -= dt
      if (g.t > 0) return true
      if (!ship.afloat) return false
      const m = this.muzzle(g.gun, g.side)
      const p = ship.point(m.left, m.up, m.on)
      const yaw =
        ship.yaw +
        (g.side === 'left' ? Math.PI / 2 : -Math.PI / 2) +
        g.turn +
        (rand() - 0.5) * 2 * this.spread
      // Good gunners fire on the level part of the roll, so only a little of it shows.
      const lean = (g.side === 'left' ? 1 : -1) * ship.roll * 0.25
      const up = g.up + lean + (rand() - 0.5) * 2 * this.spread
      const flat = Math.cos(up) * MUZZLE
      shoot(
        {
          ...p,
          vx: Math.sin(yaw) * flat + ship.vx,
          vy: Math.sin(up) * MUZZLE,
          vz: Math.cos(yaw) * flat + ship.vz,
          shot: g.shot,
          from: ship,
          power: this.power,
          life: 0,
        },
        g.side,
      )
      return false
    })
  }
}

/** Every ball in the air. */
export class Shots {
  readonly balls: Ball[] = []
  private next = 0
  add(b: Omit<Ball, 'id'>) {
    this.balls.push({ ...b, id: this.next++ })
  }
  step(
    dt: number,
    ships: readonly Ship[],
    sea: Sea,
    ground: (x: number, z: number) => number,
    hit: (h: Hit) => void,
  ) {
    for (let k = this.balls.length - 1; k >= 0; k--) {
      const b = this.balls[k]
      b.life += dt
      b.vy -= GRAVITY * dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      b.z += b.vz * dt
      let on: Hit['on'] | null = null
      for (const s of ships) {
        if (s === b.from || s.sinking > 6) continue
        const dx = b.x - s.x
        const dz = b.z - s.z
        if (dx * dx + dz * dz > s.def.long ** 2 * 0.3) continue
        const c = Math.cos(s.yaw)
        const q = Math.sin(s.yaw)
        const f = dx * q + dz * c
        const l = dx * c - dz * q
        const h = b.y - s.y
        const t = f / s.def.long + 0.5
        if (t < 0 || t > 1 || h < -s.def.deep) continue
        const side = halfWidth(s.def, t)
        const top = s.def.deck + s.def.rail + (t < s.def.aft ? s.def.rise : 0)
        // Hull, or for anything flying higher the sails between the masts
        if (Math.abs(l) < side && h < top) on = s
        else if (b.shot === 'chain' && h < 17 && Math.abs(l) < s.def.beam * 0.62) {
          if (s.def.masts.some(([m]) => Math.abs(m - t) * s.def.long < 1.6)) on = s
        }
        if (on) break
      }
      if (!on && b.y < sea.height(b.x, b.z)) on = 'water'
      if (!on && b.y < ground(b.x, b.z)) on = 'land'
      if (!on && b.life < 14) continue
      this.balls.splice(k, 1)
      if (on) hit({ x: b.x, y: b.y, z: b.z, on, ball: b })
    }
  }
}
