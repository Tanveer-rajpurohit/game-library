import {
  BoxGeometry,
  type BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  Mesh,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { clamp, damp, lerp, smoothstep } from '../../../engine/core/math'
import ashB from '../../../engine/people/ash.body?url'
import ash from '../../../engine/people/ash.webp'
import ashN from '../../../engine/people/ash-n.webp'
import cheerC from '../../../engine/people/cheer.clip?url'
import crouchC from '../../../engine/people/crouch.clip?url'
import crowB from '../../../engine/people/crow.body?url'
import crow from '../../../engine/people/crow.webp'
import crowN from '../../../engine/people/crow-n.webp'
import idleC from '../../../engine/people/idle.clip?url'
import junoB from '../../../engine/people/juno.body?url'
import juno from '../../../engine/people/juno.webp'
import junoN from '../../../engine/people/juno-n.webp'
import marrowB from '../../../engine/people/marrow.body?url'
import marrow from '../../../engine/people/marrow.webp'
import marrowN from '../../../engine/people/marrow-n.webp'
import {
  type Body,
  type Clip,
  loadBody,
  loadClip,
  Person,
  Pose,
} from '../../../engine/people/person'
import pikeB from '../../../engine/people/pike.body?url'
import pike from '../../../engine/people/pike.webp'
import pikeN from '../../../engine/people/pike-n.webp'
import runC from '../../../engine/people/run.clip?url'
import runfC from '../../../engine/people/runf.clip?url'
import solB from '../../../engine/people/sol.body?url'
import sol from '../../../engine/people/sol.webp'
import solN from '../../../engine/people/sol-n.webp'
import tomB from '../../../engine/people/tom.body?url'
import tom from '../../../engine/people/tom.webp'
import tomN from '../../../engine/people/tom-n.webp'
import walkC from '../../../engine/people/walk.clip?url'
import walkfC from '../../../engine/people/walkf.clip?url'
import wrenB from '../../../engine/people/wren.body?url'
import wren from '../../../engine/people/wren.webp'
import wrenN from '../../../engine/people/wren-n.webp'
import { castMaterial, Hard, hardMaterial, mat } from '../../downhill/view/board'
import type { Fighter } from '../sim/fight'

type RGB = readonly [number, number, number]
type Hat = 'tricorn' | 'bandana' | 'wide' | 'cap' | 'none'
interface Costume {
  files: readonly [string, string, string]
  hat: Hat
  hatCol: RGB
  trim: RGB
  top: RGB
  low: RGB
  sash: RGB
  patch?: boolean
  lady?: boolean
}
/** In the order of CREW. */
const WEAR: readonly Costume[] = [
  {
    files: [crowB, crow, crowN],
    hat: 'tricorn',
    hatCol: [0.022, 0.02, 0.024],
    trim: [0.6, 0.38, 0.1],
    top: [0.13, 0.022, 0.02],
    low: [0.06, 0.05, 0.045],
    sash: [0.3, 0.17, 0.045],
    patch: true,
  },
  {
    files: [marrowB, marrow, marrowN],
    hat: 'bandana',
    hatCol: [0.45, 0.028, 0.02],
    trim: [0.7, 0.65, 0.5],
    top: [0.6, 0.55, 0.44],
    low: [0.09, 0.05, 0.035],
    sash: [0.4, 0.03, 0.02],
    lady: true,
  },
  {
    files: [tomB, tom, tomN],
    hat: 'cap',
    hatCol: [0.1, 0.13, 0.11],
    trim: [0.3, 0.25, 0.15],
    top: [0.24, 0.13, 0.06],
    low: [0.12, 0.1, 0.08],
    sash: [0.14, 0.08, 0.04],
  },
  {
    files: [ashB, ash, ashN],
    hat: 'wide',
    hatCol: [0.13, 0.08, 0.045],
    trim: [0.05, 0.2, 0.22],
    top: [0.035, 0.12, 0.15],
    low: [0.17, 0.13, 0.08],
    sash: [0.55, 0.5, 0.4],
    lady: true,
  },
  {
    files: [junoB, juno, junoN],
    hat: 'bandana',
    hatCol: [0.03, 0.15, 0.24],
    trim: [0.7, 0.65, 0.5],
    top: [0.55, 0.42, 0.22],
    low: [0.05, 0.07, 0.1],
    sash: [0.03, 0.15, 0.24],
  },
  {
    files: [pikeB, pike, pikeN],
    hat: 'tricorn',
    hatCol: [0.07, 0.045, 0.03],
    trim: [0.35, 0.3, 0.2],
    top: [0.1, 0.1, 0.105],
    low: [0.13, 0.09, 0.06],
    sash: [0.42, 0.12, 0.03],
  },
  {
    files: [wrenB, wren, wrenN],
    hat: 'none',
    hatCol: [0, 0, 0],
    trim: [0, 0, 0],
    top: [0.5, 0.48, 0.42],
    low: [0.07, 0.07, 0.08],
    sash: [0.08, 0.2, 0.14],
    lady: true,
  },
  {
    files: [solB, sol, solN],
    hat: 'bandana',
    hatCol: [0.62, 0.42, 0.06],
    trim: [0.7, 0.65, 0.5],
    top: [0.16, 0.2, 0.1],
    low: [0.15, 0.12, 0.08],
    sash: [0.62, 0.42, 0.06],
  },
]
/** What the other side wears, so that nobody hits a friend by mistake. */
const FOES: readonly Pick<Costume, 'hatCol' | 'top' | 'low' | 'sash' | 'trim'>[] = [
  {
    hatCol: [0.03, 0.03, 0.034],
    top: [0.05, 0.05, 0.055],
    low: [0.07, 0.06, 0.05],
    sash: [0.2, 0.19, 0.17],
    trim: [0.3, 0.3, 0.3],
  },
  {
    hatCol: [0.05, 0.045, 0.04],
    top: [0.09, 0.075, 0.06],
    low: [0.045, 0.045, 0.05],
    sash: [0.12, 0.11, 0.1],
    trim: [0.3, 0.3, 0.3],
  },
]
let bodies: Body[] = []
interface Clips {
  idle: Clip
  walk: Clip
  run: Clip
  walkf: Clip
  runf: Clip
  crouch: Clip
  cheer: Clip
}
let clips: Clips | null = null
export async function loadActors() {
  const [b, idle, walk, run, walkf, runf, crouch, cheer] = await Promise.all([
    Promise.all(WEAR.map((w) => loadBody(...w.files))),
    loadClip(idleC),
    loadClip(walkC),
    loadClip(runC),
    loadClip(walkfC),
    loadClip(runfC),
    loadClip(crouchC),
    loadClip(cheerC),
  ])
  bodies = b
  clips = { idle, walk, run, walkf, runf, crouch, cheer }
}

const ball = new SphereGeometry(1, 18, 12)
const rod = new CylinderGeometry(1, 1, 1, 10)
const box = new BoxGeometry(1, 1, 1)
function hatShape(w: Costume, brute: boolean) {
  const h = new Hard()
  const kind = brute && w.hat === 'none' ? 'cap' : w.hat
  const dome = new SphereGeometry(1, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.52)
  if (kind === 'bandana' || kind === 'cap') {
    h.add(
      dome,
      mat(0, 0.105, 0.004, 0.098, kind === 'cap' ? 0.125 : 0.108, 0.122, 0, -0.16),
      w.hatCol,
      0.12,
    )
    h.add(
      new TorusGeometry(1, 0.11, 6, 26),
      mat(0, 0.112, 0.004, 0.098, 0.121, 0.12, 0, Math.PI / 2 - 0.16),
      kind === 'cap' ? w.hatCol : w.trim,
      0.12,
    )
    if (kind === 'bandana') {
      h.add(ball, mat(0.02, 0.09, -0.125, 0.024, 0.02, 0.02), w.hatCol, 0.12)
      h.add(
        new ConeGeometry(1, 1, 5),
        mat(0.03, 0.03, -0.14, 0.022, 0.12, 0.008, 0, 0.2, 0.25),
        w.hatCol,
        0.12,
      )
      h.add(
        new ConeGeometry(1, 1, 5),
        mat(-0.005, 0.02, -0.14, 0.02, 0.1, 0.008, 0, 0.3, -0.2),
        w.hatCol,
        0.12,
      )
    }
  }
  if (kind === 'tricorn' || kind === 'wide') {
    h.add(dome, mat(0, 0.118, 0.002, 0.101, 0.105, 0.12, 0, -0.08), w.hatCol, 0.2)
    // The brim: turned up in three places, or left wide and a little wavy
    const N = 48
    const at = (a: number, r: number, up: number): [number, number, number] => {
      const lift = kind === 'tricorn' ? Math.max(0, Math.cos(a * 1.5 + Math.PI / 2 + 0.001)) : 0
      const three = Math.abs(Math.sin(a * 1.5))
      const wide = kind === 'tricorn' ? lerp(0.165, 0.235, 1 - three) : 0.27
      const q = lerp(0.1, wide, r)
      const rise =
        kind === 'tricorn' ? three * r * r * 0.105 - 0.012 * r : Math.sin(a * 2) * 0.022 * r
      void lift
      return [Math.sin(a) * q, 0.118 + rise + up, Math.cos(a) * q * 1.06]
    }
    for (let k = 0; k < N; k++)
      for (let j = 0; j < 8; j++) {
        const [a, b] = [(k / N) * Math.PI * 2, ((k + 1) / N) * Math.PI * 2]
        const [r, s] = [j / 8, (j + 1) / 8]
        const q = [at(a, r, 0), at(b, r, 0), at(b, s, 0), at(a, s, 0)]
        const i = h.pos.length / 3
        for (const p of q) {
          h.pos.push(...p)
          h.nor.push(0, 1, 0)
          h.tint.push(...(j === 7 ? w.trim : w.hatCol), 0.2)
          h.uv.push(-1, -1)
        }
        h.index.push(i, i + 1, i + 2, i, i + 2, i + 3)
      }
    if (kind === 'wide')
      for (let k = 0; k < 7; k++)
        h.add(
          ball,
          mat(
            -0.11 - k * 0.012,
            0.19 + Math.sin(k * 0.45) * 0.07,
            -0.02 - k * 0.032,
            0.012,
            0.024,
            0.03,
            0,
            0.5,
          ),
          w.trim,
          0.1,
        )
  }
  if (w.patch) {
    h.add(ball, mat(0.034, 0.078, 0.092, 0.024, 0.02, 0.008), [0.01, 0.01, 0.011], 0.4)
    h.add(
      new TorusGeometry(1, 0.03, 4, 26),
      mat(0, 0.092, 0.002, 0.094, 0.115, 0.1, 0, Math.PI / 2 - 0.2, 0.12),
      [0.012, 0.01, 0.01],
      0.3,
    )
  }
  return h.build()
}
function beltShape(w: Costume, width: number) {
  const h = new Hard()
  h.add(
    new TorusGeometry(1, 0.26, 7, 26),
    mat(0, 0.075, 0.012, width, width * 0.8, 0.13, 0, Math.PI / 2),
    w.sash,
    0.1,
  )
  h.add(box, mat(0, 0.045, 0.012 + width * 0.82, 0.055, 0.045, 0.012), [0.55, 0.4, 0.14], 0.85)
  // Loose ends of the sash
  h.add(box, mat(width * 0.93, -0.09, 0.03, 0.012, 0.28, 0.085, 0, 0.08, 0.1), w.sash, 0.1)
  h.add(box, mat(width * 0.96, -0.05, -0.03, 0.012, 0.2, 0.07, 0, -0.1, 0.16), w.sash, 0.1)
  return h.build()
}
/** A cutlass, grip at the origin, blade along +y, edge towards +z. */
function swordShape(big: boolean) {
  const h = new Hard()
  const k = big ? 1.25 : 1
  h.add(rod, mat(0, 0, 0, 0.014, 0.12, 0.014), [0.06, 0.03, 0.015], 0.3)
  h.add(ball, mat(0, -0.068, 0, 0.02, 0.018, 0.02), [0.5, 0.34, 0.1], 0.85)
  h.add(
    new TorusGeometry(1, 0.12, 6, 14, Math.PI),
    mat(0, 0, 0.012, 0.05, 0.066, 0.05, -Math.PI / 2, 0, -Math.PI / 2),
    [0.5, 0.34, 0.1],
    0.85,
  )
  h.add(ball, mat(0, 0.066, 0.01, 0.045, 0.01, 0.055), [0.5, 0.34, 0.1], 0.85)
  const steel: RGB = [0.62, 0.64, 0.66]
  const N = 14
  for (let j = 0; j < N; j++) {
    // Gently curved, widest near the end
    const p = (t: number) => {
      const y = 0.07 + t * 0.72 * k
      const bend = t * t * -0.075 * k
      const w = (0.017 + 0.011 * smoothstep(0.2, 0.8, t)) * (t > 0.86 ? (1 - t) / 0.14 : 1) * k
      return { y, z: bend, w }
    }
    const a = p(j / N)
    const b = p((j + 1) / N)
    for (const s of [-1, 1]) {
      const i = h.pos.length / 3
      for (const [q, e] of [
        [a, -1],
        [a, 1],
        [b, 1],
        [b, -1],
      ] as const) {
        h.pos.push(e < 0 ? s * 0.0045 : 0, q.y, q.z + e * q.w)
        h.nor.push(s, 0, 0.35)
        h.tint.push(...steel, 0.95)
        h.uv.push(-1, -1)
      }
      h.index.push(i, i + 1, i + 2, i, i + 2, i + 3)
    }
  }
  return h.build()
}

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const q1 = new Quaternion()
const q2 = new Quaternion()
const a = new Vector3()
const b = new Vector3()
const one = new Vector3(1, 1, 1)
const spare = { pose: null as Pose | null }

export type Task = 'fight' | 'helm' | 'gun' | 'idle' | 'cheer' | 'sit'
/** Hand and blade at a moment of a cut: left, up from the shoulder, forward; then where the blade points. */
type Key = readonly [number, number, number, number, number, number]
const GUARD: Key = [-0.22, -0.2, 0.4, 0.18, 0.82, 0.55]
const CUTS: readonly (readonly [Key, Key])[] = [
  [
    [-0.5, 0.24, 0.02, -0.55, 0.75, -0.5],
    [0.3, -0.34, 0.42, 0.85, -0.12, 0.5],
  ],
  [
    [0.32, 0.12, 0.2, 0.9, 0.4, -0.2],
    [-0.5, -0.28, 0.4, -0.85, -0.05, 0.5],
  ],
  [
    [-0.2, 0.42, -0.1, 0.05, 0.45, -0.9],
    [-0.05, -0.36, 0.55, 0.05, -0.42, 0.9],
  ],
]
const HEAVY: readonly [Key, Key] = [
  [-0.12, 0.5, -0.22, 0.1, 0.1, -1],
  [0, -0.55, 0.52, 0.02, -0.6, 0.8],
]

/** One member of either crew on screen. */
export class Actor {
  readonly person: Person
  readonly meshes: Mesh[] = []
  readonly casts: Mesh[] = []
  private readonly hat: Mesh
  private readonly belt: Mesh
  private readonly sword: Mesh
  private readonly wear: Costume
  private readonly key: number[] = [...GUARD]
  private readonly trash: { dispose(): void }[] = []
  private stride = Math.random() * 5
  private pace = 0
  private low = 0
  private time = Math.random() * 20
  private step = 0
  /** Where the tip and hilt of the blade are, for sparks and streaks */
  readonly tip = new Vector3()
  readonly hilt = new Vector3()
  onStep: () => void = () => {}

  constructor(who: number, foe: boolean, brute = false) {
    const w: Costume = foe ? { ...WEAR[who], ...FOES[who % 2], patch: who % 3 === 0 } : WEAR[who]
    this.wear = w
    const body = bodies[who]
    this.person = new Person(body)
    this.person.dress({ top: w.top, low: w.low })
    if (w.hat !== 'none') {
      const head = body.rest[this.person.pose.id('Head')]
      this.person.uniforms.uHat.value.set(head.x, head.y, head.z, 1)
    }
    const m = hardMaterial({ sharp: true })
    const cm = castMaterial()
    const make = (g: BufferGeometry) => {
      const o = new Mesh(g, m)
      const c = new Mesh(g, cm)
      for (const k of [o, c]) {
        k.matrixAutoUpdate = k.matrixWorldAutoUpdate = false
        k.frustumCulled = false
      }
      this.meshes.push(o)
      this.casts.push(c)
      this.trash.push(g)
      return o
    }
    this.hat = make(hatShape(w, brute))
    this.belt = make(beltShape(w, w.lady ? 0.13 : 0.155))
    this.sword = make(swordShape(brute))
    this.meshes.push(this.person.mesh)
    this.casts.push(this.person.cast)
    this.trash.push(m, cm)
    spare.pose ??= new Pose(body)
  }

  /** `at` and `turn` place the feet in the world; `speed` and `way` (left, forward) are how it moves over the ground. */
  update(
    dt: number,
    at: Vector3,
    turn: Quaternion,
    speed: number,
    way: number,
    task: Task,
    f: Fighter | null,
    held = 0,
  ) {
    const { person, wear } = this
    const p = person.pose
    const c = clips!
    this.time += dt
    this.pace = damp(this.pace, speed, 9, dt)
    const run = smoothstep(2.3, 3.6, this.pace)
    const walk = smoothstep(0.15, 0.9, this.pace)
    const clipW = wear.lady ? c.walkf : c.walk
    const clipR = wear.lady ? c.runf : c.run
    // Steps match the ground: a walking pair of steps covers about 1.5 m, a running pair 2.6 m
    const back = Math.abs(way) > 1.9 ? -1 : 1
    this.stride += (dt * this.pace * back) / lerp(1.5, 2.6, run)
    const beat = ((this.stride % 1) + 1) % 1
    const half = Math.floor(beat * 2)
    if (half !== this.step && this.pace > 0.6) this.onStep()
    this.step = half
    if (task === 'cheer') p.play(c.cheer, this.time)
    else {
      p.play(c.idle, this.time)
      if (walk > 0.01) {
        const o = spare.pose!
        const len = (k: Clip) => k.frames / k.rate
        const legs = new Pose(person.body).play(clipW, beat * len(clipW))
        if (run > 0.01)
          legs.mix(
            o.body === person.body
              ? o.play(clipR, beat * len(clipR))
              : new Pose(person.body).play(clipR, beat * len(clipR)),
            run,
          )
        p.mix(legs, walk)
      }
    }
    const mood = f?.mood ?? 'free'
    const armed = task === 'fight'
    if (armed && mood !== 'out') this.fence(dt, f, mood)
    if (task === 'helm') {
      // Both hands on the rim, sliding round as the wheel turns
      const s = Math.sin(held) * 0.35
      for (const [w, m] of [
        ['L', 1],
        ['R', -1],
      ] as const) {
        const t = 0.42 + s * m
        p.reach(
          `${w} UpperArm`,
          `${w} Forearm`,
          `${w} Hand`,
          a.set(m * Math.cos(t) * 0.5, 1.02 + Math.sin(t) * 0.5, 0.64),
          b.set(m * 0.8, -0.9, -0.3),
        )
        p.grip(w, 0.95)
      }
    } else if (task === 'gun' && held > 0) {
      // Bending to the gun: ram, haul, stand clear
      const k = Math.sin(this.time * 4.2) * 0.12
      this.bend(0.5 + k)
      p.place()
      const chest = p.at[p.id('Spine2')]
      p.reach(
        'L UpperArm',
        'L Forearm',
        'L Hand',
        a.set(0.12, chest.y - 0.3 + k, chest.z + 0.42),
        b.set(0.6, -0.6, -0.4),
      )
      p.reach(
        'R UpperArm',
        'R Forearm',
        'R Hand',
        a.set(-0.12, chest.y - 0.26 - k, chest.z + 0.36),
        b.set(-0.6, -0.6, -0.4),
      )
      p.grip('L', 0.9)
      p.grip('R', 0.9)
    } else if (!armed) {
      p.grip('L', 0.42, 0.1)
      p.grip('R', 0.42, 0.1)
    }
    if (mood === 'out') this.beaten(f!)
    person.show(at, turn)
    this.attach(turn, armed)
  }

  /** Leans the upper body forward from the hips. */
  private bend(k: number) {
    const p = this.person.pose
    ;['Spine', 'Spine1', 'Spine2', 'Neck', 'Head'].forEach((n, i) => {
      q1.setFromAxisAngle(X, k * Math.min(1, 0.4 + i * 0.3) * (n === 'Head' ? 0.4 : 1))
      p.turn[p.id(n)].premultiply(q1)
    })
    for (const s of ['L', 'R']) p.turn[p.id(`${s} Clavicle`)].copy(p.turn[p.id('Spine2')])
  }
  private fence(dt: number, f: Fighter | null, mood: string) {
    const p = this.person.pose
    let to: Key = GUARD
    let fast = 14
    let twist = -0.35
    if (f && (mood === 'light' || mood === 'heavy')) {
      const [from, end] = mood === 'heavy' ? HEAVY : CUTS[f.combo % 3]
      const cut = f.t > f.wind - 0.05
      to = cut ? end : from
      fast = cut ? 34 : 11 / Math.max(0.35, f.wind * 2)
      twist = cut ? 0.5 : -0.8
      if (mood === 'light' && f.combo === 1) twist = cut ? -0.6 : 0.5
    } else if (mood === 'block') {
      to = [-0.12, 0.1, 0.42, 0.94, 0.3, 0.12]
      fast = 26
      twist = -0.15
    } else if (mood === 'stun') to = [-0.55, -0.3, 0.1, -0.4, -0.8, 0.3]
    else if (mood === 'hurt') to = [-0.45, -0.1, 0.2, -0.3, 0.7, 0.4]
    const k = 1 - Math.exp(-dt * fast)
    for (let i = 0; i < 6; i++) this.key[i] += (to[i] - this.key[i]) * k
    this.low = damp(
      this.low,
      mood === 'dodge' ? 1 : mood === 'stun' ? 0.45 : mood === 'free' ? 0.18 : 0.3,
      12,
      dt,
    )
    // A lower stance with the sword side forward
    p.hips.y -= 0.075 + this.low * 0.16
    ;['Spine', 'Spine1', 'Spine2'].forEach((n, i) => {
      q1.setFromAxisAngle(Y, twist * ((i + 1) / 3))
      q2.setFromAxisAngle(
        X,
        0.1 +
          this.low * 0.22 +
          (mood === 'hurt' ? -0.35 : 0) +
          (mood === 'stun' ? Math.sin(this.time * 9) * 0.12 : 0),
      )
      p.turn[p.id(n)].premultiply(q1.multiply(q2))
    })
    for (const s of ['L', 'R']) {
      p.turn[p.id(`${s} Clavicle`)].copy(p.turn[p.id('Spine2')])
      // Knees take up the lower hips
      p.place()
      const foot = p.at[p.id(`${s} Foot`)]
      const keep = p.turn[p.id(`${s} Foot`)].clone()
      a.set(
        foot.x + (s === 'L' ? 0.05 : -0.05),
        Math.max(0.085, foot.y + 0.075 + this.low * 0.16),
        foot.z + (s === 'L' ? 0.1 : -0.1) * (1 - clamp(this.pace / 2, 0, 1)),
      )
      p.reach(`${s} Thigh`, `${s} Calf`, `${s} Foot`, a, b.set(s === 'L' ? 0.2 : -0.2, 0.1, 1))
      p.set(`${s} Foot`, keep)
    }
    p.place()
    const shoulder = p.at[p.id('R UpperArm')]
    p.reach(
      'R UpperArm',
      'R Forearm',
      'R Hand',
      a.set(
        shoulder.x + 0.12 + this.key[0] * 0.9,
        shoulder.y + this.key[1],
        shoulder.z + this.key[2],
      ),
      b.set(-0.75, -0.7, -0.2),
    )
    p.grip('R', 0.95)
    const left = p.at[p.id('L UpperArm')]
    const up = mood === 'block' ? 0.05 : -0.24
    p.reach(
      'L UpperArm',
      'L Forearm',
      'L Hand',
      a.set(left.x + 0.16, left.y + up, left.z + 0.18 - twist * 0.16),
      b.set(0.7, -0.6, -0.5),
    )
    p.grip('L', 0.55)
  }
  /** Over the rail and into the water, or down on the sand. */
  private beaten(f: Fighter) {
    const p = this.person.pose
    const t = Math.min(1, f.t * 3)
    for (const s of ['L', 'R'] as const) {
      const m = s === 'L' ? 1 : -1
      const w = Math.sin(this.time * 15 + m * 1.3) * 0.28
      p.place()
      const sh = p.at[p.id(`${s} UpperArm`)]
      p.reach(
        `${s} UpperArm`,
        `${s} Forearm`,
        `${s} Hand`,
        a.set(sh.x + m * 0.4 * t, sh.y + (0.36 + w) * t, sh.z + 0.12),
        b.set(m, -0.2, -0.4),
      )
      p.grip(s, 0.15)
      const hip = p.at[p.id(`${s} Thigh`)]
      p.reach(
        `${s} Thigh`,
        `${s} Calf`,
        `${s} Foot`,
        a.set(hip.x + m * 0.1, hip.y - 0.62, hip.z + 0.25 * m * Math.cos(this.time * 11)),
        b.set(m * 0.2, 0.1, 1),
      )
    }
  }
  private attach(turn: Quaternion, armed: boolean) {
    const { person } = this
    const p = person.pose
    const head = p.id('Head')
    this.hat.matrixWorld.compose(person.worldAt[head], person.worldTurn[head], one)
    const hips = p.id('Pelvis')
    this.belt.matrixWorld.compose(person.worldAt[hips], person.worldTurn[hips], one)
    const hand = p.id('R Hand')
    if (armed) {
      // Blade along its own direction, edge leading
      a.set(this.key[3], this.key[4], this.key[5]).normalize().applyQuaternion(turn)
      q1.setFromUnitVectors(Y, a)
      b.copy(person.worldAt[p.id('R Finger2')]).lerp(person.worldAt[hand], 0.25)
      this.sword.matrixWorld.compose(b, q1, one)
      this.hilt.copy(b)
      this.tip.copy(b).addScaledVector(a, 0.78)
    } else {
      // Hung at the hip
      q1.copy(person.worldTurn[hips]).multiply(q2.setFromAxisAngle(X, 2.55))
      b.set(0.19, 0.03, 0.02).applyQuaternion(person.worldTurn[hips]).add(person.worldAt[hips])
      this.sword.matrixWorld.compose(b, q1, one)
    }
    for (let k = 0; k < 3; k++) this.casts[k].matrixWorld.copy(this.meshes[k].matrixWorld)
  }
  set visible(on: boolean) {
    for (const m of [...this.meshes, ...this.casts]) m.visible = on
  }
  set fade(v: number) {
    this.person.uniforms.uFade.value = v
    for (const m of [this.hat, this.belt, this.sword]) m.visible = v > 0.5
  }
  dispose() {
    for (const t of this.trash) t.dispose()
    this.person.dispose()
  }
}
