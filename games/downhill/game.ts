import { Vector3 } from 'three'
import { clamp, damp, lerp, wrapAngle } from '../../engine/core/math'
import type { Body } from '../../engine/people/person'
import { U } from '../../engine/render/uniforms'
import { Stage, type World } from '../../engine/stage'
import { Input } from './input'
import { LOOKS } from './looks'
import { load as loadSave, record, type Save, write } from './save'
import { Ride } from './sim/ride'
import { DT, type Moment, type Rider } from './sim/rider'
import { type MapId, PLACES } from './sim/roads'
import { Sound } from './sound'
import { CAST, loadCast, RiderView } from './view/cast'
import { Road } from './view/road'
import { loadFleet, TrafficView } from './view/vehicles'

export type Phase = 'loading' | 'menu' | 'riding' | 'paused' | 'results'
const KIND: Record<MapId, number> = { coast: 1, himalaya: 2, tokyo: 1, desert: 2 }

interface Was {
  x: number
  y: number
  z: number
  yaw: number
}

/** The downhill game: joins the ride, the picture, the sound and the controls. */
export class Game {
  readonly stage: Stage
  readonly save: Save = loadSave()
  readonly input: Input
  readonly sound: Sound
  phase: Phase = 'loading'
  ride: Ride | null = null
  onPhase: (p: Phase) => void = () => {}
  onFrame: (dt: number) => void = () => {}
  newBest = false
  view = 0
  private bodies: Body[] = []
  private riders: RiderView[] = []
  private road: Road | null = null
  private cars: TrafficView | null = null
  private was: Was[] = []
  private owed = 0
  private before: Phase = 'riding'
  private done = 0
  private kept = false
  private yaw = 0
  private kick = 0
  private time = 0
  private look = new Vector3()
  private readonly v = new Vector3()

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
      if (a === 'mute') this.mute()
      if (a === 'camera' && this.phase === 'riding') this.view = (this.view + 1) % 3
      if (a === 'reset' && this.phase === 'riding') this.reset()
    }
  }
  async loadPeople() {
    ;[this.bodies] = await Promise.all([loadCast(), loadFleet()])
  }
  async loadMap(map: MapId, progress: (n: number) => void = () => {}) {
    const p = PLACES[map]
    return this.stage.load(
      { key: map, def: p, look: LOOKS[map], rules: p.rules, trunk: p.trunk, kind: KIND[map] },
      progress,
      (w) => this.line(w),
    )
  }

  /** Puts everyone at the top of the hill for the present choices. */
  line(w: World | null = this.stage.world) {
    if (!w || w.key !== this.save.map) return
    const { map, who, level, mode } = this.save
    const place = PLACES[map]
    const { stage } = this
    for (const r of this.riders) {
      stage.remove(r.root, ...r.casts)
      r.dispose()
    }
    this.ride = new Ride(w.land, place, w.solids, who, level, mode)
    if (!this.road || this.road.map !== map) {
      if (this.road) {
        stage.remove(this.road.group, ...this.road.casts)
        this.road.dispose()
      }
      this.road = new Road(w.land, this.ride.route, map, LOOKS[map])
      stage.add(this.road.group, ...this.road.casts)
    }
    if (this.cars) {
      stage.remove(this.cars.group, ...this.cars.casts)
      this.cars.dispose()
    }
    this.cars = new TrafficView(this.ride.traffic, LOOKS[map])
    stage.add(this.cars.group, ...this.cars.casts)
    w.terrain.uniforms.uHalf.value = this.ride.route.half
    this.riders = this.ride.entries.map((e) => {
      const v = new RiderView(
        this.bodies[e.who],
        CAST[e.who],
        e.rider,
        LOOKS[map].wet,
        e.rival ? CAST[e.who] : this.save,
      )
      stage.add(v.root, ...v.casts)
      return v
    })
    this.was = this.ride.entries.map((e) => at(e.rider))
    this.ride.onMoment = (e, m) => this.moment(e.rider, m, e === this.ride!.player)
    this.ride.onHorn = (c) => this.sound.horn(c.kind, this.near(c.x, c.z))
    stage.trails.clear()
    stage.spray.clear()
    stage.pipe.cut()
    this.yaw = this.ride.player.rider.yaw
    this.look.y = this.ride.player.rider.y
    this.owed = this.done = this.kick = 0
    this.kept = this.newBest = false
    write(this.save)
  }

  private set(p: Phase) {
    this.phase = p
    this.input.active = p === 'riding'
    if (p !== 'riding') this.input.release()
    this.onPhase(p)
  }
  menu() {
    this.line()
    this.set('menu')
  }
  start() {
    this.sound.unlock()
    this.line()
    this.set('riding')
  }
  pause() {
    if (this.phase !== 'riding') return
    this.before = this.phase
    this.set('paused')
  }
  resume() {
    if (this.phase === 'paused') this.set(this.before)
  }
  mute() {
    this.save.settings.muted = !this.save.settings.muted
    this.sound.volume()
    write(this.save)
  }
  reset() {
    const { ride } = this
    // Getting up after a fall takes as long for everyone.
    if (ride?.phase !== 'riding' || ride.player.rider.down) return
    ride.up(ride.player)
    this.was[this.was.length - 1] = at(ride.player.rider)
    this.look.y = ride.player.rider.y
    this.stage.pipe.cut()
  }
  private near(x: number, z: number) {
    const c = this.stage.camera.position
    return clamp(1 - Math.hypot(x - c.x, z - c.z) / 70, 0, 1)
  }

  frame(dt: number) {
    const { ride, stage } = this
    if (this.phase !== 'riding') this.input.readMenu()
    if (!ride || !stage.world) return
    const moving = this.phase === 'riding' || this.phase === 'results'
    if (this.phase !== 'paused') {
      this.time += dt
      stage.tick(dt)
    }
    const me = ride.player.rider
    if (moving) {
      this.input.read(dt, me.speed, me.mood === 'air')
      this.owed += dt
      while (this.owed >= DT) {
        this.owed -= DT
        ride.entries.forEach((e, k) => {
          this.was[k] = at(e.rider)
        })
        ride.step(this.input.controls)
        this.marks(DT)
      }
      if (this.phase === 'riding' && ride.phase === 'done') {
        if (!this.kept) {
          this.kept = true
          this.newBest = record(this.save, ride)
          write(this.save)
        }
        this.done += dt
        if (this.done > 2) this.set('results')
      }
    }
    this.draw(dt, moving)
    this.sound.update(this.phase === 'riding', ride, this.save.map, dt)
    this.onFrame(dt)
  }

  run() {
    this.stage.run(
      (dt) => this.frame(dt),
      () => this.phase === 'riding',
    )
  }
  halt() {
    this.sound.sleep(true)
    this.stage.halt()
  }

  /** Dust, smoke and water from the wheels, and rubber left on the road. */
  private marks(dt: number) {
    const { spray, trails, world } = this.stage
    const look = world!.look
    const wet = look.puddles > 0
    const eye = this.stage.camera.position
    this.ride!.entries.forEach((e, n) => {
      const r = e.rider
      const far = Math.hypot(r.x - eye.x, r.z - eye.z)
      const deep = Math.abs(Math.sin(r.skew))
      const s = Math.sin(r.yaw + r.skew)
      const c = Math.cos(r.yaw + r.skew)
      const slide = r.mood === 'slide' && deep > 0.3
      for (let k = 0; k < 2; k++) {
        const z = k ? -0.33 : 0.33
        const x = r.x + s * z
        const w = r.z + c * z
        const id = n * 2 + k
        if (!slide || r.offRoad) trails.lift(id)
        else trails.press(id, x, w, 0.55 * deep, 0.2, 0.05)
        if (far > 90 || r.mood === 'air') continue
        const rate =
          (slide ? 26 * deep : 0) + (r.offRoad ? r.speed * 1.4 : 0) + (wet ? r.speed * 0.55 : 0)
        if (Math.random() < rate * dt) {
          this.v.set(x, r.y + 0.05, w)
          const out = (Math.random() - 0.5) * 1.4
          spray.add(
            this.v,
            r.vx * 0.35 + out,
            0.35 + Math.random() * 0.7,
            r.vz * 0.35 + out,
            0.45 + Math.random() * 0.6,
            0.08,
            0.5 + r.speed * 0.02 + (slide ? 0.4 : 0),
            false,
          )
        }
      }
    })
  }

  private moment(r: Rider, m: Moment, mine: boolean) {
    const near = mine ? 1 : this.near(r.x, r.z)
    this.sound.moment(m, near, mine)
    if (m.kind === 'fall') {
      if (mine) this.kick = 1
      for (let k = 0; k < 12; k++) {
        this.v.set(r.x + (Math.random() - 0.5), r.y + 0.2, r.z + (Math.random() - 0.5))
        this.stage.spray.add(
          this.v,
          r.vx * 0.4 + (Math.random() - 0.5) * 3,
          0.6 + Math.random() * 1.4,
          r.vz * 0.4 + (Math.random() - 0.5) * 3,
          0.7 + Math.random() * 0.6,
          0.15,
          1.2,
          false,
        )
      }
    }
    if (m.kind === 'land' && mine) this.kick = Math.min(0.6, m.size * 0.4)
  }

  private draw(dt: number, moving: boolean) {
    const ride = this.ride!
    const { stage } = this
    const { land } = stage.world!
    const t = moving ? this.owed / DT : 1
    let shade = 0
    ride.entries.forEach((e, k) => {
      const r = e.rider
      // Only the chosen rider poses in the menu.
      const seen = this.phase !== 'menu' || e === ride.player
      this.riders[k].root.visible = seen
      for (const c of this.riders[k].casts) c.visible = seen
      if (!seen) return
      const a = this.was[k]
      const x = lerp(a.x, r.x, t)
      const y = lerp(a.y, r.y, t)
      const z = lerp(a.z, r.z, t)
      const yaw = a.yaw + wrapAngle(r.yaw - a.yaw) * t
      this.riders[k].update(
        x,
        y,
        z,
        yaw,
        land.slope(x, z, 0.9),
        moving ? dt : this.phase === 'menu' ? dt : 0,
      )
      stage.shade(shade++, x, z, yaw + r.skew, y - land.height(x, z), 0.05, 0.3)
    })
    shade = this.cars!.update(stage.camera.position, shade, stage, moving ? this.owed : 0)
    stage.noShade(shade)
    this.camera(dt)
    const me = ride.player.rider
    // At night a follow light keeps the rider and the road ahead readable.
    const eye = stage.camera
    U.uLamp.value = stage.world!.look.lamps * 1.1
    eye.getWorldDirection(U.uLampDir.value)
    U.uLampPos.value.copy(eye.position).addScaledVector(U.uLampDir.value, -1)
    U.uLampPos.value.y += 0.8

    const mirror = land.height(me.x, me.z)
    stage.draw(dt, { moving, speed: me.speed, mirror, blur: 0.5 })
  }

  private camera(dt: number) {
    const ride = this.ride!
    const { stage } = this
    const cam = stage.camera
    const r = ride.player.rider
    const { land } = stage.world!
    const last = this.riders[this.riders.length - 1]
    const p = this.v.copy(last.person.worldAt[0])
    const ground = land.height(p.x, p.z)
    if (this.phase === 'menu' || this.phase === 'loading') {
      const wide = innerWidth > innerHeight
      const a = r.yaw + 0.35 + (stage.still.matches ? 0 : Math.sin(this.time * 0.17) * 0.3)
      cam.position.set(p.x + Math.sin(a) * 3.4, ground + 0.78, p.z + Math.cos(a) * 3.4)
      cam.position.y = Math.max(cam.position.y, land.height(cam.position.x, cam.position.z) + 0.35)
      cam.up.set(0, 1, 0)
      cam.lookAt(p.x, ground + 0.92, p.z)
      const [w, h] = [innerWidth, innerHeight]
      if (wide) cam.setViewOffset(w, h, -Math.min(204, w * 0.25), 0, w, h)
      else cam.setViewOffset(w, h, 0, h * 0.31, w, h)
      this.lens(38)
      return
    }
    if (this.phase === 'paused') return
    if (cam.view?.enabled) cam.clearViewOffset()
    const v = r.speed
    const fast = clamp(v / 28, 0, 1)
    this.yaw = wrapAngle(
      this.yaw + wrapAngle(r.yaw - this.yaw) * (1 - Math.exp(-(3.4 + fast * 2.6) * dt)),
    )
    this.kick = damp(this.kick, 0, 4.5, dt)
    const shake =
      this.save.settings.shake && !stage.still.matches
        ? fast * fast * 0.008 + this.kick * 0.07 + r.wobble * 0.02
        : 0
    const jx = (Math.sin(this.time * 41) + Math.sin(this.time * 67)) * shake
    const jy = (Math.sin(this.time * 47) + Math.sin(this.time * 73)) * shake
    const s = Math.sin(this.yaw)
    const c = Math.cos(this.yaw)
    const view = this.phase === 'results' ? 1 : this.view
    const back = [2.75, 4.6, 1.75][view] - fast * 0.35
    const high = [1.18, 1.95, 0.42][view]
    const y = damp(this.look.y || r.y, r.y, r.mood === 'air' ? 7 : 16, dt)
    this.look.y = y
    // Slides swing the view a little wide so the turn can be seen.
    const wide = clamp(-r.lean * 0.28, -0.5, 0.5)
    cam.position.set(r.x - s * back + c * wide + jx, y + high + jy, r.z - c * back - s * wide)
    cam.position.y = Math.max(cam.position.y, land.height(cam.position.x, cam.position.z) + 0.3)
    cam.up.set(0, 1, 0)
    // Look down the hill, not at the sky.
    cam.lookAt(r.x + s * 7, y + 0.72 - 7 * 0.055, r.z + c * 7)
    cam.rotateZ(clamp(r.lean * 0.06 * fast, -0.07, 0.07))
    this.lens(lerp([54, 50, 62][view], [76, 66, 84][view], fast * fast * 0.5 + fast * 0.5))
  }
  private lens(fov: number) {
    const cam = this.stage.camera
    const least = 2 * Math.atan(Math.tan((44 * Math.PI) / 360) / cam.aspect) * (180 / Math.PI)
    cam.fov = clamp(Math.max(fov, least), 20, 92)
    cam.updateProjectionMatrix()
  }
  choose(o: Partial<Pick<Save, 'map' | 'who' | 'helmet' | 'deck' | 'hat' | 'mode' | 'level'>>) {
    Object.assign(this.save, o)
    write(this.save)
  }
}
const at = (r: Rider): Was => ({ x: r.x, y: r.y, z: r.z, yaw: r.yaw })
