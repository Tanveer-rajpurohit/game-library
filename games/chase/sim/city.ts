import { clamp, rng, smoothstep } from '../../../engine/core/math'

export type CityId = 'delhi' | 'neon' | 'hill'
export const CITY_IDS: readonly CityId[] = ['delhi', 'neon', 'hill']
/** A solid block, lined up with the map. */
export interface Box {
  x0: number
  x1: number
  y0: number
  y1: number
  z0: number
  z1: number
  kind: 'house' | 'wall' | 'shed' | 'tank' | 'crate' | 'plank' | 'bounce' | 'edge'
  /** Which house it stands on, -1 for the street */
  on: number
}
export interface House extends Box {
  id: number
  floors: number
  /** 0 to 1, for looks */
  mix: number
}
export interface Zip {
  x0: number
  y0: number
  z0: number
  x1: number
  y1: number
  z1: number
}
/** A pipe with brackets: climb it from the street to a roof. */
export interface Pipe {
  x: number
  z: number
  y0: number
  y1: number
  /** Heading into the wall */
  yaw: number
  house: number
}
export interface Spot {
  x: number
  y: number
  z: number
  /** Heading out of the wall it is on */
  yaw: number
  house: number
}
interface Plan {
  seed: number
  size: number
  /** Street, lane and gap widths */
  gaps: readonly [number, number, number]
  lot: readonly [number, number]
  floors: readonly [number, number]
  floor: number
  /** Metres the ground rises from one side to the other */
  climb: number
  props: number
  walls: number
  zips: number
  planks: number
}
export const PLANS: Record<CityId, Plan> = {
  delhi: {
    seed: 11,
    size: 190,
    gaps: [4.4, 2.8, 1.5],
    lot: [8.5, 15],
    floors: [2, 4],
    floor: 3.1,
    climb: 0,
    props: 1,
    walls: 0.72,
    zips: 7,
    planks: 12,
  },
  neon: {
    seed: 23,
    size: 200,
    gaps: [4.8, 3.3, 2.1],
    lot: [10, 17],
    floors: [3, 7],
    floor: 3.2,
    climb: 0,
    props: 1.15,
    walls: 0.85,
    zips: 11,
    planks: 14,
  },
  hill: {
    seed: 37,
    size: 185,
    gaps: [3.5, 2.4, 1.3],
    lot: [7, 12.5],
    floors: [1, 3],
    floor: 2.9,
    climb: 46,
    props: 0.75,
    walls: 0.4,
    zips: 9,
    planks: 9,
  },
}
const CELL = 8

/** Streets, houses and everything on their roofs, made from one number. */
export class City {
  readonly id: CityId
  readonly plan: Plan
  readonly houses: House[] = []
  readonly boxes: Box[] = []
  readonly zips: Zip[] = []
  readonly pipes: Pipe[] = []
  /** Where stickers can go, and doors that people can come out of */
  readonly spots: Spot[] = []
  readonly doors: Spot[] = []
  /** For each house: which roofs can be reached from it, and the best place to jump */
  readonly links: {
    to: number
    from: readonly [number, number]
    land: readonly [number, number]
    gap: number
    cost: number
  }[][] = []
  readonly start: Spot
  readonly exit: Spot
  private readonly grid = new Map<number, Box[]>()

  constructor(id: CityId) {
    this.id = id
    const p = PLANS[id]
    this.plan = p
    const rand = rng(p.seed)
    const h = p.size / 2
    this.split(-h, h, -h, h, 0, rand)
    this.level(rand)

    for (const b of this.houses) this.furnish(b, rand)
    this.bridge(rand)
    for (const b of this.boxes) this.store(b)
    this.connect()
    this.pipe(rand)
    this.cables(rand)
    ;[this.start, this.exit] = this.ends()
  }
  /** Height of the street. */
  ground = (x: number, z: number) => {
    const p = this.plan
    if (!p.climb) return 0
    const t = clamp(z / p.size + 0.5, -0.4, 1.4)
    return smoothstep(0, 1, t) * p.climb + Math.sin(x * 0.05) * 1.2
  }

