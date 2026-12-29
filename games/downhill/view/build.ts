import {
  BoxGeometry,
  type BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  type Object3D,
  PlaneGeometry,
  SphereGeometry,
} from 'three'
import { rng } from '../../../engine/core/math'
import type { Land } from '../../../engine/sim/land'
import type { Route } from '../../../engine/sim/route'
import type { Look } from '../../../engine/world/look'
import { castMaterial, Hard, hardMaterial, mat } from './board'

export type RGB = readonly [number, number, number]
export interface Put {
  /** Extra turn from facing down the road */
  turn?: number
  /** Metres further along the road */
  on?: number
  /** Picture box: u0, v0, u1, v1 */
  pic?: readonly number[]
  gloss?: number
  /** Measure height from the road instead of the ground below */
  flat?: boolean
  pitch?: number
  roll?: number
  /** Light it gives off */
  glow?: number
}
const CHUNK = 170

/** Lays plain shapes beside a road, in pieces so that far ones can be left out. */
export class Builder {
  readonly box = new BoxGeometry(1, 1, 1)
  readonly pole = new CylinderGeometry(0.5, 0.5, 1, 8)
  readonly sheet = new PlaneGeometry(1, 1)
  readonly stone = new IcosahedronGeometry(0.5, 1)
  /** A rough-hewn block */
  readonly rubble = new IcosahedronGeometry(0.5, 0)
  readonly ball = new SphereGeometry(0.5, 16, 10)
  readonly cone = new ConeGeometry(0.5, 1, 8)
  readonly land: Land
  readonly route: Route
  readonly rand: () => number
  private readonly kits = new Map<number, Hard>()

  constructor(land: Land, route: Route, seed: number) {
    this.land = land
    this.route = route
    this.rand = rng(seed)
  }
  kit(s: number) {
    const k = Math.floor(s / CHUNK)
    if (!this.kits.has(k)) this.kits.set(k, new Hard())
    return this.kits.get(k)!
  }
  at(s: number, side: number) {
    const p = this.route.at(s, side)
    return { ...p, y: this.land.height(p.x, p.z), yaw: Math.atan2(p.tx, p.tz) }
  }
  /** Nothing else of the road is closer than `room` to this spot. */
  clear(x: number, z: number, s: number, room: number) {
    const r = this.route
    for (let i = 0; i < r.n; i += 2) {
      if (Math.abs(i * 3 - s) < 24) continue
      if ((r.x[i] - x) ** 2 + (r.z[i] - z) ** 2 < room * room) return false
    }
    return true
  }
  put(g: BufferGeometry, s: number, side: number, up: number, size: RGB, tint: RGB, o: Put = {}) {
    const p = this.at(s, side)
    const y = (o.flat ? this.route.at(s).y : p.y) + up
    this.world(g, s, p.x + p.tx * (o.on ?? 0), y, p.z + p.tz * (o.on ?? 0), size, tint, p.yaw, o)
  }
  world(
    g: BufferGeometry,
    s: number,
    x: number,
    y: number,
    z: number,
    size: RGB,
    tint: RGB,
    yaw = 0,
    o: Put = {},
  ) {
    this.kit(s).add(
      g,
      mat(x, y, z, size[0], size[1], size[2], yaw + (o.turn ?? 0), o.pitch ?? 0, o.roll ?? 0),
      tint,
      o.glow ? 1 + o.glow : (o.gloss ?? 0.15),
      o.pic,
    )
  }
  /** A board with something printed on it, on two legs. */
  board(
    s: number,
    side: number,
    pic: readonly number[],
    w: number,
    h: number,
    up: number,
    turn: number,
  ) {
    const steel: RGB = [0.25, 0.26, 0.27]
    this.put(this.sheet, s, side, up, [w, h, 1], [1, 1, 1], { turn, pic })
    this.put(this.box, s, side, up, [w + 0.02, h + 0.02, 0.025], steel, { turn, on: 0.03 })
    for (const d of [-0.36, 0.36])
      this.put(this.pole, s, side + d * w, up / 2 - 0.15, [0.05, up + 0.35, 0.05], steel, {
        on: 0.06,
      })
  }
  /** Turns everything into meshes. */
  finish(look: Look, pic: Parameters<typeof hardMaterial>[0] = {}) {
    const group = new Group()
    const casts: Object3D[] = []
    const drawn = look.ink !== undefined
    const m = hardMaterial({
      age: drawn ? 0 : 0.7,
      dust: look.dirt.colour,
      wet: look.wet > 0.5 ? 1 : 0,
      ...pic,
    })
    const cm = castMaterial()
    const shapes: BufferGeometry[] = []
    for (const k of this.kits.values()) {
      const g = k.build()
      g.computeBoundingSphere()
      shapes.push(g)
      group.add(new Mesh(g, m))
      casts.push(new Mesh(g, cm))
    }
    const all = [
      m,
      cm,
      ...shapes,
      this.box,
      this.pole,
      this.sheet,
      this.stone,
      this.rubble,
      this.ball,
      this.cone,
    ]
    return { group, casts, trash: all as { dispose(): void }[] }
  }
}
