import {
  BoxGeometry,
  type BufferGeometry,
  CylinderGeometry,
  Mesh,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { clamp, damp, lerp, smoothstep, wrapAngle } from '../../../engine/core/math'
import cheerC from '../../../engine/people/cheer.clip?url'
import cop2B from '../../../engine/people/cop2.body?url'
import cop2 from '../../../engine/people/cop2.webp'
import cop2N from '../../../engine/people/cop2-n.webp'
import cop3B from '../../../engine/people/cop3.body?url'
import cop3 from '../../../engine/people/cop3.webp'
import cop3N from '../../../engine/people/cop3-n.webp'
import danceC from '../../../engine/people/dance.clip?url'
import goofC from '../../../engine/people/goof.clip?url'
import idleC from '../../../engine/people/idle.clip?url'
import {
  type Body,
  type Clip,
  loadBody,
  loadClip,
  Person,
  Pose,
} from '../../../engine/people/person'
import runC from '../../../engine/people/run.clip?url'
import runfC from '../../../engine/people/runf.clip?url'
import sillyC from '../../../engine/people/silly.clip?url'
import sprintC from '../../../engine/people/sprint.clip?url'
import sprintfC from '../../../engine/people/sprintf.clip?url'
import walkC from '../../../engine/people/walk.clip?url'
import walkfC from '../../../engine/people/walkf.clip?url'
import { castMaterial, Hard, hardMaterial, mat } from '../../downhill/view/board'
import { CAST } from '../../downhill/view/cast'
import type { Runner } from '../sim/runner'

type RGB = readonly [number, number, number]
type Gear = 'headphones' | 'bucket' | 'cap' | 'beanie' | 'band' | 'shades'
interface Kit {
  gear: Gear
  colour: RGB
  top: RGB
  low: RGB
  bag: RGB | null
  lady?: boolean
}
/** In the order of CAST: Leo, Mika, Theo, Ines, Kai, Omar. */
const KITS: readonly Kit[] = [
  {
    gear: 'bucket',
    colour: [0.85, 0.42, 0.02],
    top: [0.86, 0.16, 0.05],
    low: [0.05, 0.06, 0.1],
    bag: [0.03, 0.2, 0.55],
  },
  {
    gear: 'headphones',
    colour: [0.95, 0.12, 0.42],
    top: [0.42, 0.12, 0.72],
    low: [0.04, 0.04, 0.05],
    bag: null,
    lady: true,
  },
  {
    gear: 'beanie',
    colour: [0.05, 0.5, 0.42],
    top: [0.9, 0.62, 0.04],
    low: [0.1, 0.12, 0.2],
    bag: [0.55, 0.05, 0.05],
  },
  {
    gear: 'shades',
    colour: [0.95, 0.3, 0.02],
    top: [0.02, 0.48, 0.5],
    low: [0.62, 0.56, 0.44],
    bag: [0.9, 0.18, 0.4],
    lady: true,
  },
  {
    gear: 'cap',
    colour: [0.08, 0.2, 0.75],
    top: [0.82, 0.8, 0.74],
    low: [0.12, 0.2, 0.1],
    bag: [0.05, 0.05, 0.06],
  },
  {
    gear: 'band',
    colour: [0.9, 0.08, 0.06],
    top: [0.1, 0.45, 0.12],
    low: [0.06, 0.06, 0.07],
    bag: null,
  },
]
const ball = new SphereGeometry(1, 18, 12)
const cube = new BoxGeometry(1, 1, 1)
const rod = new CylinderGeometry(1, 1, 1, 14)
const half = new SphereGeometry(1, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.52)
function headShape(k: Kit) {
  const h = new Hard()
  const c = k.colour
  const dark: RGB = [c[0] * 0.35, c[1] * 0.35, c[2] * 0.35]
  if (k.gear === 'headphones') {
    h.add(new TorusGeometry(1, 0.09, 8, 24, Math.PI), mat(0, 0.1, 0.0, 0.108, 0.135, 0.16), c, 0.5)
    for (const s of [-1, 1]) {
      h.add(rod, mat(s * 0.1, 0.085, 0.0, 0.045, 0.035, 0.05, 0, 0, Math.PI / 2), c, 0.5)
      h.add(
        rod,
        mat(s * 0.085, 0.085, 0.0, 0.05, 0.02, 0.055, 0, 0, Math.PI / 2),
        [0.03, 0.03, 0.035],
        0.2,
      )
      h.add(
        rod,
        mat(s * 0.118, 0.085, 0.0, 0.026, 0.006, 0.028, 0, 0, Math.PI / 2),
        [0.95, 0.9, 0.8],
        0.7,
      )
    }
  } else if (k.gear === 'bucket') {
    // Straight sides, a flat top and a brim that hangs down
    h.add(
      new CylinderGeometry(0.86, 1, 1, 28, 1, true),
      mat(0, 0.16, -0.002, 0.112, 0.104, 0.132, 0, -0.1),
      c,
      0.05,
    )
    h.add(
      new CylinderGeometry(0.86, 0.86, 0.02, 28),
      mat(0, 0.212, -0.007, 0.112, 0.5, 0.132, 0, -0.1),
      c,
      0.05,
    )
    h.add(
      new CylinderGeometry(1, 1.62, 1, 28, 1, true),
      mat(0, 0.086, 0.008, 0.108, 0.055, 0.127, 0, -0.1),
      c,
      0.05,
    )
    h.add(
      new TorusGeometry(1, 0.045, 6, 28),
      mat(0, 0.138, 0.002, 0.107, 0.126, 0.2, 0, Math.PI / 2 - 0.1),
      dark,
      0.1,
    )
  } else if (k.gear === 'beanie') {
    h.add(half, mat(0, 0.102, -0.004, 0.1, 0.135, 0.122, 0, -0.22), c, 0.05)
    h.add(
      new TorusGeometry(1, 0.17, 8, 26),
      mat(0, 0.108, -0.002, 0.095, 0.118, 0.13, 0, Math.PI / 2 - 0.22),
      dark,
      0.05,
    )
    h.add(ball, mat(0, 0.245, -0.03, 0.034, 0.034, 0.034), [0.9, 0.86, 0.78], 0.02)
  } else if (k.gear === 'cap') {
    // Worn back to front
    h.add(half, mat(0, 0.105, 0.002, 0.1, 0.112, 0.124, 0, -0.06), c, 0.15)
    h.add(half, mat(0, 0.108, -0.125, 0.075, 0.018, 0.085, 0, -0.18), c, 0.15)
    h.add(ball, mat(0, 0.218, -0.002, 0.012, 0.008, 0.012), dark, 0.2)
  } else if (k.gear === 'band') {
    h.add(
      new TorusGeometry(1, 0.11, 7, 28),
      mat(0, 0.125, 0.004, 0.094, 0.117, 0.17, 0, Math.PI / 2 - 0.14),
      c,
      0.05,
    )
  } else {
    for (const s of [-1, 1])
      h.add(ball, mat(s * 0.034, 0.082, 0.1, 0.03, 0.022, 0.01, s * 0.25), c, 0.9)
    h.add(cube, mat(0, 0.088, 0.108, 0.02, 0.006, 0.006), [0.9, 0.85, 0.7], 0.8)
    for (const s of [-1, 1])
      h.add(cube, mat(s * 0.076, 0.088, 0.05, 0.005, 0.008, 0.1, s * 0.12), [0.9, 0.85, 0.7], 0.8)
  }
  return h.build()
}
function bagShape(c: RGB) {
  const h = new Hard()
  const dark: RGB = [c[0] * 0.4, c[1] * 0.4, c[2] * 0.4]
  h.add(ball, mat(0, -0.02, -0.185, 0.14, 0.2, 0.085), c, 0.12)
  h.add(ball, mat(0, -0.09, -0.25, 0.1, 0.09, 0.045), dark, 0.12)
  h.add(
    new TorusGeometry(1, 0.2, 6, 12, Math.PI),
    mat(0, 0.17, -0.17, 0.03, 0.035, 0.03),
    dark,
    0.1,
  )
  // A roll of stickers clipped on the side
  h.add(
    rod,
    mat(0.15, -0.08, -0.17, 0.045, 0.05, 0.045, 0, 0, Math.PI / 2),
    [0.95, 0.12, 0.42],
    0.5,
  )
  return h.build()
}

let bodies: Body[] = []
let cops: Body[] = []
type Name =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'walkf'
  | 'runf'
  | 'sprintf'
  | 'cheer'
  | 'dance'
  | 'silly'
  | 'goof'
let clips: Record<Name, Clip>
export async function loadJumpers() {
  const files: Record<Name, string> = {
    idle: idleC,
    walk: walkC,
    run: runC,
    sprint: sprintC,
    walkf: walkfC,
    runf: runfC,
    sprintf: sprintfC,
    cheer: cheerC,
    dance: danceC,
    silly: sillyC,
    goof: goofC,
  }
  const names = Object.keys(files) as Name[]
  const [b, c, k] = await Promise.all([
    Promise.all(CAST.map((q) => loadBody(...q.files))),
    Promise.all([loadBody(cop2B, cop2, cop2N), loadBody(cop3B, cop3, cop3N)]),
    Promise.all(names.map((n) => loadClip(files[n]))),
  ])
  bodies = b
  cops = c
  clips = Object.fromEntries(names.map((n, i) => [n, k[i]])) as Record<Name, Clip>
}

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)
const q1 = new Quaternion()
const turn = new Quaternion()
const at = new Vector3()
const a = new Vector3()
const b = new Vector3()
const one = new Vector3(1, 1, 1)
const SPINE = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'] as const
const len = (c: Clip) => c.frames / c.rate
export type Dance = 'dance' | 'silly' | 'goof' | 'cheer' | 'idle'

