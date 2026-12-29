import { clamp, damp, rng, wrapAngle } from '../../../engine/core/math'
import { DT, type Hands, type Kind, Kite, meet, rest, type V3, v3, Wind } from './kite'
import { Pilot, sky, spot } from './pilot'

export type PlaceId = 'jaipur' | 'weifang' | 'bali'
export const PLACE_IDS: readonly PlaceId[] = ['jaipur', 'weifang', 'bali']
export type Mode = 'contest' | 'free'
export const MODES: readonly Mode[] = ['contest', 'free']
export const LEVELS = ['Gentle', 'Fresh', 'Wild'] as const
export type Level = (typeof LEVELS)[number]

export interface Place {
  kites: readonly Kind[]
  /** Where the flyer's hand is */
  hand: V3
  wind: number
  gust: number
  /** Metres of line on the reel */
  reel: number
  /** Seconds a contest lasts */
  time: number
  /** Points for bronze, silver and gold */
  medals: readonly [number, number, number]
}
export const PLACES: Record<PlaceId, Place> = {
  jaipur: {
    kites: ['patang'],
    hand: v3(0, 13.4, 0),
    wind: 7.4,
    gust: 0.24,
    reel: 140,
    time: 180,
    medals: [200, 450, 800],
  },
  weifang: {
    kites: ['swallow', 'dragon'],
    hand: v3(0, 1.4, 0),
    wind: 7.6,
    gust: 0.16,
    reel: 120,
    time: 150,
    medals: [800, 1700, 2800],
  },
  bali: {
    kites: ['bebean', 'janggan'],
    hand: v3(0, 1.4, 0),
    wind: 9.2,
    gust: 0.3,
    reel: 160,
    time: 150,
    medals: [500, 1300, 2300],
  },
}
const HEAT: Record<Level, { wind: number; gust: number; skill: number }> = {
  Gentle: { wind: 0.94, gust: 0.7, skill: 0.25 },
  Fresh: { wind: 1, gust: 1, skill: 0.55 },
  Wild: { wind: 1.14, gust: 1.5, skill: 0.9 },
}
export interface Rival {
  kite: Kite
  pilot: Pilot
  /** Which paint it wears */
  paint: number
  /** Where it wants to be on the sky */
  side: number
  up: number
  line: number
  mood: 'climb' | 'roam' | 'hunt' | 'flee'
  t: number
  prey: Kite | null
}
/** Two lines that have caught each other */
export interface Clash {
  a: Kite
  b: Kite
  at: V3
  t: number
}
/** Something to fly through: a lantern on the sky */
export interface Lantern {
  side: number
  up: number
  lit: boolean
}
export type Event =
  | { kind: 'cut'; mine: boolean; loser: Kite; at: V3 }
  | { kind: 'clash' | 'apart' }
  | { kind: 'loot' | 'lantern' | 'figure'; points: number; text: string }
  | { kind: 'down' | 'snap' | 'up' | 'over' }
const FIGURES: readonly { name: string; at: readonly (readonly [number, number])[] }[] = [
  {
    name: 'The climb',
    at: [
      [0, -0.22],
      [0, 0],
      [0, 0.2],
    ],
  },
  {
    name: 'The wave',
    at: [
      [-0.34, 0],
      [-0.17, 0.14],
      [0, 0],
      [0.17, 0.14],
      [0.34, 0],
    ],
  },
  {
    name: 'The wheel',
    at: [
      [0, -0.2],
      [0.24, -0.06],
      [0.22, 0.17],
      [0, 0.26],
      [-0.22, 0.17],
      [-0.24, -0.06],
      [0, -0.2],
    ],
  },
  {
    name: 'The peak',
    at: [
      [-0.32, -0.16],
      [0, 0.24],
      [0.32, -0.16],
    ],
  },
  {
    name: 'The eight',
    at: [
      [0, 0],
      [0.2, 0.16],
      [0.36, 0],
      [0.2, -0.16],
      [0, 0],
      [-0.2, 0.16],
      [-0.36, 0],
      [-0.2, -0.16],
      [0, 0],
    ],
  },
]
/** How near on the sky counts as through */
export const NEAR = 0.075
export const STRETCH = 40

