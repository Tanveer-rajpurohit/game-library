import { clamp, damp, lerp, wrapAngle } from '../../../engine/core/math'
import type { Sea } from './sea'

export type ShipKind = 'sloop' | 'brig' | 'galleon'
export interface ShipClass {
  name: string
  long: number
  beam: number
  deep: number
  deck: number
  rail: number
  rise: number
  aft: number
  /** Guns on each side */
  guns: number
  /** Share of the length from the stern, height above the deck */
  masts: readonly (readonly [number, number])[]
  /** Raised hatches on the main deck: share of the length, half width */
  hatches: readonly (readonly [number, number])[]
  hull: number
  /** Fastest it goes with the wind behind it, metres a second */
  speed: number
  /** Turn at full speed, radians a second */
  turn: number
  hold: number
}
/** Sizes match blender/ships.py. */
export const CLASSES: Record<ShipKind, ShipClass> = {
  sloop: {
    name: 'Sloop',
    long: 20,
    beam: 6.2,
    deep: 1.7,
    deck: 1.6,
    rail: 0.95,
    rise: 0.9,
    aft: 0.26,
    guns: 4,
    masts: [[0.56, 19]],
    hatches: [[0.4, 0.8]],
    hull: 100,
    speed: 14.5,
    turn: 0.42,
    hold: 20,
  },
  brig: {
    name: 'Brig',
    long: 30,
    beam: 8.6,
    deep: 2.6,
    deck: 2.5,
    rail: 1.1,
    rise: 1.9,
    aft: 0.27,
    guns: 8,
    masts: [
      [0.7, 23],
      [0.4, 25],
    ],
    hatches: [
      [0.56, 1.2],
      [0.82, 0.8],
    ],
    hull: 190,
    speed: 13,
    turn: 0.31,
    hold: 45,
  },
  galleon: {
    name: 'Galleon',
    long: 42,
    beam: 11.6,
    deep: 3.6,
    deck: 3.9,
    rail: 1.2,
    rise: 2.5,
    aft: 0.28,
    guns: 13,
    masts: [
      [0.77, 27],
      [0.5, 31],
      [0.23, 22],
    ],
    hatches: [
      [0.56, 1.2],
      [0.82, 0.8],
    ],
    hull: 360,
    speed: 11.2,
    turn: 0.22,
    hold: 90,
  },
}
/** Height of the main deck where someone stands, hatches included */
export function deckAt(c: ShipClass, left: number, on: number) {
  for (const [t, w] of c.hatches)
    if (Math.abs(left) < w && Math.abs(on - (t - 0.5) * c.long) < w * 0.8) return c.deck + 0.25
  return c.deck
}
/** Half the width of the hull at a share of the length from the stern, at deck height */
export function halfWidth(c: ShipClass, t: number) {
  const s = clamp(t / 0.42, 0, 1)
  const plan =
    t < 0.5 ? lerp(0.76, 1, s * s * (3 - 2 * s)) : Math.max(0, 1 - ((t - 0.5) / 0.5) ** 2.7) ** 0.85
  return (c.beam / 2) * plan
}

export interface Helm {
  /** -1 left to 1 right */
  steer: number
  /** 0 furled to 3 everything up */
  sails: number
}
export interface Wind {
  /** Heading it blows towards */
  to: number
  /** 0 to 1.6, 1 is a fresh breeze */
  force: number
}
export interface Tuning {
  speed: number
  turn: number
  hull: number
}
/** How well a ship sails with the wind at this angle: 0 is from dead behind, pi from dead ahead. */
export function drive(angle: number) {
  const a = Math.abs(wrapAngle(angle))
  // Best a little off the stern, fair on the beam, slow but never stuck into the wind
  if (a < 0.9) return lerp(0.9, 1, a / 0.9)
  if (a < 1.75) return lerp(1, 0.78, (a - 0.9) / 0.85)
  if (a < 2.45) return lerp(0.78, 0.3, (a - 1.75) / 0.7)
  return lerp(0.3, 0.2, (a - 2.45) / 0.69)
}

