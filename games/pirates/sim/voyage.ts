import { clamp, rng, wrapAngle } from '../../../engine/core/math'
import { Captain, type Role } from './captain'
import { CREW, mate } from './crew'
import { type Arena, Fight, Fighter, type Moves, type Rank, still } from './fight'
import { Battery, type Hit, RANGE, type Shot, Shots, type Side } from './guns'
import { Sea } from './sea'
import { bump, deckAt, halfWidth, Ship, type ShipKind, type Wind } from './ship'
import { EDGE, ISLANDS, type Island, island, STORM } from './world'

export const DT = 1 / 60
export type Mode = 'sail' | 'fight' | 'ashore' | 'port' | 'won'
export type Upgrade = 'hull' | 'guns' | 'sails'
export const MOST = 3
export const PIECES = 4
/** The last ship never sinks from hits: it has to be taken by hand. */
const BOSS_FLOOR = 0.15
export const CHART_PRICE = 500
export const SHIP_PRICE: Record<ShipKind, number> = { sloop: 0, brig: 1200, galleon: 3800 }

/** Everything worth keeping between visits. */
export interface Progress {
  captain: string
  crew: string[]
  ship: ShipKind
  gold: number
  hull: number
  hullLevel: number
  gunLevel: number
  sailLevel: number
  /** Which parts of the chart you hold: hog, vixen, bone, salt */
  pieces: string[]
  dug: string[]
  x: number
  z: number
  yaw: number
  sunk: number
  boarded: number
  won: boolean
}
export const fresh = (captain = 'crow'): Progress => ({
  captain,
  crew: ['marrow', 'tom', 'ash'].filter((c) => c !== captain).slice(0, 2),
  ship: 'sloop',
  gold: 60,
  hull: 1,
  hullLevel: 0,
  gunLevel: 0,
  sailLevel: 0,
  pieces: [],
  dug: [],
  x: -60,
  z: -140,
  yaw: -0.9,
  sunk: 0,
  boarded: 0,
  won: false,
})
export interface Commands {
  steer: number
  /** Raise or lower one sail */
  sails: -1 | 0 | 1
  left: boolean
  right: boolean
  swap: boolean
  /** Pressed this moment */
  use: boolean
  /** Held down */
  using: boolean
  moves: Moves
}
export const quiet = (): Commands => ({
  steer: 0,
  sails: 0,
  left: false,
  right: false,
  swap: false,
  use: false,
  using: false,
  moves: still(),
})

export type Event =
  | { kind: 'fire'; x: number; y: number; z: number; yaw: number; mine: boolean }
  | { kind: 'splash' | 'thud' | 'crack' | 'tear'; x: number; y: number; z: number; mine: boolean }
  | { kind: 'sinking' | 'crash'; x: number; y: number; z: number; mine: boolean }
  | { kind: 'blow'; how: string; x: number; y: number; z: number; heavy: boolean; mine: boolean }
  | { kind: 'say'; text: string }
  | { kind: 'gold'; amount: number }
  | { kind: 'piece' | 'dig' | 'join' | 'level' | 'won' | 'lost' | 'board' }

export interface Crate {
  x: number
  z: number
  gold: number
  piece: string | null
  join: string | null
  t: number
}
export interface Prompt {
  text: string
  /** Hold instead of press */
  hold: boolean
}

/** The whole game without graphics. */
export class Voyage {
  readonly sea: Sea
  readonly progress: Progress
  readonly wind: Wind = { to: 0.6, force: 1 }
  readonly captains: Captain[] = []
  readonly shots = new Shots()
  readonly crates: Crate[] = []
  readonly events: Event[] = []
  ship!: Ship
  guns!: Battery
  shot: Shot = 'round'
  mode: Mode = 'sail'
  sails = 1
  time = 0
  prompt: Prompt | null = null
  fight: Fight | null = null
  /** The ship being boarded, whose deck the fight is on */
  prize: Captain | null = null
  /** Island walked on, and where the boat is pulled up */
  shore: { island: Island; x: number; z: number } | null = null
  digging = 0
  /** How badly the navy wants you */
  wanted = 0
  private revived = false
  private over = 0
  private ambush = false
  /** Seconds until another ship may appear */
  spawnIn = 4
  private readonly rand: () => number
  readonly ground: (x: number, z: number) => number
  /** Trees and stones to walk round on an island */
  posts: (i: Island) => (readonly [number, number, number])[] = () => []

