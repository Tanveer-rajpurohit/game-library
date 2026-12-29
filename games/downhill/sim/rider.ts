import { clamp, damp, lerp, smoothstep, wrapAngle } from '../../../engine/core/math'
import type { Land } from '../../../engine/sim/land'
import type { Route } from '../../../engine/sim/route'

export const DT = 1 / 120
const G = 9.81
/** Sideways grip of soft wheels on clean tarmac, m/s^2 */
export const HOLD = 13
const SLIDE_DRAG = 6.2
const DECK = 0.13

export interface Controls {
  /** -1 left to 1 right */
  steer: number
  /** Fold down out of the wind, or push off when slow */
  tuck: boolean
  /** Kick the board sideways: slows down and tightens the turn */
  slide: boolean
  /** Hold to load up, let go to jump */
  jump: boolean
  /** Held in the air */
  trick: Trick | null
}
export const TRICKS = ['kickflip', 'shuvit', 'grab'] as const
export type Trick = (typeof TRICKS)[number]
export const idle = (): Controls => ({
  steer: 0,
  tuck: false,
  slide: false,
  jump: false,
  trick: null,
})

export type Mood = 'ride' | 'slide' | 'air' | 'fall'

/** Something worth points or a sound just happened. */
export interface Moment {
  kind: 'jump' | 'land' | 'trick' | 'slide' | 'near' | 'fall' | 'push' | 'clean'
  /** Trick name, size or points, depending on kind */
  name?: string
  size: number
}

/** One person on one longboard. The player and the rivals follow exactly the same rules. */
export class Rider {
  x = 0
  y = 0
  z = 0
  vx = 0
  vy = 0
  vz = 0
  /** Way of travel: 0 faces +z, positive turns left */
  yaw = 0
  /** Board turned away from the way of travel while sliding, radians */
  skew = 0
  /** Body lean into a turn, positive left */
  lean = 0
  /** 0 standing to 1 folded in a tuck */
  tuck = 0
  /** 0 to 1, knees bent for a jump */
  load = 0
  /** 0 calm to 1 about to be thrown */
  wobble = 0
  /** Reward for riding close to trouble: 0 to 1, makes tucking faster */
  flow = 0
  mood: Mood = 'ride'
  /** Seconds in the present mood */
  since = 0
  air = 0
  trick: Trick | null = null
  /** How far the board has turned in the present trick, 0 to 1 per full trick */
  turn = 0
  /** Body spin in the air */
  spin = 0
  offRoad = false
  pushing = 0
  spot = { i: 0, s: 0, side: 0 }
  readonly moments: Moment[] = []
  /** Natural speed differences between people */
  readonly weight: number
  private wasJump = false
  private slid = 0
  private flips = 0

  constructor(weight = 1) {
    this.weight = weight
  }
  get speed() {
    return Math.hypot(this.vx, this.vz)
  }
  get down() {
    return this.mood === 'fall'
  }

  place(land: Land, route: Route, s: number, side: number, speed = 0) {
    const p = route.at(s, side)
    this.x = p.x
    this.z = p.z
    this.y = land.height(p.x, p.z)
    this.yaw = Math.atan2(p.tx, p.tz)
    this.vx = p.tx * speed
    this.vz = p.tz * speed
    this.vy = 0
    this.skew = this.lean = this.tuck = this.load = this.wobble = this.air = this.spin = 0
    this.trick = null
    this.turn = this.slid = this.flips = this.pushing = 0
    this.mood = 'ride'
    this.since = 0
    this.wasJump = false
    this.spot = route.locate(p.x, p.z)
  }

  /** Thrown off. The body slides on and the ride starts again from here. */
  fall(size: number) {
    if (this.down) return
    this.mood = 'fall'
    this.since = 0
    this.flow = 0
    this.trick = null
    this.skew = 0
    this.vy = Math.max(this.vy, 1.4)
    this.moments.push({ kind: 'fall', size })
  }

