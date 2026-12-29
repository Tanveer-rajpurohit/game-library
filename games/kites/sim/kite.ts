import { clamp, damp } from '../../../engine/core/math'

export const DT = 1 / 120
export interface V3 {
  x: number
  y: number
  z: number
}
export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z })
const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z
const len = (a: V3) => Math.hypot(a.x, a.y, a.z)

/** Wind over the field: stronger higher up, with slow swells and quick gusts that travel. */
export class Wind {
  time = 0
  /** Heading it blows towards */
  readonly to: number
  readonly base: number
  readonly gust: number
  constructor(base: number, gust: number, to = 0) {
    this.base = base
    this.gust = gust
    this.to = to
  }
  /** 0.6 to 1.6 or so: how the wind is right now at a place */
  swell(x: number, z: number) {
    const t = this.time
    const along = (x * Math.sin(this.to) + z * Math.cos(this.to)) / Math.max(2, this.base)
    const q = t - along
    return (
      1 +
      this.gust *
        (Math.sin(q * 0.31) * 0.42 +
          Math.sin(q * 0.83 + 1.3) * 0.33 +
          Math.sin(q * 2.1 + 0.4) * 0.16)
    )
  }
  at(p: V3, out: V3) {
    const h = clamp(p.y, 0.5, 220)
    const v = this.base * (h / 30) ** 0.17 * this.swell(p.x, p.z)
    const a = this.to + Math.sin(this.time * 0.17 + p.y * 0.01) * 0.1 * (1 + this.gust)
    out.x = Math.sin(a) * v
    out.z = Math.cos(a) * v
    out.y = Math.sin(this.time * 0.9 + p.x * 0.05) * 0.25 * this.gust
    return out
  }
}

/** What each kind of kite is like in the air */
export interface Build {
  /** Kilograms and square metres */
  mass: number
  area: number
  /** How far it leans back on its bridle: more pulls harder, less flies higher */
  lean: number
  /** How quickly it spins on a slack line */
  spin: number
  /** Tail: keeps the nose up, 0 for none */
  tail: number
  /** How well a tight line holds the nose where it is */
  hold: number
  /** Newtons the line can take */
  strong: number
  /** Drag of cloth and tail */
  drag: number
}
export type Kind = 'patang' | 'swallow' | 'dragon' | 'bebean' | 'janggan'
export const BUILDS: Record<Kind, Build> = {
  // A paper fighter without a tail: nervous and very quick
  patang: {
    mass: 0.045,
    area: 0.34,
    lean: 0.3,
    spin: 7.5,
    tail: 0,
    hold: 7,
    strong: 20,
    drag: 0.03,
  },
  swallow: {
    mass: 0.14,
    area: 0.8,
    lean: 0.3,
    spin: 4.4,
    tail: 0.5,
    hold: 5,
    strong: 46,
    drag: 0.05,
  },
  // Head of a long train: heavy to turn, lovely when it does
  dragon: {
    mass: 0.6,
    area: 2.6,
    lean: 0.28,
    spin: 2.5,
    tail: 0.65,
    hold: 3.6,
    strong: 150,
    drag: 0.16,
  },
  // Fish-tailed giant
  bebean: {
    mass: 3.2,
    area: 9,
    lean: 0.27,
    spin: 1.7,
    tail: 1.5,
    hold: 3,
    strong: 580,
    drag: 0.35,
  },
  // Giant with a tail of a hundred metres
  janggan: {
    mass: 3.5,
    area: 11,
    lean: 0.29,
    spin: 1.2,
    tail: 2.6,
    hold: 3,
    strong: 760,
    drag: 0.32,
  },
}
/** What the hands do */
export interface Hands {
  /** 0 to 1: take line in */
  pull: number
  /** 0 to 1: let line run */
  give: number
  /** -1 to 1: hand to the left or right, which turns the nose that way on a loose line */
  lean: number
  /** A short sharp tug */
  jerk: boolean
}
export const rest = (): Hands => ({ pull: 0, give: 0, lean: 0, jerk: false })
export type State = 'ready' | 'fly' | 'down' | 'cut' | 'snapped'

/** One kite, its line and the hands that hold it. */
export class Kite {
  readonly build: Build
  readonly kind: Kind
  readonly hand: V3
  readonly p = v3()
  readonly v = v3()
  /** Heading of the nose on the sky as seen by the flyer: 0 up, positive to the left */
  nose = 0
  turn = 0
  /** Metres of line let out */
  line = 12
  /** Newtons, smoothed; and as a share of what the line can take */
  pull = 0
  /** Metres a second the line runs in (positive) or out */
  reel = 0
  state: State = 'ready'
  /** Seconds in this state */
  t = 0
  /** 1 fresh, 0 worn through */
  life = 1
  /** Seconds the line has been over its limit */
  strain = 0
  private tug = 0
  private was = false
  private readonly spinBias: number
  readonly most: number
  /** Height of the ground under a point */
  ground: (x: number, z: number) => number = () => 0
  // --- Axes, for drawing: towards the hand, along the nose, and out of its left side ---
  readonly u = v3()
  readonly d = v3()
  readonly s = v3()
  private readonly w = v3()

