import { BufferGeometry, Float32BufferAttribute, Mesh, ShaderMaterial, Vector3 } from 'three'
import { NOISE } from '../../../engine/render/glsl'
import { U } from '../../../engine/render/uniforms'
import type { Builder, RGB } from './build'

const steelSlope = (b: Builder, s: number, d: number) =>
  Math.atan2(b.route.at(s).y - b.route.at(s + d).y, d)

/** Guard rail, sea stacks, sails and a lighthouse. */
export function coast(b: Builder) {
  const { route, land, rand } = b
  const steel: RGB = [0.72, 0.72, 0.68]
  const x = -(route.half + 1.25)
  for (let s = route.start - 30; s < route.finish + 60; s += 3) {
    b.put(b.box, s, x, 0.35, [0.12, 0.9, 0.12], [0.3, 0.28, 0.26], { flat: true })
    b.put(b.box, s, x + 0.08, 0.62, [0.07, 0.32, 3.05], steel, {
      on: 1.5,
      pitch: steelSlope(b, s, 3),
      flat: true,
    })
  }
  // Red and white posts on the inside of the bends
  for (let s = route.start; s < route.finish; s += 22) {
    b.put(b.box, s, route.half + 0.8, 0.45, [0.14, 1, 0.1], [0.92, 0.9, 0.85])
    b.put(b.box, s, route.half + 0.8, 0.78, [0.15, 0.2, 0.11], [0.75, 0.06, 0.03])
  }
  // Rocks standing in the sea
  const orange: RGB = [0.82, 0.24, 0.03]
  const y = land.water
  for (let k = 0; k < 46; k++) {
    const s = route.start + rand() * (route.finish - route.start)
    const p = route.at(s, -(170 + rand() * 420))
    if (land.height(p.x, p.z) > y - 3) continue
    const w = 6 + rand() * 20
    const h = 7 + rand() * 32
    const turn = rand() * 6
    b.world(b.box, s, p.x, y + h * 0.3, p.z, [w, h, w * 0.7], orange, turn, {
      pitch: 0.08,
      roll: 0.1,
    })
    b.world(
      b.box,
      s,
      p.x + w * 0.5,
      y + h * 0.12,
      p.z,
      [w * 0.8, h * 0.55, w * 0.6],
      [0.7, 0.18, 0.02],
      turn + 0.5,
      { roll: -0.12 },
    )
    b.world(b.pole, s, p.x, y + 0.15, p.z, [w * 2.1, 0.3, w * 1.7], [0.95, 0.95, 0.92], turn)
  }
  // Small boats
  for (let k = 0; k < 24; k++) {
    const s = route.start + rand() * (route.finish - route.start)
    const p = route.at(s, -(210 + rand() * 600))
    if (land.height(p.x, p.z) > y - 4) continue
    const turn = rand() * 6
    const c: RGB = (
      [
        [0.95, 0.94, 0.88],
        [0.85, 0.1, 0.05],
        [0.95, 0.7, 0.05],
      ] as const
    )[k % 3]
    b.world(b.box, s, p.x, y + 0.7, p.z, [2.4, 1.6, 8], [0.9, 0.88, 0.8], turn)
    b.world(b.cone, s, p.x, y + 7, p.z, [5.4, 11, 0.3], c, turn + Math.PI / 2)
  }
  // The lighthouse, out on the drop halfway down
  for (const f of [0.34, 0.72]) {
    const s = route.start + (route.finish - route.start) * f
    const p = b.at(s, -46)
    if (!b.clear(p.x, p.z, s, 30)) continue
    for (let k = 0; k < 6; k++)
      b.world(
        b.pole,
        s,
        p.x,
        p.y + 2 + k * 4,
        p.z,
        [6 - k * 0.45, 4, 6 - k * 0.45],
        k % 2 ? [0.8, 0.07, 0.03] : [0.95, 0.93, 0.87],
      )
    b.world(b.pole, s, p.x, p.y + 25.5, p.z, [2.4, 3, 2.4], [0.98, 0.85, 0.3], 0, { glow: 0.6 })
    b.world(b.pole, s, p.x, p.y + 24, p.z, [4.6, 0.4, 4.6], [0.12, 0.12, 0.14])
    b.world(b.cone, s, p.x, p.y + 28.2, p.z, [3.6, 2.4, 3.6], [0.8, 0.07, 0.03])
  }
}

const FLAGS: readonly RGB[] = [
  [0.02, 0.09, 0.42],
  [0.72, 0.7, 0.66],
  [0.5, 0.025, 0.02],
  [0.02, 0.24, 0.06],
  [0.75, 0.46, 0.02],
]
const FLAG_V = /* glsl */ `
attribute vec3 tint;
attribute vec2 wave;
uniform float uTime;
varying vec3 vPos, vTint;
void main() {
  vec3 p = position;
  float t = uTime * 5. + wave.y;
  p += vec3(sin(t + wave.x * 3.) * .5, sin(t * 1.3 + wave.x * 2.) * .22, cos(t * .9 + wave.x * 3.)) * wave.x * .11;
  vPos = p; vTint = tint;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`
