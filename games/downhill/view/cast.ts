import { type Mesh, Object3D, Quaternion, type ShaderMaterial, Vector3 } from 'three'
import { damp } from '../../../engine/core/math'
import arjunB from '../../../engine/people/arjun.body?url'
import arjun from '../../../engine/people/arjun.webp'
import arjunN from '../../../engine/people/arjun-n.webp'
import devB from '../../../engine/people/dev.body?url'
import dev from '../../../engine/people/dev.webp'
import devN from '../../../engine/people/dev-n.webp'
import kabirB from '../../../engine/people/kabir.body?url'
import kabir from '../../../engine/people/kabir.webp'
import kabirN from '../../../engine/people/kabir-n.webp'
import meeraB from '../../../engine/people/meera.body?url'
import meera from '../../../engine/people/meera.webp'
import meeraN from '../../../engine/people/meera-n.webp'
import { type Body, loadBody, Person } from '../../../engine/people/person'
import raviB from '../../../engine/people/ravi.body?url'
import ravi from '../../../engine/people/ravi.webp'
import raviN from '../../../engine/people/ravi-n.webp'
import taraB from '../../../engine/people/tara.body?url'
import tara from '../../../engine/people/tara.webp'
import taraN from '../../../engine/people/tara-n.webp'
import type { Rider } from '../sim/rider'
import { boardShape, castMaterial, hardMaterial, meshOf } from './board'
import { helmetShape } from './hats'
import { Stance } from './stance'

type RGB = readonly [number, number, number]
export interface Character {
  name: string
  files: readonly [string, string, string]
  /** Colours they arrive in, as places in COLOURS */
  helmet: number
  deck: number
  hat: number
  wheel: RGB
}
/** Paint for helmets and boards */
export const COLOURS: readonly { name: string; rgb: RGB }[] = [
  { name: 'Red', rgb: [0.62, 0.04, 0.025] },
  { name: 'Orange', rgb: [0.75, 0.24, 0.02] },
  { name: 'Yellow', rgb: [0.8, 0.5, 0.02] },
  { name: 'Green', rgb: [0.05, 0.3, 0.09] },
  { name: 'Teal', rgb: [0.02, 0.32, 0.3] },
  { name: 'Blue', rgb: [0.03, 0.11, 0.42] },
  { name: 'Pink', rgb: [0.66, 0.1, 0.3] },
  { name: 'White', rgb: [0.72, 0.7, 0.64] },
  { name: 'Black', rgb: [0.03, 0.03, 0.034] },
]
export const CAST: readonly Character[] = [
  {
    name: 'Leo',
    files: [arjunB, arjun, arjunN],
    helmet: 0,
    deck: 1,
    hat: 0,
    wheel: [0.85, 0.32, 0.03],
  },
  {
    name: 'Mika',
    files: [taraB, tara, taraN],
    helmet: 4,
    deck: 5,
    hat: 1,
    wheel: [0.7, 0.1, 0.3],
  },
  {
    name: 'Theo',
    files: [devB, dev, devN],
    helmet: 7,
    deck: 0,
    hat: 3,
    wheel: [0.8, 0.75, 0.6],
  },
  {
    name: 'Ines',
    files: [meeraB, meera, meeraN],
    helmet: 2,
    deck: 6,
    hat: 2,
    wheel: [0.1, 0.55, 0.5],
  },
  {
    name: 'Kai',
    files: [kabirB, kabir, kabirN],
    helmet: 5,
    deck: 2,
    hat: 4,
    wheel: [0.12, 0.2, 0.7],
  },
  {
    name: 'Omar',
    files: [raviB, ravi, raviN],
    helmet: 8,
    deck: 3,
    hat: 0,
    wheel: [0.75, 0.08, 0.05],
  },
]
export const loadCast = () => Promise.all(CAST.map((c) => loadBody(...c.files)))

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)
const q1 = new Quaternion()
const q2 = new Quaternion()
const v = new Vector3()

/** One rider on screen: body, board and helmet following the physics. */
export class RiderView {
  readonly person: Person
  readonly board: Mesh
  readonly helmet: Mesh
  readonly casts: Object3D[]
  readonly root = new Object3D()
  private readonly stance = new Stance()
  private readonly up = new Vector3(0, 1, 0)
  private readonly turn = new Quaternion()
  private readonly rider: Rider
  private lost = 0

