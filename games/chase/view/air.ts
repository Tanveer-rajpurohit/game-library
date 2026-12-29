import {
  AdditiveBlending,
  BufferGeometry,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three'
import { rng } from '../../../engine/core/math'
import { U } from '../../../engine/render/uniforms'
import type { Stage } from '../../../engine/stage'
import type { CityId } from '../sim/city'
import { hex } from './bricks'

const RAIN_V = /* glsl */ `
attribute vec3 seed;
uniform float uTime;
uniform vec3 uCam, uDrift;
varying float vA, vU;
void main() {
  // A box of rain that goes where the camera goes
  vec3 box = vec3(26., 18., 26.);
  float fast = 13. + seed.y * 5.;
  vec3 p = seed * box;
  p.y -= uTime * fast;
  p.xz += vec2(.7, .35) * uTime * 1.6;
  p = mod(p - uCam, box) - box * .5 + uCam;
  vec3 dir = normalize(vec3(1.1, -fast, .55) - uDrift * .55);
  vec3 to = normalize(p - uCam);
  vec3 side = normalize(cross(dir, to));
  float d = distance(p, uCam);
  p += dir * position.y * .5 + side * position.x * (.004 + d * .0007);
  vA = smoothstep(.6, 2.2, d) * smoothstep(13., 8., d); vU = position.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`
const RAIN_F = /* glsl */ `
precision highp float;
varying float vA, vU;
uniform vec3 uTint;
void main() { gl_FragColor = vec4(uTint * vA * (1. - vU * vU), 0.); }`

const FLY_V = /* glsl */ `
attribute vec4 home;
attribute vec4 way;
attribute vec3 paint;
uniform float uTime, uKind;
varying vec3 vCol, vPos;
varying float vFar;
void main() {
  float t = uTime * way.w + way.x * 40.;
  vec3 c = home.xyz, p = position * home.w;
  vCol = paint;
  if (uKind < .5) {
    // Kites: tug, drift, tug again. The tail follows.
    c += vec3(sin(t * .31) * 5. + sin(t * .9) * 1.4, sin(t * .43 + 1.) * 3. + max(0., sin(t * .23)) * 4., cos(t * .27) * 5.);
    float a = sin(t * .7) * .5 + sin(t * 1.9) * .18;
    p.x += position.y < -.72 ? sin(t * 5. + position.y * 5.) * .1 * (-position.y - .7) : 0.;
    p = vec3(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a), p.z);
    vCol = position.y < -.72 ? paint * .8 : mix(paint, vec3(.95, .75, .3), step(.0, position.x) * .4);
  } else {
    // Birds wheel round together
    float a = t * .32 + way.y;
    vec3 r = vec3(sin(a) * way.z, sin(t * .5 + way.y) * 1.5, cos(a) * way.z);
    c += r;
    float flap = sin(uTime * 13. + way.y * 9.) * step(.25, fract(uTime * .11 + way.y));
    p.y += abs(position.x) * flap * .8 * home.w;
    float h = a + 1.5708;
    p = vec3(p.x * cos(h) + p.z * sin(h), p.y, p.z * cos(h) - p.x * sin(h));
  }
  vec3 w = c + p;
  if (uKind < .5) {
    // Turned to whoever looks
    vec3 z = normalize(cameraPosition - c), x = normalize(cross(vec3(0., 1., 0.), z)), y = cross(z, x);
    w = c + x * p.x + y * p.y + z * p.z;
  }
  vPos = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
}`
const FLY_F = /* glsl */ `
precision highp float;
varying vec3 vCol, vPos;
uniform vec3 uSunCol;
void main() { gl_FragColor = vec4(vCol * (.35 + uSunCol * .16), 1.); }`

function many(
  shape: BufferGeometry,
  n: number,
  seed: number,
  make: (r: () => number, k: number) => { home: number[]; way: number[]; paint: readonly number[] },
) {
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', shape.getAttribute('position'))
  g.setIndex(shape.index)
  const rand = rng(seed)
  const all = Array.from({ length: n }, (_, k) => make(rand, k))
  g.setAttribute(
    'home',
    new InstancedBufferAttribute(new Float32Array(all.flatMap((o) => o.home)), 4),
  )
  g.setAttribute(
    'way',
    new InstancedBufferAttribute(new Float32Array(all.flatMap((o) => o.way)), 4),
  )
  g.setAttribute(
    'paint',
    new InstancedBufferAttribute(new Float32Array(all.flatMap((o) => [...o.paint])), 3),
  )
  g.instanceCount = n
  return g
}
const plain = (pos: number[], index: number[]) => {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  return g
}
const kite = () => {
  const pos = [0, 0.75, 0, -0.62, 0.05, 0, 0, 0.05, 0, 0.62, 0.05, 0, 0, -0.7, 0]
  const index = [0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 3]
  // Tail in short pieces
  for (let k = 0; k < 9; k++) {
    const y = -0.73 - k * 0.22
    const i = pos.length / 3
    const w = k % 2 ? 0.03 : 0.1
    pos.push(-w, y, 0, w, y, 0, w, y - 0.2, 0, -w, y - 0.2, 0)
    index.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  return plain(pos, index)
}
const bird = () =>
  plain(
    [
      0, 0, 0.55, -0.11, 0.02, 0, 0.11, 0.02, 0, 0, 0, -0.45, -0.95, 0.02, -0.22, 0.95, 0.02, -0.22,
      0, 0.02, 0.22,
    ],
    [0, 1, 2, 1, 3, 2, 6, 4, 1, 6, 2, 5],
  )

/** What moves in the air over each town: kites, birds, or rain. */
export class Air {
  private readonly stage: Stage
  private readonly list: Mesh[] = []
  private readonly rain: Mesh | null = null
  private readonly drift = new Vector3()

  constructor(stage: Stage, id: CityId, top: (x: number, z: number) => number) {
    this.stage = stage
    const add = (g: BufferGeometry, kind: number) => {
      const m = new Mesh(
        g,
        new ShaderMaterial({
          uniforms: { uTime: U.uTime, uSunCol: U.uSunCol, uKind: { value: kind } },
          vertexShader: FLY_V,
          fragmentShader: FLY_F,
          side: 2,
        }),
      )
      m.frustumCulled = false
      this.list.push(m)
      stage.add(m)
    }
    if (id === 'delhi') {
      const c = ['#e8361e', '#f4a30c', '#d81b72', '#0f8f86', '#7b2fa8', '#2a6fd0'].map(hex)
      add(
        many(kite(), 46, 4, (r, k) => {
          const a = r() * 6.28
          const d = 25 + r() * 190
          const [x, z] = [Math.sin(a) * d, Math.cos(a) * d]
          return {
            home: [x, 24 + r() * 42, z, 1.7 + r() * 1.8],
            way: [r(), 0, 0, 0.8 + r() * 0.6],
            paint: c[k % 6],
          }
        }),
        0,
      )
    }
    if (id !== 'neon') {
      const white = id === 'hill'
      add(
        many(bird(), white ? 26 : 54, 9, (r, k) => {
          const flock = Math.floor(k / (white ? 5 : 11))
          const f = rng(flock + 60)
          const [x, z] = [(f() - 0.5) * 150, (f() - 0.5) * 150]
          return {
            home: [
              x + r() * 4,
              top(x, z) + 9 + f() * 10 + r() * 3,
              z + r() * 4,
              white ? 0.8 : 0.42,
            ],
            way: [f(), r() * 0.9 + f() * 6, 14 + f() * 12, white ? 0.75 : 1.6],
            paint: white ? hex('#fdf6ea') : hex('#5d5f69'),
          }
        }),
        1,
      )
    } else {
      const g = new InstancedBufferGeometry()
      g.setAttribute(
        'position',
        new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
      )
      g.setIndex([0, 1, 2, 0, 2, 3])
      const n = 3600
      const r = rng(3)
      g.setAttribute(
        'seed',
        new InstancedBufferAttribute(new Float32Array(Array.from({ length: n * 3 }, () => r())), 3),
      )
      g.instanceCount = n
      this.rain = new Mesh(
        g,
        new ShaderMaterial({
          uniforms: {
            uTime: U.uTime,
            uCam: U.uCam,
            uDrift: { value: this.drift },
            uTint: { value: new Vector3(0.1, 0.09, 0.13) },
          },
          vertexShader: RAIN_V,
          fragmentShader: RAIN_F,
          transparent: true,
          blending: AdditiveBlending,
          depthTest: false,
          depthWrite: false,
          side: 2,
        }),
      )
      this.rain.frustumCulled = false
      stage.spray.scene.add(this.rain)
    }
  }
  /** Rain slants by how fast the camera runs into it. */
  update(vx: number, vz: number) {
    this.drift.set(vx, 0, vz)
  }
  dispose() {
    for (const m of this.list) {
      this.stage.remove(m)
      m.geometry.dispose()
      ;(m.material as ShaderMaterial).dispose()
    }
    if (this.rain) {
      this.stage.spray.scene.remove(this.rain)
      this.rain.geometry.dispose()
      ;(this.rain.material as ShaderMaterial).dispose()
    }
  }
}