/** One person on screen, runner, officer or friend. */
export class Jumper {
  readonly person: Person
  readonly meshes: Mesh[] = []
  readonly casts: Mesh[] = []
  private readonly head: Mesh | null = null
  private readonly bag: Mesh | null = null
  private readonly lady: boolean
  private readonly was: Pose
  private readonly legs: Pose
  private readonly more: Pose
  private readonly trash: { dispose(): void }[] = []
  private mood = ''
  private fade = 0
  private stride: number
  private pace = 0
  private time: number
  private yaw = 0
  private roll = 0
  private pitch = 0
  private lean = 0
  private lead = 1
  /** Seconds left of putting up a sticker */
  slap = 0

  constructor(who: number, cop = false) {
    const body = cop ? cops[who % cops.length] : bodies[who]
    this.person = new Person(body)
    this.was = new Pose(body)
    this.legs = new Pose(body)
    this.more = new Pose(body)
    this.stride = who * 0.37
    this.time = who * 3.1
    this.lady = !cop && !!KITS[who].lady
    if (!cop) {
      const k = KITS[who]
      this.person.dress({ top: k.top, low: k.low })
      const m = hardMaterial({ sharp: true })
      const cm = castMaterial()
      this.trash.push(m, cm)
      const make = (g: BufferGeometry) => {
        const o = new Mesh(g, m)
        const c = new Mesh(g, cm)
        for (const q of [o, c]) {
          q.matrixAutoUpdate = q.matrixWorldAutoUpdate = false
          q.frustumCulled = false
        }
        this.meshes.push(o)
        this.casts.push(c)
        this.trash.push(g)
        return o
      }
      this.head = make(headShape(k))
      if (k.bag) this.bag = make(bagShape(k.bag))
      if (k.gear !== 'headphones' && k.gear !== 'shades' && k.gear !== 'band') {
        const h = body.rest[this.person.pose.id('Head')]
        this.person.uniforms.uHat.value.set(h.x, h.y, h.z, 1)
      }
    }
    this.meshes.push(this.person.mesh)
    this.casts.push(this.person.cast)
  }