  constructor(ground: (x: number, z: number) => number, progress: Progress, seed = 5) {
    this.ground = ground
    this.progress = progress
    this.rand = rng(seed)
    this.sea = new Sea((x, z) => -ground(x, z), STORM)
    this.outfit()
    this.ship.place(progress.x, progress.z, progress.yaw, this.sea)
    this.float()

    this.special()
  }
  /** Moves the ship to the nearest water that carries it, if it is not in any. */
  private float() {
    const s = this.ship
    const need = s.def.deep + 0.4
    if (this.depth(s.x, s.z) > need) return
    for (let r = 4; r < 700; r += 6)
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2
        const [x, z] = [s.x + Math.sin(a) * r, s.z + Math.cos(a) * r]
        if (this.depth(x, z) < need + 1.5) continue
        return s.place(x, z, s.yaw, this.sea)
      }
    this.harbour(island('lantern'))
  }
  depth = (x: number, z: number) => -this.ground(x, z)
  has(id: string) {
    return this.progress.captain === id || this.progress.crew.includes(id)
  }
  say(text: string) {
    this.events.push({ kind: 'say', text })
  }

  /** Builds the player's ship out of what has been bought and who is aboard. */
  outfit() {
    const p = this.progress
    const old = this.ship as Ship | undefined
    const share = old ? old.hull / old.most : p.hull
    const s = new Ship(p.ship, {
      speed: 1 + p.sailLevel * 0.08 + (this.has('juno') ? 0.1 : 0),
      turn: 1 + (this.has('ash') ? 0.25 : 0),
      hull: 1 + p.hullLevel * 0.3,
    })
    s.hull = Math.max(1, s.most * share)
    if (old) {
      s.place(old.x, old.z, old.yaw, this.sea)
      s.canvas = old.canvas
      s.held = old.held
    }
    this.ship = s
    this.guns = new Battery(s, this.rand)
    this.guns.reload = 6.2 * (1 - p.gunLevel * 0.1) * (this.has('marrow') ? 0.8 : 1)
    this.guns.power = 1 + p.gunLevel * 0.15
    this.guns.spread = 0.024 - p.gunLevel * 0.004
  }
  /** What to save right now. */
  keep(): Progress {
    const p = this.progress
    if (this.ship.afloat) {
      p.hull = this.ship.hull / this.ship.most
      p.x = this.ship.x
      p.z = this.ship.z
      p.yaw = this.ship.yaw
      return p
    }
    // Going down: what is saved is what is left afterwards.
    const { gold, port } = this.loss()
    return { ...p, gold, hull: 0.6, x: port.x, z: port.z }
  }

  // --- Where to go next ---
  goal(): { text: string; x: number; z: number } {
    const p = this.progress
    const at = (id: string, text: string) => ({ text, x: island(id).x, z: island(id).z })
    if (p.won) return at('lantern', 'The sea is yours. Go where you like')
    if (!p.pieces.includes('hog')) return at('hog', 'Dig at the red cross on Hog Isle')
    if (!p.pieces.includes('vixen')) {
      const c = this.crates.find((q) => q.piece === 'vixen')
      if (c) return { text: 'Pick up the chart piece the Vixen left', x: c.x, z: c.z }

      const v = this.captains.find((c) => c.role === 'vixen')
      return {
        text: 'Catch the Vixen near Cinder and board her',
        x: v?.ship.x ?? island('cinder').x,
        z: v?.ship.z ?? island('cinder').z,
      }
    }
    if (!p.pieces.includes('salt'))
      return at(
        'salt',
        p.gold >= CHART_PRICE
          ? 'Buy the chart piece in Saltmarket'
          : `Earn ${CHART_PRICE} gold for the chart piece in Saltmarket`,
      )
    if (!p.pieces.includes('bone')) return at('bone', 'Dig on Bone Cay. It is guarded')
    const b = this.captains.find((c) => c.role === 'boss')
    return {
      text: 'Sail into the storm and take the Old Regret',
      x: b?.ship.x ?? STORM.x,
      z: b?.ship.z ?? STORM.z,
    }
  }

  // --- Other ships ---
  enlist(
    kind: ShipKind,
    role: Role,
    x: number,
    z: number,
    goal: { x: number; z: number },
    nerve: number,
    tune = {},
  ) {
    const s = new Ship(kind, tune)
    if (role === 'boss') s.floor = BOSS_FLOOR
    s.place(x, z, Math.atan2(goal.x - x, goal.z - z), this.sea)
    s.sails = 2
    const b = new Battery(s, this.rand)
    b.reload = 9.5 - nerve * 2.5
    b.spread = 0.075 - nerve * 0.035
    b.power = role === 'boss' ? 0.8 : 0.62
    const c = new Captain(s, b, role, goal, nerve)
    this.captains.push(c)
    return c
  }
  /** Ships the story needs are put back whenever they are missing. */
  private special() {
    const p = this.progress
    const there = (r: Role) => this.captains.some((c) => c.role === r && c.ship.afloat)
    if (
      !p.pieces.includes('vixen') &&
      p.pieces.includes('hog') &&
      !there('vixen') &&
      !this.crates.some((c) => c.piece === 'vixen')
    )
      this.enlist('brig', 'vixen', -1010, 60, { x: -900, z: -150 }, 0.55, { speed: 0.86 })
    if (p.pieces.length >= PIECES && !p.won && !there('boss'))
      this.enlist('galleon', 'boss', -1130, 1080, { x: -1000, z: 1000 }, 0.85, {
        speed: 0.95,
        hull: 1.25,
      })
  }
  private traffic(dt: number) {
    for (let k = this.captains.length - 1; k >= 0; k--) {
      const c = this.captains[k]
      const far = Math.hypot(c.ship.x - this.ship.x, c.ship.z - this.ship.z)
      if (c.ship.sinking > 14 || (far > 1700 && c.role !== 'vixen' && c.role !== 'boss'))
        this.captains.splice(k, 1)
      else if (Math.hypot(c.goal.x - c.ship.x, c.goal.z - c.ship.z) < 130) c.goal = this.errand(c)
    }
    this.spawnIn -= dt
    if (this.spawnIn > 0) return
    this.spawnIn = 7
    this.special()
    if (this.captains.filter((c) => c.ship.afloat).length >= 6) return
    for (let tries = 0; tries < 12; tries++) {
      const a = this.rand() * Math.PI * 2
      const d = 620 + this.rand() * 480
      const x = this.ship.x + Math.sin(a) * d
      const z = this.ship.z + Math.cos(a) * d
      if (
        Math.max(Math.abs(x), Math.abs(z)) > EDGE - 200 ||
        this.depth(x, z) < 16 ||
        this.sea.stormy(x, z) > 0
      )
        continue
      const p = this.progress
      const bold = p.pieces.length + p.gunLevel + (p.ship === 'sloop' ? 0 : 2)
      const roll = this.rand()
      const goal = { x: 0, z: 0 }
      let c: Captain
      if (roll < 0.52)
        c = this.enlist(
          this.rand() < 0.3 + bold * 0.06 ? 'brig' : 'sloop',
          'trader',
          x,
          z,
          goal,
          0.3,
          { speed: 0.72 },
        )
      else if (roll < 0.82 || bold < 2)
        c = this.enlist(
          bold > 3 && this.rand() < 0.4 ? 'brig' : 'sloop',
          'raider',
          x,
          z,
          goal,
          clamp(0.25 + bold * 0.08, 0, 0.8),
          { speed: 0.85, hull: 0.75 },
        )
      else
        c = this.enlist(
          bold > 6 && this.rand() < 0.35 ? 'galleon' : 'brig',
          'navy',
          x,
          z,
          goal,
          clamp(0.35 + bold * 0.06, 0, 0.9),
          { speed: 0.86 },
        )
      c.goal = this.errand(c)
      return
    }
  }
  private errand(c: Captain) {
    if (c.role === 'vixen')
      return { x: -1000 + (this.rand() - 0.5) * 420, z: 130 + (this.rand() - 0.5) * 420 }
    if (c.role === 'boss')
      return {
        x: STORM.x + 300 + (this.rand() - 0.5) * 300,
        z: STORM.z - 280 + (this.rand() - 0.5) * 260,
      }
    for (let k = 0; k < 20; k++) {
      const x = (this.rand() - 0.5) * 2 * (EDGE - 300)
      const z = (this.rand() - 0.5) * 2 * (EDGE - 300)
      if (this.depth(x, z) > 18 && this.sea.stormy(x, z) === 0) return { x, z }
    }
    return { x: 0, z: 0 }
  }
  hostile(c: Captain) {
    if (c.role === 'raider' || c.role === 'vixen' || c.role === 'boss') return true
    if (c.role === 'navy') return c.angry || this.wanted >= 2
    return c.angry
  }

  // --- One moment of the game ---
  step(c: Commands) {
    const dt = DT
    if (this.mode === 'port' || this.mode === 'won') {
      this.sea.time += dt
      this.ship.held = true
      this.ship.step(dt, { steer: 0, sails: 0 }, this.wind, this.sea)
      return
    }
    this.time += dt
    this.sea.time += dt
    // The wind goes round slowly, as it does.
    this.wind.to = wrapAngle(
      0.6 + Math.sin(this.time * 0.011) * 0.9 + Math.sin(this.time * 0.0047) * 0.8,
    )
    this.wind.force = 1 + Math.sin(this.time * 0.023) * 0.22
    this.prompt = null
    const sailing = this.mode === 'sail'
    if (sailing) {
      this.sails = clamp(this.sails + c.sails, 0, 3)
      if (c.swap) this.shot = this.shot === 'round' ? 'chain' : 'round'
      for (const side of ['left', 'right'] as const) if (c[side]) this.fire(side)
    }
    this.ship.held = !sailing
    this.ship.step(dt, { steer: sailing ? c.steer : 0, sails: this.sails }, this.wind, this.sea)
    this.shoal(this.ship, true)
    this.guns.step(dt, (b) => this.launch(b, true))
    for (const o of this.captains) {
      const near = Math.hypot(o.ship.x - this.ship.x, o.ship.z - this.ship.z)
      const sees = near < (o.role === 'boss' ? 560 : 400)
      const foe = sailing && this.hostile(o) && sees ? this.ship : null
      if (o !== this.prize) o.step(dt, foe, this.wind, this.depth)
      else o.helm.sails = 0
      // Badly hurt ships limp along, so whoever beat them can come alongside.
      if (this.weak(o)) {
        o.helm.sails = Math.min(o.helm.sails, 1)
        o.helm.steer *= 0.35
      }
      o.ship.held = o === this.prize
      if (near < 1100 || o.role === 'vixen' || o.role === 'boss')
        o.ship.step(dt, o.helm, this.wind, this.sea)
      else {
        // Far ships just keep moving; nobody can see them ride the waves.
        o.ship.step(dt, o.helm, this.wind, this.sea)
      }
      this.shoal(o.ship, false)
      o.guns.step(dt, (b) => this.launch(b, false))
    }
    const all = [this.ship, ...this.captains.map((o) => o.ship)]
    for (let a = 0; a < all.length; a++)
      for (let b = a + 1; b < all.length; b++) {
        const [p, q] = [all[a], all[b]]
        if (!p.afloat || !q.afloat || (p.x - q.x) ** 2 + (p.z - q.z) ** 2 > 2600) continue
        if (this.prize && p === this.ship && q === this.prize.ship) continue
        const v = bump(p, q)
        if (v > 2.5) {
          p.hit(v * 1.4)
          q.hit(v * 1.4)
          this.events.push({
            kind: 'crash',
            x: (p.x + q.x) / 2,
            y: 1,
            z: (p.z + q.z) / 2,
            mine: p === this.ship,
          })
          this.fallen()
        }
      }
    this.shots.step(dt, all, this.sea, this.ground, (h) => this.struck(h))
    this.traffic(dt)
    this.gather(dt)
    if (this.mode === 'sail') this.sailing(dt, c)
    else if (this.mode === 'fight') this.boarding(dt, c)
    else if (this.mode === 'ashore') this.walking(dt, c)
  }

  /** The best ship to shoot at on that side, or none. */
  aim(side: Side) {
    let best: Captain | null = null
    let least = RANGE
    for (const o of this.captains) {
      if (!o.ship.afloat || this.guns.bearing(side, o.ship.x, o.ship.z) === null) continue
      const d = Math.hypot(o.ship.x - this.ship.x, o.ship.z - this.ship.z)
      if (d < least) {
        least = d
        best = o
      }
    }
    return best
  }
  private fire(side: Side) {
    this.guns.fire(side, this.shot, this.aim(side)?.ship ?? null)
  }
  private launch(b: Parameters<Shots['add']>[0], mine: boolean) {
    this.shots.add(b)
    this.events.push({ kind: 'fire', x: b.x, y: b.y, z: b.z, yaw: Math.atan2(b.vx, b.vz), mine })
  }
  private struck(h: Hit) {
    const mine = h.ball.from === this.ship
    const at = { x: h.x, y: h.y, z: h.z, mine }
    if (h.on === 'water') this.events.push({ kind: 'splash', ...at })
    else if (h.on === 'land') this.events.push({ kind: 'thud', ...at })
    else {
      const chain = h.ball.shot === 'chain'
      const c = this.captains.find((o) => o.ship === h.on)
      h.on.hit((chain ? 2.2 : 9.5) * h.ball.power, chain ? 0.075 : 0.012)
      this.events.push({
        kind: chain && h.y > h.on.y + h.on.def.deck + 1 ? 'tear' : 'crack',
        x: h.x,
        y: h.y,
        z: h.z,
        mine: h.on === this.ship,
      })
      if (c && mine) {
        if (!c.angry && c.role === 'navy') this.wanted += 1
        c.angry = true
      }
      this.fallen()
    }
  }
  /** Deals with whoever has just started to sink. */
  private fallen() {
    for (const c of this.captains) {
      if (c.ship.sinking !== 0) continue
      c.ship.sinking = 1e-3
      this.events.push({ kind: 'sinking', x: c.ship.x, y: 1, z: c.ship.z, mine: false })
      const near = Math.hypot(c.ship.x - this.ship.x, c.ship.z - this.ship.z) < 500
      if (!near) continue
      this.progress.sunk++
      if (c.role === 'trader') this.wanted += 0.7
      const worth = Math.round(this.worth(c) * 0.5)
      const n = c.ship.kind === 'sloop' ? 2 : 3
      for (let k = 0; k < n; k++)
        this.crates.push({
          x: c.ship.x + (this.rand() - 0.5) * 22,
          z: c.ship.z + (this.rand() - 0.5) * 22,
          gold: Math.round(worth / n),
          piece: k === 0 && c.role === 'vixen' ? 'vixen' : null,
          join: k === 0 && c.role === 'vixen' ? 'sol' : null,
          t: 0,
        })
    }
    if (this.ship.sinking === 0) {
      this.ship.sinking = 1e-3
      this.events.push({ kind: 'sinking', x: this.ship.x, y: 1, z: this.ship.z, mine: true })
      this.over = 0
    }
  }
  private worth(c: Captain) {
    const size = { sloop: 1, brig: 1.8, galleon: 3.4 }[c.ship.kind]
    return (
      { trader: 190, raider: 120, navy: 170, vixen: 420, boss: 5000 }[c.role] *
      (c.role === 'boss' || c.role === 'vixen' ? 1 : size)
    )
  }
  private shoal(s: Ship, mine: boolean) {
    const f = s.def.long * 0.4
    for (const t of [1, 0, -1]) {
      const x = s.x + Math.sin(s.yaw) * f * t
      const z = s.z + Math.cos(s.yaw) * f * t
      const d = this.depth(x, z) - s.def.deep - 0.2
      if (d > 0) continue
      const e = 4
      const gx = this.ground(x + e, z) - this.ground(x - e, z)
      const gz = this.ground(x, z + e) - this.ground(x, z - e)
      const l = Math.hypot(gx, gz) || 1
      const into = (s.vx * gx + s.vz * gz) / l
      s.x -= (gx / l) * Math.min(0.5, -d * 0.12)
      s.z -= (gz / l) * Math.min(0.5, -d * 0.12)
      if (into > 0) {
        s.vx -= (gx / l) * into * 1.05
        s.vz -= (gz / l) * into * 1.05
        if (into > 3) {
          s.hit(into * 1.1)
          this.events.push({ kind: 'crash', x, y: 0.5, z, mine })
          this.fallen()
        }
      }
    }
    for (const k of ['x', 'z'] as const) {
      if (Math.abs(s[k]) > EDGE) {
        s[k] = Math.sign(s[k]) * EDGE
        if (mine && this.time % 6 < DT) this.say('The chart ends here')
      }
    }
  }
  private earn(gold: number) {
    if (!gold) return
    this.progress.gold += Math.round(gold)
    this.events.push({ kind: 'gold', amount: Math.round(gold) })
  }
  private piece(id: string) {
    const p = this.progress
    if (p.pieces.includes(id)) return
    p.pieces.push(id)
    this.events.push({ kind: 'piece' })
    this.say(
      p.pieces.length < PIECES
        ? `Chart piece ${p.pieces.length} of ${PIECES}`
        : 'The chart is whole. The storm hides a ship',
    )
    this.special()
  }
  private join(id: string) {
    if (this.has(id)) return
    this.progress.crew.push(id)
    this.events.push({ kind: 'join' })
    this.say(`${mate(id).name} joins the crew`)
    this.outfit()
  }
  private gather(dt: number) {
    for (let k = this.crates.length - 1; k >= 0; k--) {
      const c = this.crates[k]
      c.t += dt
      const d = Math.hypot(c.x - this.ship.x, c.z - this.ship.z)
      if (d < this.ship.def.long * 0.5 + 5 && this.ship.afloat) {
        this.earn(c.gold)
        if (c.piece) this.piece(c.piece)
        if (c.join) this.join(c.join)
      } else if (c.t < 150 || c.piece) continue
      this.crates.splice(k, 1)
    }
  }

  // --- Sailing ---
  private sailing(dt: number, c: Commands) {
    const s = this.ship
    if (!s.afloat) {
      this.over += dt
      if (this.over > 6) this.wreck()
      return
    }
    if (this.has('tom')) s.hull = Math.min(s.most, s.hull + dt * s.most * 0.0035)
    s.canvas = Math.min(1, s.canvas + dt * 0.012)
    this.wanted = Math.max(0, this.wanted - dt * 0.004)
    const slow = Math.abs(s.speed)
    // A beaten ship close by comes first, then land.
    for (const o of this.captains) {
      if (!this.boardable(o)) continue
      this.prompt = {
        text: slow > 7.5 ? 'Slow down to board' : `Board the ${o.ship.def.name.toLowerCase()}`,
        hold: false,
      }
      if (c.use && slow <= 7.5) this.board(o)
      return
    }
    for (const i of ISLANDS) {
      const d = Math.hypot(i.x - s.x, i.z - s.z)
      if (d > i.r * 1.55 + 25) continue
      if (
        this.captains.some(
          (o) =>
            o.ship.afloat && this.hostile(o) && Math.hypot(o.ship.x - s.x, o.ship.z - s.z) < 260,
        )
      ) {
        this.prompt = { text: 'Not with an enemy this close', hold: false }
        return
      }
      if (slow > 4.5) {
        this.prompt = { text: `Slow down to land at ${i.name}`, hold: false }
        return
      }
      this.prompt = {
        text: i.kind === 'port' ? `Enter ${i.name}` : `Land on ${i.name}`,
        hold: false,
      }
      if (c.use) i.kind === 'port' ? this.harbour(i, true) : this.land(i)
      return
    }
  }
  boardable(o: Captain) {
    if (!o.ship.afloat) return false
    const d = Math.hypot(o.ship.x - this.ship.x, o.ship.z - this.ship.z)
    return this.weak(o) && d < (o.ship.def.long + this.ship.def.long) * 0.5 + 20
  }
  weak(o: Captain) {
    return o.ship.hull / o.ship.most < 0.5 || o.ship.canvas < 0.45
  }
  /** What sinking costs, and the port it ends in. */
  private loss() {
    const far = (i: Island) => Math.hypot(i.x - this.ship.x, i.z - this.ship.z)
    const port = ISLANDS.filter((i) => i.kind === 'port').sort((a, b) => far(a) - far(b))[0]
    return { gold: this.progress.gold - Math.round(this.progress.gold * 0.25), port }
  }
  /** Sunk: washed up in the nearest port, poorer but alive. */
  private wreck() {
    const p = this.progress
    const { gold, port } = this.loss()
    const lost = p.gold - gold
    p.gold = gold
    this.ship.hull = this.ship.most * 0.6
    this.ship.sinking = -1
    this.ship.canvas = 1
    this.wanted = 0
    this.events.push({ kind: 'lost' })
    this.harbour(port)
    this.say(
      lost
        ? `Fished out at ${port.name}. ${lost} gold went down with her`
        : `Fished out at ${port.name}`,
    )
  }
  /** Anchors off a port. `enter` opens it. */
  harbour(i: Island, enter = false) {
    const l = Math.hypot(i.x, i.z) || 1
    let d = i.r * 0.9
    const at = (q: number) => [i.x - (i.x / l) * q, i.z - (i.z / l) * q] as const
    while (this.depth(...at(d)) < 11 && d < i.r * 3) d += 6
    const [x, z] = at(d + 14)
    this.ship.place(x, z, Math.atan2(-i.x, -i.z) + 0.9, this.sea)
    this.captains.splice(
      0,
      this.captains.length,
      ...this.captains.filter((c) => c.role === 'vixen' || c.role === 'boss'),
    )
    this.sails = 0
    if (!enter) return
    this.shore = { island: i, x, z }
    this.mode = 'port'
  }
  leave() {
    if (this.mode !== 'port') return
    this.mode = 'sail'
    this.shore = null
    this.sails = 1
  }

  // --- In port ---
  repairPrice() {
    return Math.ceil((this.ship.most - this.ship.hull) * 0.5)
  }
  repair() {
    const cost = Math.min(this.repairPrice(), this.progress.gold)
    if (!cost) return false
    this.progress.gold -= cost
    this.ship.hull = Math.min(this.ship.most, this.ship.hull + cost / 0.5)
    this.ship.canvas = 1
    return true
  }
  level(u: Upgrade) {
    const p = this.progress
    return u === 'hull' ? p.hullLevel : u === 'guns' ? p.gunLevel : p.sailLevel
  }
  upgradePrice(u: Upgrade) {
    return [180, 420, 850][this.level(u)] ?? 0
  }
  upgrade(u: Upgrade) {
    const p = this.progress
    const cost = this.upgradePrice(u)
    if (!cost || p.gold < cost) return false
    p.gold -= cost
    if (u === 'hull') p.hullLevel++
    else if (u === 'guns') p.gunLevel++
    else p.sailLevel++
    this.outfit()
    if (u === 'hull') this.ship.hull = this.ship.most
    this.events.push({ kind: 'level' })
    return true
  }
  forHire() {
    const id = this.shore?.island.id
    return CREW.filter(
      (m) => !this.has(m.id) && (m.at === id || (m.at === 'start' && id === 'lantern')),
    )
  }
  hire(id: string) {
    const m = mate(id)
    if (this.has(id) || this.progress.gold < m.price) return false
    this.progress.gold -= m.price
    this.join(id)
    return true
  }
  buyShip(kind: ShipKind) {
    const p = this.progress
    if (p.ship === kind || p.gold < SHIP_PRICE[kind]) return false
    if (SHIP_PRICE[kind] <= SHIP_PRICE[p.ship]) return false
    p.gold -= SHIP_PRICE[kind]
    p.ship = kind
    this.outfit()
    this.ship.hull = this.ship.most
    this.events.push({ kind: 'level' })
    return true
  }
  chartForSale() {
    return this.shore?.island.id === 'salt' && !this.progress.pieces.includes('salt')
  }
  buyChart() {
    if (!this.chartForSale() || this.progress.gold < CHART_PRICE) return false
    this.progress.gold -= CHART_PRICE
    this.piece('salt')
    return true
  }

  // --- Boarding ---
  private hands(arena: Arena) {
    const f = new Fight(arena, this.rand)
    const hearty = this.has('crow') ? 1.12 : 1
    const hard = (this.has('pike') ? 1.22 : 1) * (this.has('crow') ? 1.08 : 1)
    this.revived = false
    const mine = CREW.findIndex((m) => m.id === this.progress.captain)
    const me = new Fighter(mine, 0, 'hand', true, hearty)
    me.damage = hard
    const mates = [...this.progress.crew]
      // The bruiser always goes along; the rest in the order they joined.
      .sort((a, b) => Number(b === 'pike') - Number(a === 'pike'))
      .slice(0, 3)
      .map((id) => {
        const g = new Fighter(
          CREW.findIndex((m) => m.id === id),
          0,
          'hand',
          false,
          hearty,
        )
        g.damage = hard
        return g
      })
    return { f, me, mates }
  }
  board(o: Captain) {
    this.prize = o
    // Balls still in the air must not sink the deck people stand on.
    o.ship.floor = this.ship.floor = 0.02
    this.mode = 'fight'
    this.over = 0
    const c = o.ship.def
    // Down the deck from the cabin wall to the bow
    const z0 = (c.aft - 0.5) * c.long + 0.9
    const z1 = 0.4 * c.long
    const arena: Arena = {
      deck: true,
      ground: (x, z) => deckAt(c, x, z),
      keep: (p) => {
        p.z = clamp(p.z, z0, z1)
        const w = Math.max(0.5, halfWidth(c, p.z / c.long + 0.5) - 1.05)
        p.x = clamp(p.x, -w, w)
      },
      posts: c.masts
        .filter(([t]) => t > c.aft)
        .map(([t]) => [0, (t - 0.5) * c.long, 0.42] as const),
    }
    const { f, me, mates } = this.hands(arena)
    // Come over whichever rail is nearer.
    const s = Math.sin(o.ship.yaw)
    const q = Math.cos(o.ship.yaw)
    const way = Math.sign((this.ship.x - o.ship.x) * q - (this.ship.z - o.ship.z) * s) || 1
    const w = halfWidth(c, 0.6)
    f.add(me, way * (w - 1.1), 0.12 * c.long, way > 0 ? -Math.PI / 2 : Math.PI / 2)
    mates.forEach((m, k) => {
      f.add(
        m,
        way * (w - 1.2),
        (0.02 + k * 0.1) * c.long * (k % 2 ? 1 : -1) + 0.1 * c.long,
        way > 0 ? -Math.PI / 2 : Math.PI / 2,
      )
    })
    const gang: Rank[] = {
      trader: ['hand', 'hand', 'hand'],
      raider: ['hand', 'hand', 'hand', 'hand'],
      navy: ['hand', 'hand', 'hand', 'hand', 'brute'],
      vixen: ['hand', 'hand', 'hand', 'captain'],
      boss: ['hand', 'hand', 'hand', 'brute', 'brute', 'captain'],
    }[o.role] as Rank[]
    if (o.ship.kind !== 'sloop' && o.role === 'raider') gang.push('brute')
    // Whoever was beaten in an earlier try stays beaten, and wounds stay too.
    o.gang ??= gang.map((rank) => ({ rank, health: 1 }))
    o.gang.forEach(({ rank: r, health }, k) => {
      const g = new Fighter(
        (k * 3 + o.role.length) % 8,
        1,
        r,
        false,
        r === 'captain' && o.role === 'boss' ? 1.5 : r === 'captain' ? 0.9 : 1,
      )
      g.health = g.most * health
      f.add(
        g,
        -way * (0.8 + (k % 2) * 1.5),
        z0 + 1.5 + ((k + 0.5) / o.gang!.length) * (z1 - z0 - 3),
        (way * Math.PI) / 2,
      )
    })
    this.fight = f
    this.events.push({ kind: 'board' })
  }
  private brawl(dt: number, c: Commands, yaw: number) {
    const f = this.fight!
    const s = Math.sin(yaw)
    const q = Math.cos(yaw)
    const m = c.moves
    f.step(dt, { ...m, x: m.x * q - m.z * s, z: m.x * s + m.z * q })
    for (const b of f.blows) {
      if (b.kind === 'miss') continue
      const p = this.toWorld(b.x, b.y, b.z)
      this.events.push({
        kind: 'blow',
        how: b.kind,
        ...p,
        heavy: b.heavy,
        mine: b.from.mine || !!b.to?.mine,
      })
    }
    f.blows.length = 0
    const me = f.me
    if (!me.up && !this.revived && this.has('wren') && me.t > 1.1) {
      this.revived = true
      me.health = me.most * 0.5
      me.set('free')
      this.say('Doctor Wren gets you up')
    }
  }
  /** From the place of the fight to the world. */
  toWorld(x: number, y: number, z: number) {
    return this.prize ? this.prize.ship.point(x, y, z) : { x, y, z }
  }
  private boarding(dt: number, c: Commands) {
    const o = this.prize!
    const p = this.ship
    // The two hulls are lashed together, side by side.
    const s = Math.sin(o.ship.yaw)
    const q = Math.cos(o.ship.yaw)
    const l = (p.x - o.ship.x) * q - (p.z - o.ship.z) * s
    const way = Math.sign(l) || 1
    const gap = (o.ship.def.beam + p.def.beam) / 2 + 0.9
    const k = 1 - Math.exp(-dt * 1.6)
    p.x += (o.ship.x + way * gap * q - p.x) * k
    p.z += (o.ship.z - way * gap * s - p.z) * k
    const same = Math.abs(wrapAngle(p.yaw - o.ship.yaw)) < Math.PI / 2
    p.yaw = wrapAngle(p.yaw + wrapAngle(o.ship.yaw + (same ? 0 : Math.PI) - p.yaw) * k)
    this.brawl(dt, c, o.ship.yaw)
    const f = this.fight!
    const beaten = !f.me.up && f.me.t > 2.2
    if (f.left(1) && !beaten) {
      this.over = 0
      return
    }
    this.over += dt
    if (beaten) return this.repelled()
    if (this.over > 1.8) this.taken()
  }
  private taken() {
    const o = this.prize!
    this.fight = null
    this.prize = null
    this.ship.floor = 0
    this.progress.boarded++
    if (o.role === 'boss') {
      this.progress.won = true
      this.earn(5000)
      o.ship.hull = 0
      o.ship.sinking = 1e-3
      this.mode = 'won'
      this.events.push({ kind: 'won' })
      return
    }
    this.mode = 'sail'
    this.earn(this.worth(o))
    if (o.role === 'trader') this.wanted += 0.5
    if (o.role === 'vixen') {
      this.piece('vixen')
      this.join('sol')
    }
    this.say('She is yours. Stripped and cut loose')
    o.ship.hull = 0
    o.ship.sinking = 1e-3
    this.events.push({ kind: 'sinking', x: o.ship.x, y: 1, z: o.ship.z, mine: false })
    this.part(o.ship)
  }
  private repelled() {
    const o = this.prize!
    o.gang = this.fight!.all.filter((g) => g.team === 1 && g.up).map((g) => ({
      rank: g.rank,
      health: g.health / g.most,
    }))
    const lost = Math.round(this.progress.gold * 0.1)
    this.progress.gold -= lost
    this.fight = null
    this.prize = null
    this.ship.floor = 0
    o.ship.floor = o.role === 'boss' ? BOSS_FLOOR : 0
    this.mode = 'sail'
    this.events.push({ kind: 'lost' })
    this.say(lost ? `Thrown overboard. ${lost} gold lost` : 'Thrown overboard')
    this.part(o.ship)
  }
  /** Shoves the player's ship clear so that nothing starts by touching. */
  private part(o: Ship) {
    const a = Math.atan2(this.ship.x - o.x, this.ship.z - o.z)
    this.ship.x += Math.sin(a) * 7
    this.ship.z += Math.cos(a) * 7
    this.ship.held = false
    this.sails = 2
  }

  // --- Ashore ---
  land(i: Island) {
    const s = this.ship
    const a = Math.atan2(i.x - s.x, i.z - s.z)
    let d = 0
    const far = Math.hypot(i.x - s.x, i.z - s.z)
    while (d < far && this.ground(s.x + Math.sin(a) * d, s.z + Math.cos(a) * d) < 0.9) d += 1
    const x = s.x + Math.sin(a) * d
    const z = s.z + Math.cos(a) * d
    this.shore = { island: i, x, z }
    this.mode = 'ashore'
    this.sails = 0
    this.over = 0
    this.digging = 0
    this.ambush = false
    const arena: Arena = {
      deck: false,
      ground: this.ground,
      posts: this.posts(i).filter(([px, pz]) => Math.hypot(px - x, pz - z) > 2.5),
      keep: (p) => {
        // Up to the ankles is fine, further out is not.
        for (let k = 0; k < 6 && this.ground(p.x, p.z) < 0.1; k++) {
          const b = Math.atan2(i.x - p.x, i.z - p.z)
          p.x += Math.sin(b) * 0.25
          p.z += Math.cos(b) * 0.25
        }
      },
    }
    const { f, me, mates } = this.hands(arena)
    f.add(me, x, z, a)
    mates.slice(0, 2).forEach((m, k) => {
      f.add(m, x + Math.cos(a) * (k ? 1.6 : -1.6), z - Math.sin(a) * (k ? 1.6 : -1.6), a)
    })
    this.fight = f
  }
  /** Where the cross is on this island, if there is still something under it. */
  cross() {
    const i = this.shore?.island
    if (!i?.dig || this.progress.dug.includes(i.id)) return null
    return { x: i.x + i.dig[0], z: i.z + i.dig[1] }
  }
  castaway() {
    const i = island('gull')
    return this.has('wren') ? null : { x: i.x - 8, z: i.z + 6 }
  }
  private walking(dt: number, c: Commands) {
    const f = this.fight!
    const shore = this.shore!
    const me = f.me
    // The crew keep up when there is nobody to fight.
    this.brawl(dt, c, 0)
    if (!f.left(1))
      f.all
        .filter((g) => !g.mine && g.team === 0 && g.up)
        .forEach((g, k) => {
          const tx = me.x - Math.sin(me.yaw + (k ? 0.7 : -0.7)) * 2.4
          const tz = me.z - Math.cos(me.yaw + (k ? 0.7 : -0.7)) * 2.4
          const d = Math.hypot(tx - g.x, tz - g.z)
          const go = d > 1 ? Math.min(1, (d - 0.6) * 0.6) : 0
          g.input.x = ((tx - g.x) / (d || 1)) * go
          g.input.z = ((tz - g.z) / (d || 1)) * go
          g.step(dt, g.input, f.arena, f.all)
        })
    if (!me.up && me.t > 2.2) {
      const lost = Math.round(this.progress.gold * 0.1)
      this.progress.gold -= lost
      this.events.push({ kind: 'lost' })
      this.say(lost ? `Carried back to the boat. ${lost} gold lost` : 'Carried back to the boat')
      this.embark()
      return
    }
    const x = this.cross()
    const near = (p: { x: number; z: number } | null, d: number) =>
      !!p && Math.hypot(p.x - me.x, p.z - me.z) < d
    const guarded = shore.island.id === 'bone' || shore.island.id === 'cinder'
    if (guarded && !this.ambush && near(x, 16)) {
      this.ambush = true
      const gang: Rank[] =
        shore.island.id === 'bone'
          ? ['hand', 'hand', 'hand', 'brute']
          : ['hand', 'hand', 'brute', 'brute']
      gang.forEach((r, k) => {
        const a = (k / gang.length) * Math.PI * 2
        f.add(
          new Fighter((k * 3 + 1) % 8, 1, r),
          x!.x + Math.sin(a) * 7,
          x!.z + Math.cos(a) * 7,
          a + Math.PI,
        )
      })
      this.say('It was a trap')
    }
    if (f.left(1)) {
      this.digging = 0
      return
    }
    if (near(x, 2.4)) {
      this.prompt = { text: 'Dig', hold: true }
      this.digging = c.using ? this.digging + dt / 2.4 : 0
      if (this.digging < 1) return
      this.digging = 0
      const id = shore.island.id
      this.progress.dug.push(id)
      this.events.push({ kind: 'dig' })
      this.earn({ hog: 150, bone: 250, crescent: 380, cinder: 620 }[id] ?? 200)
      if (id === 'hog' || id === 'bone') this.piece(id)
      return
    }
    this.digging = 0
    if (shore.island.id === 'gull' && near(this.castaway(), 3)) {
      this.prompt = { text: 'Take Doctor Wren aboard', hold: false }
      if (c.use) this.join('wren')
      return
    }
    if (near(shore, 5)) {
      this.prompt = { text: 'Row back to the ship', hold: false }
      if (c.use && this.fight!.time > 1) this.embark()
    }
  }
  private embark() {
    this.mode = 'sail'
    this.fight = null
    this.shore = null
    this.sails = 0
  }
  /** After the last fight: carry on sailing. */
  carryOn() {
    if (this.mode !== 'won') return
    this.mode = 'sail'
    this.sails = 1
  }
}
