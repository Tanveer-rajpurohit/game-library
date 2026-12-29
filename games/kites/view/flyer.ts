import { CylinderGeometry, Mesh, Quaternion, TorusGeometry, Vector3 } from 'three'
import { clamp, damp, wrapAngle } from '../../../engine/core/math'
import cheerC from '../../../engine/people/cheer.clip?url'
import danceC from '../../../engine/people/dance.clip?url'
import idleC from '../../../engine/people/idle.clip?url'
import laughC from '../../../engine/people/laugh.clip?url'
import {
  type Body,
  type Clip,
  loadBody,
  loadClip,
  Person,
  Pose,
} from '../../../engine/people/person'
import { castMaterial, Hard, hardMaterial, mat } from '../../downhill/view/board'
import { CAST } from '../../downhill/view/cast'
import type { V3 } from '../sim/kite'

type RGB = readonly [number, number, number]
/** Festival clothes, in the order of CAST */
const WEAR: readonly { top: RGB; low: RGB }[] = [
  { top: [0.85, 0.32, 0.02], low: [0.62, 0.56, 0.46] },
  { top: [0.72, 0.05, 0.26], low: [0.06, 0.06, 0.1] },
  { top: [0.05, 0.28, 0.55], low: [0.55, 0.5, 0.4] },
  { top: [0.02, 0.42, 0.36], low: [0.75, 0.68, 0.52] },
  { top: [0.88, 0.62, 0.04], low: [0.1, 0.12, 0.2] },
  { top: [0.8, 0.77, 0.7], low: [0.16, 0.1, 0.07] },
]
let bodies: Body[] = []
let clips: Record<'idle' | 'cheer' | 'laugh' | 'dance', Clip>
export async function loadFlyers() {
  const [b, idle, cheer, laugh, dance] = await Promise.all([
    Promise.all(CAST.map((c) => loadBody(...c.files))),
    loadClip(idleC),
    loadClip(cheerC),
    loadClip(laughC),
    loadClip(danceC),
  ])
  bodies = b
  clips = { idle, cheer, laugh, dance }
}
const rod = new CylinderGeometry(1, 1, 1, 14)
/** A wooden reel with handles at both ends */
function reelShape() {
  const h = new Hard()
  const wood: RGB = [0.42, 0.2, 0.07]
  h.add(rod, mat(0, 0, 0, 0.07, 0.2, 0.07, 0, 0, Math.PI / 2), [0.8, 0.08, 0.3], 0.3)
  h.add(rod, mat(0, 0, 0, 0.014, 0.56, 0.014, 0, 0, Math.PI / 2), wood, 0.4)
  for (const s of [-1, 1]) {
    h.add(rod, mat(s * 0.11, 0, 0, 0.1, 0.012, 0.1, 0, 0, Math.PI / 2), wood, 0.4)
    h.add(
      new TorusGeometry(1, 0.1, 5, 16),
      mat(s * 0.11, 0, 0, 0.1, 0.1, 0.1, Math.PI / 2),
      [0.7, 0.5, 0.14],
      0.6,
    )
  }
  return h.build()
}

export type Task = 'fly' | 'reel' | 'haul' | 'watch' | 'cheer' | 'dance' | 'laugh'
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)
const q1 = new Quaternion()
const turn = new Quaternion()
const at = new Vector3()
const a = new Vector3()
const b = new Vector3()
const one = new Vector3(1, 1, 1)
const SPINE = ['Spine', 'Spine1', 'Spine2', 'Neck', 'Head'] as const

/** Somebody at the festival: flying, holding the reel, hauling with the crew, or watching the sky. */
export class Flyer {
  readonly person: Person
  readonly meshes: Mesh[] = []
  readonly casts: Mesh[] = []
  private readonly reel: Mesh | null = null
  private readonly was: Pose
  private fade = 0
  private task: Task = 'watch'
  private time: number
  private yaw = 0
  private up = 0.4
  private wind = 0
  private load = 0
  private readonly trash: { dispose(): void }[] = []
  /** Where the line leaves the front hand */
  readonly grip = new Vector3()

  constructor(who: number, reel = false) {
    const body = bodies[who]
    this.person = new Person(body)
    this.person.dress(WEAR[who])
    this.was = new Pose(body)
    this.time = who * 2.7
    if (reel) {
      const g = reelShape()
      const m = hardMaterial({ sharp: true })
      const c = castMaterial()
      this.reel = new Mesh(g, m)
      const k = new Mesh(g, c)
      for (const o of [this.reel, k]) {
        o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false
        o.frustumCulled = false
      }
      this.meshes.push(this.reel)
      this.casts.push(k)
      this.trash.push(g, m, c)
    }
    this.meshes.push(this.person.mesh)
    this.casts.push(this.person.cast)
  }
  private tilt(k: number, axis = X, from = 0) {
    const p = this.person.pose
    for (let i = from; i < SPINE.length; i++) {
      q1.setFromAxisAngle(axis, k * [0.25, 0.5, 0.75, 1, 1.15][i])
      p.turn[p.id(SPINE[i])].premultiply(q1)
    }
    for (const s of ['L', 'R']) p.turn[p.id(`${s} Clavicle`)].copy(p.turn[p.id('Spine2')])
  }
  private hand(s: 'L' | 'R', x: number, y: number, z: number, grip: number) {
    const m = s === 'L' ? 1 : -1
    this.person.pose.reach(
      `${s} UpperArm`,
      `${s} Forearm`,
      `${s} Hand`,
      a.set(x * m, y, z),
      b.set(m * 0.8, -0.8, -0.3),
    )
    this.person.pose.grip(s, grip)
  }
  private foot(s: 'L' | 'R', x: number, z: number) {
    const m = s === 'L' ? 1 : -1
    this.person.pose.reach(
      `${s} Thigh`,
      `${s} Calf`,
      `${s} Foot`,
      a.set(x * m, 0.09, z),
      b.set(m * 0.2, 0.1, 1),
    )
    const p = this.person.pose
    p.turn[p.id(`${s} Foot`)].identity()
    p.turn[p.id(`${s} Toe0`)].identity()
  }

