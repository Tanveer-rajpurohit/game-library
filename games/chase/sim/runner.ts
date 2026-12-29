import { clamp, damp, wrapAngle } from '../../../engine/core/math'
import type { Box, City, Pipe, Zip } from './city'

export const DT = 1 / 120
export const GRAVITY = 17.5
export const R = 0.34
export const TALL = 1.78
export type Mood =
  | 'run'
  | 'air'
  | 'slide'
  | 'roll'
  | 'climb'
  | 'vault'
  | 'wall'
  | 'scale'
  | 'zip'
  | 'pipe'
  | 'fall'
  | 'daze'
export interface Moves {
  /** World direction, up to 1 long */
  x: number
  z: number
  /** Held down */
  jump: boolean
  /** Slide on the ground, roll out of a drop */
  slide: boolean
}
export const still = (): Moves => ({ x: 0, z: 0, jump: false, slide: false })
/** Something worth a sound, a puff or points */
export interface Feat {
  kind:
    | 'jump'
    | 'land'
    | 'roll'
    | 'vault'
    | 'climb'
    | 'wall'
    | 'zip'
    | 'bounce'
    | 'slide'
    | 'gap'
    | 'fall'
    | 'step'
    | 'leap'
  size: number
}
/** The highest edge that can be reached, from the feet */
export const REACH = 2.75
const HIT: Box[] = []

/** One person running over the roofs. Both sides use the same body. */
export class Runner {
  x = 0
  y = 0
  z = 0
  yaw = 0
  vx = 0
  vy = 0
  vz = 0
  mood: Mood = 'air'
  /** Seconds in this mood */
  t = 0
  /** 0 to 1: grows with clean moves and makes you quicker */
  flow = 0
  top: number
  /** 1 or -1: which side the wall is on while running along it, left or right */
  side = 1
  readonly feats: Feat[] = []
  zip: Zip | null = null
  zipAt = 0
  pipe: Pipe | null = null
  /** Where a climb or vault starts and ends */
  private from = { x: 0, y: 0, z: 0 }
  private to = { x: 0, y: 0, z: 0 }
  private long = 0.3
  private keep = 0
  private jumped = false
  private want = 9
  private coyote = 0
  private walls = 0
  private scales = 0
  private highest = 0
  private take = { x: 0, z: 0 }
  private stride = 0
  /** Normal of the wall beside or ahead */
  private nx = 0
  private nz = 0
  private rest = 0
  readonly city: City

  constructor(city: City, top = 7.7) {
    this.city = city
    this.top = top
  }
  get speed() {
    return Math.hypot(this.vx, this.vz)
  }
  /** While climbing: how far up and how far in the edge still is */
  get edge() {
    return { up: this.to.y - this.y, on: Math.hypot(this.to.x - this.x, this.to.z - this.z) }
  }
  get ground() {
    return (
      this.mood === 'run' || this.mood === 'slide' || this.mood === 'roll' || this.mood === 'daze'
    )
  }
  place(x: number, y: number, z: number, yaw: number) {
    Object.assign(this, { x, y, z, yaw, vx: 0, vy: 0, vz: 0, flow: 0, zip: null, pipe: null })
    this.go('run')
    this.highest = y
  }
  private go(m: Mood) {
    this.mood = m
    this.t = 0
  }
  private feat(kind: Feat['kind'], size = 1) {
    this.feats.push({ kind, size })
    if (
      kind === 'vault' ||
      kind === 'wall' ||
      kind === 'zip' ||
      kind === 'gap' ||
      kind === 'roll' ||
      kind === 'bounce'
    )
      this.flow = Math.min(1, this.flow + 0.13)
    if (kind === 'climb' || kind === 'slide' || kind === 'leap')
      this.flow = Math.min(1, this.flow + 0.06)
  }
  /** Knocked about: caught, or a bad landing. */
  daze(secs = 1) {
    this.go('daze')
    this.long = secs
    this.flow = 0
    this.zip = this.pipe = null
    this.vx *= 0.2
    this.vz *= 0.2
  }

