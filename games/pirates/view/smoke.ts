import {
  CustomBlending,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
} from 'three'
import { rng } from '../../../engine/core/math'
import { LIGHT, NOISE, SKY } from '../../../engine/render/glsl'
import { U } from '../../../engine/render/uniforms'
import type { Stage } from '../../../engine/stage'
import type { Ball } from '../sim/guns'

const MAX = 2400
/** What a puff is made of */
export const SMOKE = 0
export const WATER = 1
export const FIRE = 2
export const CHIP = 3
export const DUST = 4
const VERT = /* glsl */ `
attribute vec4 birth, fly, look;
uniform vec3 uCam;
uniform float uTime;
varying vec2 vUv;
varying float vAge, vKind, vSeed, vZ;
varying vec3 vPos;
void main() {
  float age = (uTime - birth.w) / fly.w;
  if (age < 0. || age >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float t = age * fly.w, kind = look.z;
  float drag = kind < .5 ? 2.1 : kind < 1.5 ? .5 : kind < 2.5 ? 5. : kind < 3.5 ? .25 : 2.4;
  vec3 p = birth.xyz + fly.xyz * (1. - exp(-drag * t)) / drag;
  // Smoke drifts up and off with the wind, water and splinters fall back
  if (kind < .5) p += vec3(1.1 * t, .5 * t, .7 * t);
  else if (kind > .5 && kind < 1.5) p.y -= 4.6 * t * t;
  else if (kind > 2.5 && kind < 3.5) p.y -= 4.9 * t * t;
  float size = mix(look.x, look.y, kind < 2.5 || kind > 3.5 ? 1. - pow(1. - age, 2.) : 0.);
  vec3 to = normalize(uCam - p), r = normalize(cross(vec3(0., 1., 0.), to)), u = cross(to, r);
  float a = look.w * 6.283 + (look.w - .5) * t * (kind > 2.5 && kind < 3.5 ? 22. : .9);
  if (kind > .5 && kind < 1.5) a = 0.;
  vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy;
  if (kind > .5 && kind < 1.5) q.y *= 1.7;
  if (kind > 2.5 && kind < 3.5) q.x *= .28;
  vPos = p + (r * q.x + u * q.y) * size;
  vUv = position.xy * 2.; vAge = age; vKind = kind; vSeed = look.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
  vZ = gl_Position.w;
}`
const FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying float vAge, vKind, vSeed, vZ;
varying vec3 vPos;
uniform vec3 uCam;
uniform highp sampler2D uDepth;
uniform vec2 uRes, uNear;
${NOISE}
${SKY}
${LIGHT}
void main() {
  float r = length(vUv);
  if (r > 1. && !(vKind > 2.5 && vKind < 3.5)) discard;
  float z = texture2D(uDepth, gl_FragCoord.xy * 2. / uRes).r;
  z = uNear.x * uNear.y / (uNear.y - z * (uNear.y - uNear.x));
  float soft = clamp((z - vZ) / (vKind > 2.5 && vKind < 3.5 ? .05 : .9), 0., 1.);
  if (soft <= 0.) discard;
  vec3 v = normalize(uCam - vPos);
  float a; vec3 c;
  float s = max(dot(-v, uSun), 0.);
  vec3 up = skyLight(vec3(0., 1., 0.));
  if (vKind > 2.5 && vKind < 3.5) { a = 1. - smoothstep(.85, 1., vAge); c = vec3(.16, .09, .045) * (uSunCol * .3 + up); }
  else {
    float n = fbm(vUv * (vKind < .5 ? 1.15 : 1.9) + vSeed * 50. + vAge * .5, 5);
    a = smoothstep(1., .12, r + (n - .5) * 1.25);
    vec3 bump = normalize(vec3(vUv * .85, .7) + (n - .5) * 1.3);
    float lit = clamp(dot(bump, normalize(vec3(dot(uSun, normalize(cross(vec3(0., 1., 0.), v))), uSun.y, .3))) * .5 + .5, 0., 1.);
    if (vKind < .5) {
      a *= pow(1. - vAge, 1.35) * smoothstep(0., .03, vAge) * .8;
      c = vec3(.62, .6, .57) * (uSunCol * (.05 + .2 * lit + .5 * pow(s, 6.)) + up * .75);
      // Still glowing from the powder in the first moments
      c += vec3(3.4, 1.15, .22) * smoothstep(.07, .0, vAge) * (1. - r);
    } else if (vKind < 1.5) {
      a *= pow(1. - vAge, .8) * .85;
      c = vec3(.8, .86, .88) * (uSunCol * (.14 + .16 * lit + .5 * pow(s, 5.)) + up * .9);
    } else if (vKind < 2.5) { a *= 1. - vAge; c = mix(vec3(9., 4.6, 1.1), vec3(5., 1.1, .1), vAge) * (1.2 - r); }
    else { a *= pow(1. - vAge, 1.5) * .6; c = vec3(.62, .5, .33) * (uSunCol * (.1 + .16 * lit) + up * .8); }
  }
  a *= soft * smoothstep(.3, 1.6, vZ);
  gl_FragColor = vec4(min(c, vec3(20.)) * a, a);
}`

/** Powder smoke, water columns, flashes and splinters, drawn at half size with soft edges. */
export class Puffs {
  private readonly birth = new InstancedBufferAttribute(new Float32Array(MAX * 4).fill(-1e6), 4)
  private readonly fly = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
  private readonly look = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
  private next = 0
  private dirty = false
  private readonly balls: InstancedMesh
  private readonly m = new Matrix4()
  private readonly rand = rng(9)

  constructor(stage: Stage) {
    const quad = new PlaneGeometry(1, 1)
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', quad.getAttribute('position'))
    g.setIndex(quad.index)
    for (const [k, a] of [
      ['birth', this.birth],
      ['fly', this.fly],
      ['look', this.look],
    ] as const) {
      a.setUsage(DynamicDrawUsage)
      g.setAttribute(k, a)
    }
    g.instanceCount = MAX
    const mesh = new Mesh(
      g,
      new ShaderMaterial({
        uniforms: { ...U, ...stage.pipe.view },
        vertexShader: VERT,
        fragmentShader: FRAG,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        side: 2,
      }),
    )
    mesh.frustumCulled = false
    stage.spray.scene.add(mesh)
    const iron = new IcosahedronGeometry(0.16, 2)
    this.balls = new InstancedMesh(iron, BALL, 160)
    this.balls.frustumCulled = false
    this.balls.count = 0
    stage.add(this.balls)
  }
  add(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    from: number,
    to: number,
    kind: number,
  ) {
    const k = this.next
    this.birth.setXYZW(k, x, y, z, U.uTime.value)
    this.fly.setXYZW(k, vx, vy, vz, life)
    this.look.setXYZW(k, from, to, kind, this.rand())
    this.next = (k + 1) % MAX
    this.dirty = true
  }
  private wild(s: number) {
    return (this.rand() - 0.5) * 2 * s
  }
  gun(x: number, y: number, z: number, yaw: number) {
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)]
    this.add(x + s * 0.6, y, z + c * 0.6, s * 6, 0.4, c * 6, 0.12, 0.7, 2, FIRE)
    for (let k = 0; k < 7; k++) {
      const v = 5 + k * 3.4 + this.rand() * 3
      this.add(
        x + s * 0.5,
        y,
        z + c * 0.5,
        s * v + this.wild(1.4),
        0.5 + this.wild(0.9),
        c * v + this.wild(1.4),
        2.6 + this.rand() * 2.6,
        0.5,
        3 + this.rand() * 2.6,
        SMOKE,
      )
    }
  }
  splash(x: number, y: number, z: number, size = 1) {
    for (let k = 0; k < 9; k++)
      this.add(
        x + this.wild(0.5),
        y,
        z + this.wild(0.5),
        this.wild(1.1) * size,
        (6 + k * 1.05) * Math.sqrt(size),
        this.wild(1.1) * size,
        1.15 + this.rand() * 0.75,
        0.5 * size,
        (1.3 + this.rand()) * size,
        WATER,
      )
  }
  crack(x: number, y: number, z: number) {
    for (let k = 0; k < 14; k++)
      this.add(
        x,
        y,
        z,
        this.wild(6),
        1 + this.rand() * 7,
        this.wild(6),
        1.2 + this.rand(),
        0.28 + this.rand() * 0.4,
        0.3,
        CHIP,
      )
    for (let k = 0; k < 4; k++)
      this.add(
        x,
        y,
        z,
        this.wild(2),
        this.rand() * 2,
        this.wild(2),
        1.2 + this.rand(),
        0.4,
        2.2,
        DUST,
      )
  }
  dust(x: number, y: number, z: number, n = 3, size = 1) {
    for (let k = 0; k < n; k++)
      this.add(
        x + this.wild(0.2),
        y + 0.1,
        z + this.wild(0.2),
        this.wild(1.2),
        0.5 + this.rand(),
        this.wild(1.2),
        0.7 + this.rand() * 0.6,
        0.15,
        0.9 * size,
        DUST,
      )
  }
  burn(x: number, y: number, z: number) {
    this.add(
      x + this.wild(0.6),
      y,
      z + this.wild(0.6),
      0,
      1.6 + this.rand(),
      0,
      3.6,
      0.7,
      4.5,
      SMOKE,
    )
  }
  show(balls: readonly Ball[]) {
    if (this.dirty) {
      for (const a of [this.birth, this.fly, this.look]) a.needsUpdate = true
      this.dirty = false
    }
    this.balls.count = Math.min(160, balls.length)
    for (let k = 0; k < this.balls.count; k++)
      this.balls.setMatrixAt(k, this.m.makeTranslation(balls[k].x, balls[k].y, balls[k].z))
    this.balls.instanceMatrix.needsUpdate = true
  }
  clear() {
    this.birth.array.fill(-1e6)
    this.dirty = true
  }
}
const BALL = new ShaderMaterial({
  uniforms: { ...U },
  vertexShader:
    'varying vec3 vN; void main() { vN = normal; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.); }',
  fragmentShader: `precision highp float; varying vec3 vN; uniform vec3 uSun, uSunCol, uZenith;
    void main() { gl_FragColor = vec4(vec3(.02) * (uSunCol * max(dot(normalize(vN), uSun), 0.) + uZenith), 0.); }`,
})
