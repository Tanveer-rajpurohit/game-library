import {
  BufferAttribute,
  BufferGeometry,
  type CanvasTexture,
  Matrix4,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three'
import { LIGHT, NOISE, SHADOW, SKY } from '../../../engine/render/glsl'
import { U } from '../../../engine/render/uniforms'
import { HEIGHT, HILLSHADE } from '../../../engine/world/terrain'
import { picture } from '../../downhill/view/board'
import { DT, type Kind, type Kite, type V3, type Wind } from '../sim/kite'

type G = CanvasRenderingContext2D
/** Drawn larger than life, or nobody would see them fifty metres up */
export const SIZE: Record<Kind, { w: number; h: number; big: number; bend: number }> = {
  patang: { w: 0.92, h: 1.0, big: 2.6, bend: 0.1 },
  swallow: { w: 1.5, h: 1.3, big: 2.1, bend: 0.16 },
  dragon: { w: 1.5, h: 1.5, big: 1.9, bend: 0.06 },
  bebean: { w: 4.2, h: 4.4, big: 1.35, bend: 0.12 },
  janggan: { w: 4.8, h: 3.8, big: 1.3, bend: 0.16 },
}

// --- Paint ---
const PAPER: readonly (readonly [string, string, string])[] = [
  ['#e4262c', '#ffd23e', '#fff4dc'],
  ['#0f7fd6', '#fff4dc', '#ff7a1a'],
  ['#f59a00', '#c2185b', '#fff4dc'],
  ['#13966b', '#ffd23e', '#101820'],
  ['#8a2be2', '#ff9ac1', '#fff4dc'],
  ['#fff4dc', '#e4262c', '#101820'],
]
const fill = (g: G, c: string, path: () => void) => {
  g.fillStyle = c
  g.beginPath()
  path()
  g.closePath()
  g.fill()
}
const stroke = (g: G, w: number, c: string, path: () => void) => {
  g.strokeStyle = c
  g.lineWidth = w
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  path()
  g.stroke()
}
/** Six ways to cut and paste a paper kite */
function patang(g: G, k: number) {
  const [a, b, c] = PAPER[k % 6]
  const S = 512
  g.save()
  g.beginPath()
  g.moveTo(S / 2, 8)
  g.lineTo(S - 8, S * 0.46)
  g.lineTo(S / 2, S * 0.93)
  g.lineTo(8, S * 0.46)
  g.closePath()
  g.clip()
  g.fillStyle = a
  g.fillRect(0, 0, S, S)
  if (k % 6 === 0) {
    fill(g, b, () => g.arc(S / 2, S * 0.46, 92, 0, 7))
    fill(g, a, () => g.arc(S / 2, S * 0.46, 48, 0, 7))
  } else if (k % 6 === 1) {
    g.fillStyle = b
    for (let i = -3; i < 6; i += 2) g.fillRect(0, S * 0.46 + i * 44, S, 44)
    fill(g, c, () => g.arc(S / 2, S * 0.46, 58, 0, 7))
  } else if (k % 6 === 2) {
    g.fillStyle = b
    g.fillRect(S / 2, 0, S / 2, S)
    fill(g, c, () => {
      g.moveTo(S / 2, S * 0.24)
      g.lineTo(S * 0.68, S * 0.46)
      g.lineTo(S / 2, S * 0.68)
      g.lineTo(S * 0.32, S * 0.46)
    })
  } else if (k % 6 === 3) {
    // Two big eyes
    for (const s of [-1, 1]) {
      fill(g, b, () => g.arc(S / 2 + s * 92, S * 0.42, 56, 0, 7))
      fill(g, c, () => g.arc(S / 2 + s * 92, S * 0.42, 26, 0, 7))
    }
    stroke(g, 16, b, () => g.arc(S / 2, S * 0.58, 60, 0.3, Math.PI - 0.3))
  } else if (k % 6 === 4) {
    g.fillStyle = b
    g.fillRect(0, S * 0.46, S, S)
    fill(g, c, () => {
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 42 : 96
        const t = (i / 10) * Math.PI * 2 - Math.PI / 2
        g.lineTo(S / 2 + Math.cos(t) * r, S * 0.46 + Math.sin(t) * r)
      }
    })
  } else {
    // A heart
    fill(g, b, () => {
      g.moveTo(S / 2, S * 0.66)
      g.bezierCurveTo(S * 0.16, S * 0.46, S * 0.32, S * 0.2, S / 2, S * 0.36)
      g.bezierCurveTo(S * 0.68, S * 0.2, S * 0.84, S * 0.46, S / 2, S * 0.66)
    })
  }
  g.restore()
  // The little fin at the bottom, and two bamboo sticks
  fill(g, b, () => {
    g.moveTo(S / 2, S * 0.86)
    g.lineTo(S * 0.6, S - 6)
    g.lineTo(S * 0.4, S - 6)
  })
  stroke(g, 5, 'rgba(70,42,20,.75)', () => {
    g.moveTo(S / 2, 8)
    g.lineTo(S / 2, S - 8)
    g.moveTo(8, S * 0.46)
    g.quadraticCurveTo(S / 2, -S * 0.02, S - 8, S * 0.46)
  })
}
/** A swallow with wide wings and a forked tail, patterned with flowers and bats of its own invention */
function swallow(g: G, k: number) {
  const [a, b, c] = (
    [
      ['#1b2a6b', '#e4262c', '#ffd23e'],
      ['#0c0c10', '#e4262c', '#2fb5a4'],
      ['#b3122a', '#ffd23e', '#1b2a6b'],
    ] as const
  )[k % 3]
  const body = () => {
    g.moveTo(256, 24)
    g.bezierCurveTo(330, 30, 330, 110, 320, 132)
    g.bezierCurveTo(400, 96, 470, 104, 504, 146)
    g.bezierCurveTo(500, 214, 430, 256, 322, 262)
    g.lineTo(306, 330)
    g.lineTo(420, 500)
    g.lineTo(346, 488)
    g.lineTo(256, 366)
    g.lineTo(166, 488)
    g.lineTo(92, 500)
    g.lineTo(206, 330)
    g.lineTo(190, 262)
    g.bezierCurveTo(82, 256, 12, 214, 8, 146)
    g.bezierCurveTo(42, 104, 112, 96, 192, 132)
    g.bezierCurveTo(182, 110, 182, 30, 256, 24)
  }
  fill(g, a, body)
  g.save()
  g.beginPath()
  body()
  g.clip()
  fill(g, '#fff7e4', () => g.ellipse(256, 214, 46, 70, 0, 0, 7))
  for (const s of [-1, 1]) {
    // Feathers on the wings
    for (let i = 0; i < 5; i++)
      stroke(g, 9, i % 2 ? c : b, () =>
        g.ellipse(256 + s * (96 + i * 34), 196, 13, 34, s * -0.3, 0, 7),
      )
    fill(g, c, () => g.arc(256 + s * 118, 150, 17, 0, 7))
    stroke(g, 10, b, () => {
      g.moveTo(256 + s * 34, 350)
      g.lineTo(256 + s * 124, 486)
    })
    stroke(g, 6, c, () => {
      g.moveTo(256 + s * 52, 350)
      g.lineTo(256 + s * 146, 490)
    })
    fill(g, '#fff7e4', () => g.arc(256 + s * 28, 84, 19, 0, 7))
    fill(g, '#0c0c10', () => g.arc(256 + s * 26, 86, 9, 0, 7))
  }
  for (let i = 0; i < 6; i++) {
    const t = (i / 6) * 6.283
    fill(g, b, () => g.ellipse(256 + Math.cos(t) * 24, 214 + Math.sin(t) * 24, 15, 10, t, 0, 7))
  }
  fill(g, c, () => g.arc(256, 214, 12, 0, 7))
  fill(g, b, () => {
    g.moveTo(240, 112)
    g.lineTo(272, 112)
    g.lineTo(256, 138)
  })
  g.restore()
}
/** Dragon: a face with horns, whiskers and a wide grin */
function dragon(g: G, k: number) {
  const [a, b] = k % 2 ? ['#0f8f6f', '#ffd23e'] : ['#d3161f', '#ffc21f']
  for (const s of [-1, 1]) {
    stroke(g, 20, b, () => {
      g.moveTo(256 + s * 78, 118)
      g.bezierCurveTo(256 + s * 96, 40, 256 + s * 160, 60, 256 + s * 172, 14)
      g.moveTo(256 + s * 112, 66)
      g.lineTo(256 + s * 196, 86)
    })
    // Mane
    for (let i = 0; i < 6; i++)
      fill(g, i % 2 ? '#fff4dc' : '#1f9ac4', () => {
        const y = 150 + i * 46
        g.moveTo(256 + s * 120, y - 24)
        g.quadraticCurveTo(256 + s * 230, y - 18, 256 + s * 244, y + 30)
        g.quadraticCurveTo(256 + s * 170, y + 8, 256 + s * 120, y + 26)
      })
    stroke(g, 9, b, () => {
      g.moveTo(256 + s * 66, 330)
      g.bezierCurveTo(256 + s * 150, 350, 256 + s * 170, 440, 256 + s * 230, 420)
    })
  }
  fill(g, a, () => g.ellipse(256, 250, 142, 158, 0, 0, 7))
  fill(g, b, () => g.ellipse(256, 326, 104, 62, 0, 0, 7))
  fill(g, '#5a0a10', () => g.ellipse(256, 372, 92, 46, 0, 0, 7))
  for (let i = -3; i <= 3; i++)
    fill(g, '#fff', () => {
      g.moveTo(256 + i * 24 - 11, 344)
      g.lineTo(256 + i * 24 + 11, 344)
      g.lineTo(256 + i * 24, 376)
    })
  for (const s of [-1, 1]) {
    fill(g, '#fff', () => g.arc(256 + s * 62, 208, 42, 0, 7))
    fill(g, '#101014', () => g.arc(256 + s * 54, 214, 21, 0, 7))
    fill(g, '#fff', () => g.arc(256 + s * 48, 206, 7, 0, 7))
    stroke(g, 16, b, () => g.arc(256 + s * 62, 202, 56, s > 0 ? -2.5 : -1.9, s > 0 ? -1.2 : -0.6))
    fill(g, a, () => g.arc(256 + s * 30, 302, 17, 0, 7))
  }
  fill(g, b, () => {
    g.moveTo(256, 104)
    g.lineTo(286, 150)
    g.lineTo(256, 186)
    g.lineTo(226, 150)
  })
}
/** One disc of the dragon's body */
function disc(g: G, k: number) {
  const [a, b] = k % 2 ? ['#0f8f6f', '#ffd23e'] : ['#d3161f', '#ffc21f']
  fill(g, b, () => g.arc(256, 256, 250, 0, 7))
  fill(g, a, () => g.arc(256, 256, 218, 0, 7))
  for (let i = 0; i < 3; i++)
    stroke(g, 16, i === 1 ? '#fff4dc' : b, () => g.arc(256, 70 + i * 92, 150, 0.35, Math.PI - 0.35))
}
/** Giant fish shape in the three colours of Balinese giants */
function bebean(g: G, k: number) {
  const [a, b, c] = (
    [
      ['#d3161f', '#fff4dc', '#101014'],
      ['#101014', '#d3161f', '#ffc21f'],
      ['#ffb400', '#101014', '#d3161f'],
    ] as const
  )[k % 3]
  const body = () => {
    g.moveTo(256, 14)
    g.bezierCurveTo(330, 60, 372, 120, 496, 172)
    g.bezierCurveTo(470, 250, 392, 288, 300, 300)
    g.bezierCurveTo(300, 356, 352, 420, 442, 498)
    g.bezierCurveTo(360, 494, 300, 470, 256, 424)
    g.bezierCurveTo(212, 470, 152, 494, 70, 498)
    g.bezierCurveTo(160, 420, 212, 356, 212, 300)
    g.bezierCurveTo(120, 288, 42, 250, 16, 172)
    g.bezierCurveTo(140, 120, 182, 60, 256, 14)
  }
  fill(g, a, body)
  g.save()
  g.beginPath()
  body()
  g.clip()
  fill(g, b, () => {
    g.moveTo(0, 120)
    g.quadraticCurveTo(256, 250, 512, 120)
    g.lineTo(512, 196)
    g.quadraticCurveTo(256, 330, 0, 196)
  })
  fill(g, c, () => {
    g.moveTo(0, 212)
    g.quadraticCurveTo(256, 350, 512, 212)
    g.lineTo(512, 262)
    g.quadraticCurveTo(256, 400, 0, 262)
  })
  fill(g, b, () => g.rect(0, 446, 512, 70))
  fill(g, c, () => g.ellipse(256, 110, 34, 60, 0, 0, 7))
  g.restore()
  stroke(g, 8, 'rgba(20,14,10,.6)', () => {
    g.moveTo(256, 20)
    g.lineTo(256, 420)
  })
}
/** A bird with a carved, crowned head and wide wings */
function janggan(g: G, k: number) {
  const [a, b] = k % 2 ? ['#101014', '#ffc21f'] : ['#d3161f', '#101014']
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++)
      fill(g, i % 2 ? b : a, () => {
        g.moveTo(256, 150 + i * 22)
        g.quadraticCurveTo(256 + s * 190, 110 + i * 14, 256 + s * (246 - i * 26), 210 + i * 34)
        g.quadraticCurveTo(256 + s * 130, 190 + i * 26, 256, 200 + i * 28)
      })
    fill(g, '#fff4dc', () => {
      g.moveTo(256, 176)
      g.quadraticCurveTo(256 + s * 180, 136, 256 + s * 236, 214)
      g.quadraticCurveTo(256 + s * 130, 170, 256, 198)
    })
  }
  fill(g, a, () => g.ellipse(256, 300, 62, 150, 0, 0, 7))
  for (let i = 0; i < 5; i++)
    stroke(g, 10, b, () => g.arc(256, 250 + i * 40, 42, 0.4, Math.PI - 0.4))
  // Head and crown
  fill(g, '#ffc21f', () => {
    g.moveTo(180, 90)
    for (let i = 0; i <= 6; i++) g.lineTo(180 + i * 25.4, i % 2 ? 60 : 10)
    g.lineTo(332, 90)
  })
  fill(g, '#fff4dc', () => g.ellipse(256, 118, 70, 54, 0, 0, 7))
  for (const s of [-1, 1]) {
    fill(g, '#d3161f', () => g.arc(256 + s * 30, 108, 17, 0, 7))
    fill(g, '#101014', () => g.arc(256 + s * 30, 108, 8, 0, 7))
  }
  fill(g, '#d3161f', () => {
    g.moveTo(228, 138)
    g.lineTo(284, 138)
    g.lineTo(256, 186)
  })
}
const DRAW: Record<Kind | 'disc', (g: G, k: number) => void> = {
  patang,
  swallow,
  dragon,
  bebean,
  janggan,
  disc,
}
const sheets = new Map<string, CanvasTexture>()
export function sheet(kind: Kind | 'disc', k: number) {
  const key = `${kind}${k}`
  let t = sheets.get(key)
  if (!t) {
    t = picture(512, 512, (g) => DRAW[kind](g, k))
    sheets.set(key, t)
  }
  return t
}
/** The same picture for buttons on the page */
export function badge(kind: Kind, k: number) {
  const c = document.createElement('canvas')
  c.width = c.height = 512
  DRAW[kind](c.getContext('2d')!, k)
  return c.toDataURL('image/png')
}

