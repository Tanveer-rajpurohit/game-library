import {
  BufferAttribute,
  BufferGeometry,
  type CanvasTexture,
  Group,
  Mesh,
  type Object3D,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three'
import cowB from '../../../engine/people/cow.body?url'
import cow from '../../../engine/people/cow.webp'
import cowN from '../../../engine/people/cow-n.webp'
import goatB from '../../../engine/people/goat.body?url'
import goat from '../../../engine/people/goat.webp'
import goatN from '../../../engine/people/goat-n.webp'
import { type Body, loadBody, Person, Pose } from '../../../engine/people/person'
import raviB from '../../../engine/people/ravi.body?url'
import ravi from '../../../engine/people/ravi.webp'
import raviN from '../../../engine/people/ravi-n.webp'
import { LIGHT, NOISE, SHADOW, SKY } from '../../../engine/render/glsl'
import { U } from '../../../engine/render/uniforms'
import type { Stage } from '../../../engine/stage'
import auto from '../../../engine/vehicles/auto.car?url'
import bus from '../../../engine/vehicles/bus.car?url'
import jeep from '../../../engine/vehicles/jeep.car?url'
import truck from '../../../engine/vehicles/truck.car?url'
import { unpack, unzip } from '../../../engine/vehicles/unpack'
import type { Look } from '../../../engine/world/look'
import { HEIGHT, HILLSHADE } from '../../../engine/world/terrain'
import { type Traffic, VEHICLES, type VehicleKind } from '../sim/traffic'
import { castMaterial, picture } from './board'

const FILES: Record<VehicleKind, string> = { truck, bus, auto, jeep }
const VERT = /* glsl */ `
attribute vec4 extra;
varying vec3 vPos, vNor, vObj;
varying vec2 vUv;
varying float vAo;
flat varying int vMat;
void main() {
  vMat = int(extra.x + .5); vAo = extra.y / 255.; vUv = extra.zw / 255.; vObj = position;
  vec4 p = modelMatrix * vec4(position, 1.);
  vPos = p.xyz; vNor = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * p;
}`
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vPos, vNor, vObj;
varying vec2 vUv;
varying float vAo;
flat varying int vMat;
uniform vec3 uCam, uPaint, uSecond, uDust, uRim, uCloth;
uniform vec4 uClip;
uniform sampler2D uArt;
uniform float uWater, uGrime, uWetness, uLights;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  vec3 n = normalize(vNor), v = normalize(uCam - vPos);
  if (!gl_FrontFacing) n = -n;
  Surf s;
  s.metal = 0.; s.rough = .5; s.thin = 0.; s.through = vec3(1); s.ao = vAo; s.albedo = vec3(.03);
  float coat = 0.; vec3 glow = vec3(0);
  if (vMat == 0) { s.albedo = uPaint; coat = .5; s.rough = .5; }
  else if (vMat == 14) { s.albedo = uSecond; coat = .4; s.rough = .5; }
  else if (vMat == 2) { s.albedo = vec3(.008, .01, .012); s.rough = .06; coat = 1.4; }
  else if (vMat == 3) { s.albedo = vec3(.4, .01, .008); s.rough = .2; glow = vec3(1., .04, .015) * .5; }
  else if (vMat == 4) { s.albedo = vec3(.7); s.rough = .12; coat = 1.; glow = vec3(1., .92, .75) * uLights * 7. * step(0., vObj.z); }
  else if (vMat == 5) { s.albedo = vec3(.8, .25, .02); s.rough = .2; }
  else if (vMat == 6) { s.albedo = vec3(.55); s.metal = 1.; s.rough = .32; }
  else if (vMat == 7) { s.albedo = vec3(.02); s.rough = .92; }
  else if (vMat == 8) { s.albedo = uRim; s.rough = .5; }
  else if (vMat == 9) { s.albedo = pow(texture2D(uArt, vUv).rgb, vec3(2.2)); s.rough = .5; coat = .4; }
  else if (vMat == 11) { s.albedo = uCloth * (.8 + .4 * vnoise3(vObj * 4.)); s.rough = .85; }
  else if (vMat == 10) s.albedo = vec3(.012);
  // Road dirt: thick near the wheels, streaks lower down, sun-bleached above
  float g = vnoise3(vObj * vec3(3., 1.6, 3.)) * .55 + vnoise3(vObj * 13.) * .45;
  float low = smoothstep(1.5, .25, vObj.y);
  float dirt = clamp(smoothstep(.35, .95, g * .75 + low * .6) * uGrime + (1. - vAo) * .3 * uGrime, 0., 1.);
  if (vMat == 2) dirt *= .35;
  s.albedo = mix(s.albedo * (.86 + .2 * g), uDust, dirt * .8); s.rough = mix(s.rough, .92, dirt); s.metal *= 1. - dirt; coat *= 1. - dirt;
  s.albedo *= 1. - uWetness * .25; s.rough = mix(s.rough, .28, uWetness * .55); coat += uWetness * .3;
  s.n = n;
  float above = vPos.y - heightAt(vPos.xz), dist = distance(vPos, uCam);
  float sun = hillLight(vPos.xz, above);
  if (sun > 0.) sun *= sunShadow(vPos, n, dist, ign(gl_FragCoord.xy), 10);
  s.ao *= mix(.55, 1., smoothstep(.05, .8, above));
  vec3 c = shade(s, vPos, v, sun);
  float f = .04 + .96 * pow(1. - max(dot(n, v), 0.), 5.);
  c = mix(c, envAt(reflect(-v, n), .02) * smoothstep(.1, .7, vAo), min(1., f * coat));
  gl_FragColor = vec4(max(c, 0.) + glow, 0.);
}`

export interface Fleet {
  cars: Record<VehicleKind, BufferGeometry>
  driver: Body
  cow: Body
  goat: Body
  art: Record<VehicleKind, CanvasTexture[]>
}
let fleet: Fleet | null = null
export async function loadFleet() {
  const kinds = Object.keys(FILES) as VehicleKind[]
  const shapes = await Promise.all(
    kinds.map(async (k) => {
      const res = await fetch(FILES[k])
      if (!res.ok || !res.body) throw new Error(`Could not load the ${k} (${res.status})`)
      const [p] = unpack(await unzip(res.body))
      const pos = new Float32Array(p.position.length)
      for (let i = 0; i < pos.length; i++) pos[i] = (p.position[i] / 65535) * p.size + p.base[i % 3]
      const g = new BufferGeometry()
      g.setAttribute('position', new BufferAttribute(pos, 3))
      g.setAttribute('normal', new BufferAttribute(p.normal, 4, true))
      g.setAttribute('extra', new BufferAttribute(p.extra, 4))
      g.setIndex(new BufferAttribute(p.index, 1))
      g.computeBoundingSphere()
      return g
    }),
  )
  const [d, c, o] = await Promise.all([
    loadBody(raviB, ravi, raviN),
    loadBody(cowB, cow, cowN),
    loadBody(goatB, goat, goatN),
  ])
  fleet = {
    cars: Object.fromEntries(kinds.map((k, i) => [k, shapes[i]])) as Fleet['cars'],
    driver: d,
    cow: c,
    goat: o,
    art: {
      truck: [truckArt(0), truckArt(1), truckArt(2)],
      bus: [busArt()],
      auto: [busArt()],
      jeep: [busArt()],
    },
  }
}

// --- Bold graphics for the sides of lorries and buses, drawn here ---
type G = CanvasRenderingContext2D
const INKS = [
  { back: '#f3efe2', a: '#e4572e', b: '#17181b', word: 'LEMONS', shape: 0 },
  { back: '#2f6f8f', a: '#f3efe2', b: '#f1c13b', word: 'WHALE CO.', shape: 1 },
  { back: '#e58aa5', a: '#17181b', b: '#ffffff', word: 'HOT SOUP', shape: 2 },
] as const
function blobs(g: G, k: number, x: number, y: number, w: number, h: number, c: string) {
  g.fillStyle = c
  for (let i = 0; i < 7; i++) {
    const px = x + ((i * 0.37 + 0.12) % 1) * w
    const py = y + ((i * 0.61 + 0.2) % 1) * h
    const r = h * (0.1 + ((i * 0.29) % 1) * 0.16)
    g.beginPath()
    if (k === 0) g.ellipse(px, py, r * 1.35, r, i, 0, 7)
    else if (k === 1) g.arc(px, py, r * 1.2, Math.PI, 0)
    else for (let q = 0; q < 3; q++) g.rect(px + q * r * 0.7, py - r, r * 0.28, r * 2)
    g.fill()
  }
}
function truckArt(n: number) {
  const s = INKS[n]
  // Picture boxes start at the bottom left, canvas at the top left.
  return picture(1024, 1024, (g) => {
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = s.back
    g.fillRect(0, 0, 1024, 1024)
    blobs(g, s.shape, 0, 0, 1024, 512, s.b)
    g.fillStyle = s.a
    g.font = "400 150px 'Dela Gothic One', sans-serif"
    g.fillText(s.word, 512, 262, 940)
    // Back doors
    g.fillStyle = s.a
    g.fillRect(0, 512, 512, 512)
    g.fillStyle = s.back
    g.font = "400 92px 'Dela Gothic One', sans-serif"
    g.fillText('WIDE', 256, 700)
    g.fillText('LOAD', 256, 820)
    g.fillStyle = s.b
    g.fillRect(250, 512, 12, 110)
    g.fillRect(250, 900, 12, 124)
    // Over the cab
    g.fillStyle = s.b
    g.fillRect(512, 512, 512, 256)
    g.fillStyle = s.back
    g.font = "400 64px 'Dela Gothic One', sans-serif"
    g.fillText(s.word, 768, 642, 440)
    plate(g, ['TS 418', 'BLU 52', 'NO 9'][n])
  })
}
const plate = (g: G, text: string) => {
  g.fillStyle = '#f4f3ee'
  g.fillRect(512, 768, 512, 256)
  g.fillStyle = '#17181b'
  g.font = "700 120px 'Bricolage Grotesque', sans-serif"
  g.fillText(text, 768, 900, 440)
}
const busArt = () =>
  picture(1024, 512, (g) => {
    g.scale(1, 0.5)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = '#e4572e'
    g.fillRect(0, 0, 1024, 1024)
    g.fillStyle = '#ffffff'
    g.font = "400 200px 'Dela Gothic One', sans-serif"
    g.fillText('SLOW BUS', 512, 260, 900)
    g.fillStyle = '#111111'
    g.fillRect(512, 512, 512, 256)
    g.fillStyle = '#ffb52e'
    g.font = "700 130px 'Bricolage Grotesque', sans-serif"
    g.fillText('Downhill', 768, 645, 440)
    plate(g, 'BUS 1')
  })

type RGB = [number, number, number]
const PAINTS: Record<VehicleKind, readonly (readonly [RGB, RGB])[]> = {
  truck: [
    [
      [0.75, 0.7, 0.58],
      [0.7, 0.09, 0.03],
    ],
    [
      [0.03, 0.17, 0.28],
      [0.75, 0.46, 0.04],
    ],
    [
      [0.72, 0.2, 0.32],
      [0.02, 0.02, 0.025],
    ],
  ],
  bus: [
    [
      [0.78, 0.76, 0.7],
      [0.72, 0.09, 0.03],
    ],
  ],
  auto: [
    [
      [0.72, 0.42, 0.01],
      [0.015, 0.14, 0.05],
    ],
  ],
  jeep: [
    [
      [0.72, 0.7, 0.64],
      [0.1, 0.1, 0.1],
    ],
    [
      [0.03, 0.26, 0.25],
      [0.1, 0.1, 0.1],
    ],
    [
      [0.66, 0.06, 0.03],
      [0.1, 0.1, 0.1],
    ],
  ],
}

/** On the front bench of the rickshaw, feet on the floor, both hands on the bar. */
function sit(p: Person) {
  const up = new Vector3(0, 1, 0.2)
  const down = new Vector3(0, -1, -0.2)
  p.pose.hips.set(0, 0.82, 0.24)
  for (const [s, x] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    p.pose.reach(`${s} Thigh`, `${s} Calf`, `${s} Foot`, new Vector3(x * 0.17, 0.62, 0.66), up)
    p.pose.reach(
      `${s} UpperArm`,
      `${s} Forearm`,
      `${s} Hand`,
      new Vector3(x * 0.24, 1.16, 0.68),
      down,
    )
    p.pose.grip(s, 0.9)
  }
}

/** Lorries, buses, rickshaws, jeeps, cows and goats, drawn from the rules in sim/traffic.ts. */
export class TrafficView {
  readonly group = new Group()
  readonly casts: Object3D[] = []
  private readonly cars: { mesh: Mesh; cast: Mesh; tilt: Quaternion }[] = []
  private readonly herd: Person[] = []
  /** Rickshaws are open, so someone has to be driving. */
  private readonly drivers = new Map<number, Person>()
  private readonly mats: ShaderMaterial[] = []
  private readonly traffic: Traffic
  private time = 0

  constructor(traffic: Traffic, look: Look) {
    this.traffic = traffic
    const f = fleet!
    const cache = new Map<string, ShaderMaterial>()
    const dark = castMaterial()
    this.mats.push(dark)
    const lights = look.haze.density > 0.002 ? 1 : 0.15
    for (const c of traffic.vehicles) {
      const list = PAINTS[c.kind]
      const n = c.id % list.length
      const key = `${c.kind}${n}`
      let m = cache.get(key)
      if (!m) {
        m = new ShaderMaterial({
          uniforms: {
            ...U,
            uPaint: { value: new Vector3(...list[n][0]) },
            uSecond: { value: new Vector3(...list[n][1]) },
            uRim: { value: new Vector3(0.5, 0.08, 0.05) },
            uCloth: {
              value:
                c.kind === 'truck' ? new Vector3(0.09, 0.12, 0.07) : new Vector3(0.24, 0.12, 0.05),
            },
            uDust: { value: new Vector3(...look.dirt.colour) },
            uGrime: { value: look.wet > 0.5 ? 0.6 : 0.85 },
            uWetness: { value: look.wet > 0.5 ? 1 : 0 },
            uLights: { value: lights },
            uArt: { value: f.art[c.kind][n % f.art[c.kind].length] },
          },
          vertexShader: VERT,
          fragmentShader: FRAG,
          side: 2,
        })
        cache.set(key, m)
        this.mats.push(m)
      }
      const mesh = new Mesh(f.cars[c.kind], m)
      const cast = new Mesh(f.cars[c.kind], dark)
      for (const o of [mesh, cast]) o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false
      cast.frustumCulled = false
      this.group.add(mesh)
      this.casts.push(cast)
      this.cars.push({ mesh, cast, tilt: new Quaternion() })
      if (c.kind === 'auto') {
        const p = new Person(f.driver)
        sit(p)
        this.drivers.set(c.id, p)
        this.group.add(p.mesh)
        this.casts.push(p.cast)
      }
    }
    for (const a of traffic.animals) {
      const p = new Person(a.kind === 'cow' ? f.cow : f.goat, true)
      this.herd.push(p)
      this.group.add(p.mesh)
      this.casts.push(p.cast)
    }
  }

  /** Places everything near the camera. Returns the next free soft-shadow slot. */
  update(eye: Vector3, slot: number, stage: Stage, dt: number) {
    this.time += 1 / 60
    void dt
    const { land } = stage.world!
    const up = new Vector3()
    const q = new Quaternion()
    const Y = new Vector3(0, 1, 0)
    const one = new Vector3(1, 1, 1)
    const at = new Vector3()
    this.traffic.vehicles.forEach((c, k) => {
      const o = this.cars[k]
      const d = Math.hypot(c.x - eye.x, c.z - eye.z)
      o.mesh.visible = d < 420
      o.cast.userData.skip = d < 190 ? (d < 40 ? 0 : 1) : 7
      const driver = this.drivers.get(c.id)
      if (driver) driver.visible = d < 60
      if (!o.mesh.visible) return
      const [gx, gz] = land.slope(c.x, c.z, VEHICLES[c.kind].long * 0.7)
      up.set(-gx, 1, -gz).normalize()
      // Engines shake and springs sway.
      at.set(c.x, c.y + Math.sin(this.time * 31 + c.id) * 0.004, c.z)
      q.setFromUnitVectors(Y, up).multiply(new Quaternion().setFromAxisAngle(Y, c.yaw))
      o.mesh.matrixWorld.compose(at, q, one)
      o.cast.matrixWorld.copy(o.mesh.matrixWorld)
      if (driver && d < 60) driver.show(at.addScaledVector(up, -0.2), q)
      if (d < 60 && slot < 15)
        stage.shade(
          slot++,
          c.x,
          c.z,
          c.yaw,
          0,
          VEHICLES[c.kind].wide * 0.9,
          VEHICLES[c.kind].long * 0.94,
        )
    })
    this.traffic.animals.forEach((a, k) => {
      const p = this.herd[k]
      const d = Math.hypot(a.x - eye.x, a.z - eye.z)
      p.visible = d < 170
      if (d >= 170) return
      this.walk(p, a.walk * (1 + a.scared * 4), a.id, a.kind === 'cow')
      p.show(at.set(a.x, a.y, a.z), q.setFromAxisAngle(Y, this.traffic.heading(a)))
      if (d < 40 && slot < 16)
        stage.shade(
          slot++,
          a.x,
          a.z,
          this.traffic.heading(a),
          0,
          a.kind === 'cow' ? 0.22 : 0.1,
          a.kind === 'cow' ? 0.75 : 0.35,
        )
    })
    return slot
  }
  /** Four legs, a nodding head and a swinging tail, without any captured motion. */
  private walk(p: Person, v: number, id: number, cow: boolean) {
    const { pose } = p
    const t = this.time * (cow ? 1 : 2.4 + v * 1.5) + id
    const go = Math.min(1, v * 0.7)
    const turn = new Quaternion()
    const set = (b: string, yaw: number, pitch: number, roll: number) => {
      const k = p.body.bones.indexOf(b)
      if (k >= 0) pose.turn[k].copy(Pose.euler(turn, yaw, pitch, roll))
    }
    const swing = (o: number) => Math.sin(t * 4 + o) * 0.5 * go
    const nod = Math.sin(t * 0.7) * 0.1
    for (const [b, y, x] of [
      ['Neck', 0.1, 0.05],
      ['Neck1', 0.2, 0.1],
      ['Neck2', 0.3, 0.12],
      ['Head', 0.42, 0.1],
    ] as const)
      set(b, Math.sin(t * 0.23) * y, nod + x, 0)
    for (const [s, o] of [
      ['L', 0],
      ['R', Math.PI],
    ] as const) {
      const f = swing(o)
      const h = swing(o + Math.PI)
      for (const b of ['UpperArm', 'Forearm', 'Hand'])
        set(`${s} ${b}`, 0, b === 'UpperArm' ? f : f * 0.6 + Math.max(0, -f) * 0.8, 0)
      for (const b of ['Thigh', 'Calf', 'Foot'])
        set(`${s} ${b}`, 0, b === 'Thigh' ? h : h * 0.6 + Math.max(0, h) * 0.5, 0)
    }
    ;['Tail', 'Tail1', 'Tail2', 'Tail3', 'Tail4'].forEach((b, k) => {
      set(b, 0, 0, Math.sin(t * 1.7 - k * 0.5) * 0.12 * (k + 1))
    })
  }
  dispose() {
    for (const m of this.mats) m.dispose()
    for (const p of [...this.herd, ...this.drivers.values()]) p.dispose()
  }
}
