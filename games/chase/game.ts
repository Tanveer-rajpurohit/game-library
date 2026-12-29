import { Vector3 } from 'three'
import { clamp, damp, wrapAngle } from '../../engine/core/math'
import { U } from '../../engine/render/uniforms'
import { Stage } from '../../engine/stage'
import { Input } from './input'
import { LANDS, LOOKS, RULES } from './looks'
import { load as loadSave, type Save, slot, write } from './save'
import { Chase, cityOf, type Event } from './sim/chase'
import type { CityId } from './sim/city'
import { DT, type Moves } from './sim/runner'
import { Sound } from './sound'
import { Air } from './view/air'
import { type Dance, Jumper, loadJumpers } from './view/jumper'
import { type Lamp, Town } from './view/town'

export type Phase = 'loading' | 'menu' | 'playing' | 'paused' | 'done'
const HANDS: Record<CityId, Dance[]> = {
  delhi: ['silly', 'dance', 'cheer'],
  neon: ['dance', 'goof', 'silly'],
  hill: ['goof', 'dance', 'cheer'],
}

/** Skrrt: joins the chase, the picture, the sound and the controls. */
export class Game {
  readonly stage: Stage
  readonly save: Save = loadSave()
  readonly input: Input
  readonly sound: Sound
  phase: Phase = 'loading'
  chase!: Chase
  /** Somebody else is playing: for the tests */
  auto: ((g: Chase) => Moves) | null = null
  /** A record was beaten by the last run */
  record = false
  onPhase: (p: Phase) => void = () => {}
  onFrame: (dt: number) => void = () => {}
  onEvent: (e: Event) => void = () => {}
  onPlace: (id: CityId) => void = () => {}
  private town: Town | null = null
  private air: Air | null = null
  private me!: Jumper
  private readonly cops: Jumper[] = []
  private readonly friends: {
    who: Jumper
    x: number
    y: number
    z: number
    yaw: number
    how: Dance
  }[] = []
  private place: CityId | null = null
  private busy: Promise<unknown> = Promise.resolve()
  private want = 0
  private owed = 0
  private seed = Math.floor(Math.random() * 1e6)
  // --- Camera ---
  yaw = 0
  private pitch = 0.22
  private far = 4.4
  private idle = 9
  private kick = 0
  private wide = 60
  private readonly at = new Vector3()
  private readonly eye = new Vector3()
  private ended = 0
  private time = 0
  /** Slow motion left after something worth seeing */
  private slow = 0

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas, this.save.settings.quality)
    this.input = new Input(canvas)
    this.sound = new Sound(this.save.settings)
    document.addEventListener('visibilitychange', () => {
      this.sound.sleep(document.hidden)
      if (document.hidden) this.pause()
    })
    addEventListener('blur', () => this.pause())
    this.input.onAction = (a) => {
      if (a === 'pause') this.phase === 'paused' ? this.resume() : this.pause()
      if (a === 'again' && (this.phase === 'playing' || this.phase === 'done')) this.start()
      if (a === 'mute') {
        this.save.settings.muted = !this.save.settings.muted
        this.sound.volume()
        write(this.save)
      }
    }
  }
  async load(progress: (n: number) => void = () => {}) {
    await loadJumpers()
    progress(0.3)
    await this.go(this.save.pick.city, (n) => progress(0.3 + n * 0.7))
  }
  /** Travels to a city. Only the newest wish counts. */
  async go(id: CityId, progress: (n: number) => void = () => {}) {
    const mine = ++this.want
    this.stage.covered = true
    const before = this.busy
    let done = () => {}
    this.busy = new Promise<void>((r) => {
      done = r
    })
    try {
      await before
      if (mine !== this.want) return
      if (this.place !== id) {
        const { stage } = this
        // Dark first, then change.
        for (let k = 0; k < 40 && !stage.dark && this.phase !== 'loading'; k++)
          await new Promise((r) => setTimeout(r, 16))
        const ok = await stage.load(
          { key: id, def: LANDS[id], look: LOOKS[id], rules: RULES, trunk: 0, kind: 2 },
          progress,
          () => {
            this.clearTown()
            const city = cityOf(id)
            this.town = new Town(city, id)
            stage.add(this.town.group, ...this.town.casts)
            this.air = new Air(stage, id, (x, z) => city.ground(x, z) + 12)
            stage.pipe.reach.value = 1.1
            this.place = id
            this.sound.place(id)
          },
        )
        if (!ok || mine !== this.want) return
      }
      this.onPlace(id)
      this.deal()
      this.stage.covered = false
    } finally {
      done()
    }
  }
  private clearTown() {
    if (!this.town) return
    this.stage.remove(this.town.group, ...this.town.casts)
    this.town.dispose()
    this.town = null
    this.air?.dispose()
    this.air = null
  }
  private add(j: Jumper) {
    for (const m of j.meshes) this.stage.add(m)
    for (const c of j.casts) this.stage.casters.add(c)
    return j
  }
  private drop(j: Jumper) {
    for (const m of j.meshes) this.stage.remove(m)
    for (const c of j.casts) this.stage.casters.remove(c)
    j.dispose()
  }
  /** A fresh run in the city that is on screen, with everybody in place. */
  deal() {
    const { pick } = this.save
    const id = this.place!
    this.chase = new Chase(cityOf(id), pick.mode, pick.level, this.seed)
    this.town!.stickers(this.chase.stickers)
    if (this.me) this.drop(this.me)
    this.me = this.add(new Jumper(pick.who))
    for (const f of this.friends) this.drop(f.who)
    this.friends.length = 0
    for (const c of this.cops) this.drop(c)
    this.cops.length = 0
    this.crowd()
    const wet = id === 'neon' ? 0.75 : 0
    this.me.wet = wet
    for (const f of this.friends) f.who.wet = wet
    const m = this.chase.me
    this.me.face(m.yaw)
    this.yaw = m.yaw
    this.pitch = 0.2
    this.far = 4.4
    this.idle = 9
    this.owed = this.slow = this.ended = 0
    this.record = false
    this.snap()
    this.stage.pipe.cut()
  }
  /** Friends at the party, and a few people who live up here. */
  private crowd() {
    const { city } = this.chase
    const { who } = this.save.pick
    const e = city.exit
    const others = [0, 1, 2, 3, 4, 5].filter((k) => k !== who)
    const h = city.houses[e.house]
    const hands = HANDS[this.place!]
    others.slice(0, 3).forEach((k, i) => {
      const a = e.yaw + (i - 1) * 1.1
      const x = clamp(e.x + Math.sin(a) * 2.1, h.x0 + 0.8, h.x1 - 0.8)
      const z = clamp(e.z + Math.cos(a) * 2.1, h.z0 + 0.8, h.z1 - 0.8)
      const clear = !city
        .near(x - 0.4, x + 0.4, z - 0.4, z + 0.4)
        .some((b) => b.y0 >= e.y - 0.05 && b.kind !== 'house')
      if (!clear) return
      this.friends.push({
        who: this.add(new Jumper(k)),
        x,
        y: e.y,
        z,
        yaw: Math.atan2(e.x - x, e.z - z),
        how: hands[i],
      })
    })
    // Somebody waves you off at the start.
    const s = city.start
    for (const [i, k] of others.slice(3).entries()) {
      const a = s.yaw + (i ? -0.9 : 0.9)
      const [x, z] = [s.x + Math.sin(a) * 3, s.z + Math.cos(a) * 3]
      if (
        city.houseAt(x, z) !== s.house ||
        city.near(x - 0.4, x + 0.4, z - 0.4, z + 0.4).some((b) => b.kind !== 'house')
      )
        continue
      this.friends.push({
        who: this.add(new Jumper(k)),
        x,
        y: s.y,
        z,
        yaw: Math.atan2(s.x - x, s.z - z),
        how: i ? 'idle' : 'cheer',
      })
    }
  }

  // --- Phases ---
  private set(p: Phase) {
    this.phase = p
    this.input.active = p === 'playing'
    if (p !== 'playing') {
      this.input.release()
      this.input.free()
    }
    this.onPhase(p)
  }
  menu() {
    this.deal()
    this.set('menu')
  }
  start() {
    this.sound.unlock()
    this.seed = Math.floor(Math.random() * 1e6)
    this.deal()
    this.set('playing')
    this.input.lock()
  }
  pause() {
    if (this.phase === 'playing') this.set('paused')
  }
  resume() {
    if (this.phase !== 'paused') return
    this.set('playing')
    this.input.lock()
  }
  /** Keeps the score of a run that ends here, whichever way. */
  private keep() {
    const g = this.chase
    if (g.mode === 'free') return
    const k = slot(this.save.pick)
    const old = this.save.best[k] ?? { score: 0, time: 0 }
    const won = g.phase === 'won'
    const time = g.mode === 'endless' || won ? g.clock : 0
    const better = g.mode === 'endless' ? time > old.time : won && (!old.time || time < old.time)
    // With stickers it is the time that counts; caught is never a best.
    this.record = better
    this.save.best[k] = {
      score: Math.max(old.score, Math.round(g.score)),
      time: better ? time : old.time,
    }
    write(this.save)
  }
  halt() {
    this.sound.sleep(true)
    this.stage.halt()
  }
  run() {
    this.stage.run(
      (dt) => this.frame(dt),
      () => this.phase === 'playing',
    )
  }

  // --- Each frame ---
  frame(dt: number) {
    const { stage, chase: g } = this
    if (!g || !stage.world || !this.town) return
    const playing = this.phase === 'playing'
    const live = playing || this.phase === 'done' || this.phase === 'menu'
    if (!playing) this.input.readMenu()
    if (live) {
      this.time += dt
      stage.tick(dt)
    }
    if (playing || this.phase === 'done') {
      if (playing) this.input.read(dt, this.yaw)
      this.slow = Math.max(0, this.slow - dt)
      this.owed = Math.min(0.1, this.owed + (this.slow > 0 ? dt * 0.35 : dt))
      while (this.owed >= DT) {
        this.owed -= DT
        g.step(
          playing
            ? this.auto
              ? this.auto(g)
              : this.input.moves
            : { x: 0, z: 0, jump: false, slide: false },
        )
        this.input.settle()
      }
      for (const e of g.events) this.heard(e)
      g.events.length = 0
      if (g.phase === 'won' || g.phase === 'over') {
        this.ended += dt
        if (playing && this.ended > 1.5) this.set('done')
      }
    }
    this.people(live ? dt : 0)
    this.look(dt)
    this.lights()
    this.town.update(this.eye.x, this.eye.z, 34 + stage.pipe.quality.trees * 46)
    const near = g.cops.reduce(
      (m, c) => (c.wait > 0 ? m : Math.min(m, Math.hypot(c.body.x - g.me.x, c.body.z - g.me.z))),
      99,
    )
    this.sound.update(dt, {
      on: playing,
      speed: g.me.speed,
      heat: playing ? clamp(1 - (near - 2) / 16, 0, 1) : 0,
      zip: g.me.mood === 'zip',
      playing,
    })
    this.onFrame(dt)
    stage.draw(dt, {
      moving: live,
      speed: g.me.speed * 1.2,
      mirror: this.place === 'neon' ? this.floor : null,
      blur: 0.36,
    })
  }
  private heard(e: Event) {
    const { sound, chase: g } = this
    if (e.kind === 'feat') {
      const far = Math.hypot(e.x - g.me.x, e.y - g.me.y, e.z - g.me.z)
      sound.feat(e.feat, e.mine, e.mine ? 0 : far)
      this.dust(e)
      if (e.mine && (e.feat.kind === 'land' || e.feat.kind === 'fall'))
        this.kick = Math.min(1, e.feat.size * 0.35)
    }
    if (e.kind === 'trick') sound.trick(g.chain.count)
    if (e.kind === 'stick') {
      sound.stick()
      this.me.slap = 0.42
      g.stickers.forEach((s, k) => {
        this.town!.stuck(k, s.done)
      })
    }
    if (e.kind === 'tag') {
      sound.tag()
      this.kick = 1
      if (!this.stage.still.matches) this.slow = 0.7
    }
    if (e.kind === 'win' || e.kind === 'over') {
      sound.end(e.kind === 'win')
      this.keep()
    }
    this.onEvent(e)
  }
  /** A puff under the feet when somebody comes down hard, or slides */
  private dust(e: Extract<Event, { kind: 'feat' }>) {
    const { kind, size } = e.feat
    const n =
      kind === 'fall'
        ? 12
        : kind === 'roll' || kind === 'slide'
          ? 7
          : kind === 'land' && size > 0.45
            ? 5
            : 0
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 7
      this.v.set(e.x + Math.sin(a) * 0.25, e.y + 0.08, e.z + Math.cos(a) * 0.25)
      this.stage.spray.add(
        this.v,
        Math.sin(a) * 1.3,
        0.3 + Math.random() * 0.5,
        Math.cos(a) * 1.3,
        0.4 + Math.random() * 0.4,
        0.06,
        0.45,
        false,
      )
    }
  }
  private people(dt: number) {
    const g = this.chase
    const m = g.me
    const over = g.phase === 'won' || g.phase === 'over'
    if (over && m.mood === 'run' && this.ended > (g.phase === 'over' ? 1 : 0.1)) {
      const e = this.eye
      this.me.idle(
        dt,
        m.x,
        m.y,
        m.z,
        Math.atan2(e.x - m.x, e.z - m.z),
        g.phase === 'won' ? 'dance' : 'silly',
      )
    } else if (this.phase === 'menu') this.me.idle(dt, m.x, m.y, m.z, m.yaw + 0.25, 'idle')
    else this.me.update(dt, m, dt ? this.owed : 0)
    while (this.cops.length < g.cops.length) {
      const j = this.add(new Jumper(g.cops[this.cops.length].who, true))
      j.wet = this.place === 'neon' ? 0.7 : 0
      j.face(g.cops[this.cops.length].body.yaw)
      this.cops.push(j)
    }
    g.cops.forEach((c, k) => {
      const j = this.cops[k]
      const b = c.body
      if (over && b.mood === 'run' && b.speed < 0.6)
        j.idle(
          dt,
          b.x,
          b.y,
          b.z,
          Math.atan2(m.x - b.x, m.z - b.z),
          g.phase === 'over' ? (['goof', 'cheer', 'dance'] as const)[k % 3] : 'idle',
        )
      else j.update(dt, b, dt ? this.owed : 0)
    })
    for (const f of this.friends) f.who.idle(dt, f.x, f.y, f.z, f.yaw, f.how)
    // Soft shade under everybody close by
    const { stage } = this
    let n = 0
    for (const r of [m, ...g.cops.map((c) => c.body)]) {
      const under = g.city.floor(r.x, r.z, r.y + 0.3).y
      if (under > g.city.ground(r.x, r.z) + 1) continue
      stage.shade(n++, r.x, r.z, r.yaw, r.y - under, 0.4, 0.4)
    }
    stage.noShade(n)
  }
  /** Height of the roof under the camera: wet roofs mirror at that height. */
  private get floor() {
    const m = this.chase.me
    if (m.ground) this.flat = m.y
    return this.flat
  }
  private flat = 0

  // --- Camera ---
  private snap() {
    const m = this.chase.me
    this.at.set(m.x, m.y + 1.5, m.z)
    this.eye.set(m.x - Math.sin(this.yaw) * 4, m.y + 2.4, m.z - Math.cos(this.yaw) * 4)
  }
  private look(dt: number) {
    const { input, chase: g } = this
    const m = g.me
    const s = this.save.settings
    const cam = this.stage.camera
    const over = g.phase === 'won' || g.phase === 'over'
    if (this.phase === 'menu') {
      // Slowly round the runner, town behind
      const a = m.yaw + 0.45 + Math.sin(this.time * 0.16) * 0.24
      const side = innerWidth > innerHeight ? 0.95 : 0
      this.at.set(m.x - Math.cos(a) * side, m.y + (side ? 1.22 : 0.72), m.z + Math.sin(a) * side)
      this.eye.set(this.at.x - Math.sin(a) * -3.3, m.y + 1.75, this.at.z - Math.cos(a) * -3.3)
      this.wide = damp(this.wide, 50, 4, dt)
    } else if (this.phase !== 'paused') {
      const moved = Math.abs(input.look.x) + Math.abs(input.look.y) > 0.5
      this.idle = moved ? 0 : this.idle + dt
      this.yaw = wrapAngle(this.yaw - input.look.x * 0.0024 * s.look)
      this.pitch = clamp(
        this.pitch + input.look.y * 0.0019 * s.look * (s.flip ? -1 : 1),
        -0.55,
        1.15,
      )
      input.look.x = input.look.y = 0
      if (over) this.yaw = wrapAngle(this.yaw + dt * 0.35)
      else if (m.mood === 'pipe' && this.idle > 0.5) {
        // Straight behind and a little below, looking up the wall
        this.yaw = wrapAngle(this.yaw + wrapAngle(m.yaw - this.yaw) * (1 - Math.exp(-dt * 4)))
        this.pitch = damp(this.pitch, -0.12, 3, dt)
      } else if (this.idle > 1.1 && m.speed > 3) {
        // Hands off the mouse: the view swings in behind by itself.
        const off = wrapAngle(Math.atan2(m.vx, m.vz) - this.yaw)
        if (Math.abs(off) < 2.4) this.yaw = wrapAngle(this.yaw + off * (1 - Math.exp(-dt * 1.7)))
        this.pitch = damp(this.pitch, m.mood === 'air' && m.vy < -4 ? 0.5 : 0.2, 1.4, dt)
      }
      const fast = clamp((m.speed - 5) / 6, 0, 1)
      const back = over ? 3.6 : 3.9 + fast * 0.9 + (m.mood === 'zip' ? 1 : 0)
      const lag = this.owed
      const rise = m.mood === 'slide' || m.mood === 'roll' ? 1.0 : 1.52
      const [tx, ty, tz] = [
        m.x + m.vx * lag,
        m.y + rise + (m.ground ? 0 : m.vy * lag),
        m.z + m.vz * lag,
      ]
      this.at.x = damp(this.at.x, tx, 26, dt)
      this.at.z = damp(this.at.z, tz, 26, dt)
      this.at.y = damp(this.at.y, ty, m.ground ? 9 : 15, dt)
      const cp = Math.cos(this.pitch)
      const dir = this.v.set(
        -Math.sin(this.yaw) * cp,
        Math.sin(this.pitch),
        -Math.cos(this.yaw) * cp,
      )
      // A little over the shoulder
      const [ox, oz] = this.aside(over)
      this.off = [ox, oz]
      const room = this.clear(this.at.x + ox, this.at.y, this.at.z + oz, dir, back)
      this.far = room < this.far ? damp(this.far, room, 30, dt) : damp(this.far, room, 4, dt)
      this.eye.set(
        this.at.x + ox + dir.x * this.far,
        this.at.y + dir.y * this.far,
        this.at.z + oz + dir.z * this.far,
      )
      const still = this.stage.still.matches
      this.wide = damp(this.wide, 60 + (still ? 0 : fast * 13 + (m.mood === 'zip' ? 6 : 0)), 4, dt)
      this.kick = damp(this.kick, 0, 7, dt)
      this.at.x += ox
      this.at.z += oz
    }
    cam.position.copy(this.eye)
    const tall = clamp(innerHeight / innerWidth, 1, 2)
    cam.fov = this.wide * (tall > 1 ? 1 + (tall - 1) * 0.22 : 1)
    cam.updateProjectionMatrix()
    if (this.kick > 0.01 && s.shake && !this.stage.still.matches)
      cam.position.y -= Math.sin(this.time * 38) * this.kick * 0.045
    cam.lookAt(this.at)
    if (this.phase !== 'menu' && this.phase !== 'paused') {
      const [ox, oz] = this.off
      this.at.x -= ox
      this.at.z -= oz
      if (m.mood === 'wall' && !this.stage.still.matches)
        this.tip = damp(this.tip, -m.side * 0.09, 6, dt)
      else this.tip = damp(this.tip, 0, 6, dt)
      cam.rotateZ(this.tip)
    }
    this.air?.update(m.vx, m.vz)
  }
  /** A little over the shoulder, and further aside when the results are up */
  private aside(over: boolean) {
    const want = !over ? 0.42 : innerWidth > innerHeight ? -0.95 : 0
    const [sx, sz] = [
      -Math.cos(this.yaw) * Math.sign(want || 1),
      Math.sin(this.yaw) * Math.sign(want || 1),
    ]
    // Only as far as there is room beside the body, or the view would start inside the wall.
    const { city } = this.chase
    let free = Math.abs(want)
    const y = this.at.y
    for (let t = 0; t <= Math.abs(want) + 0.26; t += 0.06) {
      const [x, z] = [this.at.x + sx * t, this.at.z + sz * t]
      if (
        city
          .near(x - 0.02, x + 0.02, z - 0.02, z + 0.02, this.boxes)
          .some((b) => b.kind !== 'plank' && y > b.y0 - 0.2 && y < b.y1 + 0.2)
      ) {
        free = Math.min(free, Math.max(0, t - 0.27))
        break
      }
    }
    return [sx * free, sz * free] as const
  }
  private off: readonly [number, number] = [0, 0]
  private tip = 0

  private readonly v = new Vector3()
  /** How far back the camera can go before it meets a wall. */
  private clear(x: number, y: number, z: number, d: Vector3, most: number) {
    const { city } = this.chase
    const r = 0.2
    for (let t = 0.3; t < most; t += 0.2) {
      const [px, py, pz] = [x + d.x * t, y + d.y * t, z + d.z * t]
      if (py < city.ground(px, pz) + 0.25) return Math.max(0.5, t - 0.25)
      for (const b of city.near(px - r, px + r, pz - r, pz + r, this.boxes))
        if (b.kind !== 'plank' && b.kind !== 'wall' && py > b.y0 - r && py < b.y1 + r)
          return Math.max(0.5, t - 0.25)
    }
    return most
  }
  private readonly boxes: never[] = []

  /** The strongest coloured lamps around are the ones that light the scene. */
  private lights() {
    const list = this.town!.lamps
    if (!list.length) {
      U.uGlows.value = 0
      return
    }
    const p = this.at
    const far = (l: Lamp) =>
      (Math.hypot(l.x - p.x, l.y - p.y, l.z - p.z) - l.reach * 0.6) / Math.sqrt(l.reach)
    if (this.time - this.sorted > 0.12 || this.time < this.sorted) {
      this.sorted = this.time
      this.lit = [...list].sort((a, b) => far(a) - far(b)).slice(0, 8)
    }
    U.uGlows.value = this.lit.length
    this.lit.forEach((l, k) => {
      const d = Math.hypot(l.x - p.x, l.y - p.y, l.z - p.z)
      // Fades in and out with distance, so none of them pops.
      const w = clamp(2.2 - d / (l.reach + 12), 0, 1)
      U.uGlowPos.value[k].set(l.x, l.y, l.z, l.reach)
      U.uGlowCol.value[k].set(l.colour[0] * w * 5, l.colour[1] * w * 5, l.colour[2] * w * 5)
    })
  }
  private lit: Lamp[] = []
  private sorted = -1
}