  constructor(kind: Kind, hand: V3, most = 160, seed = 0.5) {
    this.kind = kind
    this.build = BUILDS[kind]
    this.hand = hand
    this.most = most
    // No two kites are quite straight.
    this.spinBias = seed < 0.5 ? -1 : 1
  }
  get tight() {
    return this.pull / this.build.strong
  }
  get flying() {
    return this.state === 'fly'
  }
  /** Held up downwind by a friend, ready to go. */
  ready(wind: Wind, line = 14) {
    this.line = line
    const a = wind.to
    this.p.x = this.hand.x + Math.sin(a) * line * 0.985
    this.p.z = this.hand.z + Math.cos(a) * line * 0.985
    this.p.y = Math.max(this.hand.y + 0.4, this.ground(this.p.x, this.p.z) + 1.9)
    this.v.x = this.v.y = this.v.z = 0
    this.nose = this.turn = this.pull = this.reel = this.strain = 0
    this.life = 1
    this.go('ready')
    this.axes()
  }
  go(s: State) {
    this.state = s
    this.t = 0
  }
  /** Direction of the nose and the sides, square to the line. */
  axes() {
    const { u, d, s, p, hand } = this
    u.x = hand.x - p.x
    u.y = hand.y - p.y
    u.z = hand.z - p.z
    const l = len(u) || 1
    u.x /= l
    u.y /= l
    u.z /= l
    // "Up" on the sky: the way straight up, laid square to the line
    let [ax, ay, az] = [-u.x * u.y, 1 - u.y * u.y, -u.z * u.y]
    let q = Math.hypot(ax, ay, az)
    if (q < 1e-3) {
      ax = 1
      ay = az = 0
      q = 1
    }
    ax /= q
    ay /= q
    az /= q
    // Left as seen by the flyer, who looks along -u
    const bx = u.y * az - u.z * ay
    const by = u.z * ax - u.x * az
    const bz = u.x * ay - u.y * ax
    const [c, i] = [Math.cos(this.nose), Math.sin(this.nose)]
    d.x = ax * c + bx * i
    d.y = ay * c + by * i
    d.z = az * c + bz * i
    s.x = bx * c - ax * i
    s.y = by * c - ay * i
    s.z = bz * c - az * i
  }