  private split(x0: number, x1: number, z0: number, z1: number, deep: number, rand: () => number) {
    const p = this.plan
    const [w, d] = [x1 - x0, z1 - z0]
    const most = p.lot[0] + rand() * (p.lot[1] - p.lot[0])
    if (w <= most && d <= most) return this.build(x0, x1, z0, z1, rand)
    const gap = p.gaps[deep < 2 ? 0 : deep < 4 ? 1 : 2] * (0.8 + rand() * 0.4)
    const across = w > d
    const long = across ? w : d
    // Too thin to cut in two: a small yard instead of a sliver of house
    if (long < p.lot[0] * 1.3) return this.build(x0, x1, z0, z1, rand)
    const at = long * (0.38 + rand() * 0.24)
    if (across) {
      this.split(x0, x0 + at - gap / 2, z0, z1, deep + 1, rand)
      this.split(x0 + at + gap / 2, x1, z0, z1, deep + 1, rand)
    } else {
      this.split(x0, x1, z0, z0 + at - gap / 2, deep + 1, rand)
      this.split(x0, x1, z0 + at + gap / 2, z1, deep + 1, rand)
    }
  }
  private build(x0: number, x1: number, z0: number, z1: number, rand: () => number) {
    const p = this.plan
    if (x1 - x0 < 4.5 || z1 - z0 < 4.5) return
    const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2]
    // Neighbours are of a height, with a surprise now and then
    const wave =
      Math.sin(x * 0.045 + p.seed) * 0.5 + Math.sin(z * 0.038 + x * 0.02 + p.seed * 2) * 0.5
    const f = clamp(
      Math.round(
        p.floors[0] + (wave * 0.5 + 0.5) * (p.floors[1] - p.floors[0]) + (rand() - 0.5) * 1.5,
      ),
      p.floors[0],
      p.floors[1],
    )
    const low = Math.min(
      this.ground(x0, z0),
      this.ground(x1, z0),
      this.ground(x0, z1),
      this.ground(x1, z1),
    )
    const mid = this.ground(x, z)
    const top = mid + f * p.floor + (rand() - 0.5) * 0.7
    const b: House = {
      x0,
      x1,
      z0,
      z1,
      y0: low - 3,
      y1: top,
      kind: 'house',
      on: -1,
      id: this.houses.length,
      floors: f,
      mix: rand(),
    }
    b.on = b.id
    this.houses.push(b)
    this.boxes.push(b)
  }
  /** Can somebody get from one roof to another in a jump? Returns the gap and the rise, or null. */
  private step(a: House, b: House) {
    const gx = Math.max(a.x0 - b.x1, b.x0 - a.x1, 0)
    const gz = Math.max(a.z0 - b.z1, b.z0 - a.z1, 0)
    const gap = Math.hypot(gx, gz)
    const up = b.y1 - a.y1
    // The higher the far side, the less of the jump is left
    const reach = up > 0 ? 5 - up * 1.2 : Math.min(6.2, 5 - up * 0.16)
    return gap > reach || up > 2.6 || up < -9.5 ? null : { gap, up }
  }
  /** Brings stray roofs to the height of a neighbour until they all hang together. */
  private level(rand: () => number) {
    const apart = (a: House, b: House) =>
      Math.hypot(Math.max(a.x0 - b.x1, b.x0 - a.x1, 0), Math.max(a.z0 - b.z1, b.z0 - a.z1, 0))
    const beside = this.houses.map((a) => this.houses.filter((b) => a !== b && apart(a, b) < 5))
    for (let turn = 0; turn < 900; turn++) {
      const seen = new Set([0])
      const open = [0]
      while (open.length) {
        const a = this.houses[open.pop()!]
        for (const b of beside[a.id])
          if (!seen.has(b.id) && this.step(a, b) && this.step(b, a)) {
            seen.add(b.id)
            open.push(b.id)
          }
      }
      if (seen.size === this.houses.length) return
      // The closest pair across the divide
      let best: [House, House] | null = null
      let least = 5
      for (const a of this.houses)
        if (seen.has(a.id))
          for (const b of beside[a.id]) {
            if (seen.has(b.id)) continue
            const g = apart(a, b) + Math.abs(a.y1 - b.y1) * 0.05
            if (g < least) {
              least = g
              best = [a, b]
            }
          }
      if (!best) return
      const [a, b] = best
      if (turn > 150) {
        // Stubborn ones: from here on roofs only ever go up, so this has to come to an end.
        const [low, high] = a.y1 < b.y1 ? [a, b] : [b, a]
        low.y1 = high.y1 - rand() * 0.3
        continue
      }
      const lowest = this.ground((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2) + 2.6
      b.y1 = Math.max(lowest, a.y1 + (rand() - 0.5) * 1.8)
      // The hillside keeps it up there: then the lower one gets another floor.
      if (!this.step(a, b) || !this.step(b, a)) a.y1 = Math.max(a.y1, b.y1 - rand() * 0.1)
    }
  }
  private box(
    b: House,
    kind: Box['kind'],
    x: number,
    z: number,
    w: number,
    high: number,
    d: number,
    up = 0,
  ) {
    const o: Box = {
      x0: x - w / 2,
      x1: x + w / 2,
      z0: z - d / 2,
      z1: z + d / 2,
      y0: b.y1 + up,
      y1: b.y1 + up + high,
      kind,
      on: b.id,
    }
    this.boxes.push(o)
    return o
  }
  /** Low walls round the edge, a stair shed with a door, tanks and clutter. */
  private furnish(b: House, rand: () => number) {
    const p = this.plan
    const T = 0.16
    const [w, d] = [b.x1 - b.x0, b.z1 - b.z0]
    const [x, z] = [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]
    const high = 0.55 + rand() * 0.35
    for (const [sx, sz, len] of [
      [1, 0, d],
      [-1, 0, d],
      [0, 1, w],
      [0, -1, w],
    ] as const) {
      if (rand() > p.walls) continue
      // Often a gap in the wall, where people step across
      const open = rand() < 0.45 ? 1.6 + rand() * 1.4 : 0
      const at = open ? (rand() - 0.5) * (len - open - 2) : 0
      const parts = open
        ? [
            [-len / 2, at - open / 2],
            [at + open / 2, len / 2],
          ]
        : [[-len / 2, len / 2]]
      for (const [a, c] of parts) {
        if (c - a < 0.6) continue
        const m = (a + c) / 2
        if (sx) this.box(b, 'wall', x + sx * (w / 2 - T / 2), z + m, T, high, c - a)
        else this.box(b, 'wall', x + m, z + sz * (d / 2 - T / 2), c - a, high, T)
      }
    }
    const taken: [number, number, number][] = []
    const place = (r: number) => {
      for (let k = 0; k < 14; k++) {
        const px = b.x0 + r + 0.7 + rand() * Math.max(0.01, w - 2 * r - 1.4)
        const pz = b.z0 + r + 0.7 + rand() * Math.max(0.01, d - 2 * r - 1.4)
        if (taken.every(([tx, tz, tr]) => Math.hypot(tx - px, tz - pz) > tr + r + 1.1)) {
          taken.push([px, pz, r])
          return [px, pz] as const
        }
      }
      return null
    }
    if (Math.min(w, d) > 7.2 && rand() < 0.75) {
      const at = place(1.6)
      if (at) {
        const s = this.box(b, 'shed', at[0], at[1], 2.3, 2.35, 2.7)
        const side = Math.floor(rand() * 4)
        const yaw = (side * Math.PI) / 2
        const out = side % 2 ? 1.15 : 1.35
        this.doors.push({
          x: at[0] + Math.sin(yaw) * (out + 0.5),
          y: b.y1,
          z: at[1] + Math.cos(yaw) * (out + 0.5),
          yaw,
          house: b.id,
        })
        const other = yaw + Math.PI / 2
        const o2 = side % 2 ? 1.35 : 1.15
        this.spots.push({
          x: at[0] + Math.sin(other) * o2,
          y: b.y1 + 1.35,
          z: at[1] + Math.cos(other) * o2,
          yaw: other,
          house: b.id,
        })
        void s
      }
    }
    const n = Math.round((1 + rand() * 2.6) * p.props * clamp((w * d) / 110, 0.5, 1.6))
    for (let k = 0; k < n; k++) {
      const big = rand() < 0.4
      const at = place(big ? 0.85 : 0.6)
      if (!at) continue
      if (big) {
        const t = this.box(b, 'tank', at[0], at[1], 1.4, 1.55 + rand() * 0.5, 1.4)
        const yaw = Math.floor(rand() * 4) * (Math.PI / 2)
        if (rand() < 0.5)
          this.spots.push({
            x: at[0] + Math.sin(yaw) * 0.7,
            y: t.y0 + 1.1,
            z: at[1] + Math.cos(yaw) * 0.7,
            yaw,
            house: b.id,
          })
      } else if (rand() < 0.16) this.box(b, 'bounce', at[0], at[1], 1.7, 0.5, 1.7)
      else
        this.box(
          b,
          'crate',
          at[0],
          at[1],
          0.8 + rand() * 0.6,
          0.55 + rand() * 0.45,
          0.8 + rand() * 0.6,
        )
    }
  }
  /** Planks over the wide streets. */
  private bridge(rand: () => number) {
    let left = this.plan.planks
    const order = [...this.houses].sort(() => rand() - 0.5)
    for (const a of order) {
      if (!left) break
      for (const b of this.houses) {
        if (b.id <= a.id || Math.abs(a.y1 - b.y1) > 0.75) continue
        const lapX = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
        const lapZ = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0)
        const gapX = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1)
        const gapZ = Math.max(a.z0, b.z0) - Math.min(a.z1, b.z1)
        const y = Math.max(a.y1, b.y1)
        if (lapX > 3 && gapZ > 2.8 && gapZ < 9) {
          const x = Math.max(a.x0, b.x0) + 1.2 + rand() * (lapX - 2.4)
          const z0 = Math.min(a.z1, b.z1)
          this.clearWay(x, z0 + gapZ / 2, 0.9, gapZ / 2 + 1.2, y)
          this.boxes.push({
            x0: x - 0.45,
            x1: x + 0.45,
            z0: z0 - 0.9,
            z1: z0 + gapZ + 0.9,
            y0: y + 0.01,
            y1: y + 0.09,
            kind: 'plank',
            on: -1,
          })
        } else if (lapZ > 3 && gapX > 2.8 && gapX < 9) {
          const z = Math.max(a.z0, b.z0) + 1.2 + rand() * (lapZ - 2.4)
          const x0 = Math.min(a.x1, b.x1)
          this.clearWay(x0 + gapX / 2, z, gapX / 2 + 1.2, 0.9, y)
          this.boxes.push({
            x0: x0 - 0.9,
            x1: x0 + gapX + 0.9,
            z0: z - 0.45,
            z1: z + 0.45,
            y0: y + 0.01,
            y1: y + 0.09,
            kind: 'plank',
            on: -1,
          })
        } else continue
        left--
        break
      }
    }
  }
  /** Takes away low walls and clutter in the way of a plank. */
  private clearWay(x: number, z: number, hx: number, hz: number, y: number) {
    for (let k = this.boxes.length - 1; k >= 0; k--) {
      const b = this.boxes[k]
      if (b.kind === 'house' || b.kind === 'shed' || b.kind === 'tank' || b.kind === 'plank')
        continue
      if (
        b.x1 > x - hx &&
        b.x0 < x + hx &&
        b.z1 > z - hz &&
        b.z0 < z + hz &&
        Math.abs(b.y0 - y) < 1.5
      )
        this.boxes.splice(k, 1)
    }
  }
  private store(b: Box) {
    for (let i = Math.floor(b.x0 / CELL); i <= Math.floor(b.x1 / CELL); i++)
      for (let j = Math.floor(b.z0 / CELL); j <= Math.floor(b.z1 / CELL); j++) {
        const k = (i + 512) * 1024 + j + 512
        const l = this.grid.get(k)
        if (l) l.push(b)
        else this.grid.set(k, [b])
      }
  }
  /** Every block that touches this square. */
  near(x0: number, x1: number, z0: number, z1: number, out: Box[] = []) {
    out.length = 0
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++)
        for (const b of this.grid.get((i + 512) * 1024 + j + 512) ?? [])
          if (b.x1 > x0 && b.x0 < x1 && b.z1 > z0 && b.z0 < z1 && !out.includes(b)) out.push(b)
    return out
  }
  /** The highest thing to stand on at a point, no higher than `from`. */
  floor(x: number, z: number, from: number, r = 0) {
    let y = this.ground(x, z)
    let on: Box | null = null
    for (const b of this.near(x - r - 0.01, x + r + 0.01, z - r - 0.01, z + r + 0.01, SCRATCH))
      if (b.y1 <= from && b.y1 > y) {
        y = b.y1
        on = b
      }
    return { y, on }
  }
  /** The house whose roof is under a point, or -1. */
  houseAt(x: number, z: number) {
    for (const b of this.near(x - 0.01, x + 0.01, z - 0.01, z + 0.01, SCRATCH))
      if (b.kind === 'house') return b.on
    return -1
  }

  /** Works out which roofs lead to which. */
  private connect() {
    for (const a of this.houses) {
      const list: (typeof this.links)[number] = []
      for (const b of this.houses) {
        if (a === b) continue
        const s = this.step(a, b)
        if (!s) continue
        const { gap, up } = s
        const mid = (p0: number, p1: number, q0: number, q1: number) => {
          const [lo, hi] = [Math.max(p0, q0), Math.min(p1, q1)]
          return lo <= hi ? [(lo + hi) / 2, (lo + hi) / 2] : p0 > q1 ? [p0, q1] : [p1, q0]
        }
        const [ax, bx] = mid(a.x0, a.x1, b.x0, b.x1)
        const [az, bz] = mid(a.z0, a.z1, b.z0, b.z1)
        const inside = (v: number, lo: number, hi: number) => clamp(v, lo + 0.9, hi - 0.9)
        list.push({
          to: b.id,
          from: [ax, az],
          land: [inside(bx, b.x0, b.x1), inside(bz, b.z0, b.z1)],
          gap,
          cost:
            Math.hypot((a.x0 + a.x1 - b.x0 - b.x1) / 2, (a.z0 + a.z1 - b.z0 - b.z1) / 2) +
            Math.max(0, up) * 3 +
            gap,
        })
      }
      this.links.push(list)
    }
  }
  private readonly yards = new Map<number, number>()
  /** Which stretch of street a point belongs to: courtyards shut in by houses are places of their own. */
  yard(x: number, z: number) {
    const S = 0.7
    const key = (i: number, j: number) => (i + 800) * 1600 + j + 800
    const [i0, j0] = [Math.round(x / S), Math.round(z / S)]
    const had = this.yards.get(key(i0, j0))
    if (had !== undefined) return had
    const most = Math.ceil((this.plan.size / 2 + 12) / S)
    const id = this.yards.size + 1
    const open = [[i0, j0]]
    this.yards.set(key(i0, j0), id)
    while (open.length) {
      const [i, j] = open.pop()!
      for (const [a, b] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const [p, q] = [i + a, j + b]
        const k = key(p, q)
        if (Math.abs(p) > most || Math.abs(q) > most || this.yards.has(k)) continue
        if (
          this.near(p * S - 0.33, p * S + 0.33, q * S - 0.33, q * S + 0.33).some(
            (o) => o.kind === 'house',
          )
        )
          continue
        this.yards.set(k, id)
        open.push([p, q])
      }
    }
    return id
  }
  /** Shortest way over the roofs, as a list of houses. Empty if there is none. */
  route(from: number, to: number, bad?: ReadonlyMap<number, number>): number[] {
    if (from < 0 || to < 0) return []
    if (from === to) return [to]
    const best = new Map([[from, 0]])
    const back = new Map<number, number>()
    const open = [from]
    const goal = this.houses[to]
    const guess = (k: number) => {
      const h = this.houses[k]
      return Math.hypot(
        (h.x0 + h.x1 - goal.x0 - goal.x1) / 2,
        (h.z0 + h.z1 - goal.z0 - goal.z1) / 2,
      )
    }
    const total = new Map([[from, guess(from)]])
    for (let turns = 0; open.length && turns < 900; turns++) {
      let at = 0
      for (let k = 1; k < open.length; k++) if (total.get(open[k])! < total.get(open[at])!) at = k
      const h = open.splice(at, 1)[0]
      if (h === to) {
        const path = [to]
        while (path[0] !== from) path.unshift(back.get(path[0])!)
        return path
      }
      for (const l of this.links[h]) {
        const c = best.get(h)! + l.cost + (bad?.get(h * 1000 + l.to) ?? 0)
        if (c >= (best.get(l.to) ?? 1e9)) continue
        best.set(l.to, c)
        back.set(l.to, h)
        total.set(l.to, c + guess(l.to))
        if (!open.includes(l.to)) open.push(l.to)
      }
    }
    return []
  }
  /** A pipe up the side of most houses, on a face with room in front. */
  private pipe(rand: () => number) {
    for (const b of this.houses) {
      const sides = [0, 1, 2, 3].sort(() => rand() - 0.5)
      for (const s of sides) {
        const yaw = (s * Math.PI) / 2
        const [nx, nz] = [Math.sin(yaw), Math.cos(yaw)]
        const f = 0.25 + rand() * 0.5
        const x = s % 2 ? (nx > 0 ? b.x1 : b.x0) + nx * 0.12 : b.x0 + (b.x1 - b.x0) * f
        const z = s % 2 ? b.z0 + (b.z1 - b.z0) * f : (nz > 0 ? b.z1 : b.z0) + nz * 0.12
        // Somebody has to be able to stand at the bottom.
        if (
          this.near(
            x + nx * 0.7 - 0.4,
            x + nx * 0.7 + 0.4,
            z + nz * 0.7 - 0.4,
            z + nz * 0.7 + 0.4,
          ).some((o) => o.kind === 'house')
        )
          continue
        this.clearWay(x, z, 0.8, 0.8, b.y1)
        this.pipes.push({ x, z, y0: this.ground(x, z), y1: b.y1, yaw: yaw + Math.PI, house: b.id })
        break
      }
    }
    // Clearing took boxes out of the list, so sort them into squares again.
    this.grid.clear()
    for (const b of this.boxes) this.store(b)
  }
  /** Long cables from high roofs down to lower ones. */
  private cables(rand: () => number) {
    let left = this.plan.zips
    const order = [...this.houses].sort((a, b) => b.y1 - a.y1 + (rand() - 0.5) * 6)
    for (const a of order) {
      if (!left) return
      let best: House | null = null
      let most = 0
      for (const b of this.houses) {
        const [dx, dz] = [(b.x0 + b.x1 - a.x0 - a.x1) / 2, (b.z0 + b.z1 - a.z0 - a.z1) / 2]
        const d = Math.hypot(dx, dz)
        const drop = a.y1 - b.y1
        if (d < 22 || d > 52 || drop < 2.2 || drop > d * 0.4) continue
        if (
          this.zips.some((q) => Math.hypot(q.x0 - (a.x0 + a.x1) / 2, q.z0 - (a.z0 + a.z1) / 2) < 24)
        )
          continue
        const z = this.cable(a, b)
        if (z && d + rand() * 14 > most) {
          most = d
          best = b
        }
      }
      if (!best) continue
      this.zips.push(this.cable(a, best)!)
      left--
    }
  }
  private cable(a: House, b: House): Zip | null {
    const [ax, az, bx, bz] = [
      (a.x0 + a.x1) / 2,
      (a.z0 + a.z1) / 2,
      (b.x0 + b.x1) / 2,
      (b.z0 + b.z1) / 2,
    ]
    const l = Math.hypot(bx - ax, bz - az)
    const [ux, uz] = [(bx - ax) / l, (bz - az) / l]
    const edge = (h: House, sx: number, sz: number) =>
      Math.min(
        Math.abs(sx) > 1e-3 ? (h.x1 - h.x0) / 2 / Math.abs(sx) : 1e9,
        Math.abs(sz) > 1e-3 ? (h.z1 - h.z0) / 2 / Math.abs(sz) : 1e9,
      )
    const s = Math.max(0, edge(a, ux, uz) - 0.7)
    const e = Math.max(0, edge(b, ux, uz) - 1.2)
    const z: Zip = {
      x0: ax + ux * s,
      z0: az + uz * s,
      y0: a.y1 + 2.5,
      x1: bx - ux * e,
      z1: bz - uz * e,
      y1: b.y1 + 2.25,
    }
    // Nothing may stand in the way of whoever hangs from it.
    const steps = Math.ceil(l / 0.25)
    for (let k = 1; k < steps; k++) {
      const t = k / steps
      const [x, y, zz] = [
        z.x0 + (z.x1 - z.x0) * t,
        z.y0 + (z.y1 - z.y0) * t - Math.sin(Math.PI * t) * l * 0.015,
        z.z0 + (z.z1 - z.z0) * t,
      ]
      for (const o of this.near(x - 0.5, x + 0.5, zz - 0.5, zz + 0.5, SCRATCH))
        if (o.y1 > y - 2.05) return null
    }
    return z
  }
  /** Start in one corner, the way out in the opposite one, on roofs that connect. */
  private ends(): [Spot, Spot] {
    const h = this.plan.size / 2
    const pick = (x: number, z: number, ok: (b: House) => boolean) => {
      const l = this.houses
        .filter(ok)
        .sort(
          (a, b) =>
            Math.hypot((a.x0 + a.x1) / 2 - x, (a.z0 + a.z1) / 2 - z) -
            Math.hypot((b.x0 + b.x1) / 2 - x, (b.z0 + b.z1) / 2 - z),
        )
      return l[0]
    }
    const spot = (b: House): Spot => {
      // The clearest corner of the roof
      let best: Spot = { x: (b.x0 + b.x1) / 2, y: b.y1, z: (b.z0 + b.z1) / 2, yaw: 0, house: b.id }
      let room = -1
      for (let i = 1; i < 8; i++)
        for (let j = 1; j < 8; j++) {
          const [x, z] = [b.x0 + ((b.x1 - b.x0) * i) / 8, b.z0 + ((b.z1 - b.z0) * j) / 8]
          let d = Math.min(x - b.x0, b.x1 - x, z - b.z0, b.z1 - z)
          for (const o of this.near(x - 4, x + 4, z - 4, z + 4, SCRATCH))
            if (o.y1 > b.y1 + 0.1)
              d = Math.min(
                d,
                Math.hypot(Math.max(o.x0 - x, 0, x - o.x1), Math.max(o.z0 - z, 0, z - o.z1)),
              )
          if (d > room) {
            room = d
            best = { x, y: b.y1, z, yaw: Math.atan2(-x, -z), house: b.id }
          }
        }
      return best
    }
    const a = pick(-h * 0.78, -h * 0.78, (b) => this.links[b.id].length > 2)
    const b = pick(
      h * 0.78,
      h * 0.78,
      (q) => this.links[q.id].length > 1 && this.route(a.id, q.id).length > 0,
    )
    return [spot(a), spot(b ?? a)]
  }
  /** Sticker places far from each other that can be reached over the roofs. */
  pickSpots(n: number, seed: number) {
    const rand = rng(seed)
    const pool = this.spots.filter(
      (s) => s.house !== this.start.house && this.route(this.start.house, s.house).length > 1,
    )
    const out: Spot[] = []
    for (let far = 62; out.length < n && far > 8; far *= 0.86)
      for (const s of [...pool].sort(() => rand() - 0.5)) {
        if (out.length >= n) break
        if (!out.includes(s) && out.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > far))
          out.push(s)
      }
    return out
  }
}
const SCRATCH: Box[] = []
