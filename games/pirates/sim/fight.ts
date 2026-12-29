import { clamp, damp, wrapAngle } from '../../../engine/core/math'

/** A place to fight: a deck or a beach. */
export interface Arena {
  ground(x: number, z: number): number
  /** Moves a point back inside if it has strayed out */
  keep(p: { x: number; z: number }): void
  /** Things to walk round: x, z, radius */
  posts: readonly (readonly [number, number, number])[]
  /** On a deck the beaten go over the side; ashore they run for it */
  deck: boolean
}
export type Mood = 'free' | 'light' | 'heavy' | 'block' | 'dodge' | 'hurt' | 'stun' | 'out'
export type Rank = 'hand' | 'brute' | 'captain'
interface Stats {
  health: number
  speed: number
  /** Seconds a blow is drawn back before it lands: time to react */
  wind: number
  hurt: number
  /** Seconds between thinking about the next blow */
  rest: number
}
export const RANKS: Record<Rank, Stats> = {
  hand: { health: 44, speed: 3.5, wind: 0.5, hurt: 9, rest: 1.5 },
  brute: { health: 92, speed: 2.7, wind: 0.78, hurt: 19, rest: 2.0 },
  captain: { health: 210, speed: 4.0, wind: 0.42, hurt: 14, rest: 0.9 },
}
/** What the player and the crew want to do right now. */
export interface Moves {
  /** World direction, up to 1 long */
  x: number
  z: number
  light: boolean
  heavy: boolean
  block: boolean
  dodge: boolean
}
export const still = (): Moves => ({
  x: 0,
  z: 0,
  light: false,
  heavy: false,
  block: false,
  dodge: false,
})
/** Seconds after raising the guard in which a blow is turned aside completely */
export const PARRY = 0.24
const REACH = 1.75

export class Fighter {
  x = 0
  y = 0
  z = 0
  yaw = 0
  vx = 0
  vz = 0
  mood: Mood = 'free'
  /** Seconds in this mood */
  t = 0
  /** Which blow of a run of three */
  combo = 0
  health: number
  readonly most: number
  readonly stats: Stats
  readonly rank: Rank
  readonly team: 0 | 1
  readonly who: number
  readonly mine: boolean
  damage = 1
  /** Has this blow already landed? */
  struck = false
  /** Seconds since last pressed, so a slightly early press still counts */
  private want = 9
  private wantHeavy = 9
  private wantDodge = 9
  // --- For those who think for themselves ---
  think = 0
  orbit = 1
  readonly input: Moves = still()