  step(c: Moves) {
    const dt = DT
    this.t += dt
    this.rest -= dt
    this.want = c.jump && !this.jumped ? 0 : this.want + dt
    this.jumped = c.jump
    this.flow = Math.max(0, this.flow - dt * (this.speed < 3 ? 0.35 : 0.035))
    const long = Math.min(1, Math.hypot(c.x, c.z))
    const m = this.mood
    if (m === 'vault' || m === 'climb') return this.over(c)
    if (m === 'zip') return this.ride(c)
    if (m === 'pipe') return this.shin(c)
    if (m === 'daze') {
      this.vx = damp(this.vx, 0, 6, dt)
      this.vz = damp(this.vz, 0, 6, dt)
      this.sweep(dt, c, false)
      if (this.t > this.long) this.go('run')
      return
    }
    const most = this.top * (1 + this.flow * 0.2)
    if (this.ground) {
      this.coyote = 0.11
      this.walls = this.scales = 0
      if (m === 'slide') {
        const k = Math.exp(-dt * 0.55)
        this.vx *= k
        this.vz *= k
        if (this.t > 0.75 || !c.slide || this.speed < 3) if (this.headroom()) this.go('run')
      } else if (m === 'roll') {
        if (this.t > 0.46) this.go('run')
      } else {
        // Quick to start, quick to turn, a little heavier when already flying along
        const grip = long > 0.05 ? 8.5 : 10
        this.vx = damp(this.vx, c.x * most, grip, dt)
        this.vz = damp(this.vz, c.z * most, grip, dt)
        if (c.slide && this.speed > 4.5 && this.rest < 0) {
          this.go('slide')
          this.rest = 0.9
          const k = Math.max(1, (most * 1.12) / Math.max(1, this.speed))
          this.vx *= k
          this.vz *= k
          this.feat('slide')
        }
      }
      if (this.speed > 1.2 && this.mood === 'run') {
        this.stride += this.speed * dt
        if (this.stride > 1.35) {
          this.stride = 0
          this.feats.push({ kind: 'step', size: this.speed / 9 })
        }
      }
    } else if (m === 'wall') this.along(c, dt)
    else if (m === 'scale') {
      this.vy -= GRAVITY * 0.62 * dt
      if (this.vy < 0.4 || this.t > 0.6) this.go('air')
    } else {
      // Some say in where you land, not much
      this.coyote -= dt
      const k = 1 - Math.exp(-dt * 2.3)
      if (long > 0.05) {
        const v = Math.max(this.speed, most * 0.8)
        this.vx += (c.x * v - this.vx) * k
        this.vz += (c.z * v - this.vz) * k
      }
      this.vy -= GRAVITY * (this.vy > 0 && !c.jump ? 1.5 : 1) * dt
    }
    if (long > 0.05 && this.mood !== 'wall' && this.mood !== 'scale')
      this.yaw = wrapAngle(
        this.yaw +
          wrapAngle(Math.atan2(this.vx, this.vz) - this.yaw) *
            (1 - Math.exp(-dt * (this.ground ? 14 : 7))),
      )
    if (this.want < 0.14 && this.mood !== 'roll') {
      this.leap(c)
      // Hands are on something: feet no longer count.
      const now = this.mood as Mood
      if (now === 'pipe' || now === 'zip') return
    }

    this.sweep(dt, c, true)
  }