/** One flight at one festival, without any graphics. */
export class Festival {
  readonly id: PlaceId
  readonly place: Place
  readonly mode: Mode
  readonly level: Level
  readonly wind: Wind
  readonly me: Kite
  readonly rivals: Rival[] = []
  readonly clashes: Clash[] = []
  readonly events: Event[] = []
  phase: 'fly' | 'over' = 'fly'
  /** Seconds of the contest gone; starts with the first pull */
  clock = 0
  score = 0
  // --- Jaipur ---
  cuts = 0
  losses = 0
  loot = 0
  // --- Weifang ---
  lanterns: Lantern[] = []
  figure = ''
  figures = 0
  private clean = true
  // --- Bali ---
  /** Where the kite should be held: middle of the window on the sky */
  window = { side: 0, up: 0.75, r: 0.16 }
  inside = false
  held = 0
  /** Breath of the people on the line, 0 to 1 */
  crew = 1
  private crewOut = false
  /** Seconds until a new kite goes up */
  private back = 0
  private readonly rand: () => number
  private readonly seed: number

  constructor(
    id: PlaceId,
    mode: Mode,
    level: Level,
    kind: Kind,
    seed = 1,
    ground: (x: number, z: number) => number = () => 0,
  ) {
    this.id = id
    this.place = PLACES[id]
    this.mode = mode
    this.level = level
    this.seed = seed
    this.rand = rng(seed * 13 + 5)
    const h = HEAT[level]
    this.wind = new Wind(this.place.wind * h.wind, this.place.gust * h.gust)
    this.wind.time = this.rand() * 40
    this.me = new Kite(
      kind,
      v3(this.place.hand.x, this.place.hand.y, this.place.hand.z),
      this.place.reel,
      this.rand(),
    )
    this.me.ground = ground
    this.me.ready(this.wind)
    if (id === 'jaipur') this.neighbours(ground)
    if (id === 'bali') this.fleet(ground)
    if (id === 'weifang' && mode === 'contest') this.hang()
  }
  get left() {
    return Math.max(0, this.place.time - this.clock)
  }
  get medal() {
    const m = this.place.medals
    return this.score >= m[2] ? 3 : this.score >= m[1] ? 2 : this.score >= m[0] ? 1 : 0
  }