// --- Cloth and paper with the sun behind it ---
const VERT = /* glsl */ `
varying vec3 vPos, vNor;
varying vec2 vUv;
varying vec4 vTint;
attribute vec4 tint;
uniform float uTime, uFlutter;
void main() {
  vec3 p = position;
  vUv = uv; vTint = tint;
  p.z += sin(uTime * 23. + p.x * 5. + p.y * 7.) * uFlutter * (.3 + abs(p.x)) * .05;
  vPos = (modelMatrix * vec4(p, 1.)).xyz;
  vNor = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vPos, vNor;
varying vec2 vUv;
varying vec4 vTint;
uniform vec3 uCam;
uniform vec4 uClip;
uniform float uWater, uPainted, uFlat;
uniform sampler2D uPic;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  vec3 c = vTint.rgb;
  if (uPainted > .5) {
    vec4 t = texture2D(uPic, vUv);
    if (t.a < .5) discard;
    c = pow(t.rgb / max(t.a, .01), vec3(2.2)) * vTint.rgb;
  }
  vec3 n = normalize(vNor), v = normalize(uCam - vPos);
  if (dot(n, v) < 0.) n = -n;
  Surf s;
  s.albedo = c * .92; s.n = n; s.rough = .8; s.metal = 0.; s.ao = 1.; s.thin = 1.; s.through = c * .5 + .6;
  vec3 o = shade(s, vPos, v, 1.);
  // Thin paper glows when the sun stands behind it.
  float through = max(-dot(n, uSun), 0.);
  o += uSunCol * c * (.25 * through + pow(max(dot(-v, uSun), 0.), 6.) * .5) * (uFlat > .5 ? .3 : 1.);
  gl_FragColor = vec4(o, 0.);
}`
export function sail(pic: CanvasTexture | null, flutter = 1) {
  return new ShaderMaterial({
    uniforms: {
      ...U,
      uPic: { value: pic },
      uPainted: { value: pic ? 1 : 0 },
      uFlutter: { value: flutter },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: 2,
  })
}
const white = (g: BufferGeometry) => {
  const n = g.getAttribute('position').count
  g.setAttribute('tint', new BufferAttribute(new Float32Array(n * 4).fill(1), 4))
  return g
}
/** A sheet that bows back towards its wing tips */
function bowed(w: number, h: number, bend: number) {
  const g = new PlaneGeometry(w, h, 10, 4)
  const p = g.getAttribute('position')
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k) / (w / 2)
    p.setZ(k, -bend * w * x * x)
  }
  g.computeVertexNormals()
  return white(g)
}

