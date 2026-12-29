import { Quaternion, Vector3 } from 'three'
import { clamp, damp, lerp, smoothstep } from '../../../engine/core/math'
import { Pose } from '../../../engine/people/person'
import { BOARD, type Rider } from '../sim/rider'

const q = new Quaternion()
const a = new Vector3()
const b = new Vector3()
const l = new Vector3()
const r2 = new Vector3()
const PI = Math.PI
const UP = new Vector3(0, 1, 0)

/**
 * Stands a person on a longboard. Works in the board's own space: z along the deck, x to the left.
 * Left foot in front, chest to the right, as most people ride.
 */
export class Stance {
  /** Eased copies of what the rider is doing, so nothing snaps */
  private low = 0.2
  private fold = 0
  private kick = 0
  private slide = 0
  private air = 0
  private side = 0
  private grab = 0
  private brace = 0
  private time = Math.random() * 9
  fallen = 0

  pose(p: Pose, r: Rider, dt: number, push: number) {
    this.time += dt
    const t = this.time
    const { rest } = p.body
    const leg = rest[p.id('L Thigh')].y - rest[p.id('L Foot')].y
    const tall = p.body.height / 1.8
    const air = r.mood === 'air' ? 1 : 0
    this.fold = damp(this.fold, r.tuck, 7, dt)
    this.slide = damp(this.slide, r.mood === 'slide' ? 1 : 0, 9, dt)
    this.air = damp(this.air, air, 10, dt)
    this.kick = damp(this.kick, r.trick && r.trick !== 'grab' ? 1 : 0, 14, dt)
    this.grab = damp(this.grab, r.trick === 'grab' ? 1 : 0, 10, dt)
    this.side = damp(this.side, r.lean, 8, dt)
    this.brace = damp(this.brace, clamp(r.wobble * 1.4, 0, 1), 6, dt)
    // --- How low the hips are ---
    const want = Math.max(
      r.load * 0.85,
      this.fold * 0.82,
      this.slide * 0.72,
      0.24 + Math.abs(this.side) * 0.22,
      this.grab * 0.95,
      air * 0.5,
    )
    this.low = damp(this.low, want, 11, dt)
    const hip = lerp(leg * 1.02, leg * 0.46, this.low) + BOARD + 0.1
    const shake = this.brace * 0.025
    const jx = Math.sin(t * 31) * shake
    // The body leans into the turn with the feet as the pivot; sliding leans it back uphill.
    const tip = this.side * 0.16 + jx
    const away = this.slide * 0.2 * Math.sign(r.skew || 1)
    p.hips.set(
      tip * 0.9 + 0.05 * (1 - this.fold),
      hip,
      lerp(-0.03, 0.05, this.fold) - this.slide * 0.04,
    )

    // --- Hips and spine: turned to the side, folding forwards over the front knee ---
    const face = lerp(-1.18, -0.62, this.fold) + r.skew * 0.55 + this.side * 0.12
    const bow = lerp(0.24, 0.95, this.fold) + this.low * 0.2 + this.grab * 0.35 - this.slide * 0.12
    const breathe = Math.sin(t * 1.9) * 0.012
    p.set('Pelvis', Pose.euler(q, face - 0.15, bow * 0.55, -this.side * 0.12))
    const twist = lerp(0.36, 0.3, this.fold)
    ;['Spine', 'Spine1', 'Spine2'].forEach((n, k) => {
      const f = (k + 1) / 3
      p.set(
        n,
        Pose.euler(
          q,
          face + twist * f,
          bow * (0.62 + 0.5 * f) + breathe,
          -this.side * 0.14 * (1 + f) - away * f,
        ),
      )
    })
    const look = this.side * 0.42 + r.skew * 0.12
    p.set('Neck', Pose.euler(q, face * 0.45 + look * 0.4, bow * 0.4, -this.side * 0.12))
    p.set(
      'Head',
      Pose.euler(q, look - 0.08, lerp(0.04, -0.06, this.fold) + breathe, this.side * -0.08),
    )
    for (const s of ['L', 'R']) p.set(`${s} Clavicle`, p.turn[p.id('Spine2')])

    // --- Feet stay on the deck. In a kickflip they lift off it, pushing off they step down ---
    const lift = this.kick * 0.24 + this.air * 0.02
    const stride = smoothstep(0, 1, push) * smoothstep(1, 0.86, push) * (push > 0 ? 1 : 0)
    const foot = (s: 'L' | 'R', x: number, y: number, z: number, yaw: number, knee: number) => {
      a.set(x, y + 0.085 * tall + BOARD, z)
      // The deck turns under the rider in a slide, and the feet go with it.
      a.applyAxisAngle(UP, r.skew)
      b.set(Math.sin(knee + r.skew), 0.25, Math.cos(knee + r.skew))
      p.reach(`${s} Thigh`, `${s} Calf`, `${s} Foot`, a, b)
      p.set(`${s} Foot`, Pose.euler(q, yaw + r.skew, 0, -this.side * 0.12))
      p.turn[p.id(`${s} Toe0`)].copy(p.turn[p.id(`${s} Foot`)])
    }
    foot('L', 0.02, lift * 1.1, 0.29, -0.95, lerp(-0.95, -0.35, this.fold))
    const sweep = push > 0 ? Math.sin(push * PI * 2 - PI / 2) : 0
    foot(
      'R',
      lerp(0, -0.24, stride),
      lift - stride * (BOARD + 0.02) + Math.max(0, -sweep) * stride * 0.12,
      lerp(-0.31, 0.1 - sweep * 0.42, stride),
      lerp(-1.5, -0.4, stride),
      lerp(-1.75, -0.6, Math.max(this.fold * 0.6, stride)),
    )

    // --- Arms: low and loose, elbows behind, hands no higher than the ribs unless something happens ---
    p.place()
    const chest = p.at[p.id('Spine2')]
    const sway = Math.sin(t * 1.3) * 0.012
    const f = this.fold
    const sl = this.slide
    const g = this.grab
    const lively = clamp(this.air * 0.8 + this.brace * 0.7, 0, 1)
    // The chest looks to the rider's right, so "behind" is mostly to the left.
    const out = lerp(0.3, 0.52, lively) + Math.abs(this.side) * 0.08
    const high = lerp(-0.4, -0.1, lively)
    const lean = this.side * 0.08
    const L = l.set(chest.x - 0.13 + lean, chest.y + high + sway, chest.z + out)
    const R = r2.set(chest.x - 0.02 - lean, chest.y + high + 0.05 - sway, chest.z - out * 0.9)
    // Tuck: arms straight back beside the hips, like a ski racer
    L.lerp(b.set(p.hips.x + 0.2, p.hips.y + 0.1, p.hips.z - 0.3), f)
    R.lerp(b.set(p.hips.x - 0.2, p.hips.y + 0.12, p.hips.z - 0.34), f)
    // Slide: one hand skims the road on the uphill side, the other balances low across the body
    const s = Math.sign(r.skew || 1)
    L.lerp(b.set(chest.x - 0.2, chest.y - 0.16, chest.z + 0.42), sl * (1 - f))
    R.lerp(b.set(chest.x + s * 0.16, BOARD + 0.3, chest.z - 0.42), sl * 0.75 * (1 - f))
    // Grab: back hand holds the edge of the deck, front arm swings up and out
    R.lerp(b.set(-0.1, BOARD + 0.07, 0.02), g)
    L.lerp(b.set(chest.x + 0.05, chest.y + 0.12, chest.z + 0.46), g)
    const back = lerp(0.85, 1, f)
    p.reach('L UpperArm', 'L Forearm', 'L Hand', L, b.set(back, lerp(-0.55, 0.5, f), 0.12))
    p.reach(
      'R UpperArm',
      'R Forearm',
      'R Hand',
      R,
      b.set(lerp(back, -0.6, f), lerp(-0.55, 0.6, f), -0.3),
    )
    const loose = lerp(0.42, 0.28, lively)
    p.grip('L', lerp(loose, 0.95, f), 0.12, 0)
    p.grip('R', lerp(lerp(loose, 0.95, f), 0.9, g), 0.12, 0)
  }

