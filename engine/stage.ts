import { type Color, type Mesh, type Object3D, PerspectiveCamera, Scene, Vector3 } from 'three'
import { clamp } from './core/math'
import { Pace } from './core/pace'
import { Pipeline, QUALITY, type Quality } from './render/pipeline'
import { Spray } from './render/spray'
import { groundShaders } from './render/surfaces'
import { Trails } from './render/trails'
import { U } from './render/uniforms'
import { Land, type LandDef } from './sim/land'
import { type Rules, Solids, scatter, type Things } from './sim/scatter'
import type { Look } from './world/look'
import { Nature } from './world/nature'
import { Sky } from './world/sky'
import { bakeShader, Terrain } from './world/terrain'

export type QualityName = 'auto' | Quality['name']
export interface Scenery {
  key: string
  def: LandDef
  look: Look
  rules: Rules
  trunk: number
  /** Which way ground materials mix: 0 snow, 1 leaves and moss, 2 desert, 3 black sand */
  kind: number
}
export interface World extends Scenery {
  land: Land
  things: Things
  solids: Solids
  terrain: Terrain
  nature: Nature
}
const nap = () => new Promise<void>((r) => setTimeout(r))

/** Everything a game needs to put a place on screen: land, sky, plants, light, spray, marks and film look. */
export class Stage {
  readonly pipe: Pipeline
  readonly camera = new PerspectiveCamera(50, 1, 0.25, 7000)
  readonly scene = new Scene()
  readonly casters = new Scene()
  readonly spray: Spray
  readonly trails: Trails
  readonly still = matchMedia('(prefers-reduced-motion: reduce)')
  readonly times: number[] = []
  world: World | null = null
  /** While true the picture goes dark, to hide a change of place */
  covered = true
  running = true
  chosen: QualityName
  onQuality: (name: string) => void = () => {}
  onFrame: (dt: number) => void = () => {}
  private readonly sky = new Sky()
  private readonly pace = new Pace()
  private readonly seen = new Vector3()
  private readonly v = new Vector3()
  private fade = 1
  private loadId = 0
  private building: Promise<void> = Promise.resolve()

  constructor(canvas: HTMLCanvasElement, quality: QualityName) {
    this.pipe = new Pipeline(canvas)
    this.spray = new Spray(this.pipe)
    this.scene.add(this.sky.mesh)
    for (const p of [...groundShaders(), bakeShader()])
      void p.warm(this.pipe.renderer, this.pipe.spray)
    this.chosen = quality
    const q = this.pick(quality)
    this.trails = new Trails(q.trail, 150)
    this.apply(q)
    addEventListener('resize', () => this.resize())
  }
  get dark() {
    return this.fade >= 1
  }

  private pick(name: QualityName) {
    return (
      QUALITY.find((k) => k.name === name) ??
      QUALITY[Math.min(innerWidth, innerHeight) < 500 ? 2 : 0]
    )
  }
  setQuality(name: QualityName) {
    this.chosen = name
    this.apply(this.pick(name))
  }
  private apply(q: Quality) {
    this.pipe.setQuality(q)
    this.spray.share = q.trees
    this.trails.resize(q.trail)
    if (this.world) {
      this.spray.setLook(this.world.look)
      const old = this.world.nature
      this.strip(this.world)
      this.dress(this.world)
      old.dispose()
    }
    this.resize()
    this.pace.reset()
    this.onQuality(q.name)
  }
  resize() {
    this.pipe.resize()
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
  }

  private strip(w: World) {
    this.scene.remove(w.nature.group)
    this.casters.remove(...w.nature.casters)
  }
  private dress(w: World) {
    w.nature = new Nature(this.pipe.renderer, w.land, w.things, w.look, this.pipe.quality.trees)
    this.scene.add(w.nature.group)
    this.casters.add(...w.nature.casters)
  }
  add(o: Object3D, ...casts: Object3D[]) {
    this.scene.add(o)
    if (casts.length) this.casters.add(...casts)
  }
  remove(o: Object3D, ...casts: Object3D[]) {
    this.scene.remove(o)
    if (casts.length) this.casters.remove(...casts)
  }