/** Stone walls, wind-torn flags over the road, white shrines. */
export function himalaya(b: Builder) {
  const { route, rand } = b
  const wood: RGB = [0.13, 0.08, 0.045]
  for (let s = route.start - 20; s < route.finish + 40; s += 0.95) {
    const g = 0.2 + rand() * 0.16
    b.put(
      rand() < 0.6 ? b.box : b.rubble,
      s,
      -(route.half + 1.28),
      0.22,
      [0.5, 0.6 + rand() * 0.45, 0.95 + rand() * 0.25],
      [g, g * 0.92, g * 0.82],
      {
        turn: (rand() - 0.5) * 0.4,
        roll: (rand() - 0.5) * 0.25,
        pitch: (rand() - 0.5) * 0.2,
      },
    )
  }
  const pos: number[] = []
  const tint: number[] = []
  const wave: number[] = []
  for (let s = route.start + 90; s < route.finish; s += 165) {
    const w = route.half + 2
    const p = b.at(s, w)
    const q = b.at(s + 9, -w)
    b.put(b.pole, s, w, 2.4, [0.09, 5.8, 0.09], wood)
    b.put(b.pole, s + 9, -w, 2.4, [0.09, 5.8, 0.09], wood)
    const from = new Vector3(p.x, p.y + 5.2, p.z)
    const to = new Vector3(q.x, q.y + 5.2, q.z)
    const dir = to.clone().sub(from).setY(0).normalize()
    const seed = rand() * 50
    for (let k = 0; k < 26; k++) {
      const t = (k + 0.5) / 26
      const c = from.clone().lerp(to, t)
      c.y -= 4 * t * (1 - t) * 0.7
      const e = (x: number, y: number) => [c.x + dir.x * x, c.y - y, c.z + dir.z * x]
      const h = 0.17
      for (const [i, v] of [
        e(-h, 0),
        e(h, 0),
        e(-h, 0.4),
        e(h, 0),
        e(h, 0.4),
        e(-h, 0.4),
      ].entries()) {
        pos.push(...v)
        tint.push(...FLAGS[k % 5])
        wave.push([0, 0, 1, 0, 1, 1][i], seed + k * 0.8)
      }
    }
  }
  const white: RGB = [0.7, 0.69, 0.65]
  for (let s = route.start + 260; s < route.finish; s += 520) {
    const x = route.half + 4.6
    for (const [y, r, h] of [
      [0.4, 1.9, 1.1],
      [1.15, 1.5, 0.4],
      [1.5, 1.2, 0.3],
    ] as const)
      b.put(b.box, s, x, y, [r, h, r], white)
    b.put(b.stone, s, x, 2.15, [1.15, 1.25, 1.15], white)
    b.put(b.cone, s, x, 3.3, [0.45, 1.4, 0.45], [0.55, 0.3, 0.03], { gloss: 0.6 })
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('tint', new Float32BufferAttribute(tint, 3))
  g.setAttribute('wave', new Float32BufferAttribute(wave, 2))
  const m = new ShaderMaterial({
    uniforms: { ...U },
    vertexShader: FLAG_V,
    // Thin cloth: bright from both sides
    fragmentShader: `precision highp float; varying vec3 vPos, vTint; uniform vec3 uSunCol, uZenith, uHorizon; uniform vec4 uClip;
      void main() { if (dot(vec4(vPos, 1.), uClip) < 0.) discard; vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos)));
      gl_FragColor = vec4(vTint * (uSunCol * (.3 + .35 * abs(n.y) + .25 * abs(n.x)) + mix(uHorizon, uZenith, .5)), 1.); }`,
    side: 2,
  })
  const mesh = new Mesh(g, m)
  mesh.frustumCulled = false
  return [mesh]
}

const SLAB_V = /* glsl */ `
attribute vec3 cell;
varying vec3 vPos, vNor, vCell;
void main() { vPos = position; vNor = normal; vCell = cell; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`
const SLAB_F = /* glsl */ `
precision highp float;
varying vec3 vPos, vNor, vCell;
uniform vec3 uSun, uSunCol, uZenith, uHorizon, uCam;
uniform vec4 uClip;
uniform float uTime;
${NOISE}
vec3 oil(float t) { return .5 + .5 * cos(6.2832 * (t + vec3(0., .33, .62))); }
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  // Which way the streaks run: level, along the face
  vec2 q = abs(vNor.y) > .7 ? vPos.xz : vec2(abs(vNor.x) > abs(vNor.z) ? vPos.z : vPos.x, vPos.y);
  float lit = max(dot(vNor, normalize(vec3(uSun.x, .15, uSun.z))), 0.);
  vec3 c = vec3(.006, .007, .012) + (uHorizon * .1 + uSunCol * .004) * (.5 + .5 * vNor.y);
  float line = floor(q.y * 1.6), run = q.x * .05 + hash12(vec2(line, vCell.x)) * 40.;
  float on = smoothstep(.52, .8, vnoise(vec2(run * 1.7, line * .31 + vCell.y * 9.))) * step(.25, hash12(vec2(line, 3. + vCell.x)));
  float core = exp(-pow(length((q - vCell.yz) * vec2(.085, .13)), 2.));
  float tick = .75 + .25 * sin(uTime * (.6 + hash12(vec2(line, 1.)) * 2.) + line);
  float face = .25 + lit * 1.4;
  c += oil(line * .043 + run * .16) * on * face * tick * .85;
  c += vec3(1., .72, .4) * core * face * 3.6;
  // Small windows, few and warm
  vec2 w = floor(q * vec2(.55, .8));
  c += vec3(1., .62, .2) * step(.965, hash12(w + vCell.x)) * 1.4 * step(.3, fract(q.x * .55)) * step(.35, fract(q.y * .8));
  gl_FragColor = vec4(c, 1.);
}`
/** Towers of light standing in the sand, and small lamps along the edge. */
export function desert(b: Builder) {
  const { route, land, rand } = b
  const pos: number[] = []
  const nor: number[] = []
  const cell: number[] = []
  const slab = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw: number,
    tilt = 0,
  ) => {
    const g = b.box.toNonIndexed()
    const p = g.getAttribute('position')
    const n = g.getAttribute('normal')
    const v = new Vector3()
    const id = rand() * 90
    const [cy, cz] = [rand() * 30 - 15, y + (rand() - 0.2) * h * 0.4]
    const X = new Vector3(0, 0, 1)
    const Y = new Vector3(0, 1, 0)
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k)
        .multiply(new Vector3(w, h, d))
        .applyAxisAngle(X, tilt)
        .applyAxisAngle(Y, yaw)
      pos.push(v.x + x, v.y + y, v.z + z)
      v.fromBufferAttribute(n, k).applyAxisAngle(X, tilt).applyAxisAngle(Y, yaw)
      nor.push(v.x, v.y, v.z)
      cell.push(id, cy + (Math.abs(v.x) > Math.abs(v.z) ? z : x), cz)
    }
    g.dispose()
  }
  for (let s = route.start - 40; s < route.finish + 260; s += 34) {
    const way = rand() < 0.5 ? 1 : -1
    const far = 20 + rand() ** 2 * 150
    const p = route.at(Math.min(s, route.length - 1), way * far)
    const w = 9 + rand() * 13
    if (!b.clear(p.x, p.z, s, w + 13)) continue
    const y = land.height(p.x, p.z)
    const h = 34 + rand() * 78 + far * 0.3
    const yaw = Math.round(rand() * 8) * 0.39
    slab(p.x, y + h / 2 - 6, p.z, w, h, w * (0.7 + rand() * 0.5), yaw)
    // A second block balanced on top, pushed out over the sand
    if (rand() < 0.55)
      slab(
        p.x,
        y + h - 6 + w * 0.28,
        p.z,
        w * 2.7,
        w * 0.6,
        w * 0.9,
        yaw + (rand() < 0.5 ? 0 : 1.57),
        (rand() - 0.5) * 0.16,
      )
  }
  // Gates of light across the road
  for (const f of [0.18, 0.45, 0.63, 0.86]) {
    const s = route.start + (route.finish - route.start) * f
    const c = route.at(s)
    const yaw = Math.atan2(c.tx, c.tz)
    for (const way of [1, -1]) {
      const p = route.at(s, way * 12)
      slab(p.x, c.y + 13, p.z, 6, 34, 6, yaw)
    }
    slab(c.x, c.y + 32, c.z, 34, 6, 7, yaw, 0.05)
  }
  for (let s = route.start; s < route.finish + 40; s += 9)
    for (const way of [1, -1]) {
      b.put(b.box, s, way * (route.half + 0.5), 0.22, [0.1, 0.5, 0.1], [0.02, 0.02, 0.025])
      b.put(
        b.box,
        s,
        way * (route.half + 0.5),
        0.5,
        [0.12, 0.09, 0.12],
        way > 0 ? [1, 0.35, 0.06] : [0.25, 0.6, 1],
        { glow: 5 },
      )
    }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  g.setAttribute('cell', new Float32BufferAttribute(cell, 3))
  const m = new ShaderMaterial({ uniforms: { ...U }, vertexShader: SLAB_V, fragmentShader: SLAB_F })
  const mesh = new Mesh(g, m)
  mesh.frustumCulled = false
  return [mesh]
}