  /** Tilts everything from the hips up: positive is forward. */
  private tilt(k: number, axis = X, from = 0) {
    const p = this.person.pose
    q1.setFromAxisAngle(axis, k)
    for (let i = from; i < SPINE.length; i++) {
      if (SPINE[i] === 'Head' && axis === X) q1.setFromAxisAngle(axis, k * 0.35)
      p.turn[p.id(SPINE[i])].premultiply(q1)
    }
    for (const s of ['L', 'R']) p.turn[p.id(`${s} Clavicle`)].copy(p.turn[p.id('Spine2')])
  }
  private hand(
    s: 'L' | 'R',
    x: number,
    y: number,
    z: number,
    grip = 0.4,
    px = 0.8,
    py = -0.6,
    pz = -0.4,
  ) {
    const m = s === 'L' ? 1 : -1
    this.person.pose.reach(
      `${s} UpperArm`,
      `${s} Forearm`,
      `${s} Hand`,
      a.set(x * m, y, z),
      b.set(px * m, py, pz),
    )
    this.person.pose.grip(s, grip)
  }
  private foot(s: 'L' | 'R', x: number, y: number, z: number, toe = 0) {
    const m = s === 'L' ? 1 : -1
    const p = this.person.pose
    p.reach(`${s} Thigh`, `${s} Calf`, `${s} Foot`, a.set(x * m, y, z), b.set(m * 0.12, 0.15, 1))
    q1.setFromAxisAngle(X, toe)
    p.turn[p.id(`${s} Foot`)].copy(q1)
    p.turn[p.id(`${s} Toe0`)].copy(q1)
  }
  private locomote(speed: number, dt: number) {
    const p = this.person.pose
    const c = clips
    const [w, r, s] = this.lady ? [c.walkf, c.runf, c.sprintf] : [c.walk, c.run, c.sprint]
    const walk = smoothstep(0.15, 0.9, speed)
    const run = smoothstep(2.2, 3.6, speed)
    const sprint = smoothstep(4.6, 7, speed)
    // A pair of steps covers 1.5 m walking, 2.7 running and 4 sprinting.
    this.stride += (dt * speed) / lerp(lerp(1.5, 2.7, run), 4, sprint)
    const beat = ((this.stride % 1) + 1) % 1
    p.play(c.idle, this.time)
    if (walk < 0.01) return
    const l = this.legs
    if (sprint > 0.99) l.play(s, beat * len(s))
    else {
      l.play(w, beat * len(w))
      if (run > 0.01) l.mix(this.more.play(r, beat * len(r)), run)
      if (sprint > 0.01) l.mix(this.more.play(s, beat * len(s)), sprint)
    }
    p.mix(l, walk)
  }

