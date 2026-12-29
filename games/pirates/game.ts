import { Mesh, Quaternion, Vector3 } from 'three'
import { clamp, damp, lerp, smoothstep, wrapAngle } from '../../engine/core/math'
import { U } from '../../engine/render/uniforms'
import { Stage } from '../../engine/stage'
import { HULLS, Ocean } from '../../engine/world/ocean'
import { castMaterial, hardMaterial } from '../downhill/view/board'
import { Input } from './input'
import { SEA } from './looks'
import { load as loadSave, type Save, write } from './save'
import type { Captain } from './sim/captain'
import { CREW } from './sim/crew'
import type { Fighter } from './sim/fight'
import { WAVES } from './sim/sea'
import { halfWidth } from './sim/ship'
import {
  type Commands,
  DT,
  type Event,
  fresh,
  type Mode,
  type Progress,
  Voyage,
} from './sim/voyage'
import { island, RULES, SEAS } from './sim/world'
import { Sound } from './sound'
import { Actor, loadActors, type Task } from './view/actor'
import { crateShape, Isles } from './view/isles'
import { Life } from './view/life'
import { DUSK, loadShips, ShipView } from './view/ship'
import { Puffs, WATER } from './view/smoke'

export type Phase = 'loading' | 'menu' | 'playing' | 'paused'
const Y = new Vector3(0, 1, 0)
const UP = new Vector3()

/** Loose Cannons: joins the voyage, the picture, the sound and the controls. */
export class Game {
  readonly stage: Stage
  readonly save: Save = loadSave()
  readonly input: Input
  readonly sound: Sound
  phase: Phase = 'loading'
  voyage!: Voyage
  /** Nobody is steering by hand: for the tests */
  auto: ((v: Voyage, c: Commands) => void) | null = null
  onPhase: (p: Phase) => void = () => {}
  onMode: (m: Mode) => void = () => {}
  onFrame: (dt: number) => void = () => {}
  onEvent: (e: Event) => void = () => {}
  onMap: () => void = () => {}
  private ocean!: Ocean
  private puffs!: Puffs
  private isles!: Isles
  private life!: Life

