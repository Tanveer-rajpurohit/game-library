import { clamp, wrapAngle } from '../../../engine/core/math'
import type { City } from './city'
import { type Runner, still } from './runner'

/** Finds its way over the roofs to a place, with the same moves as anyone else. */
export class Pathfinder {
  readonly me: Runner
  readonly moves = still()
  private path: number[] = []
  private look = 0
  private stuck = 0
  private last = { x: 0, z: 0 }
  private shake = 0
  /** Where the jump under way should come down */
  private aim: readonly [number, number] | null = null
  /** The jump last tried, and what each failed one now costs */
  private tried = -1
  private was = -1
  /** The way on being worked at, and for how long */
  private working = -1
  private spent = 0
  /** Which way round something in the way, and for how much longer */
  private round = 0
  private hold = 0
  private readonly bad = new Map<number, number>()
  /** Seconds left of stepping back for a run-up */
  private back = 0
  private readonly rand: () => number

  constructor(me: Runner, rand: () => number) {
    this.me = me
    this.rand = rand
  }
  /** `x, y, z`: where to go. Uses `me.moves`. */
  step(city: City, to: { x: number; y: number; z: number }, dt: number) {
    const { me, moves: c } = this
    c.x = c.z = 0
    c.jump = c.slide = false
    if (me.mood === 'zip' || me.mood === 'daze') return c
    this.look -= dt
    const here = city.houseAt(me.x, me.z)
    let goal = city.houseAt(to.x, to.z)
    if (goal < 0 && to.y > city.ground(to.x, to.z) + 1.5) {
      // On a plank, a pipe or in the air between two roofs: make for the roof next to it.
      let near = 6
      for (const h of city.houses) {
        const d = Math.hypot(
          Math.max(h.x0 - to.x, to.x - h.x1, 0),
          Math.max(h.z0 - to.z, to.z - h.z1, 0),
        )
        if (d < near) {
          near = d
          goal = h.id
        }
      }
    }

    const roof = here >= 0 && me.y > city.houses[here].y1 - 0.3
    const upThere =
      goal >= 0 &&
      (to.y > city.houses[goal].y1 - 0.6 ||
        (city.houseAt(to.x, to.z) < 0 && to.y > city.ground(to.x, to.z) + 1.5))
    let [tx, tz] = [to.x, to.z]
    if (me.mood === 'pipe') {
      c.x = Math.sin(me.pipe!.yaw)
      c.z = Math.cos(me.pipe!.yaw)
      return c
    }
    // Thrown up by a springy roof: choose again
    if (me.vy > 9) this.aim = null
    // On top of the wall at the edge is not there yet.
    if (me.ground && (here >= 0 || me.t > 0.5)) {
      this.aim = null
      if (here >= 0 && here !== this.was) {
        // Each pass over the same jump makes it dearer, so nobody goes round in circles.
        const key = this.was * 1000 + here
        if (this.was >= 0) this.bad.set(key, (this.bad.get(key) ?? 0) + 3)
        this.was = here
      }
      if (this.tried >= 0 && here !== Math.floor(this.tried / 1000)) {
        // Came down somewhere else than planned: that one is not worth trying again soon.
        if (here !== this.tried % 1000)
          this.bad.set(this.tried, (this.bad.get(this.tried) ?? 0) + 25)
        this.tried = -1
      }
    }
    let edge = 99
    let leap = false
    if (this.aim) {
      // In the air: stay with the jump
      ;[tx, tz] = this.aim
    } else if (roof) {
      if (this.look <= 0 || !this.path.includes(here)) {
        this.look = 0.5 + this.rand() * 0.3
        this.path = upThere ? city.route(here, goal, this.bad) : []
      }
      const k = this.path.indexOf(here)
      const next = this.path[k + 1]
      if (next !== undefined) {
        const key = here * 1000 + next
        this.spent = key === this.working ? this.spent + dt : 0
        this.working = key
        if (this.spent > 4) {
          this.bad.set(key, (this.bad.get(key) ?? 0) + 25)
          this.look = this.spent = 0
        }
        const l = city.links[here].find((q) => q.to === next)!
        // Run at the edge from a step back, straight across.
        const [ex, ez] = l.from
        const [dx, dz] = [l.land[0] - ex, l.land[1] - ez]
        const d = Math.hypot(dx, dz) || 1
        const [lx, lz] = [me.x - ex, me.z - ez]
        const off = Math.abs(lx * (dz / d) - lz * (dx / d))
        edge = Math.max(0, -(lx * (dx / d) + lz * (dz / d)))
        if (off > 0.7 && edge < 2.2) {
          tx = ex - (dx / d) * 2.6
          tz = ez - (dz / d) * 2.6
          const h = city.houses[here]
          tx = clamp(tx, h.x0 + 0.7, h.x1 - 0.7)
          tz = clamp(tz, h.z0 + 0.7, h.z1 - 0.7)
        } else {
          ;[tx, tz] = l.land
          if (edge < 2.4 && this.back <= 0) {
            this.aim = l.land
            this.tried = here * 1000 + next
          }
          this.back -= dt
          const hard = l.gap > 1.1 || city.houses[next].y1 > city.houses[here].y1 + 1.1
          if (hard && edge < 1.4 && me.speed < 4.6 && me.ground && this.back < -0.8)
            this.back = 0.75
          if (this.back > 0) {
            const h = city.houses[here]
            // As long a run-up as there is room for
            for (const long of [5, 3.6, 2.4]) {
              tx = clamp(ex - (dx / d) * long, h.x0 + 0.6, h.x1 - 0.6)
              tz = clamp(ez - (dz / d) * long, h.z0 + 0.6, h.z1 - 0.6)
              const [mx, mz] = [(tx + ex) / 2, (tz + ez) / 2]
              const shut = (x: number, z: number) =>
                city
                  .near(x - 0.4, x + 0.4, z - 0.4, z + 0.4)
                  .some((o) => o.y1 > me.y + 1.2 && o.y0 < me.y + 1)
              if (!shut(tx, tz) && !shut(mx, mz)) break
            }
          }
          leap =
            this.back <= 0 && (l.gap > 0.35 || city.houses[next].y1 > city.houses[here].y1 + 1.1)
        }
      }
    } else if (here < 0 && me.ground && me.y > city.ground(me.x, me.z) + 1.5) {
      // Between two roofs, on a plank: on to whichever is better placed
      let best = 1e9
      for (const h of city.houses) {
        if (Math.abs(h.y1 - me.y) > 1) continue
        const [px, pz] = [clamp(me.x, h.x0 + 0.8, h.x1 - 0.8), clamp(me.z, h.z0 + 0.8, h.z1 - 0.8)]
        const near = Math.hypot(px - me.x, pz - me.z)
        const d = near * 3 + Math.hypot(px - to.x, pz - to.z)
        if (near < 9 && d < best) {
          best = d
          tx = px
          tz = pz
        }
      }
    } else if (upThere && me.y < to.y - 2 && (me.mood === 'run' || me.mood === 'slide')) {
      // Down in the street: to the pipe that saves the most walking
      let best = 1e9
      const yard = city.yard(me.x, me.z)
      for (const p of city.pipes) {
        if (city.yard(p.x - Math.sin(p.yaw) * 0.5, p.z - Math.cos(p.yaw) * 0.5) !== yard) continue
        const d = Math.hypot(p.x - me.x, p.z - me.z) + Math.hypot(p.x - to.x, p.z - to.z) * 0.6
        if (d < best) {
          best = d
          tx = p.x - Math.sin(p.yaw) * 0.42
          tz = p.z - Math.cos(p.yaw) * 0.42
        }
      }
      const near = Math.hypot(tx - me.x, tz - me.z)
      if (near < 0.75) {
        const p = city.pipes.reduce((a, b) =>
          Math.hypot(a.x - me.x, a.z - me.z) < Math.hypot(b.x - me.x, b.z - me.z) ? a : b,
        )
        c.x = Math.sin(p.yaw)
        c.z = Math.cos(p.yaw)
        c.jump = Math.floor(me.t * 12) % 2 === 0
        return c
      }
      const way = this.street(city, tx, tz)
      if (way) [tx, tz] = way
    }
    const [dx, dz] = [tx - me.x, tz - me.z]
    const d = Math.hypot(dx, dz)
    if (d > 0.25) {
      let a = Math.atan2(dx, dz)
      // Walk round what cannot be climbed
      if (me.ground) a = this.dodge(city, a, dt)
      c.x = Math.sin(a)
      c.z = Math.cos(a)
    }
    if (leap && me.ground && edge < 0.75 + me.speed * 0.02) {
      c.jump = true
    }
    if (!me.ground && me.vy > -9) c.jump = true
    // Not getting anywhere: try a hop and a step aside.
    this.stuck += dt
    if (this.stuck > 0.7) {
      const moved = Math.hypot(me.x - this.last.x, me.z - this.last.z)
      this.last = { x: me.x, z: me.z }
      this.stuck = 0
      if (moved < 0.8 && d > 1) this.shake = 0.5
    }
    if (this.shake > 0) {
      this.shake -= dt
      const a = Math.atan2(c.x, c.z) + 1.1 * (this.rand() < 0.02 ? -1 : 1)
      c.x = Math.sin(a)
      c.z = Math.cos(a)
      c.jump = this.shake > 0.25
    }
    return c
  }
  private dodge(city: City, a: number, dt: number) {
    const { me } = this
    const free = (h: number) => {
      for (const d of [0.7, 1.4]) {
        const [x, z] = [me.x + Math.sin(h) * d, me.z + Math.cos(h) * d]
        if (
          city
            .near(x - 0.3, x + 0.3, z - 0.3, z + 0.3)
            .some((b) => b.y1 > me.y + 1.25 && b.y0 < me.y + 1.5)
        )
          return false
      }
      return true
    }
    this.hold -= dt
    if (free(a) && (this.hold < 0 || !this.round)) return a
    // Once round one side, stay with that side.
    if (this.hold > 0) {
      for (const k of [0.4, 0.8, 1.2, 1.57, 2, 2.4])
        if (free(a + k * this.round)) return a + k * this.round
    }

    for (const k of [0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.57, -1.57, 2, -2])
      if (free(a + k)) {
        this.round = Math.sign(k)
        this.hold = 0.45
        return a + k
      }
    return a
  }
  /** Streets are found with a small flood over a coarse grid. */
  private streetPath: [number, number][] = []
  private streetFor = { x: 1e9, z: 1e9 }
  private street(city: City, x: number, z: number): readonly [number, number] | null {
    const { me } = this
    if (Math.hypot(x - this.streetFor.x, z - this.streetFor.z) > 2 || this.look <= 0) {
      this.look = 1.5
      this.streetFor = { x, z }
      this.streetPath = flood(city, me.x, me.z, x, z)
    }
    while (
      this.streetPath.length > 1 &&
      Math.hypot(this.streetPath[0][0] - me.x, this.streetPath[0][1] - me.z) < 1.1
    )
      this.streetPath.shift()
    // The last step is off the grid: straight to the place itself.
    return this.streetPath.length > 1 ? this.streetPath[0] : null
  }
}
/** Breadth first through the lanes, one square a metre and a bit. */
function flood(city: City, x0: number, z0: number, x1: number, z1: number) {
  const S = 1.1
  const key = (i: number, j: number) => (i + 500) * 1000 + j + 500
  const [i0, j0, i1, j1] = [x0, z0, x1, z1].map((v) => Math.round(v / S))
  const from = new Map([[key(i0, j0), -1]])
  let open: [number, number][] = [[i0, j0]]
  const shut = (i: number, j: number) =>
    city
      .near(i * S - 0.36, i * S + 0.36, j * S - 0.36, j * S + 0.36)
      .some((b) => b.kind === 'house')
  let end: [number, number] | null = null
  let best = 1e9
  for (let r = 0; r < 260 && open.length; r++) {
    const next: [number, number][] = []
    for (const [i, j] of open) {
      const d = Math.hypot(i - i1, j - j1)
      if (d < best) {
        best = d
        end = [i, j]
      }
      if (d < 1.1) {
        next.length = 0
        r = 1e9
        break
      }
      for (const [a, b] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const k = key(i + a, j + b)
        if (from.has(k) || shut(i + a, j + b)) continue
        from.set(k, key(i, j))
        next.push([i + a, j + b])
      }
    }
    open = next
  }
  const out: [number, number][] = []
  if (!end) return out
  for (let k = key(...end); k !== -1 && k !== undefined; k = from.get(k)!)
    out.unshift([(Math.floor(k / 1000) - 500) * S, ((k % 1000) - 500) * S])
  // Every third step is enough to follow, and looks less like a grid
  return out.filter((_, k) => k % 2 === 1 || k === out.length - 1)
}
export const facing = (a: Runner, b: { x: number; z: number }) =>
  wrapAngle(Math.atan2(b.x - a.x, b.z - a.z) - a.yaw)