/** A chain of points that trails in the wind: tails, ribbons, the body of a dragon. */
export class Trail {
  readonly at: Vector3[]
  private readonly was: Vector3[]
  private readonly gap: number
  private readonly light: number
  constructor(n: number, gap: number, light = 1) {
    this.at = Array.from({ length: n }, () => new Vector3())
    this.was = this.at.map((v) => v.clone())
    this.gap = gap
    this.light = light
  }
  reset(p: Vector3) {
    this.at.forEach((v, k) => {
      v.set(p.x, p.y - k * this.gap * 0.6, p.z + k * this.gap * 0.6)
      this.was[k].copy(v)
    })
  }
  step(p: Vector3, wind: Wind, dt: number) {
    const { at, was, gap } = this
    if (at[0].distanceTo(p) > 30) this.reset(p)
    at[0].copy(p)
    const w = { x: 0, y: 0, z: 0 } as V3
    for (let k = 1; k < at.length; k++) {
      const a = at[k]
      const b = was[k]
      wind.at(a, w)
      const flap = Math.sin(wind.time * 5.1 - k * 0.62) * 1.7
      // Cloth goes nearly as fast as the air around it, and hangs a little.
      const [vx, vy, vz] = [(a.x - b.x) / dt, (a.y - b.y) / dt, (a.z - b.z) / dt]
      const k2 = 1 - Math.exp(-dt * 5 * this.light)
      const nx = vx + (w.x + flap - vx) * k2
      const ny = vy + (w.y + flap * 0.5 - vy) * k2 - 3.4 * dt
      const nz = vz + (w.z * 0.85 - vz) * k2
      b.copy(a)
      a.set(a.x + nx * dt, a.y + ny * dt, a.z + nz * dt)
    }
    for (let r = 0; r < 3; r++)
      for (let k = 1; k < at.length; k++) {
        const [a, b] = [at[k - 1], at[k]]
        const d = b.distanceTo(a) || 1e-3
        b.lerp(a, 1 - gap / d)
      }
  }
}
const up = new Vector3()
const go = new Vector3()
const side = new Vector3()
/** A flat band drawn along a trail */
class Band {
  readonly mesh: Mesh
  private readonly n: number
  private readonly wide: (t: number) => number
  constructor(
    n: number,
    wide: (t: number) => number,
    paint: (t: number) => readonly [number, number, number],
  ) {
    this.n = n
    this.wide = wide
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 6), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array(n * 6), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array(n * 4), 2))
    const tint = new Float32Array(n * 8)
    const index: number[] = []
    for (let k = 0; k < n; k++) {
      const c = paint(k / (n - 1))
      for (const s of [0, 1]) tint.set([...c, 1], (k * 2 + s) * 4)
      if (k) index.push(k * 2 - 2, k * 2 - 1, k * 2 + 1, k * 2 - 2, k * 2 + 1, k * 2)
    }
    g.setAttribute('tint', new BufferAttribute(tint, 4))
    g.setIndex(index)
    this.mesh = new Mesh(g, sail(null, 0))
    this.mesh.frustumCulled = false
  }
  update(at: readonly Vector3[], across: Vector3) {
    const p = this.mesh.geometry.getAttribute('position') as BufferAttribute
    const q = this.mesh.geometry.getAttribute('normal') as BufferAttribute
    for (let k = 0; k < this.n; k++) {
      go.copy(at[Math.min(this.n - 1, k + 1)]).sub(at[Math.max(0, k - 1)])
      side
        .copy(across)
        .addScaledVector(go, -across.dot(go) / (go.lengthSq() || 1))
        .normalize()
      // Twists slowly along its length
      const a = Math.sin(k * 0.35) * 0.5
      up.copy(go).cross(side).normalize()
      side.multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a))
      const w = this.wide(k / (this.n - 1)) / 2
      const c = at[k]
      p.setXYZ(k * 2, c.x - side.x * w, c.y - side.y * w, c.z - side.z * w)
      p.setXYZ(k * 2 + 1, c.x + side.x * w, c.y + side.y * w, c.z + side.z * w)
      up.copy(go).cross(side).normalize()
      for (const s of [0, 1]) q.setXYZ(k * 2 + s, up.x, up.y, up.z)
    }
    p.needsUpdate = q.needsUpdate = true
  }
}

