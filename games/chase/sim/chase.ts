import { clamp, rng } from '../../../engine/core/math'
import { City, type CityId, type Spot } from './city'
import { facing, Pathfinder } from './cop'
import { DT, type Feat, type Moves, Runner } from './runner'

export type Mode = 'stick' | 'endless' | 'free'
export const MODES: readonly Mode[] = ['stick', 'endless', 'free']
export const LEVELS = ['Chill', 'Normal', 'Wild'] as const
export type Level = (typeof LEVELS)[number]
interface Heat {
  cops: number
  /** Metres a second, and how much faster when they have fallen far behind */
  speed: number
  rush: number
  /** Seconds before the first one sets off */
  wake: number
  /** Seconds a hand has to stay on you */
  grab: number
  /** Seconds one who lost you looks around before coming out of a door closer by */
  door: number
  /** Metres away that door has to be at least */
  room: number
  /** How long a tag knocks the wind out of them */
  puff: number
  /** Every how many stickers a lost chance comes back, 0 for never */
  mend: number
}
const HEAT: Record<Level, Heat> = {
  Chill: { cops: 3, speed: 5.7, rush: 1, wake: 9, grab: 0.7, door: 11, room: 30, puff: 5, mend: 1 },
  Normal: {
    cops: 4,
    speed: 6.4,
    rush: 1.06,
    wake: 6,
    grab: 0.5,
    door: 6,
    room: 22,
    puff: 3.6,
    mend: 2,
  },
  Wild: {
    cops: 4,
    speed: 7.7,
    rush: 1.1,
    wake: 3,
    grab: 0.3,
    door: 4,
    room: 17,
    puff: 2.4,
    mend: 0,
  },
}
export const LIVES = 3
export const STICKERS = 6
export interface Cop {
  body: Runner
  mind: Pathfinder
  who: number
  /** Seconds before it starts running, or is up again after a tag */
  wait: number
  /** Seconds out of touch */
  lost: number
  /** Just came out of a door: where */
  door: Spot | null
}
export type Event =
  | { kind: 'feat'; feat: Feat; mine: boolean; x: number; y: number; z: number }
  | { kind: 'trick'; text: string; points: number }
  | { kind: 'stick'; left: number; back: boolean }
  | { kind: 'tag' | 'spotted' | 'door' | 'open' | 'win' | 'over' }
const NAMES: Partial<Record<Feat['kind'], readonly [string, number]>> = {
  vault: ['Vault', 40],
  wall: ['Wall run', 90],
  zip: ['Zipline', 120],
  gap: ['Big gap', 110],
  roll: ['Clean roll', 60],
  bounce: ['Boing', 80],
  slide: ['Slide', 30],
}

/** What a chain is worth: a fifth more for each move, up to five times */
export const multiple = (moves: number) => Math.min(5, 1 + Math.max(0, moves - 1) * 0.2)
/** One run over the roofs, without any graphics. */
export class Chase {
  readonly city: City
  readonly mode: Mode
  readonly level: Level
  readonly me: Runner
  readonly cops: Cop[] = []
  readonly stickers: (Spot & { done: boolean })[]
  readonly events: Event[] = []
  phase: 'ready' | 'run' | 'won' | 'over' = 'ready'
  /** Seconds, below 0 while counting down */
  clock = -2.4
  lives = LIVES
  score = 0
  chain = { points: 0, count: 0, left: 0 }
  best = { chain: 0, moves: 0, close: 0 }
  /** How long somebody has had a hand on you, 0 to 1 */
  grabbed = 0
  /** Cannot be caught for this many seconds */
  safe = 2
  private more = 25
  private readonly rand: () => number
  private closeWait = 0
  private readonly recent: string[] = []

