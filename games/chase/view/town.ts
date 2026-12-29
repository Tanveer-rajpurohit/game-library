import {
  ConeGeometry,
  CylinderGeometry,
  Group,
  type Mesh,
  type ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
} from 'three'
import { rng } from '../../../engine/core/math'
import { mat } from '../../downhill/view/board'
import type { Box, City, CityId, House, Spot } from '../sim/city'
import {
  Bricks,
  CLOTH,
  GLOW,
  hex,
  meshes,
  PLAIN,
  type RGB,
  ROOF,
  SIGN,
  townCast,
  townFirst,
  townMaterial,
  WALL,
} from './bricks'
import { frame, signSheet, sticker, tall, wide } from './signs'

interface Paint {
  style: number
  bay: number
  walls: readonly RGB[]
  roofs: readonly RGB[]
  trims: readonly RGB[]
  cloth: readonly RGB[]
}
const P = (...h: string[]) => h.map(hex)
const PAINT: Record<CityId, Paint> = {
  delhi: {
    style: 0,
    bay: 2.3,
    walls: P('#d8cbb0', '#cbbb9c', '#c9c3b2', '#dcd2bd', '#bfae90', '#d2c6ac', '#c4b8a6'),
    roofs: P('#b9ac95', '#a89c88', '#c2b49a'),
    trims: P('#a4977f', '#c7bda6', '#8d8270'),
    cloth: P('#e8361e', '#f4a30c', '#d81b72', '#0f8f86', '#f7f1e2', '#7b2fa8', '#2a6fd0'),
  },
  neon: {
    style: 1,
    bay: 2.4,
    walls: P('#767e88', '#646b76', '#8a8278', '#6f7788', '#5e626e', '#938579'),
    roofs: P('#5b626a', '#6a6f76', '#645d5a'),
    trims: P('#23262b', '#4d5259', '#2c3036'),
    cloth: P('#c9ced6', '#5a6a86', '#8c3a4e', '#d8c9a0'),
  },
  hill: {
    style: 2,
    bay: 2.1,
    walls: P(
      '#ff6b4a',
      '#ffb52e',
      '#ff8fb3',
      '#2fb7b0',
      '#f7e6c8',
      '#4a8fe0',
      '#f04e6b',
      '#8fd0a8',
      '#ffd98a',
      '#c87fd6',
    ),
    roofs: P('#e8956b', '#f0c9a0', '#d97f5c', '#f3dcc0'),
    trims: P('#fff3dc', '#f6d9b8', '#ffffff'),
    cloth: P('#ff3d6e', '#ffc21f', '#19b5c4', '#fff6e4', '#7a4be0', '#ff7a2f'),
  },
}
const PATCH = 44
const rod = new CylinderGeometry(1, 1, 1, 12)
const cone = new ConeGeometry(1, 1, 12)
const ball = new SphereGeometry(1, 12, 8)
/** Leaves, flowers, birds: too small for anybody to count corners */
const bud = new SphereGeometry(1, 5, 3)
const blade = new ConeGeometry(1, 1, 4, 1, true)
const dome = new SphereGeometry(1, 18, 9, 0, Math.PI * 2, 0, Math.PI * 0.5)
const ring = new TorusGeometry(1, 0.05, 4, 14)
/** A lamp that lights what is around it */
export interface Lamp {
  x: number
  y: number
  z: number
  reach: number
  colour: RGB
}
const SIDES = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
] as const

/** Turns the plain blocks of a town into houses with everything that hangs on them. */
export class Town {
  readonly group = new Group()
  readonly casts: Mesh[] = []
  readonly lamps: Lamp[] = []
  readonly material: ShaderMaterial
  /** Two meshes for each sticker: the empty frame and the sticker itself */
  private readonly marks: { empty: Mesh; full: Mesh }[] = []
  private readonly city: City
  private readonly paint: Paint
  private readonly parts = new Map<number, Bricks>()
  /** Small things, shown only close by */
  private readonly bits = new Map<number, Bricks>()
  private readonly near: { mesh: Mesh; cast: Mesh; x: number; z: number; r: number }[] = []
  private readonly first = townFirst()
  private readonly rand: () => number
  private readonly cast = townCast()

  constructor(city: City, id: CityId) {
    this.city = city
    this.paint = PAINT[id]
    this.rand = rng(city.plan.seed * 31)
    this.material = townMaterial(this.paint.style, city.plan.floor, this.paint.bay, signSheet(id))
    for (const h of city.houses) this.house(h)
    for (const b of city.boxes) if (b.kind !== 'house') this.thing(b)
    for (const p of city.pipes) this.pipe(p.x, p.z, p.y0, p.y1, p.yaw)
    for (const z of city.zips) this.zip(z)
    this.across()
    this.around()
    this.party(city.exit)
    for (const b of this.parts.values()) this.add(b)
    for (const b of this.bits.values()) this.add(b, true)
    this.parts.clear()
    this.bits.clear()
  }
  private add(b: Bricks, small = false) {
    if (!b.index.length) return null
    const g = b.build()
    const [m, c] = meshes(g, this.material, this.cast)
    // Depth first, so that walls behind walls cost next to nothing.
    const [d] = meshes(g, this.first, this.first)
    d.renderOrder = -2
    m.renderOrder = -1
    this.group.add(d, m)
    this.casts.push(c)
    if (small) {
      m.add(d)
      c.userData.skip = 6
      const { center, radius } = g.boundingSphere!
      this.near.push({ mesh: m, cast: c, x: center.x, z: center.z, r: radius })
    }
    return m
  }
  /** Hides small things that are too far away to be seen. */
  update(x: number, z: number, far: number) {
    for (const n of this.near) {
      const on = Math.hypot(n.x - x, n.z - z) < n.r + far
      n.mesh.visible = on
      if (n.cast.userData.skip !== 7) n.cast.userData.skip = on ? 6 : 15
    }
  }
  private chunk(map: Map<number, Bricks>, size: number, x: number, z: number) {
    const k = Math.floor(x / size) * 1000 + Math.floor(z / size)
    let b = map.get(k)
    if (!b) {
      b = new Bricks()
      map.set(k, b)
    }
    return b
  }
  private at(x: number, z: number) {
    return this.chunk(this.parts, PATCH, x, z)
  }
  private fine(x: number, z: number) {
    return this.chunk(this.bits, PATCH / 2, x, z)
  }
  private pick<T>(a: readonly T[]) {
    return a[Math.floor(this.rand() * a.length)]
  }

