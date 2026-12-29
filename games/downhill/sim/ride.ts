import { clamp } from '../../../engine/core/math'
import type { Land } from '../../../engine/sim/land'
import type { Route } from '../../../engine/sim/route'
import type { Solids } from '../../../engine/sim/scatter'
import { type Controls, DT, idle, type Moment, Rider } from './rider'
import { type Level, Line, Rival } from './rival'
import type { Place } from './roads'
import { Traffic, VEHICLES, WALL } from './traffic'

const HARD = 3.4
export type Phase = 'ready' | 'riding' | 'done'
export type Mode = 'race' | 'free'
export const COUNTDOWN = 3.4
/** Seconds on the ground after a fall */
export const DAZED = 1.7
const R = 0.34

export interface Entry {
  rider: Rider
  rival: Rival | null
  /** Which character this is */
  who: number
  time: number
  place: number
}
/** Something to print on screen */
export interface Shout {
  text: string
  points: number
}

/** A whole ride with no graphics. Used by the game and, much faster, by the tests. */
export class Ride {
  phase: Phase = 'ready'
  clock = -COUNTDOWN
  readonly entries: Entry[] = []
  readonly player: Entry
  readonly line: Line
  readonly traffic: Traffic
  score = 0
  /** Points waiting in the present chain, and how many things are in it */
  chain = { points: 0, count: 0, left: 0 }
  best = { chain: 0, falls: 0, near: 0, top: 0 }
  readonly shouts: Shout[] = []
  /** Everything that happened to a rider this step, for sound and spray */
  onMoment: (e: Entry, m: Moment) => void = () => {}
  onHorn: (v: { x: number; z: number; kind: string }) => void = () => {}
  private readonly passed = new Set<number>()
  readonly land: Land
  readonly place: Place
  readonly route: Route
  readonly solids: Solids
  readonly mode: Mode

  constructor(
    land: Land,
    place: Place,
    solids: Solids,
    who: number,
    level: Level,
    mode: Mode,
    seed = 7,
  ) {
    this.land = land
    this.place = place
    this.route = land.routes[0]
    this.solids = solids
    this.mode = mode
    this.line = new Line(this.route, place.grip)
    this.traffic = new Traffic(land, this.route, place, seed, mode === 'race' ? 0.8 : 1.2)
    const others = [0, 1, 2, 3, 4, 5].filter((k) => k !== who)
    const n = mode === 'race' ? 4 : 0
    for (let k = 0; k <= n; k++) {
      const mine = k === n
      const rider = new Rider(mine ? 1 : 0.97 + ((k * 13) % 5) * 0.015)
      const slot = [-1.2, 1.2, -2.6, 2.6, 0][mine ? 4 : k]
      rider.place(land, this.route, this.route.start - 3 - (mine ? 2.6 : k * 0.8), slot)
      this.entries.push({
        rider,
        rival: mine ? null : new Rival(level, k),
        who: mine ? who : others[k],
        time: 0,
        place: k + 1,
      })
    }
    this.player = this.entries[n]
  }

  progress(e: Entry) {
    const r = this.route
    return clamp((e.rider.spot.s - r.start) / (r.finish - r.start), 0, 1)
  }

  step(input: Controls) {
    this.clock += DT
    if (this.phase === 'ready' && this.clock >= 0) this.phase = 'riding'
    const riders = this.entries.map((e) => e.rider)
    if (this.phase !== 'ready')
      this.traffic.step(
        DT,
        riders.map((r) => r.spot.s),
      )
    for (const e of this.entries) {
      let c = input
      if (e.rival) {
        e.rival.think(e.rider, this.line, this.route, riders, this.traffic, DT)
        c = e.rival.input
      }
      if (this.phase === 'ready') c = idle()
      else if (e.time) c = this.rollOut(e)
      if (this.phase !== 'ready') {
        e.rider.step(this.land, this.route, this.place.grip, c)
        this.crash(e)
      }
      if (e.rider.down && e.rider.since > DAZED) this.up(e)
      if (e.time && !e.rider.down) {
        // Past the line everyone eases to a stop.
        const k = 1 - (e.rider.speed < 7 ? 4 : 0.45) * DT
        e.rider.vx *= k
        e.rider.vz *= k
      }
      for (const m of e.rider.moments) {
        // What happens after the line no longer counts.
        if (e === this.player && !e.time) this.judge(m)
        this.onMoment(e, m)
      }
      e.rider.moments.length = 0
      if (!e.time && e.rider.spot.s >= this.route.finish) e.time = this.clock
    }
    this.jostle(riders)
    this.near()
    this.chain.left -= DT
    if (this.chain.count && (this.chain.left <= 0 || this.player.time)) this.bank()
    this.best.top = Math.max(this.best.top, this.player.rider.speed)
    if (this.player.time) this.phase = 'done'
    this.rank()
  }

