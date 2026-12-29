import {
  BufferGeometry,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three'
import { rng } from '../../../engine/core/math'
import { LIGHT, NOISE, SHADOW, SKY } from '../../../engine/render/glsl'
import { U } from '../../../engine/render/uniforms'
import type { Stage } from '../../../engine/stage'
import { HEIGHT, HILLSHADE } from '../../../engine/world/terrain'
import { castMaterial } from '../../downhill/view/board'
import type { Sea } from '../sim/sea'
import { ISLANDS } from '../sim/world'
import type { Puffs } from './smoke'

const GULLS = 42
const GULL_V = /* glsl */ `
attribute vec4 home;
attribute vec3 wing;
uniform float uTime;
uniform vec3 uCam;
varying vec3 vPos, vNor, vCol;
void main() {
  // Each one drifts round its own patch of sky, beating its wings now and then
  float s = home.w * 6.283, t = uTime * (.24 + home.w * .12) + s * 7.;
  float r = 14. + 26. * fract(home.w * 7.7);
  vec3 c = home.xyz + vec3(sin(t) * r, sin(t * 2.3 + s) * 2.6, cos(t) * r);
  float yaw = t + 1.5708;
  float beat = smoothstep(-.2, .5, sin(uTime * .5 + s * 3.)) * sin(uTime * 9. + s * 9.) * .75 + .16;
  vec3 p = position;
  p.y += abs(p.x) * beat * (.6 + .5 * abs(p.x)); p.x *= 1. - abs(beat) * .16;
  float bank = -.42, cb = cos(bank), sb = sin(bank);
  p.xy = vec2(p.x * cb - p.y * sb, p.x * sb + p.y * cb);
  float cy = cos(yaw), sy = sin(yaw);
  vec3 n = normalize(vec3(-sign(p.x) * beat * .7, 1., 0.));
  vPos = c + vec3(p.x * cy + p.z * sy, p.y, p.z * cy - p.x * sy) * 1.15;
  vNor = vec3(n.x * cy + n.z * sy, n.y, n.z * cy - n.x * sy); vCol = wing;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`
const GULL_F = /* glsl */ `
precision highp float;
varying vec3 vPos, vNor, vCol;
uniform vec3 uCam;
uniform vec4 uClip;
${SKY}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  vec3 n = normalize(vNor);
  if (dot(n, uCam - vPos) < 0.) n = -n;
  gl_FragColor = vec4(vCol * (uSunCol * (max(dot(n, uSun), 0.) * .8 + .12) + skyLight(n)), 1.);
}`
const RAIN_V = /* glsl */ `
attribute vec4 home;
uniform vec3 uCam;
uniform float uTime;
varying float vA;
void main() {
  vec3 box = vec3(26., 17., 26.);
  float s = home.w;
  vec3 v = vec3(5., -21. - s * 5., 3.4);
  vec3 p = mod(home.xyz * box + v * uTime - uCam + box * .5, box) - box * .5 + uCam;
  vec3 to = normalize(uCam - p), along = normalize(v), side = normalize(cross(along, to));
  float d = distance(p, uCam);
  p += along * position.y * (.42 + s * .4) + side * position.x * .0085 * (1. + d * .06);
  vA = smoothstep(.6, 2.4, d) * smoothstep(13., 8., d);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`

/** Gulls, dolphins and rain: what makes a sea feel alive. */
export class Life {
  private readonly rain: Mesh
  private readonly wet = { value: 0 }
  private readonly pod: {
    mesh: Mesh
    cast: Mesh
    wait: number
    t: number
    x: number
    z: number
    yaw: number
    high: number
  }[] = []
  private readonly q = new Quaternion()
  private readonly rand = rng(12)
  private near = 14

  constructor(stage: Stage) {
    // --- Gulls over every island, and a few that follow ships ---
    const g = new InstancedBufferGeometry()
    const pos: number[] = []
    const col: number[] = []
    const tri = (a: number[], b: number[], c: number[], k: number[]) => {
      pos.push(...a, ...b, ...c)
      for (let i = 0; i < 3; i++) col.push(...k)
    }
    const white = [0.8, 0.82, 0.84]
    const grey = [0.42, 0.45, 0.49]
    const black = [0.03, 0.03, 0.035]
    for (const s of [1, -1]) {
      tri([0, 0, 0.16], [s * 0.42, 0.02, 0.1], [0, 0, -0.1], grey)
      tri([s * 0.42, 0.02, 0.1], [s * 0.4, 0.02, -0.13], [0, 0, -0.1], grey)
      tri([s * 0.42, 0.02, 0.1], [s * 0.88, 0, -0.1], [s * 0.4, 0.02, -0.13], grey)
      tri([s * 0.74, 0, -0.02], [s * 0.92, 0, -0.2], [s * 0.7, 0, -0.115], black)
      tri([0, 0.05, 0.36], [s * 0.065, 0, 0.1], [0, 0.05, -0.34], white)
      tri([0, -0.07, 0.1], [s * 0.065, 0, 0.1], [0, 0.03, 0.36], white)
      tri([0, -0.07, 0.1], [0, 0, -0.34], [s * 0.065, 0, 0.1], white)
      tri([0, 0.01, -0.3], [s * 0.1, 0.01, -0.46], [0, 0.01, -0.44], white)
    }
    g.setAttribute('position', new Float32BufferAttribute(pos, 3))
    g.setAttribute('wing', new Float32BufferAttribute(col, 3))
    const home = new Float32Array(GULLS * 4)
    for (let k = 0; k < GULLS; k++) {
      const i = ISLANDS[k % ISLANDS.length]
      const a = this.rand() * 6.28
      const r = i.r * (0.6 + this.rand() * 0.8)
      home.set(
        [i.x + Math.sin(a) * r, 13 + this.rand() * 24, i.z + Math.cos(a) * r, this.rand()],
        k * 4,
      )
    }
    this.homes = new InstancedBufferAttribute(home, 4)
    g.setAttribute('home', this.homes)
    g.instanceCount = GULLS
    const gulls = new Mesh(
      g,
      new ShaderMaterial({
        uniforms: { ...U },
        vertexShader: GULL_V,
        fragmentShader: GULL_F,
        side: 2,
      }),
    )
    gulls.frustumCulled = false
    stage.add(gulls)

    // --- Rain ---
    const r = new InstancedBufferGeometry()
    r.setAttribute(
      'position',
      new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
    )
    r.setIndex([0, 1, 2, 0, 2, 3])
    const drops = new Float32Array(2600 * 4)
    for (let k = 0; k < drops.length; k++) drops[k] = this.rand()
    r.setAttribute('home', new InstancedBufferAttribute(drops, 4))
    this.rain = new Mesh(
      r,
      new ShaderMaterial({
        uniforms: { ...U, uWetness: this.wet },
        vertexShader: RAIN_V,
        fragmentShader:
          'precision highp float; varying float vA; uniform float uWetness; uniform vec3 uHorizon, uZenith; void main() { float a = vA * uWetness * .34; gl_FragColor = vec4((uHorizon + uZenith) * 1.5 * a, a); }',
        transparent: true,
        premultipliedAlpha: true,
        depthTest: false,
        depthWrite: false,
        side: 2,
        blending: 5,
        blendSrc: 201,
        blendDst: 205,
      }),
    )
    this.rain.frustumCulled = false
    stage.spray.scene.add(this.rain)

    // --- Dolphins ---
    const shape = dolphin()
    const skin = new ShaderMaterial({
      uniforms: { ...U },
      vertexShader: SKIN_V,
      fragmentShader: SKIN_F,
      side: 2,
    })
    const dark = castMaterial()
    for (let k = 0; k < 4; k++) {
      const o = {
        mesh: new Mesh(shape, skin),
        cast: new Mesh(shape, dark),
        wait: 2 + k * 0.55,
        t: -1,
        x: 0,
        z: 0,
        yaw: 0,
        high: 1,
      }
      for (const m of [o.mesh, o.cast]) m.frustumCulled = false
      o.mesh.visible = o.cast.visible = false
      stage.add(o.mesh, o.cast)
      this.pod.push(o)
    }
  }
  private readonly homes: InstancedBufferAttribute

  update(
    dt: number,
    sea: Sea,
    ship: { x: number; z: number; yaw: number; speed: number },
    deep: number,
    storm: number,
    puffs: Puffs,
  ) {
    this.wet.value = storm
    this.rain.visible = storm > 0.03
    // The last few gulls keep the ship company.
    for (let k = GULLS - 6; k < GULLS; k++) {
      this.homes.setX(k, ship.x + Math.sin(ship.yaw + k) * 9)
      this.homes.setZ(k, ship.z + Math.cos(ship.yaw + k) * 9)
      this.homes.setY(k, 17 + (k % 5) * 2.4)
    }
    this.homes.needsUpdate = true
    this.near -= dt
    if (this.near < 0) {
      this.near = 24 + this.rand() * 26
      // A pod comes alongside a ship under way in deep, quiet water.
      if (ship.speed > 5 && deep > 16 && storm < 0.2) {
        const side = this.rand() < 0.5 ? 1 : -1
        this.pod.forEach((o, k) => {
          o.wait = k * 0.5 + this.rand() * 0.3
          o.t = -1
          o.high = 4 + k * -0
          o.yaw = side * (9 + k * 2.6)
        })
        this.left = 5
      }
    }
    for (const [k, o] of this.pod.entries()) {
      if (o.t < 0) {
        o.mesh.visible = o.cast.visible = false
        if (this.left <= 0 || ship.speed < 3) continue
        o.wait -= dt
        if (o.wait > 0) continue
        o.t = 0
        o.wait = 1.1 + this.rand() * 0.9
        if (k === 0) this.left--
        const on = 6 + this.rand() * 9
        const [s, c] = [Math.sin(ship.yaw), Math.cos(ship.yaw)]
        o.x = ship.x + o.yaw * c + on * s
        o.z = ship.z - o.yaw * s + on * c
        puffs.splash(o.x, sea.height(o.x, o.z), o.z, 0.32)
      }
      o.t += dt
      const v = Math.max(7, ship.speed + 1.5)
      const [s, c] = [Math.sin(ship.yaw), Math.cos(ship.yaw)]
      const [x, z] = [o.x + s * v * o.t, o.z + c * v * o.t]
      const y = sea.height(x, z) - 0.7 + 5.6 * o.t - 4.9 * o.t * o.t
      const pitch = -Math.atan2(5.6 - 9.8 * o.t, v)
      o.mesh.visible = o.cast.visible = true
      this.q.setFromAxisAngle(X, pitch).premultiply(new Quaternion().setFromAxisAngle(Y, ship.yaw))
      for (const m of [o.mesh, o.cast]) {
        m.position.set(x, y, z)
        m.quaternion.copy(this.q)
      }
      if (o.t > 1.22) {
        puffs.splash(x, sea.height(x, z), z, 0.4)
        o.t = -1
      }
    }
  }
  private left = 0
}
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)