  // --- Houses ---
  private house(h: House) {
    const { city, paint, rand } = this
    const [x, z] = [(h.x0 + h.x1) / 2, (h.z0 + h.z1) / 2]
    const b = this.at(x, z)
    const seed = h.mix
    const wall = paint.walls[Math.floor(seed * 997) % paint.walls.length]
    const trim = this.pick(paint.trims)
    const foot =
      h.y1 - Math.max(1, Math.round((h.y1 - city.ground(x, z)) / city.plan.floor)) * city.plan.floor
    this.shell(b, h.x0, h.x1, h.z0, h.z1, h.y0, h.y1, foot, wall, seed)
    b.quad(
      [
        [h.x0, h.y1, h.z1],
        [h.x1, h.y1, h.z1],
        [h.x1, h.y1, h.z0],
        [h.x0, h.y1, h.z0],
      ],
      [0, 1, 0],
      this.pick(paint.roofs),
      0.1,
      ROOF,
      seed,
      [0, 0, h.x1 - h.x0, h.z1 - h.z0],
      [h.x1 - h.x0, h.z1 - h.z0],
    )
    const floors = Math.round((h.y1 - foot) / city.plan.floor)
    SIDES.forEach(([nx, nz], k) => {
      const long = nx ? h.z1 - h.z0 : h.x1 - h.x0
      const [ex, ez] = nx ? [nx > 0 ? h.x1 : h.x0, z] : [x, nz > 0 ? h.z1 : h.z0]
      const yaw = Math.atan2(nx, nz)
      // Along the wall, seen from outside: left to right
      const put = (a: number, out: number) =>
        [ex + nx * out + nz * a, ez + nz * out - nx * a] as const
      const room = this.room(ex, ez, nx, nz)
      const slab = (
        a: number,
        y: number,
        out: number,
        w: number,
        hi: number,
        d: number,
        tint: RGB,
        gloss = 0.15,
        kind = PLAIN,
      ) => {
        const [px, pz] = put(a, out)
        b.box(px, y, pz, w, hi, d, tint, gloss, yaw, kind, seed)
      }
      // The top edge sticks out a little.
      slab(0, h.y1 - 0.1, 0.05, long + 0.12, 0.2, 0.14, trim)
      if (paint.style === 1 && h.id % 3 === 0 && room > 1.2) {
        // A tube of light along the edge of the roof
        const c = NEON[h.id % 8]
        slab(0, h.y1 - 0.24, 0.13, long - 0.3, 0.045, 0.045, c, 4, GLOW)
        const [lx, lz] = put(0, 0.7)
        this.lamp(lx, h.y1 - 0.3, lz, 9, c, 0.7)
      }
      if (paint.style === 0) slab(0, h.y1 - 0.42, 0.03, long + 0.06, 0.1, 0.08, trim)
      if (room < 1.2) return
      const bays = Math.max(1, Math.floor(long / paint.bay))
      const bay = long / bays
      const wire: number[] = []
      for (let f = 0; f < floors; f++)
        for (let c = 0; c < bays; c++) {
          const a = (c + 0.5) * bay - long / 2
          const y = foot + f * city.plan.floor
          if (y < city.ground(ex, ez) - 0.5) continue
          const r = rand()
          if (f === 0) this.street(slab, put, a, y, bay, r, yaw, h, b)
          else this.window(slab, put, a, y, bay, r, yaw, b, room, h)
          if (r > 0.9) wire.push(a)
        }
      if (paint.style === 1 && (k === h.id % 4 || k === (h.id + 1) % 4) && rand() < 0.75)
        this.upright(b, put, long, foot, h, yaw, room)
      // Rain pipe at one corner
      if (rand() < 0.4)
        slab(long / 2 - 0.25, (foot + h.y1) / 2, 0.07, 0.09, h.y1 - foot, 0.09, trim, 0.3)
    })
  }
  private shell(
    b: Bricks,
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    y0: number,
    y1: number,
    foot: number,
    wall: RGB,
    seed: number,
  ) {
    const w = x1 - x0
    const d = z1 - z0
    const f = (
      a: readonly [number, number],
      c: readonly [number, number],
      n: readonly [number, number, number],
      l: number,
    ) =>
      b.quad(
        [
          [a[0], y0, a[1]],
          [c[0], y0, c[1]],
          [c[0], y1, c[1]],
          [a[0], y1, a[1]],
        ],
        n,
        wall,
        0.08,
        WALL,
        seed,
        [0, y0 - foot, l, y1 - foot],
        [l, y1 - foot],
      )
    f([x0, z1], [x1, z1], [0, 0, 1], w)
    f([x1, z0], [x0, z0], [0, 0, -1], w)
    f([x1, z1], [x1, z0], [1, 0, 0], d)
    f([x0, z0], [x0, z1], [-1, 0, 0], d)
  }
  /** How far it is to the house across, up to 6 m. */
  private room(x: number, z: number, nx: number, nz: number) {
    for (let d = 0.6; d < 6; d += 0.6) if (this.city.houseAt(x + nx * d, z + nz * d) >= 0) return d
    return 6
  }
  private street(
    slab: Slab,
    put: Put,
    a: number,
    y: number,
    bay: number,
    r: number,
    yaw: number,
    h: House,
    b: Bricks,
  ) {
    const { paint, rand } = this
    if (r > 0.62 && bay > 1.9) {
      // An awning over the shopfront
      const c = this.pick(paint.cloth)
      const other = paint.style === 2 ? hex('#fff6e4') : c
      const n = 6
      for (let k = 0; k < n; k++) {
        const w = (bay - 0.2) / n
        const [x, z] = put(a - (bay - 0.2) / 2 + (k + 0.5) * w, 0.46)
        b.shape(boxShape, mat(x, y + 2.78, z, w, 0.03, 0.98, yaw, 0.36), k % 2 ? c : other, 0.1)
      }
    } else if (r > 0.3 && bay > 1.9) {
      const [x, z] = put(a, 0.1)
      const s = wide(Math.floor(rand() * 8))
      const w = bay * 0.86
      this.board(
        b,
        x,
        y + 2.86,
        z,
        w,
        w / 2 > 0.7 ? 0.62 : w / 2,
        yaw,
        s,
        paint.style === 1 ? 2.1 : 0,
      )
      if (paint.style === 1) this.lamp(x, y + 2.7, z, 7, [0.9, 0.6, 0.4], 0.35)
    }
    if (paint.style === 2 && r < 0.12) {
      const [x, z] = put(a, 0.3)
      this.pot(b, x, y, z, 1.2)
    }
    void slab
    void h
  }
  private window(
    slab: Slab,
    put: Put,
    a: number,
    y: number,
    bay: number,
    r: number,
    yaw: number,
    b: Bricks,
    room: number,
    h: House,
  ) {
    const { paint, rand } = this
    const f = this.fine((h.x0 + h.x1) / 2, (h.z0 + h.z1) / 2)
    const trim = paint.trims[h.id % paint.trims.length]
    if (paint.style === 0) {
      // A stone shade over the window
      if (r < 0.62) slab(a, y + 2.56, 0.2, bay * 0.8, 0.07, 0.42, trim)
      if (r > 0.86 && room > 2) this.balcony(f, put, a, y, bay * 0.94, yaw, trim, true)
      else if (r > 0.72) this.cooler(f, put, a, y + 1.0, yaw)
    } else if (paint.style === 1) {
      slab(a, y + 0.7, 0.05, bay * 0.86, 0.06, 0.12, trim, 0.4)
      if (r > 0.78) this.cooler(f, put, a + bay * 0.2, y + 0.42, yaw)
      else if (r > 0.66 && room > 2)
        this.balcony(f, put, a, y, bay * 0.94, yaw, hex('#50555d'), false)
      else if (r > 0.55 && room > 2.2) {
        const [x, z] = put(a, 0.12)
        const k = Math.floor(rand() * 8)
        this.board(b, x, y + 1.6, z, bay * 0.9, bay * 0.45, yaw, wide(k), 3.2)
        this.lamp(x, y + 1.6, z, 9, NEON[k], 0.8)
      }
    } else {
      slab(a, y + 0.78, 0.09, bay * 0.62, 0.08, 0.2, paint.trims[0])
      if (r > 0.7) {
        // Flowers on the sill
        slab(a, y + 0.9, 0.16, bay * 0.5, 0.17, 0.2, hex('#c8553a'))
        for (let k = 0; k < 7; k++) {
          const [x, z] = put(a + (k - 3) * bay * 0.075, 0.16 + rand() * 0.08)
          const s = 0.075 + rand() * 0.05
          f.shape(
            bud,
            mat(x, y + 1.03 + rand() * 0.08, z, s, s, s),
            k % 2 ? this.pick(paint.cloth) : hex('#3f9a4a'),
            0.05,
          )
        }
      } else if (r > 0.6 && room > 2)
        this.balcony(f, put, a, y, bay * 0.94, yaw, paint.trims[0], true)
    }
  }
  private balcony(
    b: Bricks,
    put: Put,
    a: number,
    y: number,
    w: number,
    yaw: number,
    tint: RGB,
    solid: boolean,
  ) {
    const deep = 0.8
    const slab = (
      q: number,
      up: number,
      out: number,
      sw: number,
      sh: number,
      sd: number,
      t: RGB,
      g = 0.2,
    ) => {
      const [x, z] = put(q, out)
      b.box(x, y + up, z, sw, sh, sd, t, g, yaw)
    }
    slab(a, 0.02, deep / 2, w, 0.12, deep, tint)
    const iron = solid ? hex('#23323a') : tint
    slab(a, 1.0, deep - 0.03, w, 0.05, 0.05, iron, 0.4)
    for (const s of [-1, 1]) slab(a + (s * w) / 2, 1.0, deep / 2, 0.05, 0.05, deep, iron, 0.4)
    const n = Math.round(w / 0.19)
    for (let k = 0; k <= n; k++)
      slab(a - w / 2 + (k / n) * w, 0.52, deep - 0.03, 0.022, 0.94, 0.022, iron, 0.4)
    if (this.rand() < 0.55) {
      // Washing over the rail
      const c = this.pick(this.paint.cloth)
      const q = a + (this.rand() - 0.5) * w * 0.4
      const [x0, z0] = put(q - 0.35, deep + 0.03)
      const [x1, z1] = put(q + 0.35, deep + 0.03)
      this.sheet(b, [x0, y + 1.03, z0], [x1, y + 1.03, z1], 0.85, c)
    }
  }
  private cooler(b: Bricks, put: Put, a: number, y: number, yaw: number) {
    const [x, z] = put(a, 0.24)
    const c = this.paint.style === 0 ? hex('#b8b2a2') : hex('#80868c')
    b.box(x, y, z, 0.8, 0.56, 0.36, c, 0.35, yaw)
    const [fx, fz] = put(a - 0.12, 0.43)
    b.shape(ring, mat(fx, y, fz, 0.2, 0.2, 0.2, yaw), hex('#2b2e31'), 0.4)
    b.shape(rod, mat(fx, y, fz, 0.19, 0.02, 0.19, yaw, Math.PI / 2), hex('#1c1e20'), 0.3)
  }
  private board(
    b: Bricks,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    yaw: number,
    uv: readonly [number, number, number, number],
    glow: number,
    seed = this.rand(),
  ) {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)]
    const o = 0.045
    const p = (a: number, q: number, e: number) =>
      [x + a * w * 0.5 * c + e * s, y + q * h * 0.5, z - a * w * 0.5 * s + e * c] as const
    b.box(x, y, z, w + 0.06, h + 0.06, 0.07, hex('#26242a'), 0.4, yaw)
    b.quad(
      [p(-1, -1, o), p(1, -1, o), p(1, 1, o), p(-1, 1, o)],
      [s, 0, c],
      [1, 1, 1],
      glow,
      SIGN,
      seed,
      uv,
    )
  }
  /** A sign standing out from the wall, read from along the street. */
  private upright(
    b: Bricks,
    put: Put,
    long: number,
    foot: number,
    h: House,
    yaw: number,
    room: number,
  ) {
    if (room < 3) return
    const high = Math.min(6.4, (h.y1 - foot) * 0.62)
    const w = high / 3
    const k = Math.floor(this.rand() * 8)
    const [x, z] = put(long / 2 - 0.5, 0.25 + w / 2)
    const y = h.y1 - high / 2 - 0.9
    const g = 3.6
    const seed = this.rand()
    for (const t of [Math.PI / 2, -Math.PI / 2])
      this.board(b, x, y, z, w, high, yaw + t, tall(k), g, seed)
    for (const q of [-0.4, 0.4]) {
      const [wx, wz] = put(long / 2 - 0.5, 0)
      b.bar([wx, y + q * high, wz], [x, y + q * high, z], 0.03, hex('#22252a'))
    }
    this.lamp(x, y, z, 15, NEON[k], 1.7)
  }
  private lamp(x: number, y: number, z: number, reach: number, c: RGB, k: number) {
    this.lamps.push({ x, y, z, reach, colour: [c[0] * k, c[1] * k, c[2] * k] })
  }
  private sheet(
    b: Bricks,
    a: readonly [number, number, number],
    c: readonly [number, number, number],
    h: number,
    tint: RGB,
  ) {
    const n = [c[2] - a[2], 0, a[0] - c[0]]
    const l = Math.hypot(n[0], n[2]) || 1
    const rows = 3
    const seed = this.rand()
    for (let k = 0; k < rows; k++) {
      const [t, u] = [k / rows, (k + 1) / rows]
      b.quad(
        [
          [a[0], a[1] - u * h, a[2]],
          [c[0], c[1] - u * h, c[2]],
          [c[0], c[1] - t * h, c[2]],
          [a[0], a[1] - t * h, a[2]],
        ],
        [-n[0] / l, 0, -n[2] / l],
        tint,
        0.05,
        CLOTH,
        seed,
        [0, 1 - u, 1, 1 - t],
      )
    }
  }
  private pot(b: Bricks, x: number, y: number, z: number, k = 1) {
    b = this.fine(x, z)
    b.shape(rod, mat(x, y + 0.17 * k, z, 0.17 * k, 0.34 * k, 0.17 * k), hex('#b8522f'), 0.1)
    const green = this.paint.style === 0 ? hex('#5a7a3a') : hex('#2f9a52')
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9
      b.shape(
        blade,
        mat(
          x + Math.sin(a) * 0.1 * k,
          y + (0.55 + (i % 3) * 0.08) * k,
          z + Math.cos(a) * 0.1 * k,
          0.05 * k,
          0.55 * k,
          0.05 * k,
          a,
          0.42,
        ),
        green,
        0.1,
      )
    }
  }

  // --- What stands on the roofs ---
  private thing(o: Box) {
    const [x, z] = [(o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2]
    const [w, h, d] = [o.x1 - o.x0, o.y1 - o.y0, o.z1 - o.z0]
    const y = (o.y0 + o.y1) / 2
    const b = this.at(x, z)
    const { paint, rand } = this
    const house = this.city.houses[o.on]
    const wall = house
      ? paint.walls[Math.floor(house.mix * 997) % paint.walls.length]
      : paint.walls[0]
    const trim = house ? paint.trims[house.id % paint.trims.length] : paint.trims[0]
    if (o.kind === 'wall') {
      b.box(x, y, z, w, h, d, wall, 0.08)
      b.box(x, o.y1 - 0.03, z, w + 0.07, 0.07, d + 0.07, trim, 0.1)
    } else if (o.kind === 'shed') {
      b.box(x, y, z, w, h, d, wall, 0.08)
      b.box(x, o.y1 - 0.05, z, w + 0.24, 0.11, d + 0.24, trim, 0.1)
      const door = this.city.doors.find(
        (q) => Math.abs(q.x - x) < 2.2 && Math.abs(q.z - z) < 2.2 && q.house === o.on,
      )
      if (door)
        this.door(
          b,
          x,
          o.y0,
          z,
          door.yaw,
          door.yaw % Math.PI > 0.1 && door.yaw % Math.PI < 3 ? w / 2 : d / 2,
        )
      const r = rand()
      if (paint.style === 1) {
        if (r > 0.25) {
          // A lit sign on legs, up on the shed
          const k = Math.floor(rand() * 8)
          const yaw = Math.floor(rand() * 4) * (Math.PI / 2)
          const wide_ = 2.7
          for (const s of [-1, 1])
            b.box(
              x + Math.cos(yaw) * s * 1.1,
              o.y1 + 0.35,
              z - Math.sin(yaw) * s * 1.1,
              0.07,
              0.7,
              0.07,
              hex('#23262a'),
              0.4,
            )
          for (const t of [0, Math.PI])
            this.board(b, x, o.y1 + 1.35, z, wide_, wide_ / 2, yaw + t, wide(k), 3.4)
          this.lamp(x, o.y1 + 1.4, z, 16, NEON[k], 1.9)
        }
      } else if (r > 0.55) this.dish(b, x + w * 0.2, o.y1, z)
    } else if (o.kind === 'tank') this.tank(b, x, z, o)
    else if (o.kind === 'crate') this.clutter(b, x, z, o, rand())
    else if (o.kind === 'bounce') this.springy(b, x, z, o)
    else if (o.kind === 'plank') {
      const wood = hex(paint.style === 1 ? '#6a5a4a' : '#a8794a')
      const n = 3
      const along = w > d
      for (let k = 0; k < n; k++) {
        const s = ((k + 0.5) / n - 0.5) * (along ? d : w)
        b.box(
          x + (along ? 0 : s),
          y,
          z + (along ? s : 0),
          along ? w + (k % 2) * 0.2 : w / n - 0.02,
          h,
          along ? d / n - 0.02 : d + (k % 2) * 0.2,
          wood,
          0.12,
        )
      }
    }
  }
  private door(b: Bricks, x: number, y: number, z: number, yaw: number, out: number) {
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)]
    const p = (o: number) => [x + s * (out + o), z + c * (out + o)] as const
    const [fx, fz] = p(0.02)
    b.box(fx, y + 1.02, fz, 1.06, 2.04, 0.06, this.paint.trims[0], 0.1, yaw)
    const [dx, dz] = p(0.05)
    const tint =
      this.paint.style === 0
        ? hex('#2f6f86')
        : this.paint.style === 1
          ? hex('#59626b')
          : hex('#0c6f9a')
    b.box(dx, y + 0.98, dz, 0.86, 1.94, 0.05, tint, 0.4, yaw)
    b.box(
      dx + c * 0.32 + s * 0.05,
      y + 1,
      dz - s * 0.32 + c * 0.05,
      0.05,
      0.16,
      0.05,
      hex('#d8c27a'),
      0.8,
      yaw,
    )
    if (this.paint.style === 1) {
      const [lx, lz] = p(0.1)
      b.box(lx, y + 2.16, lz, 0.6, 0.12, 0.1, [1, 0.72, 0.42], 5, yaw, GLOW)
      this.lamp(lx + s * 0.3, y + 2.1, lz + c * 0.3, 7, [1, 0.62, 0.32], 1.1)
    }
  }
  private dish(b: Bricks, x: number, y: number, z: number) {
    b = this.fine(x, z)
    const a = 2.4 + this.rand() * 0.6
    b.bar([x, y, z], [x, y + 0.7, z], 0.03, hex('#7c7c78'))
    b.shape(dome, mat(x, y + 0.85, z, 0.52, 0.16, 0.52, a, 1.05), hex('#d5d2c6'), 0.35)
    const [s, c] = [Math.sin(a), Math.cos(a)]
    b.bar([x, y + 0.85, z], [x - s * 0.45, y + 1.05, z - c * 0.45], 0.012, hex('#7c7c78'))
  }
  private tank(b: Bricks, x: number, z: number, o: Box) {
    const h = o.y1 - o.y0
    const s = this.paint.style
    if (s === 1) {
      // A big cooling unit with a fan on top
      b.box(x, o.y0 + h / 2 + 0.06, z, 1.34, h - 0.12, 1.34, hex('#6c7278'), 0.45)
      for (let k = 0; k < 7; k++)
        b.box(x, o.y0 + 0.3 + (k * (h - 0.5)) / 7, z, 1.38, 0.05, 1.38, hex('#3a3e43'), 0.3)
      b.shape(ring, mat(x, o.y1 - 0.01, z, 0.52, 0.52, 0.8, 0, Math.PI / 2), hex('#25282c'), 0.4)
      b.shape(rod, mat(x, o.y1 - 0.03, z, 0.5, 0.04, 0.5), hex('#15171a'), 0.4)
      return
    }
    const c =
      s === 0
        ? this.pick(P('#26262a', '#26262a', '#d8d2c0'))
        : this.pick(P('#1f7fd0', '#fff3dc', '#27303a'))
    for (const [i, j] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ])
      b.box(
        x + i * 0.5,
        o.y0 + 0.2,
        z + j * 0.5,
        0.2,
        0.4,
        0.2,
        s === 0 ? hex('#9c5a40') : hex('#fff3dc'),
        0.05,
      )
    b.box(x, o.y0 + 0.43, z, 1.36, 0.07, 1.36, this.paint.trims[0], 0.05)
    const body = h - 0.72
    b.shape(rod, mat(x, o.y0 + 0.47 + body / 2, z, 0.63, body, 0.63), c, 0.45)
    for (let k = 0; k < 4; k++)
      b.shape(
        ring,
        mat(x, o.y0 + 0.55 + (k * body) / 3.6, z, 0.64, 0.64, 0.7, 0, Math.PI / 2),
        c,
        0.45,
      )
    b.shape(dome, mat(x, o.y0 + 0.47 + body, z, 0.63, 0.2, 0.63), c, 0.45)
    b.shape(rod, mat(x, o.y1 - 0.05, z, 0.2, 0.08, 0.2), c, 0.45)
    b.bar([x + 0.6, o.y0 + 0.5, z], [x + 0.6, o.y0, z], 0.03, hex('#8c8c88'), 0.5)
  }
  private clutter(b: Bricks, x: number, z: number, o: Box, r: number) {
    b = this.fine(x, z)
    const [w, h, d] = [o.x1 - o.x0, o.y1 - o.y0, o.z1 - o.z0]
    const s = this.paint.style
    if (r < 0.34) {
      // A crate of slats
      const wood = hex(s === 1 ? '#54483c' : '#b88650')
      b.box(
        x,
        o.y0 + h / 2,
        z,
        w - 0.08,
        h - 0.04,
        d - 0.08,
        [wood[0] * 0.45, wood[1] * 0.45, wood[2] * 0.45],
        0.1,
      )
      const n = Math.max(2, Math.round(h / 0.2))
      for (let k = 0; k < n; k++)
        b.box(x, o.y0 + ((k + 0.5) * h) / n, z, w, h / n - 0.05, d, wood, 0.1)
      for (const [i, j] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ])
        b.box(
          x + i * (w / 2 - 0.03),
          o.y0 + h / 2,
          z + j * (d / 2 - 0.03),
          0.09,
          h,
          0.09,
          wood,
          0.1,
        )
      b.box(x, o.y1 - 0.02, z, w, 0.04, d, wood, 0.1)
      if (s === 0 && r < 0.12)
        for (let k = 0; k < 3; k++)
          this.bird(b, x + (k - 1) * 0.28, o.y1, z + (this.rand() - 0.5) * 0.4)
    } else if (r < 0.62) {
      if (s === 1) {
        // Duct and vent
        b.box(x, o.y0 + h * 0.4, z, w, h * 0.8, d, hex('#747a80'), 0.5)
        b.box(x, o.y1 - 0.05, z, w * 0.7, 0.1, d * 0.7, hex('#3c4045'), 0.4)
        for (let k = 0; k < 5; k++)
          b.box(x, o.y0 + 0.12 + k * h * 0.14, z, w + 0.02, 0.02, d + 0.02, hex('#3c4045'), 0.4)
      } else {
        // A bed of plants
        const box = s === 0 ? hex('#a86a48') : hex('#e2583e')
        b.box(x, o.y0 + h * 0.3, z, w, h * 0.6, d, box, 0.1)
        const n = 10
        for (let k = 0; k < n; k++) {
          const [px, pz] = [x + (this.rand() - 0.5) * w * 0.8, z + (this.rand() - 0.5) * d * 0.8]
          const g = s === 0 ? hex('#6b8a3c') : hex('#2fa05a')
          b.shape(bud, mat(px, o.y0 + h * 0.72, pz, 0.15, 0.19, 0.15), g, 0.05)
          if (k % 2)
            b.shape(
              bud,
              mat(px, o.y0 + h * 0.95, pz, 0.07, 0.07, 0.07),
              this.pick(this.paint.cloth),
              0.05,
            )
        }
      }
    } else if (r < 0.82) {
      // Sacks, piled up
      const c = s === 1 ? hex('#25324a') : hex('#cbb487')
      for (const [i, j, k] of [
        [-0.24, 0, 0],
        [0.24, 0.05, 0],
        [0, -0.05, 1],
      ])
        b.shape(
          ball,
          mat(x + i * w, o.y0 + (0.27 + k * 0.42) * h, z + j * d, w * 0.36, h * 0.3, d * 0.42, i),
          c,
          0.08,
        )
    } else {
      // Chairs have been here since summer: a low table with things on it
      const c = s === 1 ? hex('#8c2f3a') : this.pick(this.paint.cloth)
      b.box(x, o.y1 - 0.04, z, w, 0.07, d, c, 0.3)
      for (const [i, j] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ])
        b.box(
          x + i * (w / 2 - 0.06),
          (o.y0 + o.y1) / 2,
          z + j * (d / 2 - 0.06),
          0.06,
          h,
          0.06,
          c,
          0.3,
        )
      b.shape(rod, mat(x + 0.12, o.y1 + 0.06, z, 0.04, 0.12, 0.04), hex('#e8e2d2'), 0.5)
      b.shape(rod, mat(x - 0.1, o.y1 + 0.1, z + 0.08, 0.06, 0.2, 0.06), hex('#c89a4a'), 0.7)
    }
  }
  private bird(b: Bricks, x: number, y: number, z: number) {
    b = this.fine(x, z)
    const a = this.rand() * 6
    const c = this.pick(P('#6d6f78', '#d9d4c8', '#4a4c55'))
    b.shape(bud, mat(x, y + 0.1, z, 0.055, 0.06, 0.1, a, -0.3), c, 0.2)
    b.shape(
      bud,
      mat(x + Math.sin(a) * 0.08, y + 0.19, z + Math.cos(a) * 0.08, 0.032, 0.036, 0.036),
      c,
      0.2,
    )
  }
  /** Something soft that throws you up: mattresses, a trampoline, cushions. */
  private springy(b: Bricks, x: number, z: number, o: Box) {
    const s = this.paint.style
    if (s === 1) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2
        b.box(
          x + Math.sin(a) * 0.76,
          o.y0 + 0.22,
          z + Math.cos(a) * 0.76,
          0.05,
          0.44,
          0.05,
          hex('#aab0b8'),
          0.6,
        )
      }
      b.shape(
        ring,
        mat(x, o.y1 - 0.05, z, 0.8, 0.8, 1.6, 0, Math.PI / 2),
        [0.1, 0.85, 1],
        2.2,
        GLOW,
      )
      b.shape(rod, mat(x, o.y1 - 0.06, z, 0.77, 0.03, 0.77), hex('#14161a'), 0.2)
      this.lamp(x, o.y1 + 0.2, z, 5, [0.1, 0.8, 1], 0.9)
      return
    }
    const c = s === 0 ? P('#d81b72', '#f4a30c', '#0f8f86') : P('#ff3d6e', '#19b5c4', '#ffc21f')
    for (let k = 0; k < 3; k++) {
      const y = o.y0 + 0.08 + k * 0.165
      const t = (this.rand() - 0.5) * 0.16
      b.box(x, y, z, 1.6, 0.15, 1.6, c[k], 0.05, t)
      for (const e of [-0.4, 0, 0.4]) b.box(x + e, y, z, 0.03, 0.156, 1.61, hex('#fff6e4'), 0.05, t)
    }
  }
  private pipe(x: number, z: number, y0: number, y1: number, yaw: number) {
    const b = this.at(x, z)
    const c =
      this.paint.style === 0
        ? hex('#c43a22')
        : this.paint.style === 1
          ? hex('#d8a020')
          : hex('#1668c7')
    const [s, k] = [Math.sin(yaw), Math.cos(yaw)]
    const [px, pz] = [x - s * 0.12, z - k * 0.12]
    b.shape(rod, mat(px, (y0 + y1) / 2 + 0.2, pz, 0.065, y1 - y0 + 0.4, 0.065), c, 0.45)
    for (let y = y0 + 0.5; y < y1; y += 0.95)
      b.box(px + s * 0.04, y, pz + k * 0.04, 0.34, 0.07, 0.12, c, 0.4, yaw)
  }
  private zip(q: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }) {
    const n = 12
    const l = Math.hypot(q.x1 - q.x0, q.z1 - q.z0, q.y1 - q.y0)
    const p = (t: number) =>
      [
        q.x0 + (q.x1 - q.x0) * t,
        q.y0 + (q.y1 - q.y0) * t - Math.sin(Math.PI * t) * l * 0.015,
        q.z0 + (q.z1 - q.z0) * t,
      ] as const
    const c =
      this.paint.style === 0
        ? hex('#e8361e')
        : this.paint.style === 1
          ? ([1, 0.35, 0.1] as const)
          : hex('#7a4be0')
    for (let k = 0; k < n; k++) {
      const a = p(k / n)
      this.at(a[0], a[2]).bar(
        a,
        p((k + 1) / n),
        0.022,
        c,
        this.paint.style === 1 ? 1.6 : 0.4,
        this.paint.style === 1 ? GLOW : PLAIN,
      )
    }
    // A post at each end, striped so it is seen from far away
    for (const [x, y, z, d] of [
      [q.x0, q.y0, q.z0, 3],
      [q.x1, q.y1, q.z1, 2.4],
    ]) {
      const b = this.at(x, z)
      for (let k = 0; k < 6; k++)
        b.shape(
          rod,
          mat(x, y - d + ((k + 0.5) * d) / 6, z, 0.07, d / 6, 0.07),
          k % 2 ? c : hex('#fff6e4'),
          0.4,
        )
      b.shape(ball, mat(x, y + 0.05, z, 0.12, 0.12, 0.12), c, 0.5)
    }
  }

  /** Between the houses: wires, washing, bunting. */
  private across() {
    const { city, paint, rand } = this
    let n = paint.style === 1 ? 70 : 80
    for (let k = 0; k < 900 && n > 0; k++) {
      const a = city.houses[Math.floor(rand() * city.houses.length)]
      const l = this.pick(city.links[a.id])
      if (!l || l.gap < 1.4) continue
      const h = city.houses[l.to]
      const [dx, dz] = [l.land[0] - l.from[0], l.land[1] - l.from[1]]
      const straight = Math.abs(dx) > Math.abs(dz)
      const shift = (rand() - 0.5) * 5
      const low = Math.min(a.y1, h.y1)
      const y = low - 1.1 - rand() * 2.4
      const x0 = straight
        ? l.from[0]
        : Math.min(a.x1 - 0.3, Math.max(a.x0 + 0.3, l.from[0] + shift))
      const z0 = straight
        ? Math.min(a.z1 - 0.3, Math.max(a.z0 + 0.3, l.from[1] + shift))
        : l.from[1]
      const x1 = straight ? x0 + Math.sign(dx) * l.gap : x0
      const z1 = straight ? z0 : z0 + Math.sign(dz) * l.gap
      if (city.houseAt((x0 + x1) / 2, (z0 + z1) / 2) >= 0) continue
      n--
      const b = this.fine(x0, z0)
      const wire = hex('#2a2a2e')
      const kind = rand()
      const sag = l.gap * 0.06
      const p = (t: number) =>
        [x0 + (x1 - x0) * t, y - Math.sin(Math.PI * t) * sag, z0 + (z1 - z0) * t] as const
      for (let i = 0; i < 6; i++) b.bar(p(i / 6), p((i + 1) / 6), 0.012, wire, 0.2)
      if (kind < 0.45) {
        // Washing
        const m = Math.floor(l.gap / 0.75)
        for (let i = 0; i < m; i++) {
          if (rand() < 0.2) continue
          const t = (i + 0.18) / m
          const u = (i + 0.82) / m
          this.sheet(b, p(t), p(u), 0.6 + rand() * 0.6, this.pick(paint.cloth))
        }
      } else if (paint.style === 2 || (paint.style === 0 && kind < 0.75)) {
        const m = Math.floor(l.gap / 0.34)
        for (let i = 0; i < m; i++)
          this.sheet(
            b,
            p((i + 0.08) / m),
            p((i + 0.92) / m),
            0.34,
            paint.cloth[i % paint.cloth.length],
          )
      } else if (paint.style === 1 && kind < 0.8) {
        const m = Math.floor(l.gap / 0.7)
        for (let i = 0; i < m; i++) {
          const q = p((i + 0.5) / m)
          b.shape(ball, mat(q[0], q[1] - 0.2, q[2], 0.13, 0.17, 0.13), [1, 0.24, 0.1], 2.6, GLOW)
        }
        const q = p(0.5)
        this.lamp(q[0], q[1] - 0.4, q[2], 7, [1, 0.3, 0.12], 0.8)
      } else
        for (const o of [0.16, 0.3])
          for (let i = 0; i < 6; i++)
            b.bar(
              [p(i / 6)[0], p(i / 6)[1] - o * (1 + Math.sin((i / 6) * 3) * 0.4), p(i / 6)[2]],
              [
                p((i + 1) / 6)[0],
                p((i + 1) / 6)[1] - o * (1 + Math.sin(((i + 1) / 6) * 3) * 0.4),
                p((i + 1) / 6)[2],
              ],
              0.01,
              wire,
              0.2,
            )
    }
  }
  /** The rest of the town, further than anybody can run. */
  private around() {
    const { city, paint, rand } = this
    const half = city.plan.size / 2
    const reach = paint.style === 1 ? 330 : 300
    const g = 17
    const b = { near: new Map<number, Bricks>() }
    const put = (x: number, z: number) => {
      const k = Math.round((Math.atan2(x, z) / Math.PI) * 6)
      let o = b.near.get(k)
      if (!o) {
        o = new Bricks()
        b.near.set(k, o)
      }
      return o
    }
    for (let i = -Math.ceil(reach / g); i <= Math.ceil(reach / g); i++)
      for (let j = -Math.ceil(reach / g); j <= Math.ceil(reach / g); j++) {
        const [x, z] = [i * g + (rand() - 0.5) * 2, j * g + (rand() - 0.5) * 2]
        const out = Math.max(Math.abs(x), Math.abs(z)) - half
        if (out < g * 0.5 + 5 || Math.hypot(x, z) > reach) continue
        const low = city.ground(x, z)
        if (paint.style === 2 && z < -half - 26) continue
        const [w, d] = [g * (0.68 + rand() * 0.2), g * (0.68 + rand() * 0.2)]
        let floors =
          city.plan.floors[0] + Math.floor(rand() * (city.plan.floors[1] - city.plan.floors[0] + 1))
        if (paint.style === 1) floors += Math.floor(rand() ** 3 * out * 0.16)
        const h = floors * city.plan.floor
        const wall = this.pick(paint.walls)
        const o = put(x, z)
        const seed = rand()
        this.shell(o, x - w / 2, x + w / 2, z - d / 2, z + d / 2, low - 5, low + h, low, wall, seed)
        o.quad(
          [
            [x - w / 2, low + h, z + d / 2],
            [x + w / 2, low + h, z + d / 2],
            [x + w / 2, low + h, z - d / 2],
            [x - w / 2, low + h, z - d / 2],
          ],
          [0, 1, 0],
          this.pick(paint.roofs),
          0.1,
          ROOF,
          seed,
          [0, 0, w, d],
          [w, d],
        )
        o.box(x, low + h + 0.25, z + d / 2 - 0.1, w, 0.5, 0.2, wall)
        o.box(x + w / 2 - 0.1, low + h + 0.25, z, 0.2, 0.5, d, wall)
        if (rand() < 0.6)
          o.box(
            x + (rand() - 0.5) * w * 0.5,
            low + h + 1.1,
            z + (rand() - 0.5) * d * 0.5,
            2.3,
            2.2,
            2.6,
            wall,
          )
        if (paint.style === 1 && rand() < 0.3) {
          const k = Math.floor(rand() * 8)
          const yaw = Math.atan2(-x, -z)
          const s = 3 + rand() * 4
          this.board(o, x * 0.985, low + h + s * 0.3 + 0.8, z * 0.985, s, s / 2, yaw, wide(k), 3.4)
        }
        if (paint.style === 0 && rand() < 0.035) this.mosque(o, x, low + h, z)
      }
    for (const o of b.near.values()) this.add(o)
  }
  /** Onion domes and slim towers over the old town */
  private mosque(b: Bricks, x: number, y: number, z: number) {
    const stone = hex('#e6dcc8')
    const red = hex('#a8583e')
    b.box(x, y + 2.5, z, 11, 5, 11, red, 0.05)
    b.box(x, y + 5.1, z, 11.6, 0.4, 11.6, stone, 0.05)
    for (const [dx, r] of [
      [0, 3],
      [-4, 1.7],
      [4, 1.7],
    ]) {
      b.shape(rod, mat(x + dx, y + 5.3 + r * 0.25, z, r * 0.86, r * 0.6, r * 0.86), stone, 0.1)
      b.shape(ball, mat(x + dx, y + 5.3 + r * 1.05, z, r, r * 1.02, r), stone, 0.2)
      b.shape(cone, mat(x + dx, y + 5.3 + r * 2.2, z, r * 0.3, r * 0.8, r * 0.3), stone, 0.2)
      b.shape(rod, mat(x + dx, y + 5.3 + r * 2.75, z, 0.06, r * 0.6, 0.06), hex('#d8a83a'), 0.8)
    }
    for (const s of [-1, 1]) {
      b.shape(rod, mat(x + s * 6.6, y + 7, z + 4.8, 0.85, 17, 0.85), red, 0.05)
      for (const h of [4, 9, 14.5])
        b.shape(rod, mat(x + s * 6.6, y + h, z + 4.8, 1.3, 0.35, 1.3), stone, 0.05)
      b.shape(ball, mat(x + s * 6.6, y + 16.6, z + 4.8, 1.05, 1.2, 1.05), stone, 0.2)
    }
  }
  /** The end of the run: music, lights and friends. */
  private party(e: Spot) {
    const b = this.at(e.x, e.z)
    const h = this.city.houses[e.house]
    const [x, z] = [e.x, e.z]
    const lit = this.paint.style === 1 ? 3 : 1.6
    const bulbs = P('#ff3d6e', '#ffc21f', '#19b5c4', '#7be04b', '#b06bff')
    const posts = [
      [h.x0 + 0.5, h.z0 + 0.5],
      [h.x1 - 0.5, h.z0 + 0.5],
      [h.x1 - 0.5, h.z1 - 0.5],
      [h.x0 + 0.5, h.z1 - 0.5],
    ]
    posts.forEach(([px, pz], k) => {
      b.box(px, h.y1 + 1.6, pz, 0.08, 3.2, 0.08, hex('#3a2f2a'), 0.2)
      const [qx, qz] = posts[(k + 1) % 4]
      const n = 12
      for (let i = 0; i < n; i++) {
        const p = (t: number) =>
          [
            px + (qx - px) * t,
            h.y1 + 3.15 - Math.sin(Math.PI * t) * 0.55,
            pz + (qz - pz) * t,
          ] as const
        b.bar(p(i / n), p((i + 1) / n), 0.01, hex('#2a2a2e'))
        const q = p((i + 0.5) / n)
        b.shape(ball, mat(q[0], q[1] - 0.08, q[2], 0.07, 0.09, 0.07), bulbs[(i + k) % 5], lit, GLOW)
      }
      this.lamp((px + qx) / 2, h.y1 + 2.7, (pz + qz) / 2, 9, bulbs[k], 1.1)
    })
    // Loudspeakers
    for (const s of [-1, 1]) {
      const [px, pz] = [x + s * 1.9, z + 0.4]
      if (px < h.x0 + 0.5 || px > h.x1 - 0.5) continue
      b.box(px, h.y1 + 0.75, pz, 0.7, 1.5, 0.6, hex('#1c1a20'), 0.2)
      for (const [y, r] of [
        [0.45, 0.26],
        [1.05, 0.18],
      ])
        for (const f of [-1, 1]) {
          b.shape(
            rod,
            mat(px, h.y1 + y, pz + f * 0.3, r, 0.03, r, 0, Math.PI / 2),
            hex('#4a4652'),
            0.5,
          )
          b.shape(
            ball,
            mat(px, h.y1 + y, pz + f * 0.31, r * 0.4, r * 0.4, 0.05),
            hex('#d81b72'),
            0.5,
          )
        }
    }
  }

  // --- Stickers ---
  stickers(spots: readonly Spot[]) {
    this.clearStickers()
    spots.forEach((s, k) => {
      const make = (
        uv: readonly [number, number, number, number],
        size: number,
        glow: number,
        out: number,
      ) => {
        const b = new Bricks()
        const [c, q] = [Math.cos(s.yaw), Math.sin(s.yaw)]
        const p = (a: number, e: number) =>
          [
            s.x + (a * size * c) / 2 + q * out,
            s.y + (e * size) / 2,
            s.z - (a * size * q) / 2 + c * out,
          ] as const
        b.quad([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], [q, 0, c], [1, 1, 1], glow, SIGN, 0, uv)
        const [m] = meshes(b.build(), this.material, this.cast)
        this.group.add(m)
        return m
      }
      const lit = this.paint.style === 1
      const full = make(sticker(k), 1.15, lit ? 0.5 : 0, 0.05)
      full.visible = false
      this.marks.push({ empty: make(frame(), 1.05, lit ? 2.6 : 0.35, 0.04), full })
    })
  }
  stuck(k: number, done: boolean) {
    const m = this.marks[k]
    if (!m) return
    m.empty.visible = !done
    m.full.visible = done
  }
  private clearStickers() {
    for (const m of this.marks)
      for (const o of [m.empty, m.full]) {
        this.group.remove(o)
        o.geometry.dispose()
      }
    this.marks.length = 0
  }
  dispose() {
    this.clearStickers()
    for (const m of this.group.children as Mesh[]) m.geometry.dispose()
    this.near.length = 0
    this.material.uniforms.uSigns.value.dispose()
    this.material.dispose()
    this.cast.dispose()
    this.first.dispose()
  }
}
type Put = (a: number, out: number) => readonly [number, number]
type Slab = (
  a: number,
  y: number,
  out: number,
  w: number,
  hi: number,
  d: number,
  tint: RGB,
  gloss?: number,
  kind?: number,
) => void
/** Light of the eight neon signs, in the order of the sheet */
const NEON: readonly RGB[] = P(
  '#ff3d8b',
  '#ffd23e',
  '#39d5ff',
  '#ff7a2f',
  '#b06bff',
  '#ff4545',
  '#3dffb0',
  '#ffe9a8',
)
const boxShape = (() => {
  const g = new CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1)
  g.rotateY(Math.PI / 4)
  return g
})()