/** A sailing ship that rides the waves. */
export class Ship {
  readonly kind: ShipKind
  readonly def: ShipClass
  readonly tune: Tuning
  x = 0
  y = 0
  z = 0
  yaw = 0
  pitch = 0
  roll = 0
  vx = 0
  vz = 0
  /** Turn rate */
  spin = 0
  /** Sails set, easing towards what was asked */
  sails = 0
  hull: number
  /** Share of the hull that no hit can take: some ships must be won by hand */
  floor = 0
  /** 1 whole, 0 in shreds */
  canvas = 1
  /** Seconds since it began to go down, or -1 */
  sinking = -1
  /** Held alongside another ship or at anchor */
  held = false
  private vy = 0
  private vp = 0
  private vr = 0

  constructor(kind: ShipKind, tune: Partial<Tuning> = {}) {
    this.kind = kind
    this.def = CLASSES[kind]
    this.tune = { speed: 1, turn: 1, hull: 1, ...tune }
    this.hull = this.most
  }
  get most() {
    return this.def.hull * this.tune.hull
  }
  get speed() {
    return this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw)
  }
  get afloat() {
    return this.sinking < 0
  }
  place(x: number, z: number, yaw: number, sea: Sea) {
    this.x = x
    this.z = z
    this.yaw = yaw
    this.y = sea.height(x, z)
    this.vx = this.vz = this.spin = this.vy = this.vp = this.vr = 0
  }
  /** Where a point of the ship is in the world: metres left, up from the waterline, forward. */
  point(left: number, up: number, on: number) {
    const s = Math.sin(this.yaw)
    const c = Math.cos(this.yaw)
    // Small tilts: heel first, then pitch
    const l = left * Math.cos(this.roll) - up * Math.sin(this.roll)
    const u = left * Math.sin(this.roll) + up * Math.cos(this.roll)
    const f = on * Math.cos(this.pitch) + u * Math.sin(this.pitch)
    const h = u * Math.cos(this.pitch) - on * Math.sin(this.pitch)
    return { x: this.x + l * c + f * s, y: this.y + h, z: this.z - l * s + f * c }
  }
  hit(damage: number, canvas = 0) {
    if (!this.afloat) return
    this.hull = Math.max(Math.min(this.hull, this.most * this.floor), this.hull - damage)
    this.canvas = Math.max(0, this.canvas - canvas)
    if (this.hull <= 0) this.sinking = 0
  }

  step(dt: number, helm: Helm, wind: Wind, sea: Sea) {
    const c = this.def
    const s = Math.sin(this.yaw)
    const q = Math.cos(this.yaw)
    this.sails = damp(this.sails, this.held || !this.afloat ? 0 : clamp(helm.sails, 0, 3), 0.9, dt)
    const set = this.sails / 3
    const rough = sea.stormy(this.x, this.z)
    const push =
      drive(wind.to - this.yaw) *
      (0.35 + 0.65 * this.canvas) *
      (0.75 + 0.25 * Math.min(1.4, wind.force + rough * 0.4))
    const want = this.afloat ? c.speed * this.tune.speed * set * push : 0
    let ahead = this.vx * s + this.vz * q
    let side = this.vx * q - this.vz * s
    ahead += (want - ahead) * (1 - Math.exp(-dt * (want > ahead ? 0.32 : this.held ? 1.6 : 0.2)))
    // The keel stops it from sliding sideways, though not at once.
    side *= Math.exp(-dt * 1.5)
    this.vx = s * ahead + q * side
    this.vz = q * ahead - s * side
    // A rudder needs water flowing past it, but a ship is never quite helpless.
    const flow = clamp(ahead / (c.speed * 0.5), 0.3, 1.05)
    const turn = this.afloat && !this.held ? -helm.steer * c.turn * this.tune.turn * flow : 0
    this.spin = damp(this.spin, turn, 1.5, dt)
    this.yaw = wrapAngle(this.yaw + this.spin * dt)
    this.x += this.vx * dt
    this.z += this.vz * dt
    this.ride(dt, wind, sea, ahead)
  }

  /** Lifts, pitches and heels with the water under the bow, stern and both sides. */
  private ride(dt: number, wind: Wind, sea: Sea, ahead: number) {
    const c = this.def
    const s = Math.sin(this.yaw)
    const q = Math.cos(this.yaw)
    const f = c.long * 0.36
    const w = c.beam * 0.42
    const at = (left: number, on: number) =>
      sea.height(this.x + left * q + on * s, this.z - left * s + on * q)
    const bow = at(0, f)
    const stern = at(0, -f)
    const port = at(w, 0)
    const star = at(-w, 0)
    let y = (bow + stern + port + star) / 4
    let pitch = -Math.atan2(bow - stern, f * 2) * 0.8
    let roll = Math.atan2(port - star, w * 2) * 0.62
    // The wind leans on the sails, and a hard turn throws the ship outwards.
    roll +=
      Math.sin(wind.to - this.yaw) * -0.1 * (this.sails / 3) * wind.force -
      this.spin * ahead * 0.028
    if (!this.afloat) {
      this.sinking += dt
      const t = this.sinking
      y -= t * t * 0.16 + t * 0.25
      pitch += Math.min(0.75, t * 0.06)
      roll += Math.min(0.5, t * 0.045)
    }
    const heavy = 30 / (c.long + 10)
    this.vy += ((y - this.y) * 9 * heavy - this.vy * 4.2) * dt
    this.vp += ((pitch - this.pitch) * 7 * heavy - this.vp * 3.2) * dt
    this.vr += ((roll - this.roll) * 6 * heavy - this.vr * 2.3) * dt
    this.y += this.vy * dt
    this.pitch += this.vp * dt
    this.roll += this.vr * dt
  }
}

