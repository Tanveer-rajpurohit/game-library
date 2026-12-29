import {
  BufferAttribute,
  BufferGeometry,
  Euler,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three'
import { damp, wrapAngle } from '../../../engine/core/math'
import { LIGHT, NOISE, SHADOW, SKY } from '../../../engine/render/glsl'
import { U } from '../../../engine/render/uniforms'
import brig from '../../../engine/vehicles/brig.car?url'
import galleon from '../../../engine/vehicles/galleon.car?url'
import sloop from '../../../engine/vehicles/sloop.car?url'
import { unpack, unzip } from '../../../engine/vehicles/unpack'
import { HEIGHT, HILLSHADE } from '../../../engine/world/terrain'
import type { Role } from '../sim/captain'
import type { Ship, ShipKind, Wind } from '../sim/ship'

type RGB = readonly [number, number, number]
const FILES: Record<ShipKind, string> = { sloop, brig, galleon }
let shapes: Record<ShipKind, BufferGeometry> | null = null
export async function loadShips() {
  const list = await Promise.all(
    (Object.keys(FILES) as ShipKind[]).map(async (k) => {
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
      return [k, g] as const
    }),
  )
  shapes = Object.fromEntries(list) as Record<ShipKind, BufferGeometry>
}

const VERT = /* glsl */ `
attribute vec4 extra;
varying vec3 vPos, vNor, vObj, vFace;
varying float vAo;
flat varying int vMat;
void main() {
  vMat = int(extra.x + .5); vAo = extra.y / 255.; vObj = position; vFace = normal;
  vec4 p = modelMatrix * vec4(position, 1.);
  vPos = p.xyz; vNor = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * p;
}`
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vPos, vNor, vObj, vFace;
varying float vAo;
flat varying int vMat;
uniform vec3 uCam, uHullCol, uStripe;
uniform vec4 uClip;
uniform float uWater, uScorch, uDusk, uSeaY;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
/** Planks: x runs along the wood, y across it. Gives shade, gap and grain. */
vec3 planks(vec2 p, float wide, float long_) {
  float row = floor(p.y / wide), at = fract(p.y / wide);
  float r = hash12(vec2(row, 3.7));
  float x = p.x / long_ + r * 7.3;
  float id = hash12(vec2(row, floor(x)));
  float w = fwidth(p.y / wide) + .02;
  float gap = smoothstep(0., w + .05, min(at, 1. - at)) * smoothstep(0., .012 + fwidth(x), min(fract(x), 1. - fract(x)));
  float grain = vnoise(vec2(p.x * 1.6 + id * 40., p.y * 38.)) * .6 + vnoise(vec2(p.x * 5. + id * 9., p.y * 90.)) * .4;
  return vec3(.72 + id * .42, gap, grain);
}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  vec3 n = normalize(vNor), v = normalize(uCam - vPos);
  if (!gl_FrontFacing) n = -n;
  Surf s;
  s.metal = 0.; s.rough = .7; s.thin = 0.; s.through = vec3(1.); s.ao = vAo; s.albedo = vec3(.05);
  vec3 glow = vec3(0.);
  float d = distance(vPos, uCam);
  float fade = smoothstep(120., 25., d);
  vec3 a = abs(vFace);
  float wet = smoothstep(1.1, -.2, vObj.y);
  if (vMat == 0 || vMat == 14) {
    vec3 k = planks(vec2(vObj.z, vObj.y), .24, 5.5);
    vec3 col = vMat == 0 ? uHullCol : uStripe;
    float worn = vMat == 14 ? smoothstep(.62, .8, k.z * .6 + vnoise(vObj.zy * 1.4) * .5) : 0.;
    s.albedo = mix(col, uHullCol * 1.5, worn) * k.x * mix(1., .55 + .7 * k.z, .8 * fade + .2) * mix(1., .28 + .72 * k.y, fade);
    // Tar, weed and a paler line where the water laps
    float weed = smoothstep(.25, -.35, vObj.y + (vnoise(vObj.zy * 2.3) - .5) * .5);
    s.albedo = mix(s.albedo, vec3(.018, .03, .016), weed * .85);
    s.rough = .62;
  } else if (vMat == 8) {
    vec3 k = a.y > .6 ? planks(vec2(vObj.z, vObj.x), .19, 4.2) : planks(vec2(vObj.y, vObj.x + vObj.z), .19, 2.);
    s.albedo = vec3(.34, .22, .115) * k.x * mix(1., .6 + .6 * k.z, .8 * fade + .2) * mix(1., .3 + .7 * k.y, fade);
    // Paths worn pale by feet, damp near the sides
    s.albedo *= .85 + .3 * vnoise(vObj.xz * .8); s.rough = .74;
  } else if (vMat == 1) {
    float g = vnoise3(vObj * vec3(9., 2.2, 9.)) * .6 + vnoise3(vObj * 21.) * .4;
    s.albedo = vec3(.085, .046, .026) * (.6 + g * .9); s.rough = .6;
  } else if (vMat == 6) { s.albedo = vec3(.035, .036, .04) * (.7 + .6 * vnoise3(vObj * 14.)); s.metal = .55; s.rough = .48; }
  else if (vMat == 5) { s.albedo = vec3(.62, .38, .1) * (.75 + .4 * vnoise3(vObj * 11.)); s.metal = .85; s.rough = .36; }
  else if (vMat == 2) { s.albedo = vec3(.03, .02, .01); s.rough = .1; glow = vec3(1., .52, .16) * mix(.22, 2.2, uDusk) * (.7 + .5 * vnoise(vObj.xy * 3.)); }
  else if (vMat == 13) { s.albedo = vec3(.05, .038, .024); s.rough = .9; }
  else if (vMat == 10) s.albedo = vec3(.006);
  // Scorched and splintered as it takes hits
  float burn = vnoise3(vObj * .55) * .6 + vnoise3(vObj * 2.1) * .4;
  float hurt = smoothstep(1. - uScorch * .62, 1.04 - uScorch * .5, burn) * step(.02, uScorch);
  if (vMat == 0 || vMat == 14 || vMat == 8) s.albedo = mix(s.albedo, vec3(.012, .01, .009), hurt * .92);
  s.albedo *= mix(1., .5, wet); s.rough = mix(s.rough, .22, wet * .8);
  s.n = n;
  s.ao *= mix(.6, 1., smoothstep(-1., 2.5, vPos.y - uSeaY));
  float sun = hillLight(vPos.xz, vPos.y + 1.);
  if (sun > 0.) sun *= sunShadow(vPos, n, d, ign(gl_FragCoord.xy), 8);
  vec3 c = shade(s, vPos, v, sun);
  // Light thrown up by the water
  c += s.albedo * vec3(.05, .16, .17) * max(-n.y * .5 + .35, 0.) * smoothstep(4., 0., vPos.y - uSeaY) * uSunCol * .06;
  gl_FragColor = vec4(max(c, 0.) + glow, 1.);
}`

const SAIL = /* glsl */ `
attribute vec4 cloth;
uniform float uTime, uTug;
uniform vec4 uSet;
varying vec2 vUv;
varying vec3 vPos;
varying float vUp, vKind;
vec3 sail() {
  // u and v run 0 to 1 across the cloth; z is which sail from the bottom, w the drop in metres
  float open = cloth.z < -.5 ? uSet.w : cloth.z < .5 ? uSet.x : cloth.z < 1.5 ? uSet.y : uSet.z;
  vec3 p = position;
  float u = cloth.x, v = cloth.y;
  p.y += (1. - open) * (1. - v) * cloth.w * .94;
  float full = sin(3.14159 * u) * sin(3.14159 * min(v * 1.05 + .08, 1.));
  float flap = sin(uTime * 3.1 + position.y * .5 + u * 4.) * .06 + sin(uTime * 7.3 + u * 9. + v * 6.) * .025;
  p.z += (full * (.3 + uTug) * cloth.w * .3 + flap * (1. - v) * 1.6) * open + (1. - open) * full * .35;
  vUp = open;
  return p;
}`
const SAIL_VERT = /* glsl */ `
${SAIL}
void main() {
  vec3 p = sail();
  vUv = cloth.xy; vKind = cloth.z;
  vec4 w = modelMatrix * vec4(p, 1.);
  vPos = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`
const HOLES = /* glsl */ `
uniform float uRagged;
float hole(vec2 u, float kind) {
  float n = vnoise(u * vec2(5., 4.) + kind * 17.) * .62 + vnoise(u * 19. + kind * 3.) * .38;
  return n - (1. - uRagged) * .62 - .12;
}`
const SAIL_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vPos;
varying float vUp, vKind;
uniform vec3 uCam, uCloth, uMark;
uniform vec4 uClip;
uniform float uWater, uEmblem;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
${HOLES}
float disc(vec2 p, vec2 c, float r) { return smoothstep(r, r - .02, distance(p, c)); }
float bar(vec2 p, vec2 a, vec2 b, float r) { vec2 q = p - a, d = b - a; return smoothstep(r, r - .015, length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.))); }
/** A skull over crossed bones */
float skull(vec2 p) {
  float k = max(disc(p, vec2(.5, .56), .17), bar(p, vec2(.44, .42), vec2(.56, .42), .055));
  k = max(k, max(bar(p, vec2(.24, .24), vec2(.76, .46), .028), bar(p, vec2(.76, .24), vec2(.24, .46), .028)) * (1. - disc(p, vec2(.5, .54), .2)));
  k *= 1. - max(max(disc(p, vec2(.435, .55), .05), disc(p, vec2(.565, .55), .05)), disc(p, vec2(.5, .48), .022));
  return k;
}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  float h = hole(vUv, vKind);
  if (h < 0. && uRagged < .97) discard;
  vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos))), v = normalize(uCam - vPos);
  if (dot(n, v) < 0.) n = -n;
  Surf s;
  float seam = smoothstep(.03, .0, abs(fract(vUv.x * 9.) - .5) - .47);
  float weave = vnoise(vUv * vec2(190., 160.)) * .5 + vnoise(vUv * 14.) * .5;
  s.albedo = uCloth * (.8 + .3 * weave) * mix(1., .8, seam);
  s.albedo *= mix(.72, 1., smoothstep(0., .2, vUv.y)) * mix(1., .8, smoothstep(.9, 1., vUv.y));
  if (uEmblem > .5 && vKind > -.5 && vKind < .5) s.albedo = mix(s.albedo, uMark, skull(vec2(vUv.x, vUv.y * .8 + .1)) * smoothstep(.75, 1., vUp) * (.8 + .2 * weave));
  s.albedo *= mix(.25, 1., smoothstep(0., .06, h + step(.97, uRagged)));
  s.metal = 0.; s.rough = .92; s.n = n; s.ao = 1.; s.thin = .85; s.through = vec3(1.1, .92, .66);
  float d = distance(vPos, uCam);
  float sun = hillLight(vPos.xz, vPos.y);
  if (sun > 0.) sun *= sunShadow(vPos, n, d, ign(gl_FragCoord.xy), 6);
  vec3 c = shade(s, vPos, v, sun);
  // Canvas lit from behind glows
  c += s.albedo * s.through * uSunCol * sun * max(-dot(n, uSun), 0.) * .3;
  gl_FragColor = vec4(max(c, 0.), 1.);
}`
const SAIL_CAST = /* glsl */ `
${SAIL}
varying float vSolid;
void main() { vec3 p = sail(); vUv = cloth.xy; vKind = cloth.z; vSolid = 1.; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.); }`
const SAIL_HOLE = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying float vKind;
${NOISE}
${HOLES}
void main() { if (uRagged < .97 && hole(vUv, vKind) < 0.) discard; gl_FragColor = vec4(1.); }`
const CAST =
  'void main() { gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }'

/** Square sails on every yard, plus three-cornered ones out to the bowsprit. */
function rig(s: Ship) {
  const c = s.def
  const pos: number[] = []
  const cloth: number[] = []
  const index: number[] = []
  const sheet = (
    f: (u: number, v: number) => readonly number[],
    which: number,
    drop: number,
    nu = 12,
    nv = 9,
  ) => {
    const at = pos.length / 3
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const [u, v] = [i / nu, j / nv]
        pos.push(...f(u, v))
        cloth.push(u, v, which, drop)
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = at + j * (nu + 1) + i
        index.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1)
      }
  }
  for (const [t, high] of c.masts) {
    const z = (t - 0.5) * c.long + 0.45
    const base = t < c.aft ? c.deck + c.rise : c.deck
    const w = c.beam * 0.78 * (high > 20 ? 1 : 0.92)
    const yards = [
      [0.3, 0.98],
      [0.53, 0.84],
      [0.76, 0.62],
      [0.94, 0.42],
    ] as const
    for (let k = 0; k < 3; k++) {
      const [lo, lw] = yards[k]
      const [hi, hw] = yards[k + 1]
      // The lowest sail hangs from the second yard almost to the first
      const y0 = base + high * lo + 0.35
      const y1 = base + high * hi - 0.1
      sheet(
        (u, v) => {
          const half = w * (lw + (hw - lw) * v) * 0.95
          return [(u * 2 - 1) * half, y0 + (y1 - y0) * v + (1 - v) * Math.sin(Math.PI * u) * 0.7, z]
        },
        k,
        y1 - y0,
      )
    }
  }
  const [t0, h0] = c.masts[0]
  const zm = (t0 - 0.5) * c.long
  const top = c.deck + c.rail + 0.55 * c.rail
  const nose = [0, top + c.long * 0.07, c.long * 0.5 + c.long * 0.17]
  for (const [a, b] of [
    [0.86, 0.98],
    [0.62, 0.62],
  ] as const) {
    const head = [0, c.deck + h0 * a, zm + 0.3]
    const tack = [0, top + (nose[1] - top) * b, c.long * 0.5 + (nose[2] - c.long * 0.5) * b]
    const clew = [0.5, c.deck + 3.2, zm + 1.6 + (1 - b) * 1.4]
    sheet(
      (u, v) => {
        // From the foot up to one point at the head
        const p = [0, 1, 2].map(
          (i) =>
            tack[i] + (clew[i] - tack[i]) * u + (head[i] - (tack[i] + (clew[i] - tack[i]) * u)) * v,
        )
        p[0] += Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v + 0.15)) * 1.2
        return p
      },
      -1,
      0.02,
      8,
      10,
    )
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('cloth', new Float32BufferAttribute(cloth, 4))
  g.setIndex(index)
  return g
}
/** A long flag at the top of the tallest mast. */
function pennant(s: Ship) {
  const pos: number[] = []
  const cloth: number[] = []
  const index: number[] = []
  const N = 14
  for (let i = 0; i <= N; i++)
    for (const v of [0, 1]) {
      const u = i / N
      pos.push(0, (v - 0.5) * 1.15 * (1 - u * 0.45), -u * (s.kind === 'sloop' ? 2.6 : 3.6))
      cloth.push(u, v, 5, 0)
    }
  for (let i = 0; i < N; i++) index.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2)
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('cloth', new Float32BufferAttribute(cloth, 4))
  g.setIndex(index)
  return g
}
const FLAG_VERT = /* glsl */ `
attribute vec4 cloth;
uniform float uTime;
varying vec2 vUv;
varying vec3 vPos;
varying float vUp, vKind;
void main() {
  vec3 p = position;
  float u = cloth.x;
  p.x += sin(uTime * 7. - u * 8.) * .32 * u; p.y += sin(uTime * 4.1 - u * 5.) * .16 * u;
  vUv = vec2(1. - u, cloth.y); vUp = 1.; vKind = 0.;
  vec4 w = modelMatrix * vec4(p, 1.); vPos = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

interface Paint {
  hull: RGB
  stripe: RGB
  cloth: RGB
  mark: RGB
  emblem: boolean
}
const PAINT: Record<Role | 'mine', Paint> = {
  mine: {
    hull: [0.17, 0.085, 0.04],
    stripe: [0.24, 0.022, 0.016],
    cloth: [0.74, 0.68, 0.55],
    mark: [0.03, 0.03, 0.03],
    emblem: true,
  },
  trader: {
    hull: [0.24, 0.135, 0.062],
    stripe: [0.5, 0.34, 0.1],
    cloth: [0.8, 0.77, 0.68],
    mark: [0, 0, 0],
    emblem: false,
  },
  raider: {
    hull: [0.075, 0.05, 0.036],
    stripe: [0.03, 0.03, 0.032],
    cloth: [0.13, 0.115, 0.1],
    mark: [0.6, 0.57, 0.5],
    emblem: true,
  },
  navy: {
    hull: [0.15, 0.09, 0.045],
    stripe: [0.62, 0.55, 0.4],
    cloth: [0.86, 0.86, 0.84],
    mark: [0.02, 0.06, 0.25],
    emblem: false,
  },
  vixen: {
    hull: [0.12, 0.05, 0.035],
    stripe: [0.5, 0.05, 0.03],
    cloth: [0.46, 0.045, 0.03],
    mark: [0.85, 0.75, 0.55],
    emblem: true,
  },
  boss: {
    hull: [0.045, 0.05, 0.046],
    stripe: [0.05, 0.12, 0.1],
    cloth: [0.07, 0.085, 0.08],
    mark: [0.32, 0.62, 0.5],
    emblem: true,
  },
}
const v3 = (c: RGB) => ({ value: new Vector3(...c) })
const turn = new Quaternion()

/** One ship on screen: hull, sails that fill and tear, a flag. */
export class ShipView {
  readonly group = new Group()
  readonly casts: Mesh[] = []
  readonly turn = new Quaternion()
  readonly ship: Ship
  private readonly sails: {
    uSet: { value: Float32Array }
    uTug: { value: number }
    uRagged: { value: number }
  }
  private readonly wood: { uScorch: { value: number }; uSeaY: { value: number } }
  private readonly flag: Mesh
  private readonly mast: Vector3
  private readonly trash: { dispose(): void }[] = []
  private pull = 0

  constructor(ship: Ship, role: Role | 'mine') {
    this.ship = ship
    const p = PAINT[role]
    const wood = {
      ...U,
      uHullCol: v3(p.hull),
      uStripe: v3(p.stripe),
      uScorch: { value: 0 },
      uSeaY: { value: 0 },
      uDusk: DUSK,
    }
    this.wood = wood
    const cloth = {
      ...U,
      uCloth: v3(p.cloth),
      uMark: v3(p.mark),
      uEmblem: { value: p.emblem ? 1 : 0 },
      uSet: { value: new Float32Array(4) },
      uTug: { value: 0 },
      uRagged: { value: 1 },
    }
    this.sails = cloth
    const hull = new ShaderMaterial({
      uniforms: wood,
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: 2,
    })
    const sail = new ShaderMaterial({
      uniforms: cloth,
      vertexShader: SAIL_VERT,
      fragmentShader: SAIL_FRAG,
      side: 2,
    })
    const flag = new ShaderMaterial({
      uniforms: {
        ...cloth,
        uCloth: v3(
          role === 'mine'
            ? [0.02, 0.02, 0.022]
            : role === 'navy'
              ? [0.03, 0.09, 0.35]
              : role === 'trader'
                ? [0.6, 0.45, 0.1]
                : [0.03, 0.03, 0.03],
        ),
        uMark: v3([0.75, 0.72, 0.66]),
        uRagged: { value: 1 },
      },
      vertexShader: FLAG_VERT,
      fragmentShader: SAIL_FRAG,
      side: 2,
    })
    const cast = new ShaderMaterial({
      vertexShader: CAST,
      fragmentShader: 'void main() { gl_FragColor = vec4(1.); }',
      side: 2,
    })
    const cut = new ShaderMaterial({
      uniforms: cloth,
      vertexShader: SAIL_CAST,
      fragmentShader: SAIL_HOLE,
      side: 2,
    })
    const g = rig(ship)
    const f = pennant(ship)
    const body = new Mesh(shapes![ship.kind], hull)
    const canvas = new Mesh(g, sail)
    this.flag = new Mesh(f, flag)
    this.group.add(body, canvas, this.flag)
    this.casts.push(new Mesh(shapes![ship.kind], cast), new Mesh(g, cut))
    for (const m of [body, canvas, this.flag, ...this.casts]) {
      m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false
      m.frustumCulled = false
    }
    const [t, h] = ship.def.masts.reduce((a, b) => (b[1] > a[1] ? b : a))
    this.mast = new Vector3(
      0,
      (t < ship.def.aft ? ship.def.deck + ship.def.rise : ship.def.deck) + h + 0.2,
      (t - 0.5) * ship.def.long - 0.3,
    )
    this.trash.push(hull, sail, flag, cast, cut, g, f)
  }
  update(dt: number, wind: Wind, sea: number) {
    const s = this.ship
    this.turn.setFromEuler(new Euler(s.pitch, s.yaw, s.roll, 'YXZ'))
    const m = new Matrix4().compose(new Vector3(s.x, s.y, s.z), this.turn, new Vector3(1, 1, 1))
    for (const o of [...this.group.children, ...this.casts]) (o as Mesh).matrixWorld.copy(m)
    // The flag shows where the wind goes.
    turn.setFromAxisAngle(new Vector3(0, 1, 0), wrapAngle(wind.to + Math.PI - s.yaw))
    const at = this.mast.clone().applyMatrix4(m)
    this.flag.matrixWorld.compose(at, this.turn.clone().multiply(turn), new Vector3(1, 1, 1))
    const k = s.sails
    const { value } = this.sails.uSet
    // Lower sails first, then the ones above, and the front ones as soon as anything is up
    value[1] = Math.min(1, k)
    value[0] = Math.max(0, Math.min(1, k - 1))
    value[2] = Math.max(0, Math.min(1, k - 2))
    value[3] = Math.min(1, k * 2)
    const full = 0.25 + 0.75 * Math.max(0, Math.cos(wrapAngle(wind.to - s.yaw) * 0.55))
    this.pull = damp(this.pull, full * wind.force, 1.5, dt)
    this.sails.uTug.value = this.pull
    this.sails.uRagged.value = s.canvas
    this.wood.uScorch.value = 1 - s.hull / s.most
    this.wood.uSeaY.value = sea
  }
  set visible(on: boolean) {
    this.group.visible = on
    for (const c of this.casts) c.visible = on
  }
  /** 0 near: every shadow map; further off only the wide ones */
  set far(d: number) {
    for (const c of this.casts) c.userData.skip = d < 60 ? 0 : d < 260 ? 1 : 7
  }
  dispose() {
    for (const t of this.trash) t.dispose()
  }
}
/** 0 by day, 1 in the dark of the storm: lanterns and windows brighten */
export const DUSK = { value: 0 }