  /** Builds a place. One at a time: only the newest request counts. True if this one is still wanted. */
  async load(
    s: Scenery,
    progress: (n: number) => void = () => {},
    ready: (w: World) => void = () => {},
  ) {
    const mine = ++this.loadId
    const before = this.building
    let done = () => {}
    this.building = new Promise((r) => {
      done = r
    })
    try {
      await before
      if (mine !== this.loadId) return false
      if (this.world?.key !== s.key) {
        const land = await Land.make(s.def, (n) => progress(n * 0.5))
        if (mine !== this.loadId) return false
        await this.build(s, land, progress)
      }
      ready(this.world!)
      progress(0.9)
      await this.pipe.warm(this.scene, this.casters, this.spray.scene, this.camera)
      progress(1)
      await nap()
      return mine === this.loadId
    } finally {
      done()
    }
  }
  private async build(s: Scenery, land: Land, progress: (n: number) => void) {
    const { look } = s
    if (this.world) {
      const w = this.world
      this.strip(w)
      w.nature.dispose()
      this.scene.remove(w.terrain.mesh)
      if (w.terrain.water) this.scene.remove(w.terrain.water)
      w.terrain.dispose()
      this.world = null
    }
    const a = (look.sun.turn * Math.PI) / 180
    const e = (look.sun.up * Math.PI) / 180
    U.uSun.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))
    const set = (c: Color, v: readonly number[]) => c.setRGB(v[0], v[1], v[2])
    set(U.uSunCol.value, look.sun.colour)
    set(U.uZenith.value, look.zenith)
    set(U.uHorizon.value, look.horizon)
    set(U.uGlow.value, look.glow)
    set(U.uBounce.value, look.bounce)
    U.uCloud.value.set(...look.clouds)
    U.uStars.value = look.stars
    U.uWet.value = look.wet
    U.uFlat.value = look.ink
      ? { comic: 1, sketch: 2, poster: 3, wash: 4 }[look.ink.how ?? 'comic']
      : 0
    set(U.uLineInk.value, look.ink?.line ?? [0, 0, 0])
    this.sky.light(this.pipe.renderer)
    this.pipe.setLook(look)
    this.spray.setLook(look)
    await nap()
    const things = scatter(land, s.rules)
    progress(0.65)
    await nap()
    const terrain = new Terrain(
      this.pipe.renderer,
      land,
      things,
      look,
      s.kind,
      this.pipe.quality.ground,
    )
    progress(0.78)
    await nap()
    const w = {
      ...s,
      land,
      things,
      solids: new Solids(land, things, s.trunk),
      terrain,
      nature: null as unknown as Nature,
    }
    this.dress(w)
    this.world = w
    this.scene.add(terrain.mesh)
    if (terrain.water) this.scene.add(terrain.water)
    this.trails.clear()
    this.pipe.cut()
  }

  /** Moves wind, clouds and falling things on. */
  tick(dt: number) {
    U.uTime.value += dt
  }

  /** Soft dark patch under something: x, z, heading, height above ground, half width and half length. */
  shade(k: number, x: number, z: number, yaw: number, above: number, wide: number, long: number) {
    U.uCars.value[k].set(x, z, yaw, clamp(1.2 - above * 0.9, 0, 1))
    U.uCarSize.value[k].set(wide, long)
  }
  noShade(from: number) {
    for (let k = from; k < 16; k++) U.uCars.value[k].w = 0
  }

  /** Draws one frame with the camera as it stands. */
  draw(
    dt: number,
    o: {
      moving: boolean
      speed: number
      mirror: number | null
      hide?: (Mesh | undefined)[]
      blur?: number
    },
  ) {
    const w = this.world
    if (!w) return
    const cam = this.camera
    cam.updateMatrixWorld()
    const run = this.v.copy(cam.position).sub(this.seen).divideScalar(Math.max(dt, 1e-3))
    if (run.length() > 120 || !o.moving) run.set(0, 0, 0)
    this.seen.copy(cam.position)
    this.spray.update(run)
    U.uCam.value.copy(cam.position)
    w.nature.update(cam.position.x, cam.position.z)
    cam.getWorldDirection(run)
    this.trails.render(this.pipe.renderer, cam.position.x + run.x * 55, cam.position.z + run.z * 55)
    this.pipe.blur.value =
      this.still.matches || !o.moving || w.look.ink
        ? 0
        : clamp((o.blur ?? 0.42) / 60 / Math.max(dt, 1 / 240), 0.1, 1.6)
    this.pipe.film.uRush.value = clamp((o.speed - 18) / 18, 0, 1)
    U.uRush.value = o.moving ? clamp((o.speed - 5) / 14, 0, 1) : 0
    this.fade = clamp(this.fade + (this.covered ? dt : -dt) * 3.2, 0, 1)
    this.pipe.film.uFade.value = this.fade
    const mirror = w.look.mirror ? o.mirror : null
    U.uMirrorY.value = mirror ?? 0
    this.pipe.render(this.scene, this.casters, this.spray.scene, cam, mirror, () => {
      const list = [w.terrain.water, ...w.nature.small, ...(o.hide ?? [])].filter((m) => m?.visible)
      for (const m of list) m!.visible = false
      return () => {
        for (const m of list) m!.visible = true
      }
    })
  }

  /** Runs `frame` for every screen refresh. Drops quality by itself while `busy` says the game is on. */
  run(frame: (dt: number) => void, busy: () => boolean) {
    let last = performance.now()
    const loop = (now: number) => {
      if (!this.running) return
      requestAnimationFrame(loop)
      const dt = (now - last) / 1000
      last = now
      this.times.push(dt * 1000)
      if (this.times.length > 600) this.times.shift()
      frame(Math.min(dt, 0.1))
      if (busy() && this.chosen === 'auto' && this.pace.tooSlow(dt)) {
        const at = QUALITY.indexOf(this.pipe.quality)
        if (at < QUALITY.length - 1) this.apply(QUALITY[at + 1])
      }
    }
    requestAnimationFrame(loop)
  }
  halt() {
    this.running = false
  }
}