const LINE_V = /* glsl */ `
attribute vec2 way;
uniform vec3 uA, uB, uCam;
uniform float uSag, uThick;
varying float vT;
void main() {
  float t = way.x;
  vec3 p = mix(uA, uB, t); p.y -= 4. * t * (1. - t) * uSag;
  vec3 q = mix(uA, uB, t + .01); q.y -= 4. * (t + .01) * (.99 - t) * uSag;
  vec3 to = normalize(p - uCam);
  vec3 s = normalize(cross(q - p, to));
  p += s * way.y * (.0016 + distance(p, uCam) * .00085) * uThick;
  vT = t;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`
const LINE_F = /* glsl */ `
precision highp float;
varying float vT;
uniform vec3 uTint, uHot;
uniform float uMeet, uBurn;
void main() {
  // Where another line rubs, it glows.
  float k = uBurn * smoothstep(.05, .0, abs(vT - uMeet));
  gl_FragColor = vec4(mix(uTint, uHot, k), 0.);
}`
/** A line in the air: thin, sagging when loose */
class Cord {
  readonly mesh: Mesh
  readonly u
  constructor(tint: readonly [number, number, number]) {
    const n = 28
    const way = new Float32Array((n + 1) * 4)
    const index: number[] = []
    for (let k = 0; k <= n; k++) {
      way.set([k / n, -1, k / n, 1], k * 4)
      if (k) index.push(k * 2 - 2, k * 2 - 1, k * 2 + 1, k * 2 - 2, k * 2 + 1, k * 2)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array((n + 1) * 6), 3))
    g.setAttribute('way', new BufferAttribute(way, 2))
    g.setIndex(index)
    this.u = {
      uA: { value: new Vector3() },
      uB: { value: new Vector3() },
      uCam: U.uCam,
      uSag: { value: 0 },
      uThick: { value: 1 },
      uTint: { value: new Vector3(...tint) },
      uHot: { value: new Vector3(9, 3.2, 0.7) },
      uMeet: { value: 0.5 },
      uBurn: { value: 0 },
    }
    this.mesh = new Mesh(
      g,
      new ShaderMaterial({
        uniforms: this.u,
        vertexShader: LINE_V,
        fragmentShader: LINE_F,
        side: 2,
      }),
    )
    this.mesh.frustumCulled = false
  }
}