  private leap(c: Moves) {
    if (this.mood === 'wall') {
      // Kick off, away from the wall and onwards
      this.want = 9
      const v = Math.max(this.speed, this.top)
      const f = [Math.sin(this.yaw), Math.cos(this.yaw)]
      this.vx = f[0] * v * 0.82 + this.nx * 5
      this.vz = f[1] * v * 0.82 + this.nz * 5
      this.vy = 6.5
      this.go('air')
      this.highest = this.y
      this.takeOff()
      this.feat('jump', 1.2)
      return
    }
    // Something to grab first?
    const grab = this.cable()
    if (grab) {
      this.want = 9
      return
    }
    if (this.coyote <= 0 || (this.mood === 'air' && this.vy > 2)) return
    if (this.post(c)) {
      this.want = 9
      return
    }
    this.want = 9
    this.coyote = 0
    this.vy = 6.9 + this.speed * 0.045
    if (this.mood === 'slide') {
      this.vx *= 1.06
      this.vz *= 1.06
    }
    this.go('air')
    this.highest = this.y
    this.takeOff()
    this.feat('jump')
  }
  private takeOff() {
    this.take.x = this.x
    this.take.z = this.z
  }
  /** A cable within reach: hang on. */
  private cable() {
    for (const z of this.city.zips) {
      const [dx, dy, dz] = [z.x1 - z.x0, z.y1 - z.y0, z.z1 - z.z0]
      const l2 = dx * dx + dz * dz
      const t = clamp(((this.x - z.x0) * dx + (this.z - z.z0) * dz) / l2, 0, 1)
      if (t > 0.86) continue
      const [x, y, q] = [z.x0 + dx * t, z.y0 + dy * t, z.z0 + dz * t]
      if (Math.hypot(this.x - x, this.z - q) > 1.5 || y - this.y < 1 || y - this.y > 3.1) continue
      this.zip = z
      this.zipAt = t
      this.go('zip')
      this.keep = Math.max(6, this.speed)
      this.feat('zip')
      return true
    }
    return false
  }
  private ride(c: Moves) {
    const z = this.zip!
    const [dx, dy, dz] = [z.x1 - z.x0, z.y1 - z.y0, z.z1 - z.z0]
    const l = Math.hypot(dx, dy, dz)
    this.keep = Math.min(15.5, this.keep + DT * 9)
    this.zipAt += (this.keep * DT) / l
    const t = Math.min(1, this.zipAt)
    this.x = z.x0 + dx * t
    this.z = z.z0 + dz * t
    this.y = z.y0 + dy * t - Math.sin(Math.PI * t) * l * 0.015 - 2.05
    this.yaw = Math.atan2(dx, dz)
    this.vx = (dx / l) * this.keep
    this.vz = (dz / l) * this.keep
    this.vy = (dy / l) * this.keep
    if (t < 1 && !(this.want < 0.1 && this.t > 0.25)) return
    const early = t < 1
    this.want = 9
    this.zip = null
    this.vx *= 0.62
    this.vz *= 0.62
    this.vy = early ? 4 : 1
    this.go('air')
    this.highest = this.y
    this.takeOff()
    void c
  }
  /** A pipe right in front. */
  private post(c: Moves) {
    for (const p of this.city.pipes) {
      if (
        Math.hypot(p.x - this.x, p.z - this.z) > 1.15 ||
        this.y > p.y1 - 1.2 ||
        this.y < p.y0 - 0.6
      )
        continue
      const into =
        Math.sin(p.yaw) * (c.x || Math.sin(this.yaw)) +
        Math.cos(p.yaw) * (c.z || Math.cos(this.yaw))
      if (into < 0.35) continue
      this.pipe = p
      this.go('pipe')
      this.vx = this.vz = this.vy = 0
      return true
    }
    return false
  }
  private shin(c: Moves) {
    const p = this.pipe!
    const into = Math.sin(p.yaw) * c.x + Math.cos(p.yaw) * c.z
    const [nx, nz] = [-Math.sin(p.yaw), -Math.cos(p.yaw)]
    this.x = damp(this.x, p.x + nx * 0.34, 14, DT)
    this.z = damp(this.z, p.z + nz * 0.34, 14, DT)
    this.yaw = wrapAngle(this.yaw + wrapAngle(p.yaw - this.yaw) * (1 - Math.exp(-DT * 14)))
    this.vy = into > 0.2 || c.jump ? 5.4 : into < -0.2 ? -6 : -1.3
    this.y += this.vy * DT
    if (this.want < 0.08 && this.t > 0.25 && into < 0.2) {
      // Drop off backwards
      this.want = 9
      this.vx = nx * 4.5
      this.vz = nz * 4.5
      this.vy = 4
      this.pipe = null
      this.go('air')
      this.highest = this.y
      return
    }
    if (this.y > p.y1 - 1.35) {
      this.pipe = null
      this.haul(p.y1, -nx, -nz, 0.42)
      this.feat('climb')
    } else if (this.vy < 0 && this.y < p.y0) {
      this.pipe = null
      this.y = p.y0
      this.go('run')
    }
  }