  private readonly views = new Map<object, ShipView>()
  private readonly crew: Actor[] = []
  private readonly brawlers = new Map<Fighter, Actor>()
  private readonly ghosts: { who: Actor; ship: Captain | null }[] = []
  private readonly crates: { mesh: Mesh; cast: Mesh }[] = []
  private castaway: Actor | null = null
  private owed = 0
  private time = 0
  private mode: Mode = 'sail'
  private saveIn = 5
  // --- Camera ---
  yaw = 0
  private pitch = 0.3
  private zoom = 1
  private idle = 9
  private kick = 0
  private freeze = 0
  private at = new Vector3()
  private focus = new Vector3()
  private flash = 0
  private chest: { x: number; y: number; z: number; yaw: number } | null = null
  private menuTurn = 0

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas, this.save.settings.quality)
    this.input = new Input(canvas)
    this.sound = new Sound(this.save.settings)
    document.addEventListener('visibilitychange', () => {
      this.sound.sleep(document.hidden)
      if (document.hidden) this.pause()
    })
    addEventListener('blur', () => this.pause())
    addEventListener('pagehide', () => this.store())
    this.input.onAction = (a) => {
      if (a === 'pause') this.phase === 'paused' ? this.resume() : this.pause()
      if (a === 'map') this.onMap()
      if (a === 'mute') {
        this.save.settings.muted = !this.save.settings.muted
        this.sound.volume()
        write(this.save)
      }
    }
  }
  async load(progress: (n: number) => void = () => {}) {
    const { stage } = this
    await Promise.all([loadShips(), loadActors()])
    progress(0.25)
    this.ocean = new Ocean(WAVES)
    this.puffs = new Puffs(stage)
    this.life = new Life(stage)
    stage.pipe.reach.value = 1.3

    stage.add(this.ocean.mesh)
    return stage.load(
      { key: 'sea', def: SEAS, look: SEA, rules: RULES, trunk: 0.3, kind: 3 },
      (n) => progress(0.25 + n * 0.75),
      (w) => {
        this.isles = new Isles((x, z) => w.land.height(x, z), SEA)
        stage.add(this.isles.group, ...this.isles.casts)
        this.begin(this.save.voyage ?? fresh())
      },
    )
  }

  /** Sets everything up around a voyage, new or saved. */
  begin(p: Progress) {
    const { land, things } = this.stage.world!
    for (const [, v] of this.views) this.dropShip(v)
    this.views.clear()
    this.clearFight()
    this.voyage = new Voyage((x, z) => land.height(x, z), structuredClone(p))
    // Trunks and big stones are in the way when walking.
    this.voyage.posts = (i) => {
      const out: [number, number, number][] = []
      for (const [s, r] of [
        [things.tree, 0.26],
        [things.rock, 0.75],
      ] as const)
        for (let k = 0; k < s.count; k++)
          if (Math.hypot(s.x[k] - i.x, s.z[k] - i.z) < i.r * 1.3 && s.scale[k] * r > 0.2)
            out.push([s.x[k], s.z[k], s.scale[k] * r])
      return out
    }
    this.mode = 'sail'
    this.chest = null
    this.muster()
    this.yaw = this.voyage.ship.yaw
    this.puffs.clear()
    this.stage.spray.clear()
    this.stage.pipe.cut()
    this.owed = 0
  }
  /** The people aboard, one figure each. */
  private muster() {
    const p = this.voyage.progress
    for (const a of this.crew) this.dropActor(a)
    this.crew.length = 0
    for (const id of [p.captain, ...p.crew])
      this.crew.push(
        this.addActor(
          new Actor(
            CREW.findIndex((m) => m.id === id),
            false,
          ),
        ),
      )
  }
  private addActor(a: Actor) {
    for (const m of a.meshes) this.stage.add(m)
    for (const c of a.casts) this.stage.casters.add(c)
    return a
  }
  private dropActor(a: Actor) {
    for (const m of a.meshes) this.stage.remove(m)
    for (const c of a.casts) this.stage.casters.remove(c)
    a.dispose()
  }
  private dropShip(v: ShipView) {
    this.stage.remove(v.group, ...v.casts)
    v.dispose()
  }
  private clearFight() {
    for (const a of this.brawlers.values()) this.dropActor(a)
    this.brawlers.clear()
  }

  // --- Phases ---
  private set(p: Phase) {
    this.phase = p
    this.input.active = p === 'playing' && this.voyage.mode !== 'port' && this.voyage.mode !== 'won'
    if (p !== 'playing') this.input.release()
    this.onPhase(p)
  }
  menu() {
    this.store()
    this.menuTurn = 0
    this.set('menu')
  }
  start(captain: string | null) {
    this.sound.unlock()
    if (captain) this.begin(fresh(captain))
    this.set('playing')
    this.onMode(this.voyage.mode)
  }
  /** Shows another captain at the wheel, before anything is decided. */
  preview(id: string) {
    this.begin(fresh(id))
  }
  pause() {
    if (this.phase === 'playing') {
      this.store()
      this.set('paused')
    }
  }
  resume() {
    if (this.phase === 'paused') this.set('playing')
  }
  store() {
    if (!this.voyage || this.phase === 'loading' || this.phase === 'menu') return
    this.save.voyage = structuredClone(this.voyage.keep())
    write(this.save)
  }
  /** Things bought in port change the ship and who is aboard. */
  refit() {
    this.muster()
    this.store()
  }
  run() {
    this.stage.run(
      (dt) => this.frame(dt),
      () => this.phase === 'playing',
    )
  }
  halt() {
    this.sound.sleep(true)
    this.stage.halt()
  }

  // --- Each frame ---
  frame(dt: number) {
    const v = this.voyage
    const { stage } = this
    if (!v || !stage.world) return
    const playing = this.phase === 'playing'
    const busy = v.mode !== 'port' && v.mode !== 'won'
    this.input.mode = v.mode
    if (!playing || !busy) this.input.readMenu()
    if (!playing || (v.mode !== 'fight' && v.mode !== 'ashore')) this.input.free()
    if (this.phase !== 'paused') {
      this.time += dt
      stage.tick(dt)
    }
    if (playing) {
      this.input.active = busy
      if (busy) this.input.read(dt, this.yaw)
      // A heavy blow holds the picture for a moment.
      this.freeze = Math.max(0, this.freeze - dt)
      this.owed = Math.min(0.1, this.owed + (this.freeze > 0 ? dt * 0.12 : dt))
      while (this.owed >= DT) {
        this.owed -= DT
        if (this.auto) this.auto(v, this.input.commands)
        v.step(this.input.commands)
        this.input.settle()
      }
      this.happened()
      if (v.mode !== this.mode) this.changed(this.mode, v.mode)
      this.saveIn -= dt
      if (this.saveIn < 0) {
        this.saveIn = 8
        if (v.mode === 'sail' && v.ship.afloat) this.store()
      }
    } else if (this.phase !== 'paused') {
      // Behind the menu the sea goes on and the ship rides at anchor.
      this.owed += dt
      while (this.owed >= DT) {
        this.owed -= DT
        v.sea.time += DT
        v.ship.held = true
        v.ship.step(DT, { steer: 0, sails: 0 }, v.wind, v.sea)
      }
    }
    this.draw(dt)
    const s = v.ship
    this.sound.update(dt, {
      on: playing,
      speed: clamp(Math.abs(s.speed) / 13, 0, 1),
      storm: v.sea.stormy(s.x, s.z),
      danger:
        v.mode === 'fight' ||
        (v.fight?.left(1) ?? 0) > 0 ||
        v.captains.some(
          (c) => c.ship.afloat && v.hostile(c) && Math.hypot(c.ship.x - s.x, c.ship.z - s.z) < 330,
        ),
      ashore: v.mode === 'ashore',
    })
    this.onFrame(dt)
  }

  private changed(from: Mode, to: Mode) {
    this.mode = to
    this.clearFight()
    this.stage.pipe.cut()
    if (to === 'fight' || to === 'ashore') {
      const f = this.voyage.fight!
      const p = this.voyage
      const base = p.prize?.ship.yaw ?? 0
      // Aboard, start by looking down the length of the deck.
      this.yaw = p.prize ? base + (f.me.z > 0 ? Math.PI : 0) : f.me.yaw
      this.pitch = 0.22
      this.idle = 9
      this.focus.set(0, 0, 0)
    } else if (from === 'fight' || from === 'ashore') {
      this.yaw = this.voyage.ship.yaw
      this.pitch = 0.3
    }
    if (to === 'port') this.sound.bell()
    this.chest = null
    this.input.release()
    if (this.crew.length !== this.voyage.progress.crew.length + 1) this.muster()
    this.store()
    this.onMode(to)
  }

  /** Turns what happened into smoke, noise and shaking. */
  private happened() {
    const v = this.voyage
    const e = this.stage.camera.position
    for (const x of v.events) {
      if ('x' in x) {
        const n = this.sound.near(x.x, x.z, e.x, e.z)
        if (x.kind === 'fire') {
          this.puffs.gun(x.x, x.y, x.z, x.yaw)
          this.sound.gun(n * 0.8)
          if (x.mine) this.kick = Math.min(1, this.kick + 0.12)
        } else if (x.kind === 'splash') {
          this.puffs.splash(x.x, x.y, x.z)
          this.sound.splash(n)
        } else if (x.kind === 'thud') this.puffs.dust(x.x, x.y, x.z, 6, 3)
        else if (x.kind === 'crack' || x.kind === 'tear') {
          this.puffs.crack(x.x, x.y, x.z)
          x.kind === 'crack' ? this.sound.crack(n) : this.sound.tear(n)
          if (x.mine) this.kick = Math.min(1, this.kick + 0.3)
        } else if (x.kind === 'crash') {
          this.puffs.crack(x.x, x.y + 1, x.z)
          this.sound.crack(n)
          if (x.mine) this.kick = 1
        } else if (x.kind === 'sinking') {
          for (let k = 0; k < 5; k++)
            this.puffs.crack(x.x + (Math.random() - 0.5) * 9, 2, x.z + (Math.random() - 0.5) * 9)
          this.sound.crack(n)
          this.sound.gun(n)
        } else if (x.kind === 'blow') {
          this.sound.blow(x.how, n, x.heavy)
          this.sparks(x.how, x)
          if (x.mine && x.how !== 'block') {
            this.freeze = x.how === 'parry' ? 0.13 : x.heavy || x.how === 'out' ? 0.09 : 0.045
            this.kick = Math.min(1, this.kick + (x.heavy ? 0.4 : 0.16))
          }
        }
      } else if (x.kind === 'gold') this.sound.coins()
      else if (x.kind === 'piece' || x.kind === 'join' || x.kind === 'level' || x.kind === 'won')
        this.sound.good()
      else if (x.kind === 'lost') this.sound.bad()
      else if (x.kind === 'board') this.sound.bell()
      else if (x.kind === 'dig') {
        const me = v.fight?.me
        if (me)
          this.chest = {
            x: me.x + Math.sin(me.yaw) * 1.1,
            y: me.y,
            z: me.z + Math.cos(me.yaw) * 1.1,
            yaw: me.yaw + Math.PI,
          }
      }
      if (x.kind === 'join' && v.mode === 'sail') this.muster()
      this.onEvent(x)
    }
    v.events.length = 0
  }
  private sparks(how: string, p: { x: number; y: number; z: number }) {
    if (how === 'hit' || how === 'out') return this.puffs.dust(p.x, p.y, p.z, 3, 0.55)
    for (let k = 0; k < (how === 'parry' ? 12 : 6); k++)
      this.puffs.add(
        p.x,
        p.y,
        p.z,
        (Math.random() - 0.5) * 7,
        Math.random() * 4,
        (Math.random() - 0.5) * 7,
        0.16 + Math.random() * 0.14,
        0.1,
        0.03,
        2,
      )
  }

  // --- Drawing ---
  private draw(dt: number) {
    const v = this.voyage
    const { stage } = this
    const still = this.phase === 'paused'
    const t = still ? 0 : dt
    const s = v.ship
    // Weather: clear seas darken and thicken towards the storm.
    const storm = v.sea.stormy(s.x, s.z)
    this.flash = Math.max(0, this.flash - dt * 3)
    if (storm > 0.5 && !still && Math.random() < dt * 0.13) this.flash = 1
    this.weather(storm)
    const ships = [{ ship: s, role: 'mine' as const }, ...v.captains]
    const alive = new Set<object>(ships.map((o) => o.ship))
    for (const [k, w] of this.views)
      if (!alive.has(k)) {
        this.dropShip(w)
        this.views.delete(k)
      }
    const cam = stage.camera.position
    ships.forEach((o) => {
      let w = this.views.get(o.ship)
      if (!w) {
        w = new ShipView(o.ship, o.role)
        this.views.set(o.ship, w)
        stage.add(w.group, ...w.casts)
      }
      const d = Math.hypot(o.ship.x - cam.x, o.ship.z - cam.z)
      w.visible = d < 1500 && o.ship.sinking < 13
      w.far = d
      if (d < 1500) w.update(t, v.wind, v.sea.height(o.ship.x, o.ship.z))
      const hurt = o.ship.hull / o.ship.most
      if (!still && d < 500 && hurt < 0.45 && Math.random() < dt * (hurt < 0.2 ? 9 : 4)) {
        const p = o.ship.point(
          (Math.random() - 0.5) * 2,
          o.ship.def.deck + 0.4,
          (Math.random() - 0.4) * o.ship.def.long * 0.5,
        )
        this.puffs.burn(p.x, p.y, p.z)
      }
      // Spray off the bow when it bites
      if (
        !still &&
        d < 260 &&
        o.ship.speed > 5 &&
        o.ship.afloat &&
        Math.random() < dt * o.ship.speed * 1.7
      ) {
        const side = Math.random() < 0.5 ? -1 : 1
        const p = o.ship.point(side * 0.9, 0.3, o.ship.def.long * 0.47)
        const q = o.ship.yaw + side * 1.1
        const k = o.ship.speed
        this.puffs.add(
          p.x,
          p.y,
          p.z,
          Math.sin(q) * k * 0.3 + o.ship.vx * 0.5,
          1.6 + Math.random() * k * 0.28,
          Math.cos(q) * k * 0.3 + o.ship.vz * 0.5,
          0.9 + Math.random() * 0.6,
          0.3,
          1.7,
          WATER,
        )
      }
    })
    // Tell the water where the nearest hulls are.
    const near = [...ships].sort(
      (a, b) =>
        (a.ship.x - cam.x) ** 2 +
        (a.ship.z - cam.z) ** 2 -
        ((b.ship.x - cam.x) ** 2 + (b.ship.z - cam.z) ** 2),
    )
    const u = this.ocean.uniforms
    for (let k = 0; k < HULLS; k++) {
      const o = near[k]?.ship
      u.uHull.value[k].set(o?.x ?? 0, o?.z ?? 0, o?.yaw ?? 0, o?.afloat ? Math.max(0, o.speed) : 0)
      u.uHullB.value[k].set(o ? o.def.long : 0, o?.def.beam ?? 0, 0, o?.afloat ? 1 : 0)
    }
    u.uSea.value = v.sea.time
    u.uStormAt.value.set(v.sea.storm.x, v.sea.storm.z, v.sea.storm.r)
    this.people(t)
    this.loot()
    this.life.update(t, v.sea, s, v.depth(s.x, s.z), storm, this.puffs)
    this.puffs.show(v.shots.balls)

    const sh = v.shore
    let boat: { x: number; y: number; z: number; yaw: number } | null = null
    if (sh && v.mode === 'ashore') {
      // Pulled up a few steps to one side, out of the way of the camera
      const yaw = Math.atan2(sh.island.x - sh.x, sh.island.z - sh.z)
      const x = sh.x + Math.cos(yaw) * 3.4 - Math.sin(yaw) * 0.6
      const z = sh.z - Math.sin(yaw) * 3.4 - Math.cos(yaw) * 0.6
      boat = { x, z, yaw, y: Math.max(v.sea.height(x, z) - 0.05, v.ground(x, z) + 0.05) }
    }
    this.isles.update(v.progress.dug, boat, this.chest)
    this.camera(dt)
    const moving = this.phase === 'playing' && v.mode === 'sail'
    stage.draw(dt, {
      moving,
      speed: Math.min(16, Math.abs(s.speed)),
      mirror: stage.pipe.quality.name === 'High' ? 0 : null,
      hide: [this.ocean.mesh],
      blur: 0.25,
    })
  }
  private weather(storm: number) {
    const k = storm * 0.82
    const f = this.flash
    const set = (
      c: { setRGB(r: number, g: number, b: number): unknown },
      a: readonly number[],
      b: readonly number[],
      add = 0,
    ) =>
      c.setRGB(
        lerp(a[0], b[0], k) + add,
        lerp(a[1], b[1], k) + add,
        lerp(a[2], b[2], k) + add * 1.1,
      )
    set(U.uSunCol.value, SEA.sun.colour, [0.75, 0.85, 0.95], f * 2)
    set(U.uZenith.value, SEA.zenith, [0.05, 0.065, 0.085], f * 0.6)
    set(U.uHorizon.value, SEA.horizon, [0.17, 0.2, 0.22], f * 0.6)
    set(U.uGlow.value, SEA.glow, [0.06, 0.07, 0.08])
    set(U.uBounce.value, SEA.bounce, [0.02, 0.035, 0.04])
    U.uCloud.value.x = lerp(SEA.clouds[0], 0.95, storm)
    U.uCloud.value.w = lerp(SEA.clouds[3], 0.75, storm)
    const p = this.stage.pipe
    p.haze(
      lerp(SEA.haze.density, 0.0026, storm),
      [
        lerp(SEA.haze.sun[0], 0.2, k),
        lerp(SEA.haze.sun[1], 0.23, k),
        lerp(SEA.haze.sun[2], 0.25, k),
      ],
      [
        lerp(SEA.haze.far[0], 0.15, k),
        lerp(SEA.haze.far[1], 0.18, k),
        lerp(SEA.haze.far[2], 0.2, k),
      ],
      lerp(SEA.haze.shafts, 0, storm),
    )
    DUSK.value = storm
  }

  private readonly q = new Quaternion()
  private readonly p = new Vector3()
  private people(dt: number) {
    const v = this.voyage
    const s = v.ship
    const mine = this.views.get(s)
    if (!mine) return
    const cam = this.stage.camera.position
    const d = s.def
    const out = v.mode === 'fight' || v.mode === 'ashore'
    const away = new Set(v.fight?.all.filter((f) => f.team === 0).map((f) => f.who))
    const far = Math.hypot(s.x - cam.x, s.z - cam.z) > 190
    // --- My crew at their places ---
    this.crew.forEach((a, k) => {
      const who = CREW.findIndex((m) => m.id === (k ? v.progress.crew[k - 1] : v.progress.captain))
      a.visible = !far && !(out && away.has(who)) && s.sinking < 5
      if (far || (out && away.has(who))) return
      let left = 0
      let up = d.deck
      let on = 0
      let face = 0
      let task: Task = 'idle'
      let held = 0
      if (k === 0) {
        on = (d.aft * 0.56 - 0.5) * d.long - 0.72
        up = d.deck + d.rise
        task = 'helm'
        held = this.time * 0.6 + v.sails + s.spin * 9
      } else {
        // Everyone else stands by a gun, and works it when it has just been fired.
        const side = k % 2 ? 'left' : 'right'
        const gun = Math.min(d.guns - 1, Math.floor(((k + 0.5) / 8) * d.guns))
        const m = v.guns.muzzle(gun, side)
        left = m.left * 0.52
        on = m.on + 0.55
        face = side === 'left' ? Math.PI / 2 : -Math.PI / 2
        const wait = v.guns.wait[side]
        if (wait > 0.9) {
          task = 'gun'
          held = wait
        } else face += Math.sin(k * 2.1 + this.time * 0.13) * 1.1
      }
      const p = s.point(left, up, on)
      this.q.setFromAxisAngle(Y, face).premultiply(mine.turn)
      a.update(dt, this.p.set(p.x, p.y, p.z), this.q, 0, 0, task, null, held)
    })
    // --- Those in the fight ---
    if (v.fight) {
      const deck = v.prize ? this.views.get(v.prize.ship) : null
      for (const f of v.fight.all) {
        let a = this.brawlers.get(f)
        if (!a) {
          a = this.addActor(new Actor(f.who, f.team === 1, f.rank === 'brute'))
          const wood = v.fight.arena.deck
          a.onStep = () => {
            if (f.mine) this.sound.step(wood)
            if (!wood) this.puffs.dust(a!.person.worldAt[0].x, f.y, a!.person.worldAt[0].z, 1, 0.5)
          }
          this.brawlers.set(f, a)
        }
        let [x, y, z] = [f.x, f.y, f.z]
        const tilt = this.q.setFromAxisAngle(Y, f.yaw)
        if (f.mood === 'out') {
          if (v.fight.arena.deck) {
            // Over the side with a yell
            const way = Math.sign(f.x) || 1
            const k = Math.max(0, f.t - 0.15)
            x += way * k * 5.4
            y += k * 3.6 - 4.9 * k * k
            tilt.premultiply(
              new Quaternion().setFromAxisAngle(
                new Vector3(0, 0, 1),
                -way * Math.min(2.4, k * 2.6),
              ),
            )
          } else {
            tilt.multiply(
              new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.min(1.45, f.t * 5)),
            )
            y += 0.16
            a.fade = smoothstep(4.5, 3, f.t)
          }
        }
        const w = v.toWorld(x, y, z)
        if (deck) tilt.premultiply(deck.turn)
        const seaY = v.sea.height(w.x, w.z)
        if (f.mood === 'out' && v.fight.arena.deck && w.y < seaY - 0.6 && a.person.mesh.visible) {
          a.visible = false
          this.puffs.splash(w.x, seaY, w.z, 0.7)
          this.sound.splash(1)
        }
        if (!a.person.mesh.visible) continue
        const rel = wrapAngle(Math.atan2(f.vx, f.vz) - f.yaw)
        const fighting = v.fight.left(1) > 0 || f.team === 1
        const dig = f.mine && v.digging > 0
        a.update(
          dt,
          this.p.set(w.x, w.y, w.z),
          tilt,
          f.up ? Math.hypot(f.vx, f.vz) : 0,
          rel,
          f.mood === 'out'
            ? 'fight'
            : dig
              ? 'gun'
              : fighting
                ? 'fight'
                : v.fight.arena.deck
                  ? 'cheer'
                  : 'idle',
          f,
          dig ? 1 : 0,
        )
        if (dig && Math.random() < dt * 9) {
          this.puffs.dust(w.x + Math.sin(f.yaw) * 0.6, w.y, w.z + Math.cos(f.yaw) * 0.6, 2, 0.8)
          if (Math.random() < 0.4) this.sound.dig()
        }
      }
    }
    // --- A few figures on the nearest other ship, so that it is not a ghost ship ---
    const other = v.captains
      .filter((c) => c !== v.prize && c.ship.sinking < 3)
      .sort(
        (a, b) =>
          Math.hypot(a.ship.x - cam.x, a.ship.z - cam.z) -
          Math.hypot(b.ship.x - cam.x, b.ship.z - cam.z),
      )[0]
    const close =
      other && Math.hypot(other.ship.x - cam.x, other.ship.z - cam.z) < 170 && !out ? other : null
    if (close && !this.ghosts.length)
      for (let k = 0; k < 4; k++)
        this.ghosts.push({ who: this.addActor(new Actor((k * 3 + 2) % 8, true)), ship: null })
    this.ghosts.forEach((g, k) => {
      g.who.visible = !!close
      if (!close) return
      const o = close.ship
      const c = o.def
      const turn = this.views.get(o)?.turn
      if (!turn) return
      const left = k ? (k % 2 ? 1 : -1) * c.beam * 0.24 : 0
      const on = k ? (k * 0.17 - 0.28) * c.long : (c.aft * 0.56 - 0.5) * c.long - 0.72
      const p = o.point(left, k ? c.deck : c.deck + c.rise, on)
      this.q.setFromAxisAngle(Y, k ? (k % 2 ? 1.57 : -1.57) : 0).premultiply(turn)
      g.who.update(
        dt,
        this.p.set(p.x, p.y, p.z),
        this.q,
        0,
        0,
        k ? 'gun' : 'helm',
        null,
        k ? 1 : this.time * 0.5,
      )
    })
    // --- The doctor on Gull Rock ---
    const camp = v.castaway()
    if (camp && Math.hypot(camp.x - cam.x, camp.z - cam.z) < 220) {
      this.castaway ??= this.addActor(
        new Actor(
          CREW.findIndex((m) => m.id === 'wren'),
          false,
        ),
      )
      this.castaway.visible = true
      const y = v.ground(camp.x, camp.z)
      const look = Math.atan2(cam.x - camp.x, cam.z - camp.z)
      this.castaway.update(
        dt,
        this.p.set(camp.x, y, camp.z),
        this.q.setFromAxisAngle(Y, look),
        0,
        0,
        'cheer',
        null,
      )
    } else if (this.castaway) {
      if (camp) this.castaway.visible = false
      else {
        this.dropActor(this.castaway)
        this.castaway = null
      }
    }
  }
  private loot() {
    const list = this.voyage.crates
    while (this.crates.length < Math.min(12, list.length)) {
      const g = crateShape()
      const o = { mesh: new Mesh(g, hardMaterial({ wet: 1 })), cast: new Mesh(g, castMaterial()) }
      this.crates.push(o)
      this.stage.add(o.mesh, o.cast)
    }
    this.crates.forEach((o, k) => {
      const c = list[k]
      o.mesh.visible = o.cast.visible = !!c
      if (!c) return
      const y = this.voyage.sea.height(c.x, c.z)
      for (const m of [o.mesh, o.cast]) {
        m.position.set(c.x, y, c.z)
        m.rotation.set(
          Math.sin(this.time * 1.1 + k) * 0.14,
          k * 1.7,
          Math.cos(this.time * 0.9 + k) * 0.14,
        )
      }
    })
  }

  private camera(dt: number) {
    const v = this.voyage
    const cam = this.stage.camera
    const s = v.ship
    const c = s.def
    const wide = innerWidth > innerHeight
    if (this.phase === 'menu' || this.phase === 'loading') {
      // Close on the captain at the wheel, with the sea going by.
      this.menuTurn += dt
      const a =
        s.yaw + 0.62 + (this.stage.still.matches ? 0 : Math.sin(this.menuTurn * 0.13) * 0.22)
      const p = s.point(0, c.deck + c.rise + 1.25, (c.aft * 0.56 - 0.5) * c.long - 0.6)
      cam.position.set(p.x + Math.sin(a) * 3.7, p.y + 0.5, p.z + Math.cos(a) * 3.7)
      cam.up.set(0, 1, 0)
      cam.lookAt(p.x, p.y, p.z)
      const [w, h] = [innerWidth, innerHeight]
      if (wide) cam.setViewOffset(w, h, -Math.min(210, w * 0.24), 0, w, h)
      else cam.setViewOffset(w, h, 0, h * 0.3, w, h)
      this.lens(42)
      return
    }
    if (this.phase === 'paused') return
    if (cam.view?.enabled) cam.clearViewOffset()
    const k = this.input.look
    const turned = Math.abs(k.x) + Math.abs(k.y) > 0.5
    this.idle = turned ? 0 : this.idle + dt
    this.yaw = wrapAngle(this.yaw - k.x * 0.0052)
    this.pitch = clamp(this.pitch + k.y * 0.0036, -0.06, 1.15)
    this.zoom = clamp(this.zoom * (1 + k.zoom * 0.09), 0.6, 1.9)
    k.x = k.y = k.zoom = 0
    this.kick = damp(this.kick, 0, 4, dt)
    const shake = this.save.settings.shake && !this.stage.still.matches ? this.kick : 0
    const jx = Math.sin(this.time * 47) * shake
    const jy = Math.sin(this.time * 61 + 1) * shake
    const f = v.fight
    if (f && (v.mode === 'fight' || v.mode === 'ashore')) {
      const me = f.me
      const w = v.toWorld(me.x, me.y, me.z)
      const base = v.prize?.ship.yaw ?? 0
      const foe = f.nearest(me)
      // Left alone, the view follows the fight. On a deck it keeps looking along the ship, where there is room.
      if (this.idle > 1.1 && !this.stage.still.matches) {
        const near = foe && Math.hypot(foe.x - me.x, foe.z - me.z) < 9
        let to = near
          ? Math.atan2(foe.x - me.x, foe.z - me.z) + base
          : Math.hypot(me.vx, me.vz) > 1
            ? Math.atan2(me.vx, me.vz) + base
            : this.yaw
        if (v.prize) {
          const axis = Math.abs(wrapAngle(this.yaw - base)) < Math.PI / 2 ? base : base + Math.PI
          to = axis + clamp(wrapAngle(to - axis), -0.5, 0.5)
        }
        this.yaw = wrapAngle(
          this.yaw + wrapAngle(to - this.yaw) * (1 - Math.exp(-dt * (foe ? 1.9 : 1.1))),
        )
      }
      const aim = this.p.set(w.x, w.y + 1.42, w.z)
      if (this.focus.lengthSq() === 0) this.focus.copy(aim)
      this.focus.lerp(aim, 1 - Math.exp(-dt * 11))
      const back = (f.left(1) ? 4.3 : 4) * this.zoom
      const [sy, cy] = [Math.sin(this.yaw), Math.cos(this.yaw)]
      const cp = Math.cos(this.pitch)
      cam.position.set(
        this.focus.x - sy * back * cp - cy * 0.62 + jx * 0.05,
        this.focus.y + Math.sin(this.pitch) * back + 0.25 + jy * 0.05,
        this.focus.z - cy * back * cp + sy * 0.62,
      )
      if (v.prize) {
        // Stay inside the rails, clear of the ropes.
        const o = v.prize.ship
        const [so, co] = [Math.sin(o.yaw), Math.cos(o.yaw)]
        const dx = cam.position.x - o.x
        const dz = cam.position.z - o.z
        const on = clamp(dx * so + dz * co, -o.def.long * 0.4, o.def.long * 0.42)
        const w = Math.max(0.6, halfWidth(o.def, on / o.def.long + 0.5) - 0.75)
        const left = clamp(dx * co - dz * so, -w, w)
        cam.position.x = o.x + left * co + on * so
        cam.position.z = o.z - left * so + on * co
        const near = Math.hypot(cam.position.x - this.focus.x, cam.position.z - this.focus.z)
        // Squeezed against the rail: look down from higher up instead.
        cam.position.y += clamp(2.6 - near, 0, 2) * 0.75
      }
      if (!f.arena.deck)
        cam.position.y = Math.max(cam.position.y, v.ground(cam.position.x, cam.position.z) + 0.45)
      cam.up.set(0, 1, 0)
      cam.lookAt(
        this.focus.x - cy * 0.45 + sy * 1.6,
        this.focus.y - 0.2,
        this.focus.z + sy * 0.45 + cy * 1.6,
      )
      this.lens(56)
      return
    }
    // --- At sea: behind and above, coming round to the bow when left alone ---
    const target = Math.abs(s.speed) > 1.5 ? 1 : 0
    if (this.idle > 2.6)
      this.yaw = wrapAngle(
        this.yaw + wrapAngle(s.yaw - this.yaw) * (1 - Math.exp(-dt * 0.75 * target)),
      )
    if (this.idle > 5) this.pitch = damp(this.pitch, 0.27, 0.4, dt)
    const far = (c.long * 0.98 + 11) * this.zoom
    const cp = Math.cos(this.pitch)
    const aim = this.p.set(s.x, s.y * 0.5 + c.deck + 5.2, s.z)
    if (this.at.distanceTo(aim) > 90) this.at.copy(aim)
    this.at.x = aim.x
    this.at.z = aim.z
    this.at.y = damp(this.at.y, aim.y, 2.5, dt)
    const [sy, cy] = [Math.sin(this.yaw), Math.cos(this.yaw)]
    cam.position.set(
      this.at.x - sy * far * cp + jx * 0.35,
      this.at.y + Math.sin(this.pitch) * far - 1 + jy * 0.35,
      this.at.z - cy * far * cp,
    )
    const floor =
      Math.max(
        v.sea.height(cam.position.x, cam.position.z),
        v.ground(cam.position.x, cam.position.z),
      ) + 1.3
    cam.position.y = Math.max(cam.position.y, floor)
    // The horizon leans a little with the ship.
    UP.set(0, 1, 0)
    cam.up.copy(UP)
    cam.lookAt(this.at.x + sy * 9, this.at.y, this.at.z + cy * 9)
    if (!this.stage.still.matches) cam.rotateZ(-s.roll * 0.12)
    this.lens(55 + clamp(s.speed, 0, 15) * 0.45)
  }
  private lens(fov: number) {
    const cam = this.stage.camera
    const least = 2 * Math.atan(Math.tan((40 * Math.PI) / 360) / cam.aspect) * (180 / Math.PI)
    cam.fov = clamp(Math.max(fov, least), 20, 88)
    cam.updateProjectionMatrix()
  }
  get home() {
    return island('lantern')
  }
}