  constructor(
    body: Body,
    c: Character,
    rider: Rider,
    wet: number,
    paint: { helmet: number; deck: number; hat: number } = c,
  ) {
    this.rider = rider
    this.person = new Person(body)
    this.person.uniforms.uWetness.value = wet * 0.5
    const head = body.rest[this.person.pose.id('Head')]
    this.person.uniforms.uHat.value.set(head.x, head.y, head.z, 1)
    const m = hardMaterial({ sharp: true })
    this.board = meshOf(boardShape({ deck: COLOURS[paint.deck].rgb, wheel: c.wheel }), m)
    this.helmet = meshOf(helmetShape(COLOURS[paint.helmet].rgb, paint.hat), m)
    const dark = castMaterial()
    const b = meshOf(this.board.geometry, dark)
    const h = meshOf(this.helmet.geometry, dark)
    for (const o of [this.board, this.helmet, b, h])
      o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false
    this.root.add(this.person.mesh, this.board, this.helmet)
    this.casts = [this.person.cast, b, h]
  }

  /** x, y, z and yaw are already eased between physics steps. */
  update(
    x: number,
    y: number,
    z: number,
    yaw: number,
    slope: readonly [number, number],
    dt: number,
  ) {
    const { rider: r, person, stance } = this
    // The road's tilt, eased, carries the board and most of the body.
    v.set(-slope[0], 1, -slope[1]).normalize()
    this.up.lerp(r.mood === 'air' ? Y : v, 1 - Math.exp(-12 * dt)).normalize()
    const tilt = q1.setFromUnitVectors(Y, this.up)
    this.turn.copy(tilt).multiply(q2.setFromAxisAngle(Y, yaw + (r.mood === 'air' ? r.spin : 0)))
    const at = v.set(x, y, z)
    if (r.down) {
      stance.tumble(person.pose, r, dt)
      this.lost = 1
      // Rolls over the road, fast and then slower
      const roll = 5.2 * (1 - Math.exp(-r.since * 1.9))
      const lay = q2.setFromAxisAngle(X, -Math.min(1.5, roll) - Math.max(0, roll - 1.5) * 1.0)
      const body = this.turn.clone().multiply(lay)
      const base = at.clone()
      base.y += 0.24
      base.sub(new Vector3(0, 0.3, 0).applyQuaternion(body))
      person.show(base, body)
    } else {
      stance.pose(person.pose, r, dt, r.pushing > 0 ? 1 - r.pushing / 0.85 : 0)
      this.lost = damp(this.lost, 0, 8, dt)
      // A body stands nearer to upright than the board does.
      const body = q2
        .setFromUnitVectors(this.up, v.copy(this.up).lerp(Y, 0.35).normalize())
        .multiply(this.turn)
      person.show(at.set(x, y, z), body)
    }
    // --- Board: turned by slides, flipped by tricks, runs on alone after a fall ---
    const b = this.turn.clone().multiply(new Quaternion().setFromAxisAngle(Y, r.skew))
    b.multiply(new Quaternion().setFromAxisAngle(Z, r.lean * 0.17))
    const place = new Vector3(x, y, z)
    if (r.trick === 'kickflip')
      b.multiply(new Quaternion().setFromAxisAngle(Z, -r.turn * Math.PI * 2))
    if (r.trick === 'shuvit') b.multiply(new Quaternion().setFromAxisAngle(Y, r.turn * Math.PI * 2))
    if (r.trick && r.trick !== 'grab') place.y += 0.1
    if (r.down) {
      place.addScaledVector(
        new Vector3(Math.sin(yaw), 0, Math.cos(yaw)),
        Math.min(r.since * 2.4, 3),
      )
      b.multiply(new Quaternion().setFromAxisAngle(Y, r.since * 2.2))
    }
    this.board.matrixWorld.compose(place, b, v.set(1, 1, 1))
    const head = person.pose.id('Head')
    this.helmet.matrixWorld.compose(person.worldAt[head], person.worldTurn[head], v.set(1, 1, 1))
    this.casts[1].matrixWorld.copy(this.board.matrixWorld)
    this.casts[2].matrixWorld.copy(this.helmet.matrixWorld)
  }
  dispose() {
    this.person.dispose()
    ;(this.board.material as ShaderMaterial).dispose()
    ;((this.casts[1] as Mesh).material as ShaderMaterial).dispose()
    this.board.geometry.dispose()
    this.helmet.geometry.dispose()
  }
}
