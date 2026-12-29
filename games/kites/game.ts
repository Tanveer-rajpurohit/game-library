import { type Mesh, type Object3D, Vector3 } from 'three'
import { clamp, damp, rng, wrapAngle } from '../../engine/core/math'
import { Stage } from '../../engine/stage'
import { Input } from './input'
import { LOOKS } from './looks'
import { load as loadSave, type Save, slot, write } from './save'
import { type Event, Festival, type PlaceId } from './sim/festival'
import { groundOf, landOf, ROOFS, RULES, WATER } from './sim/ground'
import { DT, type Hands, rest } from './sim/kite'
import { spot } from './sim/pilot'
import { Sound } from './sound'
import { Flyer, loadFlyers, type Task } from './view/flyer'
import { Crowd, farKites, Grounds } from './view/grounds'
import { KiteView } from './view/sails'

export type Phase = 'loading' | 'menu' | 'playing' | 'paused' | 'done'
/** How ground materials mix: town dust, leaves, sand */
const KIND: Record<PlaceId, number> = { jaipur: 2, weifang: 1, bali: 3 }

/** High Strung: joins the festival, the picture, the sound and the hands. */
export class Game {
  readonly stage: Stage
  readonly save: Save = loadSave()
  readonly input: Input
  readonly sound: Sound
  phase: Phase = 'loading'
  fest!: Festival
  /** Somebody else is flying: for the tests */
  auto: ((f: Festival) => Hands) | null = null
  record = false
  onPhase: (p: Phase) => void = () => {}
  onFrame: (dt: number) => void = () => {}
  onEvent: (e: Event) => void = () => {}
  onPlace: (id: PlaceId) => void = () => {}
  private place: PlaceId | null = null
  private things: { meshes: Object3D[]; casts: Object3D[]; trash: { dispose(): void }[] } = {
    meshes: [],
    casts: [],
    trash: [],
  }
  private views: { view: KiteView; hand: Flyer | null; floor: number }[] = []
  private me!: Flyer
  private readonly people: {
    who: Flyer
    x: number
    y: number
    z: number
    task: Task
    look: number
  }[] = []
  private busy: Promise<unknown> = Promise.resolve()
  private want = 0
  private owed = 0
  private seed = Math.floor(Math.random() * 1e6)
  private floor = 0
  // --- Camera ---
  private yaw = 0
  private pitch = 0.5
  private wide = 52
  private zoom = 0
  private time = 0
  private readonly look = new Vector3()
  private readonly eye = new Vector3()
  private kick = 0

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
  get kind() {
    return this.save.pick.kite[this.place ?? this.save.pick.place]
  }
  async load(progress: (n: number) => void = () => {}) {
    await loadFlyers()
    progress(0.25)
    await this.go(this.save.pick.place, (n) => progress(0.25 + n * 0.75))
  }
  /** Travels to a festival. Only the newest wish counts. */
  async go(id: PlaceId, progress: (n: number) => void = () => {}) {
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
        for (let k = 0; k < 40 && !stage.dark && this.phase !== 'loading'; k++)
          await new Promise((r) => setTimeout(r, 16))
        const ok = await stage.load(
          {
            key: id,
            def: landOf(id),
            look: LOOKS[id],
            rules: RULES[id],
            trunk: 0.3,
            kind: KIND[id],
          },
          progress,
          (w) => {
            this.clear()
            this.build(id, (x, z) => w.land.height(x, z))
            this.place = id
            this.sound.go(id)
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
  private put(meshes: readonly Object3D[], casts: readonly Object3D[], trash: { dispose(): void }) {
    this.stage.add(meshes[0])
    for (const m of meshes.slice(1)) this.stage.add(m)
    for (const c of casts) this.stage.casters.add(c)
    this.things.meshes.push(...meshes)
    this.things.casts.push(...casts)
    this.things.trash.push(trash)
  }
  private clear() {
    for (const m of this.things.meshes) this.stage.remove(m)
    for (const c of this.things.casts) this.stage.casters.remove(c)
    for (const t of this.things.trash) t.dispose()
    this.things = { meshes: [], casts: [], trash: [] }
  }
  private build(id: PlaceId, height: (x: number, z: number) => number) {
    const g = new Grounds(id, height)
    this.put([g.group], g.casts, g)
    const c = new Crowd(this.crowd(id, height))
    this.put(c.meshes, c.casts, c)
    const far =
      id === 'jaipur'
        ? farKites(260, 5, 22, 150, 45, 420)
        : id === 'weifang'
          ? farKites(46, 6, 40, 150, 90, 330)
          : farKites(20, 7, 60, 150, 120, 400)
    this.put([far], [], { dispose: () => (far as Mesh).geometry.dispose() })
    this.stage.pipe.reach.value = 1
    this.floor = id === 'jaipur' ? 12 : height(0, 0)
  }
  /** Where the onlookers stand: x, y, z, heading. */
  private crowd(id: PlaceId, height: (x: number, z: number) => number) {
    const r = rng(31)
    const out: [number, number, number, number][] = []
    if (id === 'jaipur') {
      for (const o of ROOFS.values()) {
        if (Math.abs(o.x) < 7 && Math.abs(o.z) < 7) continue
        if (Math.hypot(o.x, o.z) > 170) continue
        const n = Math.floor(r() * 5)
        for (let k = 0; k < n; k++)
          out.push([
            o.x + (r() - 0.5) * (o.w - 1.6),
            o.y,
            o.z + (r() - 0.5) * (o.d - 1.6),
            (r() - 0.5) * 3,
          ])
      }
      return out
    }
    for (let k = 0; k < 900 && out.length < 320; k++) {
      const s = r() < 0.5 ? -1 : 1
      const [x, z] =
        id === 'weifang'
          ? [s * (9 + r() * 34), -4 + r() * 78]
          : [s * (7 + r() * 46), -14 + r() * 40]
      const y = height(x, z)
      if (id === 'weifang' && Math.abs(x) < 9 + z * 0.24) continue
      if (y < (WATER[id] ?? -99) + 0.35) continue
      out.push([x, y, z, (r() - 0.5) * 2.4])
    }
    return out
  }
  private show(f: Flyer) {
    for (const m of f.meshes) this.stage.add(m)
    for (const c of f.casts) this.stage.casters.add(c)
    return f
  }
  private hide(f: Flyer) {
    for (const m of f.meshes) this.stage.remove(m)
    for (const c of f.casts) this.stage.casters.remove(c)
    f.dispose()
  }
  /** A fresh flight where we are, with everybody in place. */
  deal() {
    const id = this.place!
    const { pick } = this.save
    const land = this.stage.world!.land
    const { kind, paint } = pick.kite[id]
    this.fest = new Festival(
      id,
      pick.mode,
      pick.level,
      kind,
      this.seed,
      groundOf(id, (x, z) => land.height(x, z)),
    )
    // Stand on the ground, wherever that is.
    this.fest.me.hand.y = this.floor + 1.4
    this.fest.me.ready(this.fest.wind)
    for (const v of this.views) {
      for (const m of v.view.meshes) this.stage.remove(m)
      v.view.dispose()
      if (v.hand) this.hide(v.hand)
    }
    this.views = []
    for (const p of this.people) this.hide(p.who)
    this.people.length = 0
    if (this.me) this.hide(this.me)
    this.me = this.show(new Flyer(pick.who))
    const add = (view: KiteView, hand: Flyer | null, floor: number) => {
      for (const m of view.meshes) this.stage.add(m)
      view.reset()
      this.views.push({ view, hand, floor })
    }
    const cord = id === 'weifang' ? ([0.03, 0.03, 0.04] as const) : ([1.9, 1.7, 1.3] as const)
    add(new KiteView(this.fest.me, paint, cord), null, this.floor)
    this.fest.rivals.forEach((r, k) => {
      const other = (pick.who + 1 + k) % 6
      const y = id === 'jaipur' ? r.kite.hand.y - 1.4 : land.height(r.kite.hand.x, r.kite.hand.z)
      add(
        new KiteView(
          r.kite,
          (paint + r.paint) % (id === 'jaipur' ? 6 : 2 + (r.kite.kind === 'bebean' ? 1 : 0)),
          cord,
        ),
        this.show(new Flyer(other)),
        y,
      )
    })
    const y = this.floor
    const stand = (k: number, x: number, z: number, task: Task, reel = false, gy = y) =>
      this.people.push({
        who: this.show(new Flyer((pick.who + k) % 6, reel)),
        x,
        y: gy,
        z,
        task,
        look: k * 1.7,
      })
    if (id === 'jaipur') {
      stand(1, 0.75, -0.55, 'reel', true)
      stand(2, -2.6, 0.7, 'watch')
      stand(4, 3.4, 1.6, 'watch')
    } else if (id === 'weifang') {
      stand(1, 0.8, -0.6, 'reel', true)
      stand(3, -3.2, 2.4, 'watch', false, land.height(-3.2, 2.4))
      stand(5, 3.9, 3.4, 'watch', false, land.height(3.9, 3.4))
    } else {
      stand(1, 0.16, -1.05, 'haul', false, land.height(0, -1.05))
      stand(2, -0.14, -2.1, 'haul', false, land.height(0, -2.1))
      stand(4, 0.1, -3.15, 'haul', false, land.height(0, -3.15))
    }
    this.owed = 0
    this.record = false
    this.kick = 0
    this.stage.pipe.cut()
  }

  // --- Phases ---
  private set(p: Phase) {
    this.phase = p
    this.input.active = p === 'playing'
    if (p !== 'playing') this.input.release()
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
  }
  pause() {
    if (this.phase === 'playing') this.set('paused')
  }
  resume() {
    if (this.phase === 'paused') this.set('playing')
  }
  private keep() {
    const { pick } = this.save
    const f = this.fest
    const k = slot(pick)
    const old = this.save.best[k] ?? { score: 0, medal: 0 }
    this.record = f.score > old.score
    this.save.best[k] = { score: Math.max(old.score, f.score), medal: Math.max(old.medal, f.medal) }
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
    const { stage, fest: f } = this
    if (!f || !stage.world || this.place !== f.id) return
    const playing = this.phase === 'playing'
    const live = this.phase !== 'paused'
    if (!playing) this.input.readMenu()
    if (live) {
      this.time += dt
      stage.tick(dt)
    }
    if (playing) {
      this.input.read()
      this.owed = Math.min(0.1, this.owed + dt)
      while (this.owed >= DT) {
        this.owed -= DT
        f.step(this.auto ? this.auto(f) : this.input.hands)
        this.input.settle()
      }
      for (const e of f.events) this.heard(e)
      f.events.length = 0
      if (f.phase === 'over') this.set('done')
    } else if (live) {
      // The wind does not wait for the menu.
      f.wind.time += dt
      if (this.phase === 'done')
        for (let k = 0; k < Math.min(6, Math.round(dt / DT)); k++) f.me.step(rest(), f.wind)
    }
    this.draw(live ? dt : 0)
    const me = f.me
    this.sound.update(dt, {
      playing,
      gust: f.wind.swell(me.p.x, me.p.z) * (f.wind.base / 7.5),
      tight: me.flying ? me.tight : 0,
      line: me.line,
      big: f.id === 'bali',
      clash: playing && f.clashes.some((c) => c.a === me),
      reel: me.reel,
    })
    this.camera(dt)
    this.onFrame(dt)
    stage.draw(dt, { moving: live, speed: 0, mirror: null, blur: 0.2 })
  }
  private heard(e: Event) {
    const { sound } = this
    if (e.kind === 'cut') {
      sound.cut(e.mine)
      this.kick = 1
    }
    if (e.kind === 'loot' || e.kind === 'lantern')
      sound.good(this.fest.lanterns.filter((l) => l.lit).length)
    if (e.kind === 'figure') sound.figure()
    if (e.kind === 'down') sound.thud()
    if (e.kind === 'snap') sound.snap()
    if (e.kind === 'over') {
      sound.end(this.fest.medal)
      this.keep()
    }
    this.onEvent(e)
  }
  private draw(dt: number) {
    const f = this.fest
    const { me } = f
    const happy = this.phase === 'done' && f.medal > 0
    const task: Task = happy ? 'dance' : f.id === 'bali' ? 'haul' : 'fly'
    this.me.update(
      dt,
      me.hand.x,
      this.floor,
      me.hand.z - 0.4,
      me.p,
      this.phase === 'done' && !happy ? 'watch' : task,
      me.reel,
      me.flying ? me.tight : 0,
      this.input.hands.lean,
    )
    this.views.forEach((v, k) => {
      const kite = v.view.kite
      if (v.hand) {
        v.hand.update(
          dt,
          kite.hand.x,
          v.floor,
          kite.hand.z - 0.4,
          kite.p,
          kite.kind === 'patang' ? 'fly' : 'haul',
          kite.reel,
          kite.tight,
        )
      }
      v.view.update(dt, f.wind, k ? v.hand!.grip : this.me.grip)
      const c = f.clashes.find((q) => q.a === kite || q.b === kite)
      const u = v.view.cord.u
      u.uBurn.value = damp(u.uBurn.value, c ? 1 : 0, 14, dt)
      if (c) {
        const l =
          Math.hypot(kite.p.x - kite.hand.x, kite.p.y - kite.hand.y, kite.p.z - kite.hand.z) || 1
        u.uMeet.value = clamp(
          Math.hypot(c.at.x - kite.hand.x, c.at.y - kite.hand.y, c.at.z - kite.hand.z) / l,
          0,
          1,
        )
      }
    })
    const cheer = this.kick > 0.25
    for (const p of this.people) {
      const sky = { x: me.p.x + Math.sin(p.look) * 4, y: me.p.y, z: me.p.z }
      p.who.update(
        dt,
        p.x,
        p.y,
        p.z,
        p.task === 'watch' && this.phase === 'menu'
          ? { x: Math.sin(p.look) * 9, y: 22, z: 26 }
          : sky,
        happy && p.task !== 'reel' ? 'cheer' : cheer && p.task === 'watch' ? 'cheer' : p.task,
        me.reel,
        me.tight,
      )
    }
    this.kick = damp(this.kick, 0, 0.7, dt)
    // Soft shade under everybody close by
    let n = 0
    this.stage.shade(
      n++,
      me.hand.x,
      me.hand.z - 0.4,
      0,
      this.place === 'jaipur' ? 9 : 0,
      0.35,
      0.35,
    )
    for (const p of this.people)
      this.stage.shade(n++, p.x, p.z, 0, this.place === 'jaipur' ? 9 : 0, 0.35, 0.35)
    this.stage.noShade(n)
  }

  private camera(dt: number) {
    const f = this.fest
    const { me } = f
    const cam = this.stage.camera
    const hand = me.hand
    const wideScreen = innerWidth > innerHeight
    if (this.phase === 'menu') {
      // In front of the flyer, looking back up at them and the sky they look at
      const a = 0.62 + Math.sin(this.time * 0.13) * 0.16
      const side = wideScreen ? -0.95 : 0
      const d = this.place === 'bali' ? 4.4 : 3.5
      this.eye.set(hand.x + Math.sin(a) * -d, this.floor + 0.75, hand.z - 0.4 - Math.cos(a) * d)
      this.look.set(
        hand.x + Math.cos(a) * side * 1.05,
        this.floor + (wideScreen ? 2.0 : 0.95),
        hand.z + Math.sin(a) * side,
      )
      this.wide = damp(this.wide, wideScreen ? 58 : 66, 5, dt)
    } else {
      const [x, y, z] = [me.p.x - hand.x, me.p.y - hand.y, me.p.z - hand.z]
      const up = Math.atan2(y, Math.hypot(x, z))
      const yaw = Math.atan2(x, z)
      const k = 1 - Math.exp(-dt * 3.2)
      this.yaw = wrapAngle(this.yaw + wrapAngle(yaw * 0.86 - this.yaw) * k)
      const near = this.input.close && this.phase === 'playing'
      this.zoom = damp(this.zoom, near ? 1 : 0, 5, dt)
      this.pitch += (clamp(up - 0.2 * (1 - this.zoom), 0.16, 1.05) - this.pitch) * k
      // Low behind the flyer, so that both the hands and the kite stay in sight
      const back = this.place === 'bali' ? 5.4 : 3.1
      const s = wideScreen ? 0.95 : 0.35
      const [sy, cy] = [Math.sin(this.yaw), Math.cos(this.yaw)]
      this.eye.set(
        hand.x - sy * back - cy * s,
        this.floor + 0.62,
        hand.z - 0.4 - cy * back + sy * s,
      )
      if (this.place !== 'jaipur')
        this.eye.y = Math.max(
          this.eye.y,
          this.stage.world!.land.height(this.eye.x, this.eye.z) + 0.35,
        )
      const c = Math.cos(this.pitch)
      this.look.set(this.eye.x + sy * c, this.eye.y + Math.sin(this.pitch), this.eye.z + cy * c)
      if (this.zoom > 0.01) {
        // Straight at the kite
        const l = Math.hypot(me.p.x - this.eye.x, me.p.y - this.eye.y, me.p.z - this.eye.z)
        const q = this.zoom
        this.look.x += ((me.p.x - this.eye.x) / l + this.eye.x - this.look.x) * q
        this.look.y += ((me.p.y - this.eye.y) / l + this.eye.y - this.look.y) * q
        this.look.z += ((me.p.z - this.eye.z) / l + this.eye.z - this.look.z) * q
      }
      const far = me.line
      const close = clamp(((f.id === 'bali' ? 20 : 9) / far) * 57, 9, 40)
      this.wide = damp(
        this.wide,
        (wideScreen ? 60 : 74) * (1 - this.zoom) + close * this.zoom,
        6,
        dt,
      )
    }
    cam.position.copy(this.eye)
    cam.fov = this.wide
    cam.updateProjectionMatrix()
    cam.lookAt(this.look)
  }
  /** Where a point of the sky lies on screen, 0 to 1 across and down, or null behind. */
  private readonly v = new Vector3()
  onScreen(side: number, up: number, far: number) {
    const p = spot(this.fest.me.hand, side, up, far, this.fest.wind.to)
    this.v.set(p.x, p.y, p.z).project(this.stage.camera)
    return this.v.z > 1 ? null : { x: (this.v.x + 1) / 2, y: (1 - this.v.y) / 2 }
  }
}