  // --- Who else is flying ---
  private neighbours(ground: Kite['ground']) {
    const spots = [
      [-17, 12.6, 5],
      [17, 14.2, 3],
      [-31, 13.2, -8],
      [30, 12.2, -9],
      [5, 14.8, -22],
    ]
    spots.forEach(([x, y, z], k) => {
      const kite = new Kite('patang', v3(x, y, z), 140, this.rand())
      kite.ground = ground
      const r: Rival = {
        kite,
        pilot: new Pilot(clamp(HEAT[this.level].skill + (this.rand() - 0.5) * 0.2, 0, 1)),
        paint: k + 1,
        side: 0,
        up: 0.8,
        line: 50,
        mood: 'climb',
        t: 0,
        prey: null,
      }
      this.launch(r)
      // Already up when you arrive
      for (let t = 0; t < 7 + k; t += DT)
        kite.step(r.pilot.step(kite, this.wind, r.side, r.up, r.line, DT), this.wind)
      this.rivals.push(r)
    })
  }
  private fleet(ground: Kite['ground']) {
    ;[
      [-46, 24],
      [52, 14],
      [-84, -8],
    ].forEach(([x, z], k) => {
      const kite = new Kite(
        (['janggan', 'bebean', 'bebean'] as const)[k],
        v3(x, 1.4, z),
        150,
        this.rand(),
      )
      kite.ground = ground
      const r: Rival = {
        kite,
        pilot: new Pilot(0.8),
        paint: k + 1,
        side: (this.rand() - 0.5) * 0.2,
        up: 0.72 + this.rand() * 0.12,
        line: 70 + this.rand() * 50,
        mood: 'roam',
        t: 0,
        prey: null,
      }
      kite.ready(this.wind)
      for (let t = 0; t < 16; t += DT)
        kite.step(r.pilot.step(kite, this.wind, r.side, r.up, r.line, DT), this.wind)
      this.rivals.push(r)
    })
  }
  private launch(r: Rival) {
    r.kite.ready(this.wind)
    r.mood = 'climb'
    r.t = 0
    r.prey = null
    r.side = (this.rand() - 0.5) * 0.5
    r.up = 0.62 + this.rand() * 0.3
    r.line = 42 + this.rand() * 34
  }
  /** Decides what a rival is up to. */
  private think(r: Rival) {
    const dt = DT
    r.t += dt
    const k = r.kite
    if (!k.flying && k.state !== 'ready') {
      if (k.t > 7) this.launch(r)
      return
    }
    const keen = HEAT[this.level].skill
    if (r.mood === 'climb' && k.line > r.line - 6 && r.t > 6) this.mood(r, 'roam')
    else if (r.mood === 'roam' && r.t > 7 - keen * 4 + (r.paint % 3)) {
      if (this.mode === 'contest' && this.rand() < 0.35 + keen * 0.5) {
        const others = [this.me, ...this.rivals.map((o) => o.kite)].filter(
          (o) => o !== k && o.flying && o.line > 26,
        )
        r.prey = others[Math.floor(this.rand() * others.length)] ?? null
        this.mood(r, r.prey ? 'hunt' : 'roam')
      } else {
        this.mood(r, 'roam')
        r.side = (this.rand() - 0.5) * 0.7
        r.up = 0.55 + this.rand() * 0.42
      }
    } else if (r.mood === 'hunt') {
      const p = r.prey
      if (!p?.flying || r.t > 14) this.mood(r, 'roam')
      else {
        // Put the kite on the far side of the other line, a bit below its kite.
        const q = v3(
          p.hand.x + (p.p.x - p.hand.x) * 0.7,
          p.hand.y + (p.p.y - p.hand.y) * 0.7,
          p.hand.z + (p.p.z - p.hand.z) * 0.7,
        )
        const a = sky(k.hand, q, this.wind.to)
        const now = sky(k.hand, k.p, this.wind.to)
        r.side = clamp(a.side + Math.sign(a.side - now.side || 1) * 0.16, -0.9, 0.9)
        r.up = clamp(a.up, 0.35, 1.1)
        r.line = clamp(a.far + 9, 34, 110)
      }
    } else if (r.mood === 'flee' && r.t > 4) this.mood(r, 'roam')
    if (k.life < 0.35 && r.mood !== 'flee' && this.rand() < keen * 0.02) {
      this.mood(r, 'flee')
      r.side = clamp(-r.side, -0.6, 0.6)
      r.up = 0.95
    }
  }
  /** With lines crossed, those who know how keep their line running. */
  private duel(r: Rival): Hands | null {
    const k = r.kite
    const c = this.clashes.find((q) => q.a === k || q.b === k)
    if (!c || !k.flying) return null
    // Beginners notice late.
    if (c.t < 1.1 - r.pilot.skill) return null
    const short = k.line > 125 || k.p.y < 22
    return {
      pull: short ? 0.8 : 0,
      give: short ? 0 : 0.35 + r.pilot.skill * 0.65,
      lean: 0,
      jerk: false,
    }
  }
  private mood(r: Rival, m: Rival['mood']) {
    r.mood = m
    r.t = 0
  }

