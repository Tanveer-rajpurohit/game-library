import {
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  Mesh,
  SphereGeometry,
} from 'three'
import { rng } from '../../../engine/core/math'
import type { Look } from '../../../engine/world/look'
import { castMaterial, Hard, hardMaterial, mat } from '../../downhill/view/board'
import { ISLANDS, type Island, island } from '../sim/world'

type RGB = readonly [number, number, number]
const box = new BoxGeometry(1, 1, 1)
const rod = new CylinderGeometry(1, 1, 1, 9)
const ball = new SphereGeometry(1, 14, 10)
const rock = new IcosahedronGeometry(1, 1)
const WOOD: RGB = [0.16, 0.1, 0.055]
const PALE: RGB = [0.36, 0.25, 0.15]
const DARK: RGB = [0.05, 0.032, 0.02]
/** A pitched roof: 1 wide, 1 high, 1 long, open below */
const roof = (() => {
  const g = new BufferGeometry()
  const p = [
    -0.5, 0, -0.5, 0, 1, -0.5, 0, 1, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, 0, 1, 0.5, 0, 1,
    -0.5,
  ]
  const n = [
    -0.9, 0.45, 0, -0.9, 0.45, 0, -0.9, 0.45, 0, -0.9, 0.45, 0, 0.9, 0.45, 0, 0.9, 0.45, 0, 0.9,
    0.45, 0, 0.9, 0.45, 0,
  ]
  g.setAttribute('position', new Float32BufferAttribute(p, 3))
  g.setAttribute('normal', new Float32BufferAttribute(n, 3))
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
  return g
})()

export function rowboat(h: Hard, x: number, y: number, z: number, yaw: number) {
  const s = Math.sin(yaw)
  const c = Math.cos(yaw)
  const put = (
    g: BufferGeometry,
    l: number,
    u: number,
    f: number,
    sx: number,
    sy: number,
    sz: number,
    tint: RGB,
    roll = 0,
    turn = 0,
  ) =>
    h.add(
      g,
      mat(x + l * c + f * s, y + u, z - l * s + f * c, sx, sy, sz, yaw + turn, 0, roll),
      tint,
      0.25,
    )
  for (const w of [-1, 1]) {
    put(box, w * 0.62, 0.3, -0.3, 0.05, 0.55, 2.7, WOOD, w * -0.35)
    put(box, w * 0.36, 0.33, 1.5, 0.05, 0.5, 1.25, WOOD, w * -0.3, w * -0.5)
    put(box, w * 0.7, 0.57, -0.3, 0.09, 0.05, 2.75, DARK, 0)
    put(rod, w * 0.95, 0.62, -0.1, 0.022, 2.1, 0.022, PALE, w * 1.35)
  }
  put(box, 0, 0.06, 0.1, 0.8, 0.06, 3.2, WOOD)
  put(box, 0, 0.32, -1.66, 1.15, 0.5, 0.05, WOOD)
  for (const f of [-1, 0, 0.9]) put(box, 0, 0.38, f, 1.15, 0.045, 0.26, PALE)
}

/** Houses, jetties, crosses and lights: everything people built. */
export class Isles {
  readonly group = new Group()
  readonly casts: Mesh[] = []
  private readonly crosses = new Map<string, Mesh>()
  private readonly boat: Mesh
  private readonly boatCast: Mesh
  private readonly chest: Mesh