  /** Follows the body in the simulation. `lag`: seconds since its last step. */
  update(dt: number, r: Runner, lag = 0) {
    const p = this.person.pose
    this.time += dt
    if (r.mood !== this.mood) {
      this.was.copy(p)
      this.fade = 1
      if (r.mood === 'air') this.lead = this.stride % 1 > 0.5 ? 1 : -1
      this.mood = r.mood
    }
    const mood = r.mood
    this.pace = damp(this.pace, r.speed, 14, dt)
    const spin = wrapAngle(r.yaw - this.yaw)
    this.yaw = Math.abs(spin) > 2.6 ? r.yaw : wrapAngle(this.yaw + spin * (1 - Math.exp(-dt * 20)))
    let roll = 0
    let pitch = 0
    let mid = 0.95
    const drift =
      mood === 'climb' || mood === 'vault' || mood === 'zip' || mood === 'pipe' ? 0 : lag
    at.set(r.x + r.vx * drift, r.y + (r.ground ? 0 : r.vy * drift), r.z + r.vz * drift)

    if (mood === 'run' || mood === 'wall' || mood === 'scale') {
      this.locomote(mood === 'run' ? this.pace : 7.4, dt)
      p.grip('L', 0.5)
      p.grip('R', 0.5)
      if (mood === 'run') {
        // Lean into turns
        this.lean = damp(this.lean, clamp(spin * this.pace * 0.16, -0.3, 0.3), 7, dt)
        roll = -this.lean
        pitch = smoothstep(5, 9, this.pace) * 0.06
      } else if (mood === 'wall') {
        roll = 0.42 * r.side
        p.place()
        this.hand(r.side > 0 ? 'L' : 'R', 0.62, 1.28, 0.05, 0.1, 0.6, -0.8, -0.2)
      } else {
        pitch = -0.42
        for (const s of ['L', 'R'] as const)
          this.hand(s, 0.2, 1.9 + (s === 'L' ? 0.1 : 0), 0.5, 0.1)
      }
    } else if (mood === 'air') this.air(r)
    else if (mood === 'slide') {
      p.play(clips.idle, this.time)
      p.hips.set(0, 0.3, -0.12)
      this.tilt(-0.62)
      this.tilt(0.3, X, 3)
      this.foot('R', 0.1, 0.1, 0.78, -0.5)
      this.foot('L', 0.2, 0.12, 0.34, 0.1)
      this.hand('L', 0.52, 0.07, -0.42, 0.1, 0.4, 0.5, -0.8)
      this.hand('R', 0.42, 0.72, 0.3, 0.3)
    } else if (mood === 'roll') {
      p.play(clips.idle, this.time)
      p.hips.set(0, 0.42, -0.08)
      this.tilt(1.0)
      this.tilt(0.35, X, 2)
      for (const s of ['L', 'R'] as const) {
        this.foot(s, 0.13, 0.12, 0.16, 0.5)
        this.hand(s, 0.2, 0.42, 0.44, 0.3)
      }
      mid = 0.4
      pitch = clamp(r.t / 0.46, 0, 1) * Math.PI * 2
    } else if (mood === 'vault') {
      const k = clamp(r.t / 0.3, 0, 1)
      p.play(clips.idle, this.time)
      p.hips.y += 0.05
      this.tilt(0.42)
      const swing = Math.sin(k * Math.PI)
      this.foot('L', 0.0 - swing * 0.32, p.hips.y - 0.5 + swing * 0.1, lerp(-0.4, 0.45, k), 0.3)
      this.foot('R', 0.12 + swing * 0.32, p.hips.y - 0.42 + swing * 0.12, lerp(-0.3, 0.6, k), 0.3)
      this.hand('L', 0.24, 0.02, lerp(0.42, -0.45, k), 0.05, 0.5, 0.3, -0.7)
      this.hand('R', 0.55, 1.25, 0.1, 0.3)
      roll = -0.3 * swing
    } else if (mood === 'climb') this.climb(r)
    else if (mood === 'zip') {
      p.play(clips.idle, this.time)
      const sway = Math.sin(this.time * 3.1) * 0.12
      const back = clamp(r.t * 1.4, 0, 1)
      p.hips.set(0, 0.8, 0.16 * back)
      this.tilt(-0.3 * back)
      for (const s of ['L', 'R'] as const)
        this.hand(s, 0.06, 2.04, s === 'L' ? 0.09 : -0.02, 1, 0.9, -0.2, 0.2)
      this.foot('L', 0.1, 0.22, 0.5 * back + sway, 0.4)
      this.foot('R', 0.1, 0.12, 0.34 * back - sway * 0.6, 0.5)
    } else if (mood === 'pipe') {
      const k = r.y * 2.7
      p.play(clips.idle, this.time)
      p.hips.set(0, 0.88, -0.16)
      this.tilt(0.12)
      for (const [s, m] of [
        ['L', 1],
        ['R', -1],
      ] as const) {
        const w = Math.sin(k) * m
        this.hand(s, 0.045, 1.55 + w * 0.2, 0.24, 0.95, 0.9, -0.4, -0.1)
        this.foot(s, 0.11, 0.3 - w * 0.17, 0.12, -0.35)
      }
    } else {
      // Out of breath, hands on knees
      p.play(clips.idle, this.time)
      const puff = Math.sin(this.time * 7) * 0.03
      p.hips.y -= 0.16
      p.hips.z -= 0.14
      this.tilt(0.72 + puff)
      this.foot('L', 0.17, 0.09, 0.06)
      this.foot('R', 0.17, 0.09, 0.02)
      for (const s of ['L', 'R'] as const) this.hand(s, 0.2, 0.56, 0.24, 0.2, 0.9, 0, -0.5)
    }
    if (this.slap > 0) {
      this.slap -= dt
      const k = Math.sin(clamp(this.slap / 0.42, 0, 1) * Math.PI)
      p.place()
      const s = p.at[p.id('R UpperArm')]
      this.hand('R', -s.x + 0.02, s.y + 0.12, s.z + 0.2 + 0.36 * k, 0)
    }
    this.settle(dt, mood === 'roll' ? 30 : 9)
    this.roll = damp(this.roll, roll, 12, dt)
    this.pitch =
      mood === 'roll' ? pitch : damp(Math.abs(this.pitch) > 3 ? 0 : this.pitch, pitch, 12, dt)
    this.show(mid)
  }
  /** Eases out of the last pose, so that no move starts with a jerk. */
  private settle(dt: number, fast: number) {
    if (this.fade <= 0) return
    this.fade = Math.max(0, this.fade - dt * fast)
    const k = this.fade * this.fade * (3 - 2 * this.fade)
    if (k > 0.002) this.person.pose.mix(this.was, k)
  }
  private show(mid: number) {
    turn.setFromAxisAngle(Y, this.yaw)
    turn.multiply(q1.setFromAxisAngle(X, this.pitch)).multiply(q1.setFromAxisAngle(Z, this.roll))
    // Rolls turn about the middle of the body, not about the feet.
    if (this.mood === 'roll') at.y += mid
    if (this.mood === 'roll') at.add(a.set(0, -mid, 0).applyQuaternion(turn))
    this.person.show(at, turn)
    this.attach()
  }
  private air(r: Runner) {
    const p = this.person.pose
    p.play(clips.idle, this.time)
    // 1 on the way up, 0 on the way down
    const up = smoothstep(-5, 4, r.vy)
    const fall = smoothstep(-9, -15, r.vy)
    const l = this.lead > 0 ? 'L' : 'R'
    const o = l === 'L' ? 'R' : 'L'
    const h = p.hips.y
    this.tilt(lerp(0.12, 0.24, up))
    this.foot(l, 0.1, lerp(h - 0.72, h - 0.42, up), lerp(0.3, 0.42, up), lerp(-0.1, 0.35, up))
    this.foot(o, 0.1, lerp(h - 0.7, h - 0.68, up), lerp(0.06, -0.42, up), lerp(0.1, 0.9, up))
    const beat = Math.sin(this.time * 13) * fall * 0.2
    this.hand(l, lerp(0.62, 0.36, up), lerp(1.55, 1.12, up) + beat, lerp(0.05, -0.32, up), 0.3)
    this.hand(o, lerp(0.62, 0.3, up), lerp(1.5, 1.62, up) - beat, lerp(0.12, 0.42, up), 0.3)
  }
  private climb(r: Runner) {
    const p = this.person.pose
    const { up, on } = r.edge
    p.play(clips.idle, this.time)
    const hang = smoothstep(0.7, 1.7, up)
    const push = 1 - smoothstep(0.1, 1.2, up)
    p.hips.y -= 0.1 + push * 0.12
    p.hips.z = -0.06 + push * 0.05
    this.tilt(0.1 + push * 0.55)
    const z = Math.max(0.2, on - 0.3)
    for (const [s, m] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      this.hand(
        s,
        0.22,
        Math.min(up + 0.03, 2.05),
        z,
        0.35 - push * 0.25,
        0.9,
        lerp(0.5, -0.5, hang),
        -0.6,
      )
      // One knee comes over first.
      const lift = m > 0 ? push * 0.55 : push * 0.12
      this.foot(
        s,
        0.12,
        0.14 + lift + hang * 0.1 * (1 + m),
        0.14 + (m > 0 ? push * 0.3 : -push * 0.1),
        0.3,
      )
    }
  }
  /** Stands around, dances or cheers at a place. */
  idle(dt: number, x: number, y: number, z: number, yaw: number, how: Dance) {
    this.time += dt
    if (this.mood !== how) {
      this.was.copy(this.person.pose)
      this.fade = 1
      this.mood = how
    }
    this.person.pose.play(clips[how], this.time)
    if (how !== 'dance') for (const s of ['L', 'R'] as const) this.person.pose.grip(s, 0.42, 0.1)
    this.settle(dt, 3)
    this.yaw = wrapAngle(this.yaw + wrapAngle(yaw - this.yaw) * (1 - Math.exp(-dt * 7)))
    this.roll = damp(this.roll, 0, 8, dt)
    this.pitch = damp(Math.abs(this.pitch) > 3 ? 0 : this.pitch, 0, 8, dt)
    at.set(x, y, z)
    this.show(0.95)
  }
  face(yaw: number) {
    this.yaw = yaw
  }
  private attach() {
    const { person } = this
    const p = person.pose
    if (this.head) {
      const k = p.id('Head')
      this.head.matrixWorld.compose(person.worldAt[k], person.worldTurn[k], one)
    }
    if (this.bag) {
      const k = p.id('Spine2')
      this.bag.matrixWorld.compose(person.worldAt[k], person.worldTurn[k], one)
    }
    for (let k = 0; k < this.meshes.length - 1; k++)
      this.casts[k].matrixWorld.copy(this.meshes[k].matrixWorld)
  }
  set visible(on: boolean) {
    for (const m of [...this.meshes, ...this.casts]) m.visible = on
  }
  set wet(v: number) {
    this.person.uniforms.uWetness.value = v
  }
  dispose() {
    for (const t of this.trash) t.dispose()
    this.person.dispose()
  }
}
