import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  NoColorSpace,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three'
import { LIGHT, NOISE, SHADOW, SKY } from '../../../engine/render/glsl'
import { U } from '../../../engine/render/uniforms'
import { HEIGHT, HILLSHADE } from '../../../engine/world/terrain'

/** Shape builder for small hard things: tint, and gloss in the fourth number. */
export class Hard {
  readonly pos: number[] = []
  readonly nor: number[] = []
  readonly tint: number[] = []
  readonly uv: number[] = []
  readonly index: number[] = []
  add(
    g: BufferGeometry,
    m: Matrix4,
    tint: readonly [number, number, number],
    gloss = 0.3,
    box?: readonly number[],
  ) {
    const flat = g.index ? g : g
    const p = flat.getAttribute('position')
    const n = flat.getAttribute('normal')
    const u = flat.getAttribute('uv')
    const at = this.pos.length / 3
    const v = new Vector3()
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k).applyMatrix4(m)
      this.pos.push(v.x, v.y, v.z)
      v.fromBufferAttribute(n, k).transformDirection(m)
      this.nor.push(v.x, v.y, v.z)
      this.tint.push(...tint, gloss)
      if (box && u)
        this.uv.push(box[0] + (box[2] - box[0]) * u.getX(k), box[1] + (box[3] - box[1]) * u.getY(k))
      else this.uv.push(-1, -1)
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) this.index.push(at + g.index.getX(k))
    else for (let k = 0; k < p.count; k++) this.index.push(at + k)
    return this
  }
  build() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3))
    g.setAttribute('tint', new Float32BufferAttribute(this.tint, 4))
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2))
    g.setIndex(this.index)
    return g
  }
}
const VERT = /* glsl */ `
attribute vec4 tint;
#ifdef MANY
attribute vec4 place;
attribute vec2 more;
#endif
varying vec3 vPos, vNor;
varying vec4 vTint;
varying vec2 vUv;
void main() {
#ifdef MANY
  float c = cos(more.x), s = sin(more.x);
  vec3 q = position * place.w;
  vPos = vec3(c * q.x + s * q.z, q.y, c * q.z - s * q.x) + place.xyz;
  vNor = vec3(c * normal.x + s * normal.z, normal.y, c * normal.z - s * normal.x);
#else
  vPos = (modelMatrix * vec4(position, 1.)).xyz;
  vNor = mat3(modelMatrix) * normal;
#endif
  vTint = tint; vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vPos, vNor;
varying vec4 vTint;
varying vec2 vUv;
uniform vec3 uCam, uDust;
uniform vec4 uClip;
uniform float uWater, uSharp, uAge, uWetness, uFlat;
uniform sampler2D uPic;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  Surf s;
  float shine = max(vTint.a - 1., 0.);
  s.albedo = vTint.rgb; s.rough = mix(.92, .18, min(vTint.a, 1.));
  if (uFlat > .5) s.rough = .95; s.metal = 0.; s.thin = 0.; s.through = vec3(1);
  if (vUv.x >= 0.) {
    vec4 t = texture2D(uPic, vUv);
    if (t.a < .5) discard;
    s.albedo = pow(t.rgb, vec3(2.2)) * mix(vec3(1.), vTint.rgb, step(vTint.r, .99));
  }
  vec3 n = normalize(vNor), v = normalize(uCam - vPos);
  if (!gl_FrontFacing) n = -n;
  float above = vPos.y - heightAt(vPos.xz);
  // Weather: grime low down and in patches
  float g = vnoise3(vPos * 5.) * .55 + vnoise3(vPos * 21.) * .45;
  float old = uAge * smoothstep(.45, 1.05, g * .55 + smoothstep(.55, 0., above) * .6);
  s.albedo = mix(s.albedo, uDust, old * .7); s.rough = mix(s.rough, .92, old);
  s.albedo *= 1. - uWetness * .35; s.rough = mix(s.rough, .25, uWetness * .6);
  s.n = n; s.ao = mix(.5, 1., smoothstep(0., .5, above)) * mix(.7, 1., smoothstep(-.9, .4, n.y));
  float d = distance(vPos, uCam);
  float sun = hillLight(vPos.xz, above);
  if (sun > 0.) sun *= sunShadow(vPos, n, d, ign(gl_FragCoord.xy), 8);
  vec3 c = shade(s, vPos, v, sun) + vTint.rgb * shine;
  gl_FragColor = vec4(max(c, 0.), uSharp > .5 || vUv.x >= 0. ? 0. : 1.);
}`
const CAST = `
#ifdef MANY
attribute vec4 place;
attribute vec2 more;
#endif
void main() {
#ifdef MANY
  float c = cos(more.x), s = sin(more.x);
  vec3 q = position * place.w;
  vec3 p = vec3(c * q.x + s * q.z, q.y, c * q.z - s * q.x) + place.xyz;
#else
  vec3 p = (modelMatrix * vec4(position, 1.)).xyz;
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`
let blank: CanvasTexture | null = null
/** One empty picture shared by everything without one */
const none = () => {
  if (blank) return blank
  const c = document.createElement('canvas')
  c.width = c.height = 2
  blank = new CanvasTexture(c)
  return blank
}
/** Paint, metal, stone and cloth of small things. `sharp` keeps them out of the motion blur. */
export function hardMaterial(
  o: {
    sharp?: boolean
    many?: boolean
    age?: number
    dust?: readonly number[]
    wet?: number
    pic?: CanvasTexture
  } = {},
) {
  return new ShaderMaterial({
    uniforms: {
      ...U,
      uSharp: { value: o.sharp ? 1 : 0 },
      uAge: { value: o.age ?? 0 },
      uWetness: { value: o.wet ?? 0 },
      uDust: { value: new Vector3(...((o.dust as [number, number, number]) ?? [0.3, 0.25, 0.2])) },
      uPic: { value: o.pic ?? none() },
    },
    defines: o.many ? { MANY: 1 } : {},
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: 2,
  })
}
export const castMaterial = (many = false) =>
  new ShaderMaterial({
    defines: many ? { MANY: 1 } : {},
    vertexShader: CAST,
    fragmentShader: 'void main() { gl_FragColor = vec4(1.); }',
    side: 2,
  })