const m4 = new Matrix4()
const X = new Vector3()
const Y = new Vector3()
const Z = new Vector3()
const P = new Vector3()
const Q = new Vector3()
/** One kite on screen with its line and tails. */
export class KiteView {
  readonly meshes: Mesh[] = []
  readonly kite: Kite
  readonly cord: Cord
  private readonly body: Mesh
  private readonly tails: { trail: Trail; band: Band; from: readonly [number, number] }[] = []
  private readonly train: Mesh[] = []
  private chain: Trail | null = null
  private readonly big: number
  private slack = 0

  constructor(kite: Kite, paint: number, line: readonly [number, number, number]) {
    this.kite = kite
    const s = SIZE[kite.kind]
    this.big = s.big
    this.body = new Mesh(
      bowed(s.w, s.h, s.bend),
      sail(sheet(kite.kind, paint), kite.kind === 'patang' ? 0.8 : 1.4),
    )
    this.body.matrixAutoUpdate = false
    this.body.frustumCulled = false
    this.meshes.push(this.body)
    this.cord = new Cord(line)
    this.meshes.push(this.cord.mesh)
    const red = [0.62, 0.015, 0.02] as const
    const gold = [0.95, 0.5, 0.03] as const
    const cream = [0.9, 0.82, 0.62] as const
    const black = [0.02, 0.02, 0.025] as const
    const tail = (
      n: number,
      gap: number,
      wide: (t: number) => number,
      paintOf: (t: number) => readonly [number, number, number],
      from: readonly [number, number],
      light = 1,
    ) => {
      const band = new Band(n, wide, paintOf)
      this.tails.push({ trail: new Trail(n, gap, light), band, from })
      this.meshes.push(band.mesh)
    }
    const b = this.big
    if (kite.kind === 'swallow')
      for (const e of [-1, 1])
        tail(
          22,
          0.24 * b,
          () => 0.09 * b,
          (t) => (Math.floor(t * 11) % 2 ? red : gold),
          [e * 0.3, -0.48],
        )
    if (kite.kind === 'bebean')
      for (const e of [-1, 1])
        tail(
          26,
          0.42 * b,
          (t) => (0.5 - t * 0.34) * b,
          (t) => (t > 0.6 ? red : t > 0.3 ? cream : black),
          [e * 0.3, -0.46],
        )
    if (kite.kind === 'janggan')
      tail(
        70,
        0.75 * b,
        (t) => (1.15 - t * 0.75) * b,
        (t) => ([black, red, cream] as const)[Math.floor(t * 21) % 3],
        [0, -0.42],
        1.2,
      )
    if (kite.kind === 'dragon') {
      const n = 26
      this.chain = new Trail(n, 0.46 * b, 0.9)
      const g = bowed(1, 1, 0)
      const ms = [sail(sheet('disc', paint), 0), sail(sheet('disc', paint + 1), 0)]
      for (let k = 1; k < n; k++) {
        const d = new Mesh(g, ms[k % 2])
        d.matrixAutoUpdate = false
        d.frustumCulled = false
        this.train.push(d)
        this.meshes.push(d)
      }
      tail(
        14,
        0.3 * b,
        (t) => (0.3 - t * 0.2) * b,
        (t) => (Math.floor(t * 7) % 2 ? gold : red),
        [0, 0],
      )
    }
  }
  /** `hand`: where the line leaves the hands. */
  update(dt: number, wind: Wind, hand: V3) {
    const { kite: k, big } = this
    k.axes()
    const kind = SIZE[k.kind]
    const lost = !k.flying && k.state !== 'ready'
    X.set(k.s.x, k.s.y, k.s.z)
    Y.set(k.d.x, k.d.y, k.d.z)
    Z.set(k.u.x, k.u.y, k.u.z)
    // Leans back on its bridle, and shivers when pulled hard
    const a = 0.34 + Math.sin(wind.time * 19) * 0.03 * k.tight
    const [c, s] = [Math.cos(a), Math.sin(a)]
    Q.copy(Y).multiplyScalar(c).addScaledVector(Z, s)
    Z.multiplyScalar(c).addScaledVector(Y, -s)
    Y.copy(Q)
    P.set(k.p.x, k.p.y, k.p.z)
    const grow = big * (1 + Math.min(0.5, k.line * 0.004))
    m4.makeBasis(X, Y, Z).setPosition(P)
    m4.scale(Q.set(grow, grow, grow))
    this.body.matrixWorld.copy(m4)
    this.body.matrix.copy(m4)
    const steps = Math.max(1, Math.min(4, Math.round(dt / (DT * 2))))
    if (this.chain) {
      const from = Q.copy(P).addScaledVector(Y, -0.35 * grow)
      for (let i = 0; i < steps && dt > 0; i++) this.chain.step(from, wind, dt / steps)
      this.train.forEach((d, i) => {
        const [p0, p1] = [this.chain!.at[i], this.chain!.at[i + 1]]
        Z.copy(p0).sub(p1).normalize()
        X.set(k.s.x, k.s.y, k.s.z)
          .addScaledVector(Z, -(k.s.x * Z.x + k.s.y * Z.y + k.s.z * Z.z))
          .normalize()
        Y.copy(Z).cross(X)
        const r = grow * (0.62 - i * 0.012)
        m4.makeBasis(X, Y, Z).setPosition(p1)
        m4.scale(go.set(r, r, r))
        d.matrixWorld.copy(m4)
        d.matrix.copy(m4)
      })
    }
    X.set(k.s.x, k.s.y, k.s.z)
    for (const t of this.tails) {
      if (this.chain) Q.copy(this.chain.at[this.chain.at.length - 1])
      else Q.set(t.from[0] * kind.w, t.from[1] * kind.h, 0).applyMatrix4(this.body.matrixWorld)
      for (let i = 0; i < steps && dt > 0; i++) t.trail.step(Q, wind, dt / steps)
      t.band.update(t.trail.at, X)
    }
    const u = this.cord.u
    this.cord.mesh.visible = !lost
    u.uA.value.set(hand.x, hand.y, hand.z)
    u.uB.value.copy(P).addScaledVector(go.set(k.u.x, k.u.y, k.u.z), 0.15 * grow)
    const far = u.uA.value.distanceTo(u.uB.value)
    const want =
      Math.sqrt(Math.max(0, k.line - far)) * Math.sqrt(far) * 0.45 +
      (far * 0.012) / (0.12 + k.tight)
    this.slack += (Math.min(want, far * 0.3) - this.slack) * (1 - Math.exp(-dt * 9))
    u.uSag.value = this.slack
  }
  reset() {
    P.set(this.kite.p.x, this.kite.p.y, this.kite.p.z)
    this.chain?.reset(P)
    for (const t of this.tails) t.trail.reset(P)
  }
  dispose() {
    for (const m of this.meshes) {
      m.geometry.dispose()
      ;(m.material as ShaderMaterial).dispose()
    }
  }
}