  /** Runs along the wall for a moment, slowly sinking. */
  private along(c: Moves, dt: number) {
    const into = -(this.nx * c.x + this.nz * c.z)
    const f = [Math.sin(this.yaw), Math.cos(this.yaw)]
    const v = Math.max(this.top, this.speed)
    this.vx = damp(this.vx, f[0] * v - this.nx * 1.2, 9, dt)
    this.vz = damp(this.vz, f[1] * v - this.nz * 1.2, 9, dt)
    this.vy -= GRAVITY * (0.16 + this.t * 0.42) * dt
    // Still a wall there, and still wanted?
    const w = this.city
      .near(
        this.x - this.nx * 0.65 - 0.05,
        this.x - this.nx * 0.65 + 0.05,
        this.z - this.nz * 0.65 - 0.05,
        this.z - this.nz * 0.65 + 0.05,
        HIT,
      )
      .some((b) => b.y1 > this.y + 0.9 && b.y0 < this.y + 1)
    if (!w || this.t > 1.05 || into < -0.45 || (c.x === 0 && c.z === 0)) {
      this.go('air')
      this.highest = this.y
    }
  }

  private headroom() {
    return !this.city
      .near(this.x - R * 0.8, this.x + R * 0.8, this.z - R * 0.8, this.z + R * 0.8, HIT)
      .some((b) => b.y0 < this.y + TALL && b.y0 > this.y + 0.5)
  }
  /** Moves, slides along whatever is in the way, and looks for something to climb. */
  private sweep(dt: number, c: Moves, able: boolean) {
    const high = this.mood === 'slide' || this.mood === 'roll' ? 0.8 : TALL
    const was = this.y
    this.x += this.vx * dt
    this.z += this.vz * dt
    let hx = 0
    let hz = 0
    let wall: Box | null = null
    const list = this.city.near(this.x - R, this.x + R, this.z - R, this.z + R, HIT)
    for (const b of list) {
      if (b.y1 <= this.y + (this.ground ? 0.42 : 0.12) || b.y0 >= this.y + high) continue
      const dl = this.x + R - b.x0
      const dr = b.x1 - (this.x - R)
      const dd = this.z + R - b.z0
      const du = b.z1 - (this.z - R)
      const least = Math.min(dl, dr, dd, du)
      if (least <= 0) continue
      if (least === dl) {
        this.x -= dl
        hx = -1
        hz = 0
      } else if (least === dr) {
        this.x += dr
        hx = 1
        hz = 0
      } else if (least === dd) {
        this.z -= dd
        hz = -1
        hx = 0
      } else {
        this.z += du
        hz = 1
        hx = 0
      }
      wall = b
    }
    if (wall) {
      const into = -(this.vx * hx + this.vz * hz)
      const push = -(c.x * hx + c.z * hz)
      if (able && this.tryWall(wall, hx, hz, into, push, c)) return
      if (into > 0) {
        this.vx += hx * into
        this.vz += hz * into
      }
    }
    // --- Up and down ---
    this.y += this.vy * dt
    if (this.vy > 0)
      for (const b of this.city.near(
        this.x - R * 0.7,
        this.x + R * 0.7,
        this.z - R * 0.7,
        this.z + R * 0.7,
        HIT,
      ))
        if (b.y0 < this.y + high && b.y0 > was + high - 0.3) {
          this.y = b.y0 - high
          this.vy = 0
        }
    this.highest = Math.max(this.highest, this.y)
    const step = this.ground ? 0.43 : 0.12
    const { y, on } = this.city.floor(this.x, this.z, Math.max(was, this.y) + step, R * 0.55)
    if (this.ground) {
      if (this.y - y < 0.36) {
        this.y = y
        this.vy = 0
        this.highest = y
      } else {
        // Walked off an edge
        this.go('air')
        this.vy = 0
        this.highest = this.y
        this.takeOff()
      }
    } else if (this.y <= y && this.vy <= 0) this.land(y, on, c)
  }
  private land(y: number, on: Box | null, c: Moves) {
    this.y = y
    const drop = this.highest - y
    const far = Math.hypot(this.x - this.take.x, this.z - this.take.z)
    if (on?.kind === 'bounce') {
      this.vy = 11.4
      this.go('air')
      this.highest = y
      this.takeOff()
      this.feat('bounce')
      return
    }
    this.vy = 0
    if (far > 5.4 && drop < 6) this.feat('gap', far / 5)
    if (drop > 3 && (c.slide || drop < 4.2)) {
      this.go('roll')
      const v = Math.max(this.speed, this.top * 0.92)
      const k = v / Math.max(0.5, this.speed)
      this.vx *= k
      this.vz *= k
      this.feat('roll', drop)
    } else if (drop > 6.5) {
      // Too far: a hard stop, and up again
      this.daze(0.75)
      this.feat('fall', drop)
      return
    } else {
      if (drop > 4.2) {
        this.vx *= 0.45
        this.vz *= 0.45
        this.flow *= 0.5
      }
      this.go('run')
    }
    this.feat('land', clamp(drop / 4, 0.15, 1.5))
    this.highest = y
  }