export function picture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new CanvasTexture(c)
  t.colorSpace = NoColorSpace
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 8
  return t
}

export const mat = (
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1,
  yaw = 0,
  pitch = 0,
  roll = 0,
) => {
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw)
  q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch))
  q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), roll))
  return new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(sx, sy, sz))
}
/** Solid of rings along z: used for the deck. */
function sheet(rows: Vector3[][]) {
  const g = new BufferGeometry()
  const w = rows[0].length
  const idx: number[] = []
  for (let j = 0; j + 1 < rows.length; j++) {
    for (let i = 0; i < w; i++) {
      const k = (i + 1) % w
      idx.push(j * w + i, j * w + k, (j + 1) * w + i, j * w + k, (j + 1) * w + k, (j + 1) * w + i)
    }
  }
  g.setAttribute(
    'position',
    new Float32BufferAttribute(
      rows.flat().flatMap((v) => [v.x, v.y, v.z]),
      3,
    ),
  )
  g.setIndex(idx)
  const f = g.toNonIndexed()
  f.computeVertexNormals()
  return f
}
export interface BoardLook {
  deck: readonly [number, number, number]
  wheel: readonly [number, number, number]
}
/** A 95 cm downhill board: kicked edges, trucks, four soft wheels. Origin on the road, z forward. */
export function boardShape(o: BoardLook) {
  const h = new Hard()
  const rows: Vector3[][] = []
  const top: Vector3[][] = []
  for (let k = 0; k <= 22; k++) {
    const z = -0.48 + (k / 22) * 0.96
    const end = Math.min(1, (0.485 - Math.abs(z)) / 0.13)
    const w =
      0.122 *
      Math.sqrt(Math.max(0.02, 1 - (1 - Math.max(0, end)) ** 2.2)) *
      (1 - 0.1 * Math.max(0, 1 - Math.abs(z) / 0.34))
    const y =
      0.121 + 0.035 * Math.max(0, (Math.abs(z) - 0.4) / 0.08) ** 2 - 0.006 * (1 - (z / 0.48) ** 2)
    const ring: Vector3[] = []
    const lid: Vector3[] = []
    for (let i = 0; i <= 8; i++) {
      const x = (i / 8) * 2 - 1
      ring.push(new Vector3(x * w, y + 0.013 * x * x, z))
      lid.push(new Vector3(x * w * 0.985, y + 0.0135 * x * x + 0.0012, z))
    }
    for (let i = 8; i >= 0; i--) {
      const x = (i / 8) * 2 - 1
      ring.push(new Vector3(x * w * 0.98, y - 0.011 + 0.013 * x * x, z))
    }
    rows.push(ring)
    for (let i = 8; i >= 0; i--)
      lid.push(new Vector3(((i / 8) * 2 - 1) * w * 0.98, y + 0.011 * ((i / 8) * 2 - 1) ** 2, z))
    top.push(lid)
  }
  const one = new Matrix4()
  h.add(sheet(rows), one, o.deck, 0.55)
  h.add(sheet(top), one, [0.022, 0.022, 0.024], 0.02)
  const tube = (r: number, w: number, n = 18) => {
    const g = new BufferGeometry()
    const p: number[] = []
    const e = r * 0.22
    const prof = [
      [0.001, -w],
      [r - e, -w],
      [r, -w + e],
      [r, w - e],
      [r - e, w],
      [0.001, w],
    ]
    for (let k = 0; k < n; k++) {
      for (let q = 0; q + 1 < prof.length; q++) {
        const at = (kk: number, qq: number) => {
          const a = (kk / n) * Math.PI * 2
          return [prof[qq][1], Math.cos(a) * prof[qq][0], Math.sin(a) * prof[qq][0]]
        }
        p.push(
          ...at(k, q),
          ...at(k + 1, q),
          ...at(k, q + 1),
          ...at(k + 1, q),
          ...at(k + 1, q + 1),
          ...at(k, q + 1),
        )
      }
    }
    g.setAttribute('position', new Float32BufferAttribute(p, 3))
    g.computeVertexNormals()
    return g
  }
  const wheel = tube(0.036, 0.026)
  const axle = tube(0.0075, 0.106, 8)
  const hub = tube(0.013, 0.0275, 10)
  const body = tube(0.017, 0.05, 8)
  for (const z of [0.335, -0.335]) {
    h.add(axle, mat(0, 0.036, z), [0.5, 0.5, 0.52], 0.8)
    h.add(body, mat(0, 0.052, z, 1, 1.2, 1), [0.42, 0.42, 0.44], 0.7)
    h.add(body, mat(0, 0.085, z, 0.6, 1.5, 1.6), [0.06, 0.06, 0.065], 0.4)
    for (const x of [-0.098, 0.098]) {
      h.add(wheel, mat(x, 0.036, z), o.wheel, 0.42)
      h.add(hub, mat(x, 0.036, z), [0.75, 0.75, 0.72], 0.5)
    }
  }
  return h.build()
}

export const meshOf = (g: BufferGeometry, m: ShaderMaterial) => {
  const k = new Mesh(g, m)
  k.frustumCulled = false
  return k
}