  constructor(city: City, mode: Mode, level: Level, seed = 1) {
    this.city = city
    this.mode = mode
    this.level = level
    this.rand = rng(seed * 7 + 3)
    this.me = new Runner(city)
    const s = city.start
    this.me.place(s.x, s.y, s.z, s.yaw)
    this.stickers =
      mode === 'stick' ? city.pickSpots(STICKERS, seed).map((q) => ({ ...q, done: false })) : []
    if (mode !== 'free')
      for (let k = 0; k < (mode === 'endless' ? 2 : HEAT[level].cops); k++) this.enlist(k)
  }
  get left() {
    return this.stickers.filter((s) => !s.done).length
  }
  /** Where to go: the nearest sticker, then the way out. */
  goal(): { x: number; y: number; z: number; exit: boolean } | null {
    if (this.mode !== 'stick') return null
    let best: (typeof this.stickers)[number] | null = null
    let least = 1e9
    for (const s of this.stickers) {
      if (s.done) continue
      const d = Math.hypot(s.x - this.me.x, s.z - this.me.z)
      if (d < least) {
        least = d
        best = s
      }
    }
    return best
      ? {
          // A step out from the wall it goes on
          x: best.x + Math.sin(best.yaw) * 0.6,
          y: best.y,
          z: best.z + Math.cos(best.yaw) * 0.6,
          exit: false,
        }
      : { ...this.city.exit, exit: true }
  }
  private enlist(k: number) {
    const body = new Runner(this.city, HEAT[this.level].speed * (0.95 + ((k * 7) % 4) * 0.03))
    const cop: Cop = {
      body,
      mind: new Pathfinder(body, this.rand),
      who: k % 4,
      wait: HEAT[this.level].wake + k * 1.6,
      lost: 0,
      door: null,
    }
    // Out of doors behind you: the first way to go is always open.
    const goal = this.goal() ?? this.city.exit
    const odd = (q: Spot) =>
      Math.abs(Math.hypot(q.x - this.me.x, q.z - this.me.z) - 24) -
      Math.hypot(q.x - goal.x, q.z - goal.z) * 0.7
    const doors = this.city.doors
      .filter((q) => Math.hypot(q.x - this.me.x, q.z - this.me.z) > 13)
      .sort((a, b) => odd(a) - odd(b))
    const d = doors[k % doors.length] ?? this.city.exit
    body.place(d.x, d.y, d.z, d.yaw)
    this.cops.push(cop)
    return cop
  }
  /** Comes out of a door closer by, so that nobody is ever left behind for good. */
  private door(cop: Cop) {
    const { me } = this
    const ok = this.city.doors.filter((d) => {
      const far = Math.hypot(d.x - me.x, d.z - me.z)
      return (
        far > HEAT[this.level].room &&
        far < 50 &&
        this.cops.every((c) => Math.hypot(c.body.x - d.x, c.body.z - d.z) > 5) &&
        Math.abs(facing(me, d)) > 1.2
      )
    })
    if (!ok.length) return
    const d = ok[Math.floor(this.rand() * ok.length)]
    cop.body.place(d.x, d.y, d.z, d.yaw)
    cop.wait = 0.5
    cop.lost = 0
    cop.door = d
    this.events.push({ kind: 'door' })
  }