  /** Vault it, climb it, run up it or run along it. True if that takes over the movement. */
  private tryWall(b: Box, hx: number, hz: number, into: number, push: number, c: Moves) {
    const head = push > 0.35
    if (head && (into > 0.8 || !this.ground)) {
      const top = this.ledge(hx, hz, b)
      const up = top - this.y
      if (top > -1e3 && up > 0.1) {
        if (up <= 1.2) {
          const thin = this.beyond(hx, hz, top)
          this.haul(thin ? top : top, -hx, -hz, thin ? 0.3 : 0.2 + up * 0.09, thin)
          this.feat(thin ? 'vault' : 'climb', thin ? 1 : 0.4)
          return true
        }
        // Higher edges need a jump first, and then hands
        if (up <= REACH && (!this.ground || c.jump) && this.vy < 6.2) {
          this.haul(top, -hx, -hz, 0.2 + up * 0.15)
          this.feat('climb')
          return true
        }
      }
    }
    if (this.ground || b.y1 < this.y + 1.2 || this.mood === 'wall' || this.mood === 'scale')
      return false
    const along = Math.abs(this.vx * hz - this.vz * hx)
    if (head && into > 1.8 && along < into * 0.9 && this.scales < 1 && this.vy > -5) {
      // Two steps straight up
      this.scales++
      this.nx = hx
      this.nz = hz
      this.vx = -hx * 0.6
      this.vz = -hz * 0.6
      this.vy = Math.max(this.vy, 7.4)
      this.yaw = Math.atan2(-hx, -hz)
      this.go('scale')
      this.feats.push({ kind: 'wall', size: 0.5 })
      return true
    }
    if (
      c.jump &&
      along > 4 &&
      this.walls < 2 &&
      this.vy > -6 &&
      b.y1 > this.y + 1.6 &&
      b.y1 - b.y0 > 1.8
    ) {
      this.walls++
      this.nx = hx
      this.nz = hz
      const s = Math.sign(this.vx * hz - this.vz * hx) || 1
      this.yaw = Math.atan2(hz * s, -hx * s)
      // The wall is on the left when its normal points right.
      this.side = -(hx * Math.cos(this.yaw) - hz * Math.sin(this.yaw)) > 0 ? 1 : -1
      this.vy = Math.max(this.vy * 0.4, 2.3)
      this.go('wall')
      this.feat('wall')
      return true
    }
    return false
  }
  /** Top of whatever stands in front, counting low walls built on top of it, or -1e9 if there is no room up there. */
  private ledge(hx: number, hz: number, b: Box) {
    const [x, z] = [this.x - hx * (R + 0.22), this.z - hz * (R + 0.22)]
    let top = b.y1
    const list = this.city.near(x - 0.12, x + 0.12, z - 0.12, z + 0.12, [])
    for (let turn = 0; turn < 3; turn++)
      for (const o of list) if (o.y0 < top + 0.3 && o.y1 > top) top = o.y1
    if (list.some((o) => o.y0 > top - 0.01 && o.y0 < top + 1.1)) return -1e9
    return top
  }
  /** Is it thin enough to go straight over? */
  private beyond(hx: number, hz: number, top: number) {
    const f = this.city.floor(this.x - hx * 1.35, this.z - hz * 1.35, top + 0.1)
    return (
      f.y < top - 0.25 &&
      !this.city
        .near(
          this.x - hx * 1.35 - 0.3,
          this.x - hx * 1.35 + 0.3,
          this.z - hz * 1.35 - 0.3,
          this.z - hz * 1.35 + 0.3,
          [],
        )
        .some((o) => o.y1 > top + 0.2 && o.y0 < top + 1.5)
    )
  }
  private haul(top: number, dx: number, dz: number, secs: number, over = false) {
    this.from = { x: this.x, y: this.y, z: this.z }
    const far = over ? 1.35 : R + 0.42
    const [x, z] = [this.x + dx * far, this.z + dz * far]
    this.to = { x, y: over ? top + 0.02 : top, z }
    this.long = secs
    this.keep = over ? Math.max(this.speed, this.top * 0.8) : Math.max(2.5, this.speed * 0.55)
    this.yaw = Math.atan2(dx, dz)
    this.vx = dx * this.keep
    this.vz = dz * this.keep
    this.vy = 0
    this.go(over ? 'vault' : 'climb')
  }
  private over(c: Moves) {
    const k = Math.min(1, this.t / this.long)
    const up =
      this.mood === 'vault'
        ? Math.sin(Math.min(1, k * 1.25) * Math.PI * 0.5)
        : Math.min(1, k * 1.45)
    const on = this.mood === 'vault' ? k : Math.max(0, (k - 0.55) / 0.45)
    this.x = this.from.x + (this.to.x - this.from.x) * on
    this.z = this.from.z + (this.to.z - this.from.z) * on
    this.y = this.from.y + (this.to.y - this.from.y) * up
    if (k < 1) return
    this.highest = this.y
    this.takeOff()
    this.coyote = 0.1
    if (this.mood === 'climb') {
      // Up onto something springy: it throws you on at once.
      const { on } = this.city.floor(this.x, this.z, this.y + 0.1)
      if (on?.kind === 'bounce') return this.land(this.y, on, c)
      return this.go('run')
    }
    // Over the wall at the edge of a roof with jump held: push off from the top of it.
    if (c.jump && this.city.floor(this.x, this.z, this.y + 0.1).y < this.y - 1.6) {
      const v = Math.max(this.speed, this.top * 0.96)
      const s = Math.max(0.1, Math.hypot(c.x, c.z))
      const k = c.x || c.z ? 0.75 : 0
      const [fx, fz] = [
        Math.sin(this.yaw) * (1 - k) + (c.x / s) * k,
        Math.cos(this.yaw) * (1 - k) + (c.z / s) * k,
      ]
      const f = Math.max(0.1, Math.hypot(fx, fz))
      this.vx = (fx / f) * v
      this.vz = (fz / f) * v
      this.vy = 6
      this.coyote = 0
      this.feat('leap')
    }
    this.go('air')
  }
}