/** A smooth body of rings, with fins and a level tail. */
function dolphin() {
  const pos: number[] = []
  const index: number[] = []
  const rings = [
    [1.12, 0.02, 0.02],
    [1, 0.05, 0.0],
    [0.86, 0.075, 0.0],
    [0.78, 0.15, 0.03],
    [0.55, 0.23, 0.03],
    [0.2, 0.27, 0.02],
    [-0.2, 0.25, 0.02],
    [-0.6, 0.16, 0.03],
    [-0.95, 0.075, 0.04],
    [-1.12, 0.04, 0.04],
  ]
  const S = 14
  rings.forEach(([z, r, y]) => {
    for (let k = 0; k < S; k++) {
      const a = (k / S) * Math.PI * 2
      pos.push(Math.sin(a) * r * 0.86, y + Math.cos(a) * r, z)
    }
  })
  for (let j = 0; j + 1 < rings.length; j++)
    for (let k = 0; k < S; k++) {
      const n = (k + 1) % S
      const [a, b, c, d] = [j * S + k, j * S + n, (j + 1) * S + k, (j + 1) * S + n]
      index.push(a, c, b, b, c, d)
    }
  const fin = (...p: number[][]) => {
    const i = pos.length / 3
    for (const q of p) pos.push(...q)
    for (let k = 1; k + 1 < p.length; k++) index.push(i, i + k, i + k + 1)
  }
  fin([0, 0.24, 0.16], [0, 0.55, -0.2], [0, 0.46, -0.24], [0, 0.24, -0.2])
  for (const s of [1, -1]) {
    fin(
      [s * 0.18, -0.08, 0.5],
      [s * 0.52, -0.26, 0.18],
      [s * 0.44, -0.24, 0.1],
      [s * 0.18, -0.1, 0.26],
    )
    fin([0, 0.04, -1.02], [s * 0.42, 0.04, -1.34], [s * 0.3, 0.04, -1.36], [0, 0.04, -1.22])
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}
const SKIN_V =
  'varying vec3 vPos, vNor, vObj; void main() { vObj = position; vec4 p = modelMatrix * vec4(position, 1.); vPos = p.xyz; vNor = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * p; }'
const SKIN_F = /* glsl */ `
precision highp float;
varying vec3 vPos, vNor, vObj;
uniform vec3 uCam;
uniform vec4 uClip;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  Surf s;
  s.n = normalize(vNor); vec3 v = normalize(uCam - vPos);
  if (dot(s.n, v) < 0.) s.n = -s.n;
  s.albedo = mix(vec3(.42, .43, .42), vec3(.045, .058, .072), smoothstep(-.12, .06, vObj.y + sin(vObj.z * 3.) * .03));
  s.rough = .16; s.metal = 0.; s.ao = 1.; s.thin = 0.; s.through = vec3(1.);
  gl_FragColor = vec4(max(shade(s, vPos, v, hillLight(vPos.xz, vPos.y + 1.)), 0.), 1.);
}`