  /** Past the line: stand up, slide to a stop. */
  private rollOut(e: Entry): Controls {
    const c = idle()
    const { rider } = e
    const to = this.route.at(rider.spot.s + 9, (e.place - 3) * 1.1)
    const err = Math.atan2(to.x - rider.x, to.z - rider.z) - rider.yaw
    c.steer = clamp(-Math.atan2(Math.sin(err), Math.cos(err)) * 3, -1, 1)
    c.slide = rider.speed > 6 && this.route.length - rider.spot.s < 190 - e.place * 9
    return c
  }

  private rank() {
    const order = [...this.entries].sort((a, b) =>
      a.time && b.time
        ? a.time - b.time
        : a.time
          ? -1
          : b.time
            ? 1
            : b.rider.spot.s - a.rider.spot.s,
    )
    order.forEach((e, k) => {
      e.place = k + 1
    })
  }

  // --- Hitting things ---
  private crash(e: Entry) {
    const r = e.rider
    if (r.down) return
    this.solids.near(r.x, r.z, (k) => {
      const nx = r.x - this.solids.x[k]
      const nz = r.z - this.solids.z[k]
      const d = Math.hypot(nx, nz)
      const deep = R + this.solids.r[k] - d
      if (deep > 0 && d > 1e-3) this.bounce(r, nx / d, nz / d, deep)
    })
    // The wall or railing along the edge
    const { side, i } = r.spot
    const edge = -(this.route.half + WALL)
    const { walls } = this.place
    const low = r.y - this.land.height(r.x, r.z) < 0.75
    if (walls !== 'none' && low && side < edge + R && side > edge - 1.5)
      this.bounce(r, this.route.tz[i], -this.route.tx[i], edge + R - side)
    if (walls === 'both' && low && side > -edge - R && side < 1.5 - edge)
      this.bounce(r, -this.route.tz[i], this.route.tx[i], side + edge + R)
    for (const c of this.traffic.vehicles) {
      const k = VEHICLES[c.kind]
      const dx = r.x - c.x
      const dz = r.z - c.z
      if (dx * dx + dz * dz > 40) continue
      const s = Math.sin(c.yaw)
      const q = Math.cos(c.yaw)
      const f = dx * s + dz * q
      const l = dx * q - dz * s
      const px = k.wide + R - Math.abs(l)
      const pz = k.long + R - Math.abs(f)
      if (px <= 0 || pz <= 0 || r.y - c.y > 2) continue
      const v = c.v
      if (px < pz) this.bounce(r, q * Math.sign(l), -s * Math.sign(l), px)
      else this.bounce(r, s * Math.sign(f), q * Math.sign(f), pz, s * v, q * v)
    }
    for (const a of this.traffic.animals) {
      const dx = r.x - a.x
      const dz = r.z - a.z
      const d = Math.hypot(dx, dz)
      if (d < 9) a.scared = 1
      const size = a.kind === 'cow' ? 0.72 : 0.34
      const deep = R + size - d
      if (deep > 0 && d > 1e-3 && r.y - a.y < (a.kind === 'cow' ? 1.2 : 0.6))
        this.bounce(r, dx / d, dz / d, deep, 0, 0, a.kind === 'cow' ? HARD : HARD * 2.4)
    }
  }
  /** `hard`: the closing speed that knocks a rider off, metres a second. */
  private bounce(r: Rider, nx: number, nz: number, deep: number, vx = 0, vz = 0, hard = HARD) {
    r.x += nx * deep
    r.z += nz * deep
    const into = (r.vx - vx) * nx + (r.vz - vz) * nz
    if (into >= 0) return
    const back = -into * (into < -hard ? 1.35 : 1.02)
    r.vx += nx * back
    r.vz += nz * back
    if (into < -hard) r.fall(-into)
    else {
      // A glancing touch: scrape along it.
      r.vx *= 0.985
      r.vz *= 0.985
      r.wobble = Math.min(0.95, r.wobble + 0.05)
      if (r.speed > 0.5) r.yaw = Math.atan2(r.vx, r.vz)
    }
  }
  private jostle(riders: readonly Rider[]) {
    for (let a = 0; a < riders.length; a++) {
      for (let b = a + 1; b < riders.length; b++) {
        const p = riders[a]
        const q = riders[b]
        const dx = p.x - q.x
        const dz = p.z - q.z
        const d = Math.hypot(dx, dz)
        if (d > 0.72 || d < 1e-3 || Math.abs(p.y - q.y) > 1) continue
        const push = (0.72 - d) / 2
        p.x += (dx / d) * push
        p.z += (dz / d) * push
        q.x -= (dx / d) * push
        q.z -= (dz / d) * push
        const into = ((p.vx - q.vx) * dx + (p.vz - q.vz) * dz) / d
        if (into < 0) {
          for (const [r, k] of [
            [p, -0.55],
            [q, 0.55],
          ] as const) {
            r.vx += (dx / d) * into * k
            r.vz += (dz / d) * into * k
            if (r.speed > 1 && !r.down) r.yaw = Math.atan2(r.vx, r.vz)
            r.wobble = Math.min(0.9, r.wobble - into * 0.03)
          }
        }
      }
    }
  }
  /** Back on the board, on the road, clear of whatever was hit. */
  /** Stands a rider back up in the nearest free lane. */
  up(e: Entry) {
    const { rider } = e
    const s = Math.max(this.route.start, rider.spot.s)
    const free = (side: number) =>
      this.traffic.vehicles.every((v) => Math.abs(v.s - s) > 14 || Math.abs(v.side - side) > 1.8) &&
      this.traffic.animals.every((a) => Math.abs(a.s - s) > 5 || Math.abs(a.side - side) > 1.6)
    const side = [clamp(rider.spot.side, -2, 2), 0, 2.4, -2.4, 1.2, -1.2].find(free) ?? 0
    rider.place(this.land, this.route, s, side, 6.5)
  }