  step(c: Moves) {
    const dt = DT
    const { me } = this
    if (this.phase === 'ready' || this.phase === 'run') this.clock += dt
    if (this.phase === 'ready') {
      if (this.clock < 0) return
      this.phase = 'run'
    }
    const on = this.phase === 'run'
    me.step(on ? c : { x: 0, z: 0, jump: false, slide: false })
    for (const f of me.feats) {
      this.events.push({ kind: 'feat', feat: f, mine: true, x: me.x, y: me.y, z: me.z })
      if (on) this.praise(f)
    }
    me.feats.length = 0
    this.inside(me)
    this.chain.left -= dt
    if (this.chain.count && this.chain.left <= 0) this.bank()
    this.safe -= dt
    if (!on) return
    let held = false
    for (const cop of this.cops) {
      cop.wait -= dt
      const b = cop.body
      if (cop.wait > 0) {
        b.step({ x: 0, z: 0, jump: false, slide: false })
        b.feats.length = 0
        continue
      }
      // Hurries a little when far behind, eases off when close: always just about to catch you.
      const d = Math.hypot(b.x - me.x, b.z - me.z)
      const pace =
        HEAT[this.level].speed + (this.mode === 'endless' ? Math.min(0.9, this.clock * 0.006) : 0)
      b.top =
        pace * (d > 20 ? HEAT[this.level].rush : d < 5 ? 0.97 : 1) * (0.96 + (cop.who % 4) * 0.02)
      b.step(cop.mind.step(this.city, me, dt))
      for (const f of b.feats)
        this.events.push({ kind: 'feat', feat: f, mine: false, x: b.x, y: b.y, z: b.z })
      b.feats.length = 0
      this.inside(b)
      cop.lost = d > 40 ? cop.lost + dt : Math.max(0, cop.lost - dt * 0.5)
      if (cop.lost > HEAT[this.level].door) this.door(cop)
      // Hands on: a moment's grace to wriggle out of it
      const near = d < 1.05 && Math.abs(b.y - me.y) < 1.3
      if (near && b.mood !== 'daze' && this.safe < 0 && me.mood !== 'zip') held = true
      else if (
        d < 1.9 &&
        Math.abs(b.y - me.y) < 1.5 &&
        this.closeWait < 0 &&
        this.safe < 0 &&
        me.speed > 5
      ) {
        this.closeWait = 2.5
        this.best.close++
        this.trick('So close', 70)
      }
    }
    this.closeWait -= dt
    // They do not run inside each other.
    for (let i = 0; i < this.cops.length; i++)
      for (let j = i + 1; j < this.cops.length; j++) {
        const [a, b] = [this.cops[i].body, this.cops[j].body]
        const [dx, dz] = [a.x - b.x, a.z - b.z]
        const d = Math.hypot(dx, dz)
        if (d > 0.9 || d < 1e-3 || Math.abs(a.y - b.y) > 1.5 || !a.ground || !b.ground) continue
        const k = ((0.9 - d) / d) * 0.1
        a.x += dx * k
        a.z += dz * k
        b.x -= dx * k
        b.z -= dz * k
      }
    this.grabbed = clamp(this.grabbed + (held ? dt / HEAT[this.level].grab : -dt / 0.5), 0, 1)
    if (this.grabbed >= 1) this.tag()
    for (const s of this.stickers) {
      if (s.done || Math.hypot(s.x - me.x, s.z - me.z) > 1.5 || Math.abs(s.y - me.y - 1) > 1.7)
        continue
      s.done = true
      this.trick('Stuck it', 250)
      const every = HEAT[this.level].mend
      const back = every > 0 && (STICKERS - this.left) % every === 0 && this.lives < LIVES
      if (back) this.lives++
      this.events.push({ kind: 'stick', left: this.left, back })
      if (!this.left) this.events.push({ kind: 'open' })
    }
    if (this.mode === 'stick' && !this.left) {
      const e = this.city.exit
      if (Math.hypot(e.x - me.x, e.z - me.z) < 1.7 && Math.abs(e.y - me.y) < 1.5) this.finish('won')
    }
    if (this.mode === 'endless') {
      this.score += dt * 10
      this.more -= dt
      if (this.more < 0 && this.cops.length < 4) {
        this.more = 25
        const cop = this.enlist(this.cops.length)
        cop.wait = 0.5
        this.door(cop)
      }
    }
  }
  /** Nobody leaves town: the last houses are the edge. */
  private inside(r: Runner) {
    const h = this.city.plan.size / 2 + 9
    for (const k of ['x', 'z'] as const) r[k] = clamp(r[k], -h, h)
  }
  private tag() {
    this.lives--
    this.grabbed = 0
    this.safe = 3.5

    this.chain = { points: 0, count: 0, left: 0 }
    this.me.daze(1)
    for (const c of this.cops) {
      if (Math.hypot(c.body.x - this.me.x, c.body.z - this.me.z) < 7) {
        c.body.daze(HEAT[this.level].puff)
        c.wait = 0
      }
    }
    this.events.push({ kind: 'tag' })
    if (this.lives <= 0) this.finish('over')
  }
  private finish(how: 'won' | 'over') {
    this.bank()
    if (how === 'won')
      this.score += Math.max(0, Math.round((240 - this.clock) * 8)) + this.lives * 300
    this.score = Math.round(this.score)
    this.phase = how
    this.events.push({ kind: how === 'won' ? 'win' : 'over' })
  }
  private praise(f: Feat) {
    const n = NAMES[f.kind]
    if (!n) return
    this.best.moves++
    this.trick(n[0], Math.round(n[1] * clamp(f.size, 0.6, 2)))
  }
  private trick(text: string, points: number) {
    this.chain.count++
    // The same move over and over is worth less each time.
    const seen = this.recent.filter((t) => t === text).length
    points = Math.round(points / (1 + seen * 0.7))
    this.recent.push(text)
    if (this.recent.length > 8) this.recent.shift()
    this.chain.points += points
    this.chain.left = 2.6
    this.events.push({ kind: 'trick', text, points })
  }
  private bank() {
    const p = Math.round(this.chain.points * multiple(this.chain.count))
    this.score += p
    this.best.chain = Math.max(this.best.chain, p)
    this.chain = { points: 0, count: 0, left: 0 }
  }
}
const kept = new Map<CityId, City>()
/** Cities are the same every time, so one of each is enough. */
export function cityOf(id: CityId) {
  if (!kept.has(id)) kept.set(id, new City(id))
  return kept.get(id)!
}
