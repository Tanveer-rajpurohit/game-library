import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoColorSpace,
  Quaternion,
  ShaderMaterial,
  Texture,
  Vector3,
  Vector4,
} from 'three'
import { LIGHT, NOISE, SHADOW, SKY } from '../render/glsl'
import { U } from '../render/uniforms'
import { HEIGHT, HILLSHADE } from '../world/terrain'

export const BONES = [
  'Pelvis',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'L Clavicle',
  'L UpperArm',
  'L Forearm',
  'L Hand',
  'L Finger0',
  'L Finger2',
  'L Finger21',
  'R Clavicle',
  'R UpperArm',
  'R Forearm',
  'R Hand',
  'R Finger0',
  'R Finger2',
  'R Finger21',
  'L Thigh',
  'L Calf',
  'L Foot',
  'L Toe0',
  'R Thigh',
  'R Calf',
  'R Foot',
  'R Toe0',
] as const
export type Bone = (typeof BONES)[number]
const MOST = 32

export interface Body {
  name: string
  bones: string[]
  parents: number[]
  /** Where each joint is when standing */
  rest: Vector3[]
  height: number
  geometry: BufferGeometry
  colour: Texture
  normal: Texture
  pictures: number
}

const unzip = async (url: string) => {
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`Could not load ${url} (${res.status})`)
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}
/** Reads numbers written as differences by blender/people.py. */
function reader(raw: ArrayBuffer) {
  const bytes = new Uint8Array(raw)
  const n = new DataView(raw).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + n)))
  let at = 4 + n
  return {
    head,
    wide(out: Uint16Array | Int16Array, from: number, step: number, count: number) {
      let v = 0
      for (let k = 0; k < count; k++) {
        const z = bytes[at + k] | (bytes[at + count + k] << 8)
        v = (v + ((z >>> 1) ^ -(z & 1))) & 65535
        out[from + k * step] = v
      }
      at += count * 2
    },
    narrow(out: Uint8Array | Int8Array, from: number, step: number, count: number) {
      let v = 0
      for (let k = 0; k < count; k++) {
        v = (v + bytes[at + k]) & 255
        out[from + k * step] = v
      }
      at += count
    },
  }
}
async function picture(url: string) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`)
  const t = new Texture(
    await createImageBitmap(await res.blob(), {
      imageOrientation: 'flipY',
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    }),
  )
  t.flipY = false
  t.colorSpace = NoColorSpace
  t.wrapS = t.wrapT = ClampToEdgeWrapping
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

export async function loadBody(url: string, colour: string, normal: string): Promise<Body> {
  const [raw, c, n] = await Promise.all([unzip(url), picture(colour), picture(normal)])
  const r = reader(raw)
  const h = r.head
  const count: number = h.corners
  const packed = new Uint16Array(count * 3)
  for (let k = 0; k < 3; k++) r.wide(packed, k, 3, count)
  const nor = new Int8Array(count * 4)
  for (let k = 0; k < 3; k++) r.narrow(nor, k, 4, count)
  const uv = new Uint16Array(count * 2)
  for (let k = 0; k < 2; k++) r.wide(uv, k, 2, count)
  const bone = new Uint8Array(count * 4)
  for (let k = 0; k < 4; k++) r.narrow(bone, k, 4, count)
  const weight = new Uint8Array(count * 4)
  for (let k = 0; k < 4; k++) r.narrow(weight, k, 4, count)
  const index = new Uint16Array(h.index)
  r.wide(index, 0, 1, h.index)
  const pos = new Float32Array(count * 3)
  for (let k = 0; k < pos.length; k++) pos[k] = (packed[k] / 65535) * h.size + h.base[k % 3]
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setAttribute('normal', new BufferAttribute(nor, 4, true))
  g.setAttribute('uv', new BufferAttribute(uv, 2, true))
  g.setAttribute('bone', new BufferAttribute(bone, 4))
  g.setAttribute('weight', new BufferAttribute(weight, 4, true))
  g.setIndex(new BufferAttribute(index, 1))
  return {
    name: h.name,
    bones: h.bones,
    parents: h.parents,
    rest: h.rest.map((v: [number, number, number]) => new Vector3(...v)),
    height: h.height,
    geometry: g,
    colour: c,
    normal: n,
    pictures: h.pictures,
  }
}

/** Captured motion: how far each bone is turned from standing, fits any person. */
export interface Clip {
  frames: number
  rate: number
  hip: number
  turns: Int16Array
  hips: Int16Array
}
export async function loadClip(url: string): Promise<Clip> {
  const r = reader(await unzip(url))
  const { frames, rate, hip } = r.head
  const turns = new Int16Array(frames * BONES.length * 4)
  for (let b = 0; b < BONES.length; b++) {
    for (let c = 0; c < 4; c++) r.wide(turns, b * 4 + c, BONES.length * 4, frames)
  }
  const hips = new Int16Array(frames * 3)
  for (let c = 0; c < 3; c++) r.wide(hips, c, 3, frames)
  return { frames, rate, hip, turns, hips }
}

const SKIN = /* glsl */ `
attribute vec4 bone, weight;
uniform vec4 uBones[${MOST * 3}];
mat4 boneAt(float k) {
  int i = int(k + .5) * 3;
  vec4 a = uBones[i], b = uBones[i + 1], c = uBones[i + 2];
  return mat4(a.x, b.x, c.x, 0., a.y, b.y, c.y, 0., a.z, b.z, c.z, 0., a.w, b.w, c.w, 1.);
}
mat4 skin() { return boneAt(bone.x) * weight.x + boneAt(bone.y) * weight.y + boneAt(bone.z) * weight.z + boneAt(bone.w) * weight.w; }
`
const VERT = /* glsl */ `
${SKIN}
varying vec3 vPos, vNor, vRest;
varying vec2 vUv;
uniform vec4 uHat;
void main() {
  mat4 m = skin();
  vec3 at = position;
  if (uHat.w > .5) {
    // Hair is pressed flat under a helmet.
    vec3 d = (at - uHat.xyz - vec3(0., .108, .012)) / vec3(.098, .115, .125);
    float l = length(d);
    at = mix(at, at - d * vec3(.098, .115, .125) * max(0., 1. - .94 / max(l, .01)), smoothstep(.0, .2, d.y));
  }
  vec4 p = m * vec4(at, 1.);
  vPos = p.xyz; vRest = position;
  vNor = mat3(m) * normal;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * p;
}`
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vPos, vNor, vRest;
varying vec2 vUv;
uniform vec3 uCam, uTintTop, uTintLow;
uniform vec4 uClip;
uniform sampler2D uSkin, uBump;
uniform float uWater, uWetness, uPics, uFade, uTintAt, uFur;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  if (uFade < .99 && ign(gl_FragCoord.xy) > uFade) discard;
  vec4 t = texture2D(uSkin, vUv);
  float hair = step(2., vUv.x * uPics) * step(2.5, uPics);
  if (hair > .5) { float a = clamp((t.a - .4) / max(fwidth(t.a), .05) + .5, 0., 1.); if (a < .4) discard; }
  vec3 n = normalize(vNor), v = normalize(uCam - vPos);
  if (!gl_FrontFacing) n = -n;
  // Fold and pore detail, using how the picture lies on the body
  vec3 dx = dFdx(vPos), dy = dFdy(vPos);
  vec2 ux = dFdx(vUv), uy = dFdy(vUv);
  vec3 b = texture2D(uBump, vUv).xyz * 2. - 1.;
  vec3 px = cross(dy, n), py = cross(n, dx);
  vec3 T = px * ux.x + py * uy.x, B = px * ux.y + py * uy.y;
  float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  if (uFur < .5) n = normalize(T * k * b.x + B * k * b.y + n * max(b.z, .3));
  Surf s;
  s.albedo = pow(t.rgb, vec3(2.2));
  float head = step(1., vUv.x * uPics) * step(1.5, uPics) * (1. - hair);
  // Recoloured clothes keep their folds and shading
  if (uTintAt > 0. && head < .5 && hair < .5) {
    float l = dot(s.albedo, vec3(.3, .59, .11));
    float red = s.albedo.r / max(l, .002);
    float cloth = 1. - smoothstep(1.35, 1.75, red) * smoothstep(.04, .12, l) * step(s.albedo.b, s.albedo.r * .62);
    vec3 want = vRest.y > uTintAt ? uTintTop : uTintLow;
    if (want.r >= 0.) s.albedo = mix(s.albedo, want * clamp(l * 3.2 + .16, 0., 1.7), cloth);
  }
  s.metal = 0.; s.n = n; s.rough = mix(.82, .5, head); s.ao = 1.;
  s.thin = mix(.12, .42, head); s.through = mix(vec3(1.), vec3(1.25, .55, .38), head);
  if (uFur > .5) { s.rough = .9; s.thin = .25; }
  float above = vPos.y - heightAt(vPos.xz);
  s.ao = mix(.5, 1., smoothstep(.0, .55, above)) * mix(.62, 1., smoothstep(-.9, .5, n.y));
  s.albedo *= mix(1., .62, uWetness * (1. - head * .6)); s.rough = mix(s.rough, .35, uWetness * .7);
  float sun = hillLight(vPos.xz, above);
  if (sun > 0.) sun *= sunShadow(vPos, n, distance(vPos, uCam), ign(gl_FragCoord.xy), 10);
  gl_FragColor = vec4(max(shade(s, vPos, v, sun), 0.), 0.);
}`
const CAST = /* glsl */ `
${SKIN}
void main() { gl_Position = projectionMatrix * viewMatrix * skin() * vec4(position, 1.); }`