  /** `sky`: what they look at. `reel`: metres a second taken in. `load`: how hard it pulls, 0 to 1. */
  update(
    dt: number,
    x: number,
    y: number,
    z: number,
    sky: V3,
    task: Task,
    reel = 0,
    load = 0,
    side = 0,
  ) {
    const p = this.person.pose
    this.time += dt
    if (task !== this.task) {
      this.was.copy(p)
      this.fade = 1
      this.task = task
    }
    const yaw = Math.atan2(sky.x - x, sky.z - z)
    this.yaw = wrapAngle(this.yaw + wrapAngle(yaw - this.yaw) * (1 - Math.exp(-dt * 3)))
    const up = clamp(Math.atan2(sky.y - y - 1.5, Math.hypot(sky.x - x, sky.z - z)), -0.2, 1.15)
    this.up = damp(this.up, up, 4, dt)
    this.load = damp(this.load, load, 5, dt)
    this.wind += reel * dt * 1.5
    const lift = task === 'cheer' || task === 'dance' || task === 'laugh'
    p.play(lift ? clips[task as 'cheer'] : clips.idle, this.time)
    if (!lift) this.tilt(-this.up * 0.52)
    if (task === 'fly') {
      // Leans back against the pull, one hand after the other on the line
      const back = 0.1 + this.load * 0.32
      p.hips.y -= 0.03 + this.load * 0.09
      p.hips.z -= back * 0.35
      this.tilt(-back * 0.5)
      this.foot('L', 0.13 + this.load * 0.05, 0.24)
      this.foot('R', 0.15 + this.load * 0.05, -0.22 - this.load * 0.12)
      const c = Math.sin(this.wind * 2.2)
      const s = Math.sin(this.wind * 2.2 + Math.PI)
      const h = 1.22 + this.up * 0.26
      const swing = side * 0.26
      this.hand('L', 0.07 + swing, h + c * 0.11, 0.42 + c * 0.13 - back * 0.3, 0.8)
      this.hand('R', 0.05 - swing, h - 0.12 + s * 0.11, 0.3 + s * 0.13 - back * 0.3, 0.8)
    } else if (task === 'reel') {
      const c = this.wind * 3
      this.hand('L', 0.22, 1.02 + Math.sin(c) * 0.02, 0.34, 0.9)
      this.hand('R', 0.22, 1.02 - Math.sin(c) * 0.02, 0.34, 0.9)
    } else if (task === 'haul') {
      const heave = 0.24 + this.load * 0.5 + Math.sin(this.time * 2.6) * 0.05
      p.hips.y -= 0.1 + heave * 0.16
      p.hips.z -= heave * 0.55
      this.tilt(-heave * 0.62)
      this.foot('L', 0.17, 0.36)
      this.foot('R', 0.17, 0.02)
      const c = Math.sin(this.wind * 1.6 + this.time)
      this.hand('L', 0.05, 1.16 + c * 0.05, 0.5 + c * 0.1 - heave * 0.4, 0.95)
      this.hand('R', 0.05, 1.1 - c * 0.05, 0.22 - c * 0.1 - heave * 0.4, 0.95)
    } else if (task === 'watch') {
      p.grip('L', 0.4, 0.1)
      p.grip('R', 0.4, 0.1)
      // Some shade their eyes.
      if (this.trash.length === 0 && Math.sin(this.time * 0.21) > 0.2) {
        p.place()
        const h = p.at[p.id('Head')]
        this.hand('R', -h.x + 0.06, h.y + 0.13, h.z + 0.14, 0.05)
      }
    }
    if (this.fade > 0) {
      this.fade = Math.max(0, this.fade - dt * 3.4)
      const k = this.fade * this.fade * (3 - 2 * this.fade)
      if (k > 0.002) p.mix(this.was, k)
    }
    turn.setFromAxisAngle(Y, this.yaw)
    at.set(x, y, z)
    this.person.show(at, turn)
    this.grip.copy(this.person.worldAt[p.id('L Finger2')])
    if (this.reel) {
      a.copy(this.person.worldAt[p.id('L Hand')])
        .add(this.person.worldAt[p.id('R Hand')])
        .multiplyScalar(0.5)
      a.addScaledVector(b.copy(Z).applyQuaternion(turn), 0.08)
      q1.setFromAxisAngle(X, this.wind * 6)
      this.reel.matrixWorld.compose(a, turn.multiply(q1), one)
      this.casts[0].matrixWorld.copy(this.reel.matrixWorld)
    }
  }
  face(yaw: number) {
    this.yaw = yaw
  }
  dispose() {
    for (const t of this.trash) t.dispose()
    this.person.dispose()
  }
}