  // --- Points ---
  private judge(m: Moment) {
    if (m.kind === 'fall') {
      this.chain = { points: 0, count: 0, left: 0 }
      this.best.falls++
    }
    if (m.kind === 'slide' && m.size > 0.6) this.add('Slide', Math.round(m.size * 60), 0.05)
    if (m.kind === 'trick') {
      const n = m.name!
      const text =
        n === 'grab'
          ? 'Grab'
          : n === 'kickflip'
            ? 'Kickflip'
            : n === 'shuvit'
              ? 'Shuvit'
              : `${n} spin`
      this.add(
        text,
        n === 'grab'
          ? Math.round(80 + m.size * 90)
          : n === 'kickflip'
            ? 160
            : n === 'shuvit'
              ? 140
              : 130 * m.size,
        0.14,
      )
    }
    if (m.kind === 'land' && m.size > 0.75) this.add('Big air', Math.round(m.size * 130), 0.12)
  }
  private near() {
    const r = this.player.rider
    if (r.down || r.speed < 9 || this.phase !== 'riding') return
    const check = (
      id: number,
      dx: number,
      dz: number,
      wide: number,
      long: number,
      yaw: number,
      text: string,
    ) => {
      if (this.passed.has(id)) return
      const s = Math.sin(yaw)
      const c = Math.cos(yaw)
      const f = Math.abs(dx * s + dz * c) - long
      const l = Math.abs(dx * c - dz * s) - wide
      if (f < 0.3 && l > 0 && l < 1.05) {
        this.passed.add(id)
        this.best.near++
        this.add(text, Math.round(90 + (1.05 - l) * 110), 0.2)
        r.moments.push({ kind: 'near', size: 1.05 - l })
      }
    }
    for (const v of this.traffic.vehicles) {
      const dx = r.x - v.x
      const dz = r.z - v.z
      const d = Math.hypot(dx, dz)
      if (v.up && !v.warned && d < 48 && v.s > r.spot.s) {
        v.warned = true
        this.onHorn({ x: v.x, z: v.z, kind: v.kind })
      }
      if (d < 7)
        check(
          v.id,
          dx,
          dz,
          VEHICLES[v.kind].wide,
          VEHICLES[v.kind].long,
          v.yaw,
          `Past the ${v.kind === 'auto' ? 'rickshaw' : v.kind}`,
        )
    }
    for (const a of this.traffic.animals) {
      const dx = r.x - a.x
      const dz = r.z - a.z
      if (Math.hypot(dx, dz) < 3)
        check(
          a.id,
          dx,
          dz,
          a.kind === 'cow' ? 0.5 : 0.25,
          0.9,
          this.traffic.heading(a),
          a.kind === 'cow' ? 'Holy cow' : 'Goat dodge',
        )
    }
  }
  private add(text: string, points: number, flow: number) {
    this.chain.count++
    this.chain.points += points
    this.chain.left = 3
    this.player.rider.flow = Math.min(1, this.player.rider.flow + flow)
    this.shouts.push({ text, points })
  }
  private bank() {
    const total = Math.round(this.chain.points * (1 + (this.chain.count - 1) * 0.25))
    this.score += total
    this.best.chain = Math.max(this.best.chain, total)
    this.chain = { points: 0, count: 0, left: 0 }
  }
}
export const formatTime = (t: number) => {
  const h = Math.round(t * 100)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${Math.floor(h / 6000)}:${pad(Math.floor(h / 100) % 60)}.${pad(h % 100)}`
}