  step(land: Land, route: Route, grip: number, c: Controls, dt = DT) {
    this.spot = route.locate(this.x, this.z, this.spot.i)
    this.since += dt
    const ground = land.height(this.x, this.z)
    this.offRoad = Math.abs(this.spot.side) > route.half + 0.35
    if (this.down) this.tumble(ground, dt, land)
    else if (this.mood === 'air') this.fly(ground, c, dt)
    else this.roll(land, ground, grip, c, dt)
    this.x += this.vx * dt
    this.y += this.vy * dt
    this.z += this.vz * dt
    if (this.mood === 'ride' || this.mood === 'slide') this.follow(land, dt)
    this.flow = Math.max(0, this.flow - dt * (this.tuck > 0.6 ? 0.06 : 0.02))
  }

  private roll(land: Land, _ground: number, grip: number, c: Controls, dt: number) {
    const v = this.speed
    const s = Math.sin(this.yaw)
    const k = Math.cos(this.yaw)
    const [gx, gz] = land.slope(this.x, this.z, 0.8)
    const sliding = c.slide && v > 5
    const deep = Math.abs(this.skew)

    this.tuck = damp(this.tuck, c.tuck && !sliding && !c.jump ? 1 : 0, 6, dt)
    this.load = damp(this.load, c.jump ? 1 : 0, 9, dt)
    // Leaning takes a moment, more so when folded down.
    this.lean = damp(this.lean, -c.steer, lerp(7.5, 5, this.tuck), dt)

    // --- Turning: grip sets how tight a line can be, a slide makes it tighter ---
    const most = HOLD * grip * (this.offRoad ? 0.55 : 1)
    const want = this.lean * lerp(0.17, 0.05, smoothstep(5, 30, v)) * lerp(1, 0.82, this.tuck)
    let side = clamp(want * v * v, -most, most)
    if (sliding) side = this.lean * (most * 0.78 + 5.2 * Math.sin(Math.min(deep, 1.3)))
    const turn = v > 0.5 ? side / Math.max(v, 3) : 0
    this.yaw = wrapAngle(this.yaw + turn * dt)

    // --- Board sideways ---
    if (sliding) {
      const way = this.slid || Math.sign(Math.abs(c.steer) > 0.1 ? -c.steer : this.lean || 1)
      this.slid = way
      this.skew = damp(this.skew, way * lerp(0.95, 1.4, Math.abs(c.steer)), 7, dt)
      if (this.mood !== 'slide') {
        this.mood = 'slide'
        this.since = 0
      }
    } else {
      if (this.mood === 'slide') {
        // Letting go while the board is still far round shakes it at speed.
        if (this.since > 0.45) this.moments.push({ kind: 'slide', size: this.since })
        if (deep > 0.5 && v > 19) this.wobble += (deep - 0.4) * 0.35
        this.mood = 'ride'
        this.since = 0
      }
      this.slid = 0
      this.skew = damp(this.skew, 0, 11, dt)
    }

    // --- Along the road: the hill pulls, air and rubber hold back ---
    let pull = -G * (gx * s + gz * k)
    const air = lerp(0.0019, 0.00092 - this.flow * 0.0002, this.tuck) / this.weight
    pull -= air * v * v + 0.09
    if (this.offRoad) pull -= 0.75 + v * 0.22
    if (deep > 0.1 && v > 0.5) pull -= SLIDE_DRAG * grip * Math.sin(Math.min(deep, 1.5)) ** 1.5
    this.pushing = Math.max(0, this.pushing - dt)
    if (c.tuck && v < 7.5 && this.pushing <= 0 && !sliding) {
      this.pushing = 0.85
      this.moments.push({ kind: 'push', size: 1 })
    }
    if (this.pushing > 0.35 && v < 9) pull += 5.2
    const next = Math.max(0, v + pull * dt)
    const ns = Math.sin(this.yaw)
    const nk = Math.cos(this.yaw)
    this.vx = ns * next
    this.vz = nk * next

    // --- Speed wobbles: fast and upright, or on rough ground ---
    const shake =
      smoothstep(25, 34, v) * lerp(0.9, 0.05, this.tuck) +
      (this.offRoad ? smoothstep(7, 18, v) * 1.05 : 0) +
      smoothstep(0.9, 1.05, Math.abs(want * v * v) / most) *
        smoothstep(17, 26, v) *
        (sliding ? 0 : 0.5)
    this.wobble = clamp(this.wobble + (shake - 0.34) * dt, 0, 1.05)
    if (this.wobble >= 1) this.fall(v)

    // --- Jump on release ---
    if (this.wasJump && !c.jump && !this.down) {
      this.leap(2.3 + this.load * 1.9)
      this.moments.push({ kind: 'jump', size: this.load })
    }
    this.wasJump = c.jump
  }