  constructor(ground: (x: number, z: number) => number, look: Look) {
    const m = hardMaterial({ age: 0.35, dust: look.dirt.colour })
    const cm = castMaterial()
    const add = (h: Hard) => {
      const g = h.build()
      g.computeBoundingSphere()
      const o = new Mesh(g, m)
      const c = new Mesh(g, cm)
      this.group.add(o)
      this.casts.push(c)
      return [o, c] as const
    }
    for (const i of ISLANDS) {
      if (i.kind === 'port') add(this.port(i, ground))
      if (i.kind === 'boss') add(this.skull(i, ground))
      if (i.dig) {
        const h = new Hard()
        const [x, z] = [i.x + i.dig[0], i.z + i.dig[1]]
        const red: RGB = [0.62, 0.035, 0.02]
        for (const a of [0.6, -0.95])
          h.add(box, mat(x, ground(x, z) + 0.06, z, 0.42, 0.1, 2.9, a), red, 0.15)
        // A palm-log marker with a rag on it, so that the place can be seen from the beach
        h.add(rod, mat(x + 1.9, ground(x + 1.9, z) + 1.1, z, 0.06, 3, 0.06, 0, 0.06), PALE, 0.1)
        h.add(
          box,
          mat(x + 1.9, ground(x + 1.9, z) + 2.3, z + 0.42, 0.02, 0.42, 0.75, 0.1, 0.12),
          red,
          0.05,
        )
        this.crosses.set(i.id, add(h)[0])
      }
    }
    // The castaway's camp
    const g = island('gull')
    const camp = new Hard()
    const [cx, cz] = [g.x - 10, g.z + 8]
    for (let k = 0; k < 7; k++)
      camp.add(
        rock,
        mat(
          cx + Math.sin(k * 0.9) * 0.55,
          ground(cx, cz) + 0.06,
          cz + Math.cos(k * 0.9) * 0.55,
          0.16,
          0.13,
          0.16,
          k,
        ),
        [0.15, 0.14, 0.13],
        0.1,
      )
    camp.add(ball, mat(cx, ground(cx, cz) + 0.12, cz, 0.24, 0.16, 0.24), [1, 0.35, 0.06], 5)
    camp.add(
      roof,
      mat(cx - 3.4, ground(cx - 3.4, cz) + 0.1, cz + 1, 2.6, 1.6, 3),
      [0.45, 0.4, 0.3],
      0.05,
    )
    add(camp)
    const b = new Hard()
    rowboat(b, 0, 0, 0, 0)
    const [bo, bc] = add(b)
    this.boat = bo
    this.boatCast = bc
    const t = new Hard()
    t.add(box, mat(0, 0.24, 0, 0.95, 0.46, 0.6), [0.17, 0.09, 0.04], 0.3)
    for (const x of [-0.36, 0, 0.36])
      t.add(box, mat(x, 0.25, 0, 0.07, 0.5, 0.63), [0.5, 0.34, 0.1], 0.85)
    t.add(rod, mat(0, 0.62, -0.34, 0.3, 0.95, 0.3, 0, 0, Math.PI / 2), [0.17, 0.09, 0.04], 0.3)
    for (let k = 0; k < 26; k++)
      t.add(
        ball,
        mat(
          Math.sin(k * 2.4) * 0.35,
          0.48 + (k % 3) * 0.035,
          Math.cos(k * 1.7) * 0.2,
          0.06,
          0.02,
          0.06,
          0,
          k,
        ),
        [0.9, 0.6, 0.12],
        0.95,
      )
    this.chest = add(t)[0]
    this.boat.visible = this.chest.visible = false
    this.boatCast.visible = false
  }
  private port(i: Island, ground: (x: number, z: number) => number) {
    const h = new Hard()
    const rand = rng(i.id.length * 19 + 3)
    const l = Math.hypot(i.x, i.z)
    const [fx, fz] = [-i.x / l, -i.z / l]
    // f runs out to sea, s along the shore
    const at = (f: number, s: number) => [i.x + fx * f - fz * s, i.z + fz * f + fx * s] as const
    const yaw = Math.atan2(fx, fz)
    let shore = i.r * 0.5
    while (ground(...at(shore, 0)) > 0.8 && shore < i.r * 1.6) shore += 1
    // Jetties on posts, with barrels, crates and lamps
    for (const s of [0, 26]) {
      const long = s ? 26 : 44
      for (let k = 0; k < long; k += 0.55) {
        const [x, z] = at(shore - 7 + k, s)
        h.add(
          box,
          mat(x, 1.55 + (rand() - 0.5) * 0.03, z, 4.2, 0.09, 0.5, yaw + (rand() - 0.5) * 0.03),
          rand() < 0.5 ? PALE : [0.29, 0.2, 0.12],
          0.12,
        )
      }
      for (let k = 0; k <= long; k += 5.5)
        for (const w of [-1.9, 1.9]) {
          const [x, z] = at(shore - 7 + k, s + w)
          h.add(rod, mat(x, -1.7, z, 0.17, 8, 0.17), DARK, 0.2)
        }
      for (let k = 0; k < 7; k++) {
        const [x, z] = at(shore - 4 + rand() * (long - 8), s + (rand() < 0.5 ? -1.4 : 1.4))
        if (rand() < 0.5) h.add(rod, mat(x, 2.03, z, 0.32, 0.85, 0.32), WOOD, 0.2)
        else h.add(box, mat(x, 1.98, z, 0.75, 0.75, 0.75, rand()), PALE, 0.1)
      }
      const [x, z] = at(shore - 7 + long - 0.5, s + 1.7)
      h.add(rod, mat(x, 3.1, z, 0.06, 3.1, 0.06), DARK, 0.2)
      h.add(box, mat(x, 4.7, z, 0.34, 0.42, 0.34), [1, 0.62, 0.22], 4)
    }
    for (const s of [-13, 14]) {
      const [x, z] = at(shore + 5, s)
      rowboat(h, x, -0.05, z, yaw + s * 0.05)
    }
    // Houses climb the hill in crooked rows
    const walls: RGB[] = [
      [0.62, 0.55, 0.43],
      [0.55, 0.36, 0.22],
      [0.42, 0.5, 0.47],
      [0.64, 0.6, 0.52],
      [0.52, 0.42, 0.24],
    ]
    const tops: RGB[] = [
      [0.36, 0.1, 0.05],
      [0.28, 0.12, 0.07],
      [0.2, 0.15, 0.1],
    ]
    for (let row = 0; row < 5; row++)
      for (let k = -4; k <= 4; k++) {
        const s = k * 15 + (rand() - 0.5) * 6 + (row % 2) * 7
        const [x, z] = at(shore - 15 - row * 15 + (rand() - 0.5) * 4, s)
        const y = ground(x, z)
        if (y < 1.2 || (Math.abs(s) < 5 && row < 1)) continue
        const dy = Math.max(
          ...[-4, 4].map((e) => Math.abs(ground(x + e, z) - y)),
          ...[-4, 4].map((e) => Math.abs(ground(x, z + e) - y)),
        )
        if (dy > 3.2 || rand() < 0.16) continue
        const w = 5 + rand() * 3
        const d = 5.5 + rand() * 3
        const tall = 3 + (rand() < 0.45 ? 2.7 : 0)
        const a = yaw + (rand() - 0.5) * 0.35
        const [q, c] = [Math.sin(a), Math.cos(a)]
        const wall = walls[Math.floor(rand() * walls.length)]
        const top = tops[Math.floor(rand() * tops.length)]
        const put = (
          g: BufferGeometry,
          lx: number,
          u: number,
          f: number,
          sx: number,
          sy: number,
          sz: number,
          tint: RGB,
          gloss = 0.1,
        ) =>
          h.add(g, mat(x + lx * c + f * q, y + u, z - lx * q + f * c, sx, sy, sz, a), tint, gloss)
        put(box, 0, tall / 2 - 1.6, 0, w, tall + 3.2, d, wall)
        put(roof, 0, tall - 0.05, 0, w + 1, w * 0.42, d + 0.9, top)
        // Gable ends
        for (const e of [-1, 1])
          for (let t = 0; t < 5; t++)
            put(
              box,
              0,
              tall + (t + 0.5) * w * 0.07,
              e * (d / 2 - 0.06),
              w * (1 - (t + 0.5) / 5.6),
              w * 0.075,
              0.12,
              wall,
            )
        put(box, w * 0.28, tall + w * 0.3, -d * 0.2, 0.7, 1.9, 0.7, [0.3, 0.24, 0.2])
        put(box, 0, 1.05, d / 2 + 0.03, 1.1, 2.1, 0.08, DARK, 0.2)
        for (let f = 0; f < (tall > 4 ? 2 : 1); f++)
          for (const lx of [-w * 0.32, w * 0.32]) {
            const lit = rand() < 0.35
            put(
              box,
              lx,
              1.7 + f * 2.7,
              d / 2 + 0.03,
              0.85,
              1,
              0.07,
              lit ? [1, 0.6, 0.24] : [0.04, 0.05, 0.06],
              lit ? 1.6 : 0.8,
            )
            for (const e of [-1, 1])
              put(box, lx + e * 0.62, 1.7 + f * 2.7, d / 2 + 0.06, 0.34, 1.08, 0.05, top)
          }
      }
    // A lighthouse on the point, or a windmill's cousin
    const [lx, lz] = at(shore - 12, i.r * 0.52)
    const y = Math.max(0.5, ground(lx, lz))
    for (let k = 0; k < 7; k++)
      h.add(
        rod,
        mat(lx, y + 1 + k * 2.4, lz, 2.6 - k * 0.2, 2.42, 2.6 - k * 0.2),
        k % 2 ? [0.45, 0.06, 0.035] : [0.68, 0.64, 0.56],
        0.12,
      )
    h.add(rod, mat(lx, y + 18.6, lz, 1.2, 1.9, 1.2), [1, 0.68, 0.28], 5)
    h.add(rod, mat(lx, y + 17.6, lz, 1.9, 0.18, 1.9), DARK, 0.2)
    h.add(
      new ConeGeometry(1, 1, 12),
      mat(lx, y + 20.4, lz, 1.75, 1.9, 1.75),
      [0.3, 0.05, 0.03],
      0.2,
    )
    return h
  }
  /** Two hollow eyes and broken teeth, cut from black rock. */
  private skull(i: Island, ground: (x: number, z: number) => number) {
    const h = new Hard()
    const a = Math.atan2(-i.x, -i.z)
    const [s, c] = [Math.sin(a), Math.cos(a)]
    const y = ground(i.x, i.z) - 8
    const stone: RGB = [0.13, 0.125, 0.12]
    const put = (
      g: BufferGeometry,
      l: number,
      u: number,
      f: number,
      sx: number,
      sy: number,
      sz: number,
      tint: RGB,
      gloss = 0.1,
    ) => h.add(g, mat(i.x + l * c + f * s, y + u, i.z - l * s + f * c, sx, sy, sz, a), tint, gloss)
    const big = new IcosahedronGeometry(1, 3)
    put(big, 0, 30, 0, 27, 30, 26, stone)
    put(big, 0, 8, 13, 17, 14, 15, stone)
    for (const w of [-1, 1]) {
      put(big, w * 10, 31, 21, 6.4, 7, 6, [0.004, 0.005, 0.005])
      put(ball, w * 10, 31, 25.5, 1.5, 1.5, 1.5, [0.2, 0.95, 0.6], 5)
      put(big, w * 17, 21, 14, 7, 5, 8, stone)
    }
    put(new ConeGeometry(1, 1, 5), 0, 19, 26, 3.6, 8, 3, [0.004, 0.005, 0.005])
    for (let k = -3; k <= 3; k++)
      put(
        box,
        k * 3.6,
        7 - Math.abs(k) * 0.4,
        27 - Math.abs(k) * 1.4,
        2.7,
        7.5 - (k % 2 ? 2 : 0),
        3,
        [0.24, 0.23, 0.2],
      )
    return h
  }
  /** Shows what is still buried, and the boat you came in. */
  update(
    dug: readonly string[],
    shore: { x: number; z: number; yaw: number; y: number } | null,
    open: { x: number; y: number; z: number; yaw: number } | null,
  ) {
    for (const [id, m] of this.crosses) m.visible = !dug.includes(id)
    this.boat.visible = this.boatCast.visible = !!shore
    if (shore)
      for (const o of [this.boat, this.boatCast]) {
        o.position.set(shore.x, shore.y, shore.z)
        o.rotation.set(-0.06, shore.yaw, 0.07, 'YXZ')
      }
    this.chest.visible = !!open
    if (open) {
      this.chest.position.set(open.x, open.y - 0.08, open.z)
      this.chest.rotation.y = open.yaw
    }
  }
}
/** Floating crates left by a sunk ship. */
export function crateShape() {
  const h = new Hard()
  h.add(box, mat(0, 0.1, 0, 1.5, 1.2, 1.5, 0.2, 0.15, 0.1), PALE, 0.15)
  for (const e of [-1, 1])
    h.add(box, mat(e * 0.6, 0.1, 0, 0.16, 1.28, 1.58, 0.2, 0.15, 0.1), WOOD, 0.15)
  h.add(rod, mat(1.7, -0.1, 0.8, 0.45, 1.2, 0.45, 0, 1.2), WOOD, 0.2)
  h.add(box, mat(-1.6, -0.05, -0.6, 2.6, 0.12, 0.5, 0.8), WOOD, 0.1)
  // A flag on a stick, to be seen between the waves
  h.add(rod, mat(0, 1.7, 0, 0.04, 2.4, 0.04), PALE, 0.1)
  h.add(box, mat(0.45, 2.6, 0, 0.85, 0.5, 0.03), [0.7, 0.5, 0.08], 0.1)
  return h.build()
}