  step(h: Hands, wind: Wind) {
    const dt = DT
    this.t += dt
    const b = this.build
    const { p, v, u, d, w, hand } = this
    this.axes()
    wind.at(p, w)
    if (this.state === 'ready') {
      this.pull = damp(this.pull, h.pull > 0 || h.jerk ? b.strong * 0.2 : 0, 8, dt)
      // Goes up when the line is pulled, or with a tug.
      if ((h.pull > 0 && this.t > 0.25) || h.jerk) {
        this.go('fly')
        v.y = 3.2
      }
      return
    }
    const flying = this.state === 'fly'
    if (this.state === 'down') {
      v.x = v.y = v.z = 0
      this.pull = damp(this.pull, 0, 6, dt)
      return
    }
    // --- Hands ---
    if (h.jerk && !this.was) this.tug = 1
    this.was = h.jerk
    this.tug = damp(this.tug, 0, 7, dt)
    const loose = 1 - clamp(this.tight * 2.6, 0, 1)
    // Line runs out as fast as the kite takes it, and comes in slower against a hard pull.
    const out = h.give * (1.5 + 9.5 * clamp(this.tight * 2.2, 0, 1))
    const back = h.pull * 5.2 * (1 - 0.75 * clamp(this.tight * 1.1, 0, 1))
    this.reel = flying ? damp(this.reel, back - out + this.tug * 7, 12, dt) : 0
    if (flying) this.line = clamp(this.line - this.reel * dt, 4, this.most)

    // --- The nose ---
    const held = clamp(this.tight * 3.3, 0, 1)
    const air = Math.hypot(w.x - v.x, w.y - v.y, w.z - v.z)
    const lively = clamp(air / 5, 0.15, 1.6)
    // Loose, it spins; a leaning hand picks the side and the speed.
    const want = flying ? (h.lean || this.spinBias * 0.14 * loose) * b.spin * lively : 5
    const turning = flying ? 1 - held * 0.72 : 1
    let twist = (want * turning - this.turn) * (flying ? 5.5 : 1.5)
    // A tail hangs down and pulls the nose up again.
    twist -= Math.sin(this.nose) * b.tail * 5 * lively
    twist -= this.turn * held * b.hold * 0.5
    this.turn += twist * dt
    this.nose += this.turn * dt
    if (this.nose > Math.PI) this.nose -= Math.PI * 2
    if (this.nose < -Math.PI) this.nose += Math.PI * 2

    // --- Air on the sail: a flat plate leaning back on its bridle ---
    const lean = b.lean * (flying ? 0.35 + 0.65 * Math.max(held, 0.3) : 0.2)
    const [cb, sb] = [Math.cos(lean), Math.sin(lean)]
    const n = this.n
    n.x = -u.x * cb + d.x * sb
    n.y = -u.y * cb + d.y * sb
    n.z = -u.z * cb + d.z * sb
    const a = this.a
    a.x = w.x - v.x
    a.y = w.y - v.y
    a.z = w.z - v.z
    const into = dot(a, n)
    const push = 0.6 * 1.7 * b.area * into * Math.abs(into) * (flying ? 1 : 0.35)
    const drag = 0.6 * b.drag * air
    const f = this.f
    f.x = n.x * push + a.x * drag
    f.y = n.y * push + a.y * drag - 9.81 * b.mass
    f.z = n.z * push + a.z * drag
    // The line itself weighs and drags a little.
    const heavy = b.mass + (flying ? this.line * 0.0004 : 0)
    v.x += (f.x / heavy) * dt
    v.y += (f.y / heavy) * dt
    v.z += (f.z / heavy) * dt
    // Side slip dies quickly: a kite flies along its nose, not across it.
    const slip = dot(v, this.s) * (1 - Math.exp(-dt * 2.2))
    v.x -= this.s.x * slip
    v.y -= this.s.y * slip
    v.z -= this.s.z * slip
    p.x += v.x * dt
    p.y += v.y * dt
    p.z += v.z * dt

    // --- The line: it can pull, never push ---
    let load = 0
    if (flying) {
      const [x, y, z] = [p.x - hand.x, p.y - hand.y, p.z - hand.z]
      const l = Math.hypot(x, y, z) || 1
      if (l > this.line) {
        const [ux, uy, uz] = [x / l, y / l, z / l]
        const over = l - this.line
        p.x -= ux * over
        p.y -= uy * over
        p.z -= uz * over
        // Outward speed is taken by the line, down to the speed it is being reeled at.
        const away = v.x * ux + v.y * uy + v.z * uz + this.reel
        if (away > 0) {
          v.x -= ux * away
          v.y -= uy * away
          v.z -= uz * away
          load = (away * heavy) / dt
        }
      }
    }
    this.pull = damp(this.pull, Math.min(load, b.strong * 3), 10, dt)
    if (flying) {
      this.strain = clamp(
        this.strain + (this.tight > 1 ? dt * (this.tight - 0.9) * 1.6 : -dt * 0.6),
        0,
        1,
      )
      if (this.strain >= 1) this.go('snapped')
      else if (this.life <= 0) this.go('cut')
    }
    const floor = this.ground(p.x, p.z) + 0.25
    if (p.y < floor) {
      p.y = floor
      if (flying) this.go('down')
      v.x = v.y = v.z = 0
    }
  }
  private readonly n = v3()
  private readonly a = v3()
  private readonly f = v3()
}

/** Closest points of two straight lines, each from a hand to a kite. */
export function meet(a: Kite, b: Kite) {
  const [p, q] = [a.hand, b.hand]
  const d1 = v3(a.p.x - p.x, a.p.y - p.y, a.p.z - p.z)
  const d2 = v3(b.p.x - q.x, b.p.y - q.y, b.p.z - q.z)
  const r = v3(p.x - q.x, p.y - q.y, p.z - q.z)
  const [A, E, F, C, B] = [dot(d1, d1), dot(d2, d2), dot(d2, r), dot(d1, r), dot(d1, d2)]
  const k = A * E - B * B
  let s = k > 1e-6 ? clamp((B * F - C * E) / k, 0, 1) : 0
  let t = (B * s + F) / E
  if (t < 0 || t > 1) {
    t = clamp(t, 0, 1)
    s = clamp((B * t - C) / A, 0, 1)
  }
  const x = v3(p.x + d1.x * s, p.y + d1.y * s, p.z + d1.z * s)
  const y = v3(q.x + d2.x * t, q.y + d2.y * t, q.z + d2.z * t)
  return { s, t, at: x, gap: Math.hypot(x.x - y.x, x.y - y.y, x.z - y.z) }
}