  private leap(up: number) {
    this.mood = 'air'
    this.since = 0
    this.air = 0
    this.turn = this.spin = this.flips = 0
    this.trick = null
    this.vy = Math.max(this.vy, 0) + up
    this.y += 0.02
  }

  private follow(land: Land, dt: number) {
    const ground = land.height(this.x, this.z)
    // The road may drop away faster than gravity can pull: then we fly.
    const free = this.y + 0.0 - ground
    const fall = this.vy - G * dt
    const down = (ground - (this.y - this.vy * dt)) / dt
    if (free > 0.05 && down < fall - 0.9 && this.speed > 9) {
      this.mood = 'air'
      this.since = this.air = this.turn = this.spin = this.flips = 0
      this.trick = null
      return
    }
    const rise = clamp(down, -14, 14)
    this.vy = damp(this.vy, rise, 40, dt)
    this.y = ground
  }

  private fly(ground: number, c: Controls, dt: number) {
    this.air += dt
    this.vy -= G * dt
    this.load = damp(this.load, 0.35, 6, dt)
    this.tuck = damp(this.tuck, 0, 5, dt)
    this.lean = damp(this.lean, -c.steer * 0.6, 4, dt)
    if (Math.abs(c.steer) > 0.3 && this.air > 0.1) this.spin += -c.steer * 5.6 * dt
    if (c.trick && !this.trick && this.air > 0.04) {
      this.trick = c.trick
      this.turn = 0
    }
    if (this.trick === 'grab') {
      this.turn += dt * 1.6
      if (!c.trick) this.finish()
    } else if (this.trick) {
      this.turn += dt * 2.35
      if (this.turn >= 1) this.finish()
    }
    this.wasJump = false
    if (this.y <= ground + 0.02 && this.vy < 1) this.land(ground)
  }
  private finish() {
    if (!this.trick) return
    if (this.trick !== 'grab' || this.turn > 0.4) {
      this.flips++
      this.moments.push({
        kind: 'trick',
        name: this.trick,
        size: this.trick === 'grab' ? this.turn : 1,
      })
    }
    this.trick = null
    this.turn = 0
  }

  private land(ground: number) {
    this.y = ground
    // Halfway through a flip there is no board to land on.
    if (this.trick && this.trick !== 'grab' && this.turn > 0.12 && this.turn < 0.86) {
      this.fall(this.speed)
      return
    }
    if (this.trick) this.finish()
    const half = Math.round(this.spin / Math.PI)
    const off = Math.abs(this.spin - half * Math.PI)
    if (off > 0.95 && Math.abs(this.spin) > 0.6) {
      this.fall(this.speed)
      return
    }
    if (half)
      this.moments.push({ kind: 'trick', name: `${Math.abs(half) * 180}`, size: Math.abs(half) })
    if (off > 0.45 && this.speed > 16) this.wobble += 0.25
    this.moments.push({ kind: 'land', size: Math.max(this.air, -this.vy / 8) })
    if (this.flips) this.moments.push({ kind: 'clean', size: this.flips })
    this.spin = 0
    this.vy = 0
    this.mood = 'ride'
    this.since = 0
  }

  private tumble(ground: number, dt: number, land: Land) {
    const [gx, gz] = land.slope(this.x, this.z, 1)
    this.vy -= G * dt
    if (this.y <= ground + 0.05) {
      this.y = Math.max(this.y, ground)
      if (this.vy < 0) this.vy *= -0.22
      const v = this.speed
      const slow = Math.max(0, v - (this.offRoad ? 12 : 7.5) * dt) / Math.max(v, 1e-3)
      this.vx = this.vx * slow - gx * 2 * dt
      this.vz = this.vz * slow - gz * 2 * dt
    }
    this.wobble = damp(this.wobble, 0, 2, dt)
    this.lean = damp(this.lean, 0, 3, dt)
  }
}
/** Standing height of the board above the road */
export const BOARD = DECK