  constructor(who: number, team: 0 | 1, rank: Rank, mine = false, health = 1) {
    this.who = who
    this.team = team
    this.rank = rank
    this.mine = mine
    this.stats = RANKS[rank]
    this.most = this.health = Math.round(
      (mine ? 120 : team === 0 ? 80 : this.stats.health) * health,
    )
  }
  get up() {
    return this.mood !== 'out'
  }
  get wind() {
    return this.mood === 'heavy'
      ? this.mine
        ? 0.42
        : this.stats.wind * 1.35
      : this.mine
        ? 0.13
        : this.team === 0
          ? 0.24
          : this.stats.wind
  }
  private go(m: Mood) {
    this.mood = m
    this.t = 0
    this.struck = false
  }
  set(m: Mood) {
    this.go(m)
  }
  step(dt: number, c: Moves, arena: Arena, others: readonly Fighter[]) {
    this.t += dt
    this.want = c.light ? 0 : this.want + dt
    this.wantHeavy = c.heavy ? 0 : this.wantHeavy + dt
    this.wantDodge = c.dodge ? 0 : this.wantDodge + dt
    const long = Math.hypot(c.x, c.z)
    const run = this.mine ? 4.7 : this.stats.speed
    let goal = 0
    if (this.mood === 'free' || this.mood === 'block') {
      if (this.wantDodge < 0.12) {
        this.wantDodge = 9
        this.go('dodge')
        const a = long > 0.2 ? Math.atan2(c.x, c.z) : this.yaw + Math.PI
        this.vx = Math.sin(a) * 8.2
        this.vz = Math.cos(a) * 8.2
      } else if (this.wantHeavy < 0.15) {
        this.wantHeavy = 9
        this.go('heavy')
      } else if (this.want < 0.22) {
        this.want = 9
        this.combo = this.mood === 'free' && this.t < 0.45 ? (this.combo + 1) % 3 : 0
        this.go('light')
      } else if (c.block !== (this.mood === 'block')) this.go(c.block ? 'block' : 'free')
      goal = this.mood === 'block' ? 1.5 : this.mood === 'free' ? run : 0
    }
    if (this.mood === 'dodge') {
      const k = Math.exp(-dt * 3.4)
      this.vx *= k
      this.vz *= k
      if (this.t > 0.42) this.go('free')
    } else if (this.up) {
      const lunge =
        (this.mood === 'light' || this.mood === 'heavy') && this.t < this.wind + 0.06 ? 1.6 : 0
      const tx = long > 0.05 && goal ? (c.x / Math.max(1, long)) * goal : Math.sin(this.yaw) * lunge
      const tz = long > 0.05 && goal ? (c.z / Math.max(1, long)) * goal : Math.cos(this.yaw) * lunge
      this.vx = damp(this.vx, tx, 11, dt)
      this.vz = damp(this.vz, tz, 11, dt)
    }
    if (this.mood === 'light' && this.t > this.wind + 0.24) this.go('free')
    if (this.mood === 'heavy' && this.t > this.wind + 0.4) this.go('free')
    if (this.mood === 'hurt' && this.t > 0.36) this.go('free')
    if (this.mood === 'stun' && this.t > 1.15) this.go('free')
    if (!this.up) return
    // Look at the nearest foe in front when fighting, otherwise where you walk.
    const foe = this.target(others, c)
    const face =
      foe &&
      this.mood !== 'dodge' &&
      Math.hypot(foe.x - this.x, foe.z - this.z) < (this.mine ? 3.6 : 9)
        ? Math.atan2(foe.x - this.x, foe.z - this.z)
        : long > 0.1
          ? Math.atan2(c.x, c.z)
          : this.yaw
    if (this.mood !== 'hurt' && this.mood !== 'stun')
      this.yaw = wrapAngle(this.yaw + wrapAngle(face - this.yaw) * (1 - Math.exp(-dt * 13)))
    this.x += this.vx * dt
    this.z += this.vz * dt
    for (const o of others) {
      if (o === this || !o.up) continue
      const dx = this.x - o.x
      const dz = this.z - o.z
      const d = Math.hypot(dx, dz)
      if (d < 0.72 && d > 1e-3) {
        this.x += (dx / d) * (0.72 - d) * 0.5
        this.z += (dz / d) * (0.72 - d) * 0.5
      }
    }
    for (const [x, z, r] of arena.posts) {
      const dx = this.x - x
      const dz = this.z - z
      const d = Math.hypot(dx, dz)
      if (d < r + 0.32 && d > 1e-3) {
        this.x = x + (dx / d) * (r + 0.32)
        this.z = z + (dz / d) * (r + 0.32)
      }
    }
    arena.keep(this)
    this.y = arena.ground(this.x, this.z)
  }
  /** The foe a blow is meant for: near, and roughly where the stick points. */
  private target(others: readonly Fighter[], c: Moves) {
    let best: Fighter | null = null
    let least = 1e9
    const long = Math.hypot(c.x, c.z)
    for (const o of others) {
      if (o.team === this.team || !o.up) continue
      const dx = o.x - this.x
      const dz = o.z - this.z
      const d = Math.hypot(dx, dz)
      const off = long > 0.2 && this.mine ? 1 - (dx * c.x + dz * c.z) / (d * long + 1e-6) : 0
      const cost = d + off * 1.7
      if (cost < least) {
        least = cost
        best = o
      }
    }
    return best
  }
}

export interface Blow {
  kind: 'hit' | 'block' | 'parry' | 'miss' | 'out' | 'swing'
  x: number
  y: number
  z: number
  from: Fighter
  to: Fighter | null
  heavy: boolean
}
/** A brawl between two sides. */
export class Fight {
  readonly all: Fighter[] = []
  readonly arena: Arena
  readonly blows: Blow[] = []
  time = 0
  private readonly rand: () => number

  constructor(arena: Arena, rand: () => number) {
    this.arena = arena
    this.rand = rand
  }
  add(f: Fighter, x: number, z: number, yaw: number) {
    f.x = x
    f.z = z
    f.yaw = yaw
    this.arena.keep(f)
    f.y = this.arena.ground(f.x, f.z)
    f.think = this.rand() * 1.5
    f.orbit = this.rand() < 0.5 ? 1 : -1
    this.all.push(f)
    return f
  }
  get me() {
    return this.all.find((f) => f.mine)!
  }
  left(team: 0 | 1) {
    return this.all.filter((f) => f.team === team && f.up).length
  }