  /** Thrown off: rolling at first, then sliding on the back, then sitting up. */
  tumble(p: Pose, r: Rider, dt: number) {
    this.time += dt
    const k = r.since
    const curl = smoothstep(0, 0.25, k) * smoothstep(1.5, 1, k)
    p.hips.set(0, 0.32 + 0.22 * smoothstep(0.35, 0, k), 0)
    p.set('Pelvis', Pose.euler(q, 0, 0.2, 0))
    ;['Spine', 'Spine1', 'Spine2', 'Neck', 'Head'].forEach((n, i) => {
      p.set(
        n,
        Pose.euler(q, 0, 0.2 + curl * 0.2 * (i + 1), Math.sin(this.time * 7 + i) * 0.1 * curl),
      )
    })
    for (const s of ['L', 'R'] as const) {
      const m = s === 'L' ? 1 : -1
      p.set(`${s} Clavicle`, p.turn[p.id('Spine2')])
      const w = Math.sin(this.time * 9 + m) * 0.22 * curl
      a.set(0.14 * m, 0.1 + w, 0.62 + w * m)
      p.reach(`${s} Thigh`, `${s} Calf`, `${s} Foot`, a, b.set(0.3 * m, 1, 0.2))
      p.turn[p.id(`${s} Toe0`)].copy(p.turn[p.id(`${s} Foot`)])
      p.place()
      const c = p.at[p.id('Spine2')]
      a.set((0.5 + w) * m, c.y + 0.12 + w, c.z + 0.18 - w)
      p.reach(`${s} UpperArm`, `${s} Forearm`, `${s} Hand`, a, b.set(0.4 * m, -0.6, -0.3))
      p.grip(s, 0.35)
    }
    this.low = 0.9
  }
}