const q1 = new Quaternion()
const q2 = new Quaternion()
const v1 = new Vector3()
const v2 = new Vector3()
const v3 = new Vector3()
const v4 = new Vector3()

/** A pose: every bone's turn from standing, and where the hips are. Root space: z forward, x left. */
export class Pose {
  readonly turn: Quaternion[]
  readonly hips = new Vector3()
  readonly at: Vector3[]
  readonly body: Body
  private readonly map = new Map<string, number>()

  constructor(body: Body) {
    this.body = body
    this.turn = body.bones.map(() => new Quaternion())
    this.at = body.rest.map((v) => v.clone())
    body.bones.forEach((b, k) => {
      this.map.set(b, k)
    })
    this.hips.copy(body.rest[0])
  }
  id(b: string) {
    return this.map.get(b)!
  }
  /** Turn a bone and everything after it that has not been set yet. */
  set(b: string, q: Quaternion) {
    this.turn[this.id(b)].copy(q)
  }
  /** Yaw, pitch (nose down), roll (left side up), applied in that order */
  static euler(out: Quaternion, yaw: number, pitch: number, roll: number) {
    q1.setFromAxisAngle(v1.set(0, 1, 0), yaw)
    q2.setFromAxisAngle(v1.set(1, 0, 0), pitch)
    out.copy(q1).multiply(q2)
    q2.setFromAxisAngle(v1.set(0, 0, 1), roll)
    return out.multiply(q2)
  }
  /** Joint positions from hips and turns, parents first. */
  place() {
    const { rest, parents } = this.body
    for (let k = 0; k < rest.length; k++) {
      const p = parents[k]
      if (p < 0) this.at[k].copy(this.hips)
      else this.at[k].copy(rest[k]).sub(rest[p]).applyQuaternion(this.turn[p]).add(this.at[p])
    }
  }
  /** Bends two bones so the end reaches `to`, with the joint pushed towards `pole`. */
  reach(a: string, b: string, end: string, to: Vector3, pole: Vector3) {
    const { rest } = this.body
    const [i, j, k] = [this.id(a), this.id(b), this.id(end)]
    this.place()
    const from = this.at[i]
    const l1 = rest[j].distanceTo(rest[i])
    const l2 = rest[k].distanceTo(rest[j])
    const d = v1.copy(to).sub(from)
    const l = Math.min(Math.max(d.length(), 0.05), (l1 + l2) * 0.999)
    d.normalize()
    // Side of the triangle the knee or elbow sits on
    const c = (l1 * l1 + l * l - l2 * l2) / (2 * l1 * l)
    const h = Math.sqrt(Math.max(0, 1 - c * c)) * l1
    const out = v2.copy(pole).addScaledVector(d, -pole.dot(d)).normalize()
    const joint = v3
      .copy(from)
      .addScaledVector(d, c * l1)
      .addScaledVector(out, h)
    const tip = v4.copy(from).addScaledVector(d, l)
    this.aim(i, j, from, joint, out)
    this.aim(j, k, joint, tip, out)
    this.turn[k].copy(this.turn[j])
    return this
  }
  /** Closes a hand: 0 is flat, about 0.45 is relaxed, 1 is a fist. `bend` drops the wrist, `twist` rolls it. */
  grip(s: 'L' | 'R', amount: number, bend = 0, twist = 0) {
    const { rest } = this.body
    const [w, th, f1, f2] = ['Hand', 'Finger0', 'Finger2', 'Finger21'].map((n) =>
      this.id(`${s} ${n}`),
    )
    const along = v1.copy(rest[f2]).sub(rest[f1]).normalize()
    // Fingers fold about the line across the palm, which points to the thumb side.
    const across = v2.copy(rest[th]).sub(rest[w])
    across.addScaledVector(along, -across.dot(along)).normalize()
    const way = s === 'L' ? -1 : 1
    const hand = this.turn[w]
    hand
      .multiply(q1.setFromAxisAngle(along, twist * way))
      .multiply(q1.setFromAxisAngle(across, bend * way))
    this.turn[f1].copy(hand).multiply(q1.setFromAxisAngle(across, way * amount * 1.25))
    this.turn[f2].copy(hand).multiply(q1.setFromAxisAngle(across, way * amount * 2.7))
    this.turn[th]
      .copy(hand)
      .multiply(q1.setFromAxisAngle(across, way * amount * 0.35))
      .multiply(q2.setFromAxisAngle(along, way * amount * -0.5))
  }
  /** Turns bone i so that the way to its child points from one place to the other; `side` keeps it from twisting. */
  private aim(i: number, j: number, from: Vector3, to: Vector3, side: Vector3) {
    const { rest } = this.body
    const y0 = new Vector3().copy(rest[j]).sub(rest[i]).normalize()
    const y1 = new Vector3().copy(to).sub(from).normalize()
    // In the standing pose knees bend forwards and elbows back.
    const f0 = new Vector3(
      0,
      0,
      this.body.bones[i].includes('Thigh') || this.body.bones[i].includes('Calf') ? 1 : -1,
    )
    basis(y0, f0, q1)
    basis(y1, side, q2)
    this.turn[i].copy(q2).multiply(q1.invert())
  }
  /** Eases from one pose to another. */
  mix(o: Pose, t: number) {
    for (let k = 0; k < this.turn.length; k++) this.turn[k].slerp(o.turn[k], t)
    this.hips.lerp(o.hips, t)
  }
  copy(o: Pose) {
    for (let k = 0; k < this.turn.length; k++) this.turn[k].copy(o.turn[k])
    this.hips.copy(o.hips)
    return this
  }
  /** Reads a captured frame. Hips keep the clip's height, scaled to this person. */
  play(c: Clip, time: number, loop = true) {
    const f = time * c.rate
    const a = loop ? Math.floor(f) % c.frames : Math.min(c.frames - 1, Math.floor(f))
    const b = loop ? (a + 1) % c.frames : Math.min(c.frames - 1, a + 1)
    const t = f - Math.floor(f)
    const n = BONES.length * 4
    for (let k = 0; k < BONES.length; k++) {
      const i = a * n + k * 4
      const j = b * n + k * 4
      q1.set(c.turns[i], c.turns[i + 1], c.turns[i + 2], c.turns[i + 3]).normalize()
      q2.set(c.turns[j], c.turns[j + 1], c.turns[j + 2], c.turns[j + 3]).normalize()
      this.turn[k].copy(q1).slerp(q2, t)
    }
    const scale = this.body.rest[0].y / (c.hip + 0.085)
    const h = (q: number) =>
      (c.hips[a * 3 + q] + (c.hips[b * 3 + q] - c.hips[a * 3 + q]) * t) / 4000
    this.hips.set(h(0) * scale, (h(1) + 0.085) * scale, h(2) * scale)
    return this
  }
}
const bx = new Vector3()
const bz = new Vector3()
/** The turn that takes the y axis to `y` with z as close to `z` as it can be. */
function basis(y: Vector3, z: Vector3, out: Quaternion) {
  bx.copy(y).cross(z).normalize()
  bz.copy(bx).cross(y).normalize()
  // Rotation matrix with columns x, y, z
  const [a, b, c] = [bx, y, bz]
  const tr = a.x + b.y + c.z
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1)
    out.set((b.z - c.y) * s, (c.x - a.z) * s, (a.y - b.x) * s, 0.25 / s)
  } else if (a.x > b.y && a.x > c.z) {
    const s = 2 * Math.sqrt(1 + a.x - b.y - c.z)
    out.set(0.25 * s, (b.x + a.y) / s, (c.x + a.z) / s, (b.z - c.y) / s)
  } else if (b.y > c.z) {
    const s = 2 * Math.sqrt(1 + b.y - a.x - c.z)
    out.set((b.x + a.y) / s, 0.25 * s, (c.y + b.z) / s, (c.x - a.z) / s)
  } else {
    const s = 2 * Math.sqrt(1 + c.z - a.x - b.y)
    out.set((c.x + a.z) / s, (c.y + b.z) / s, 0.25 * s, (a.y - b.x) / s)
  }
  return out.normalize()
}