  step(dt: number, mine: Moves) {
    this.time += dt
    // Only a couple press the attack at once; the rest circle, so a crowd is a dance and not a wall.
    const pressing = new Map<Fighter, number>()
    for (const f of this.all) {
      if (f.team === 1 && (f.mood === 'light' || f.mood === 'heavy') && f.up) {
        const to = this.nearest(f)
        if (to) pressing.set(to, (pressing.get(to) ?? 0) + 1)
      }
    }
    for (const f of this.all) {
      if (!f.mine && f.up) this.plan(f, dt, pressing)
      f.step(dt, f.mine ? mine : f.input, this.arena, this.all)
      if (!f.up) continue
      if ((f.mood === 'light' || f.mood === 'heavy') && !f.struck && f.t >= f.wind) this.strike(f)
    }
  }
  nearest(f: Fighter) {
    let best: Fighter | null = null
    let least = 1e9
    for (const o of this.all) {
      if (o.team === f.team || !o.up) continue
      const d = Math.hypot(o.x - f.x, o.z - f.z) - (o.mine && f.team === 1 ? 1.2 : 0)
      if (d < least) {
        least = d
        best = o
      }
    }
    return best
  }
  private plan(f: Fighter, dt: number, pressing: Map<Fighter, number>) {
    const c = f.input
    c.x = c.z = 0
    c.light = c.heavy = c.dodge = false
    f.think -= dt
    const to = this.nearest(f)
    if (!to) {
      c.block = false
      return
    }
    const dx = to.x - f.x
    const dz = to.z - f.z
    const d = Math.hypot(dx, dz) || 1
    const danger = (to.mood === 'light' || to.mood === 'heavy') && !to.struck && d < 2.4
    // The better the fighter, the more often a guard goes up in time.
    const sharp =
      f.rank === 'captain' ? 0.62 : f.team === 0 ? 0.55 : f.rank === 'hand' ? 0.22 : 0.08
    if (danger && f.mood === 'free' && to.t < dt * 1.5) c.block = this.rand() < sharp
    else if (!danger) c.block = false
    const busy = (pressing.get(to) ?? 0) >= (to.mine ? 2 : 1)
    const ready = f.think <= 0 && !busy
    const near = ready ? 1.35 : 2.7
    const pull = clamp((d - near) * 1.4, -0.7, 1)
    c.x = (dx / d) * pull + (dz / d) * f.orbit * (ready ? 0.05 : 0.45)
    c.z = (dz / d) * pull - (dx / d) * f.orbit * (ready ? 0.05 : 0.45)
    if (ready && d < 1.7 && f.mood === 'free') {
      const heavy = f.rank === 'brute' || (f.rank === 'captain' && this.rand() < 0.3)
      c.heavy = heavy
      c.light = !heavy
      f.think =
        f.stats.rest *
        (0.6 + this.rand() * 0.9) *
        (f.rank === 'captain' && this.rand() < 0.45 ? 0.1 : 1)
      if (this.rand() < 0.4) f.orbit *= -1
    }
  }
  private strike(f: Fighter) {
    f.struck = true
    const heavy = f.mood === 'heavy'
    let any = false
    for (const o of this.all) {
      if (o.team === f.team || !o.up) continue
      const dx = o.x - f.x
      const dz = o.z - f.z
      const d = Math.hypot(dx, dz)
      if (d > REACH + (heavy ? 0.3 : 0)) continue
      if (Math.abs(wrapAngle(Math.atan2(dx, dz) - f.yaw)) > (heavy ? 1.2 : 0.95)) continue
      if (o.mood === 'dodge' && o.t < 0.32) continue
      any = true
      const at = { x: (f.x + o.x) / 2, y: o.y + 1.25, z: (f.z + o.z) / 2, from: f, to: o, heavy }
      const facing = Math.abs(wrapAngle(Math.atan2(-dx, -dz) - o.yaw)) < 1.25
      if (o.mood === 'block' && facing) {
        if (o.t < PARRY) {
          f.set('stun')
          this.blows.push({ ...at, kind: 'parry' })
          return
        }
        if (!heavy) {
          o.health -= 1
          o.vx += (dx / d) * 1.5
          o.vz += (dz / d) * 1.5
          this.blows.push({ ...at, kind: 'block' })
          this.finish(o, f)
          continue
        }
      }
      const base =
        f.mine || f.team === 0
          ? (heavy ? 34 : f.combo === 2 ? 22 : 14) * (f.mine ? 1 : 0.55)
          : f.stats.hurt * (heavy ? 1.5 : 1)
      o.health -= base * f.damage * (o.mood === 'stun' ? 1.6 : 1)
      const push = heavy ? 5.5 : f.combo === 2 ? 4 : 2.4
      o.vx = (dx / (d || 1)) * push
      o.vz = (dz / (d || 1)) * push
      // A captain in the middle of a blow shrugs off light ones.
      if (heavy || o.rank === 'hand' || (o.mood !== 'light' && o.mood !== 'heavy')) o.set('hurt')
      this.blows.push({ ...at, kind: 'hit' })
      this.finish(o, f)
    }
    if (!any)
      this.blows.push({ kind: 'miss', x: f.x, y: f.y + 1.2, z: f.z, from: f, to: null, heavy })
  }
  private finish(o: Fighter, f: Fighter) {
    if (o.health > 0) return
    o.health = 0
    o.set('out')
    this.blows.push({ kind: 'out', x: o.x, y: o.y + 1, z: o.z, from: f, to: o, heavy: false })
  }
}