/** Pushes two hulls apart. Returns how hard they met, metres a second. */
export function bump(a: Ship, b: Ship) {
  let worst = 0
  for (const [p, q] of [
    [a, b],
    [b, a],
  ] as const) {
    // Three circles down the length of one against a box of the other
    for (const t of [-0.36, 0, 0.36]) {
      const r = p.def.beam * (t ? 0.36 : 0.46)
      const px = p.x + Math.sin(p.yaw) * p.def.long * t
      const pz = p.z + Math.cos(p.yaw) * p.def.long * t
      const s = Math.sin(q.yaw)
      const c = Math.cos(q.yaw)
      const f = (px - q.x) * s + (pz - q.z) * c
      const l = (px - q.x) * c - (pz - q.z) * s
      const gf = clamp(f, -q.def.long * 0.46, q.def.long * 0.46)
      const half = halfWidth(q.def, gf / q.def.long + 0.5)
      const gl = clamp(l, -half, half)
      let nl = l - gl
      let nf = f - gf
      let d = Math.hypot(nl, nf)
      let deep = r - d
      if (d < 1e-4) {
        nl = Math.sign(l) || 1
        nf = 0
        d = 1
        deep = r + half - Math.abs(l)
      }
      if (deep <= 0) continue
      const nx = (nl * c + nf * s) / d
      const nz = (-nl * s + nf * c) / d
      const share = q.def.long / (p.def.long + q.def.long)
      p.x += nx * deep * share
      p.z += nz * deep * share
      q.x -= nx * deep * (1 - share)
      q.z -= nz * deep * (1 - share)
      const into = (p.vx - q.vx) * nx + (p.vz - q.vz) * nz
      if (into < 0) {
        worst = Math.max(worst, -into)
        p.vx -= nx * into * share
        p.vz -= nz * into * share
        q.vx += nx * into * (1 - share)
        q.vz += nz * into * (1 - share)
      }
    }
  }
  return worst
}