export interface Dress {
  top?: readonly [number, number, number]
  low?: readonly [number, number, number]
}
/** One person or animal on screen. */
export class Person {
  readonly mesh: Mesh
  readonly cast: Mesh
  readonly pose: Pose
  readonly body: Body
  readonly uniforms
  private readonly bones = Array.from({ length: MOST * 3 }, () => new Vector4(1, 0, 0, 0))
  /** World turn and place of each bone after `show` */
  readonly worldTurn: Quaternion[]
  readonly worldAt: Vector3[]

  constructor(body: Body, fur = false) {
    this.body = body
    this.pose = new Pose(body)
    this.worldTurn = body.bones.map(() => new Quaternion())
    this.worldAt = body.bones.map(() => new Vector3())
    this.uniforms = {
      ...U,
      uBones: { value: this.bones },
      uSkin: { value: body.colour },
      uBump: { value: body.normal },
      uPics: { value: body.pictures },
      uWetness: { value: 0 },
      uFade: { value: 1 },
      uFur: { value: fur ? 1 : 0 },
      /** Head joint, and 1 when a helmet is on */
      uHat: { value: new Vector4(0, 0, 0, 0) },
      uTintAt: { value: 0 },
      uTintTop: { value: new Vector3(-1, 0, 0) },
      uTintLow: { value: new Vector3(-1, 0, 0) },
    }
    this.mesh = new Mesh(
      body.geometry,
      new ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERT,
        fragmentShader: FRAG,
        side: 2,
      }),
    )
    this.cast = new Mesh(
      body.geometry,
      new ShaderMaterial({
        uniforms: { uBones: this.uniforms.uBones },
        vertexShader: CAST,
        fragmentShader: 'void main() { gl_FragColor = vec4(1.); }',
        side: 2,
      }),
    )
    for (const m of [this.mesh, this.cast]) m.frustumCulled = false
  }
  dress(d: Dress) {
    this.uniforms.uTintAt.value = d.top || d.low ? this.body.rest[0].y + 0.04 : 0
    this.uniforms.uTintTop.value.set(...(d.top ?? ([-1, 0, 0] as const)))
    this.uniforms.uTintLow.value.set(...(d.low ?? ([-1, 0, 0] as const)))
  }
  /** Puts the pose into the world and hands it to the graphics card. */
  show(at: Vector3, turn: Quaternion) {
    const { pose, body } = this
    pose.place()
    for (let k = 0; k < body.bones.length; k++) {
      const q = this.worldTurn[k].copy(turn).multiply(pose.turn[k])
      const p = this.worldAt[k].copy(pose.at[k]).applyQuaternion(turn).add(at)
      const { x, y, z, w } = q
      const r = body.rest[k]
      const m = [
        1 - 2 * (y * y + z * z),
        2 * (x * y - z * w),
        2 * (x * z + y * w),
        2 * (x * y + z * w),
        1 - 2 * (x * x + z * z),
        2 * (y * z - x * w),
        2 * (x * z - y * w),
        2 * (y * z + x * w),
        1 - 2 * (x * x + y * y),
      ]
      for (let c = 0; c < 3; c++) {
        const [a, b, d] = [m[c * 3], m[c * 3 + 1], m[c * 3 + 2]]
        this.bones[k * 3 + c].set(a, b, d, p.getComponent(c) - (a * r.x + b * r.y + d * r.z))
      }
    }
  }
  /** Bodies are shared, so only this person's own paint is thrown away. */
  dispose() {
    ;(this.mesh.material as ShaderMaterial).dispose()
    ;(this.cast.material as ShaderMaterial).dispose()
  }
  set visible(on: boolean) {
    this.mesh.visible = on
    this.cast.userData.skip = on ? 0 : 7
  }
}