  // --- Lines that cross ---
  private rub() {
    const list = [this.me, ...this.rivals.map((r) => r.kite)]
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i], list[j]]
        const at = this.clashes.findIndex((c) => c.a === a && c.b === b)
        if (!a.flying || !b.flying) {
          if (at >= 0) this.part(at)
          continue
        }
        const m = meet(a, b)
        if (at < 0) {
          if (m.gap < 0.5 && m.s > 0.1 && m.s < 0.985 && m.t > 0.1 && m.t < 0.985) {
            this.clashes.push({ a, b, at: m.at, t: 0 })
            if (a === this.me) this.events.push({ kind: 'clash' })
          }
          continue
        }
        const c = this.clashes[at]
        c.at = m.at
        c.t += DT
        if (m.gap > 2.6) {
          this.part(at)
          continue
        }
        // The line that runs stays cool; the one that is rubbed in a single place burns through.
        const run = (k: Kite) => Math.abs(k.reel) + Math.hypot(k.v.x, k.v.y, k.v.z) * 0.18
        const press = 0.35 + (a.tight + b.tight) * 1.1
        const [ra, rb] = [run(a), run(b)]
        a.life -= ((DT * press * rb) / (0.9 + ra)) * 0.26
        b.life -= ((DT * press * ra) / (0.9 + rb)) * 0.26
      }
  }
  private part(at: number) {
    const [c] = this.clashes.splice(at, 1)
    if (c.a === this.me) this.events.push({ kind: 'apart' })
  }
  private lost(k: Kite) {
    const by = this.clashes.find((c) => c.a === k || c.b === k)
    const other = by ? (by.a === k ? by.b : by.a) : null
    const at = by ? { ...by.at } : { ...k.p }
    if (k === this.me) {
      this.losses++
      this.score = Math.max(0, this.score - 50)
      this.events.push({ kind: 'cut', mine: false, loser: k, at })
    } else if (other === this.me) {
      this.cuts++
      this.score += 150
      // A cut makes you bold: the line gets some of its life back.
      this.me.life = Math.min(1, this.me.life + 0.4)
      this.events.push({ kind: 'cut', mine: true, loser: k, at })
    }
  }
  /** Loose kites can be hooked with your own line on their way down. */
  private catching() {
    const { me } = this
    if (!me.flying) return
    for (const r of this.rivals) {
      const k = r.kite
      if (k.state !== 'cut' || k.t < 0.8 || k.life < -5) continue
      const [dx, dy, dz] = [me.p.x - me.hand.x, me.p.y - me.hand.y, me.p.z - me.hand.z]
      const l2 = dx * dx + dy * dy + dz * dz
      const t = clamp(
        ((k.p.x - me.hand.x) * dx + (k.p.y - me.hand.y) * dy + (k.p.z - me.hand.z) * dz) / l2,
        0.1,
        1,
      )
      const gap = Math.hypot(
        me.hand.x + dx * t - k.p.x,
        me.hand.y + dy * t - k.p.y,
        me.hand.z + dz * t - k.p.z,
      )
      if (gap > 2.4) continue
      k.life = -9
      this.loot++
      this.score += 80
      this.events.push({ kind: 'loot', points: 80, text: 'Hooked it' })
    }
  }

  // --- Weifang: figures between lanterns ---
  private hang() {
    const n = this.figures
    const f = FIGURES[n < 3 ? n : Math.floor(this.rand() * FIGURES.length)]
    const flip = this.rand() < 0.5 ? -1 : 1
    const side = (this.rand() - 0.5) * 0.3
    this.figure = f.name
    this.clean = true
    this.lanterns = f.at.map(([x, y]) => ({ side: side + x * flip, up: 0.66 + y, lit: false }))
  }
  private figuresStep() {
    const next = this.lanterns.find((l) => !l.lit)
    if (!next || !this.me.flying) return
    const a = sky(this.me.hand, this.me.p, this.wind.to)
    if (Math.hypot(wrapAngle(a.side - next.side) * Math.cos(a.up), a.up - next.up) > NEAR) return
    next.lit = true
    this.score += 50
    this.events.push({ kind: 'lantern', points: 50, text: '' })
    if (this.lanterns.every((l) => l.lit)) {
      this.figures++
      const p = this.clean ? 150 + this.lanterns.length * 20 : 80
      this.score += p
      this.events.push({
        kind: 'figure',
        points: p,
        text: this.clean ? `${this.figure}, in one go` : this.figure,
      })
      this.hang()
    }
  }

  // --- Bali: a giant in a window of sky ---
  private giantStep(h: Hands) {
    const { me, window: w } = this
    // People can haul only so long.
    this.crew = clamp(
      this.crew + (h.pull > 0.05 ? -DT * 0.11 * h.pull * (0.6 + me.tight) : DT * 0.09),
      0,
      1,
    )
    if (this.crew <= 0.01) this.crewOut = true
    if (this.crew > 0.3) this.crewOut = false
    if (this.mode === 'free') return
    const t = this.clock
    w.side = Math.sin(t * 0.09 + this.seed) * 0.34
    w.up = 0.72 + Math.sin(t * 0.13 + this.seed * 2) * 0.17
    w.r = 0.17 - Math.min(0.05, t * 0.0004)
    const a = sky(me.hand, me.p, this.wind.to)
    this.inside =
      me.flying &&
      me.line > STRETCH &&
      Math.hypot(wrapAngle(a.side - w.side) * Math.cos(a.up), a.up - w.up) < w.r
    if (this.inside) {
      this.held += DT
      this.score += DT * (12 + me.line * 0.1)
    }
  }

  step(hands: Hands) {
    const { me } = this
    this.wind.time += DT
    const on = this.phase === 'fly'
    const h = on ? { ...hands } : rest()
    if (this.id === 'bali') {
      this.giantStep(h)
      if (this.crewOut) h.pull = 0
    }
    const was = me.state
    me.step(h, this.wind)
    if (was === 'ready' && me.flying) this.events.push({ kind: 'up' })
    if (was === 'fly' && !me.flying) {
      if (me.state === 'cut') this.lost(me)
      else {
        this.events.push({ kind: me.state === 'down' ? 'down' : 'snap' })
        this.clean = false
        if (this.mode === 'contest')
          this.score = Math.max(0, this.score - (me.state === 'snapped' ? 100 : 30))
      }
      this.back = me.state === 'down' ? 1.6 : 3
    }
    if (!me.flying && me.state !== 'ready') {
      this.back -= DT
      if (this.back < 0 && on) me.ready(this.wind)
    }
    for (const r of this.rivals) {
      this.think(r)
      const before = r.kite.state
      r.kite.step(
        this.duel(r) ?? r.pilot.step(r.kite, this.wind, r.side, r.up, r.line, DT),
        this.wind,
      )
      if (before === 'fly' && r.kite.state === 'cut') this.lost(r.kite)
    }
    if (this.id === 'jaipur') {
      this.rub()
      this.catching()
    }
    me.life = Math.min(
      1,
      me.life + (me.flying && !this.clashes.some((c) => c.a === me) ? DT * 0.012 : 0),
    )
    if (!on || this.mode === 'free') return
    if (this.id === 'weifang') this.figuresStep()
    if (me.state !== 'ready' || this.clock > 0) this.clock += DT
    if (this.clock >= this.place.time) {
      this.phase = 'over'
      this.score = Math.round(this.score)
      this.events.push({ kind: 'over' })
    }
  }
}
/** Someone who plays the whole contest, for tests and for showing how it goes. */
export class Player {
  readonly pilot: Pilot
  private mid = 0
  constructor(skill = 1) {
    this.pilot = new Pilot(skill)
  }
  step(f: Festival): Hands {
    const { me, wind } = f
    const p = this.pilot
    if (f.id === 'weifang') {
      const n = f.lanterns.find((l) => !l.lit)
      return p.step(me, wind, n?.side ?? 0, n?.up ?? 0.7, 46, DT)
    }
    if (f.id === 'bali') return p.step(me, wind, f.window.side, f.window.up, 90, DT)
    const c = f.clashes.find((q) => q.a === me)
    if (c) {
      // Run line out fast, or haul hard: anything but holding still.
      const h = p.hands
      const low = me.p.y < 24
      return Object.assign(h, {
        pull: low || me.line > 125 ? 1 : 0,
        give: low || me.line > 125 ? 0 : 1,
        lean: 0,
        jerk: false,
      })
    }
    const prey = f.rivals.map((r) => r.kite).filter((k) => k.flying && k.line > 25)
    prey.sort((a, b) => Math.abs(a.p.x - me.p.x) - Math.abs(b.p.x - me.p.x))
    const q = prey[0]
    this.mid = damp(this.mid, q ? 1 : 0, 1, DT)
    if (!q || me.line < 34) return p.step(me, wind, 0, 0.8, 52, DT)
    const at = v3(
      q.hand.x + (q.p.x - q.hand.x) * 0.72,
      q.hand.y + (q.p.y - q.hand.y) * 0.72,
      q.hand.z + (q.p.z - q.hand.z) * 0.72,
    )
    const a = sky(me.hand, at, wind.to)
    const now = sky(me.hand, me.p, wind.to)
    return p.step(
      me,
      wind,
      a.side + Math.sign(a.side - now.side || 1) * 0.18,
      clamp(a.up, 0.4, 1.05),
      clamp(a.far + 8, 36, 100),
      DT,
    )
  }
}
export { spot }
