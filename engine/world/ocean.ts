import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector3,
  Vector4,
} from 'three'
import { LIGHT, NOISE, SHADOW, SKY } from '../render/glsl'
import { U } from '../render/uniforms'
import { HEIGHT, HILLSHADE } from './terrain'

export interface WaveLike {
  dx: number
  dz: number
  k: number
  w: number
  amp: number
  steep: number
  phase: number
}
/** Hulls the water has to stay out of and foam around. */
export const HULLS = 8

const SWELL = /* glsl */ `
uniform vec4 uWaveA[WAVES], uWaveB[WAVES];
uniform vec3 uStormAt;
uniform float uSea;
float stormAt(vec2 p) { return smoothstep(uStormAt.z, uStormAt.z * .55, distance(p, uStormAt.xy)); }
float swellAt(vec2 p, float ground) { return clamp(-ground / 11., .12, 1.) * (1. + stormAt(p) * 1.5); }
`
const VERT = /* glsl */ `
${HEIGHT}
${SWELL}
uniform vec3 uCam;
varying vec3 vPos;
varying vec2 vFrom;
varying float vSize;
void main() {
  vec2 p = position.xz + uCam.xz;
  float gap = position.y;
  float size = swellAt(p, heightAt(p));
  vec3 o = vec3(0.);
  for (int i = 0; i < WAVES; i++) {
    vec4 a = uWaveA[i], b = uWaveB[i];
    // Waves shorter than the gaps between corners are left to the shading.
    float keep = smoothstep(.45, .18, gap * a.z / 6.283);
    float t = dot(a.xy, p) * a.z - b.x * uSea + b.w;
    o += vec3(a.x * cos(t) * b.y * b.z, sin(t) * b.y, a.y * cos(t) * b.y * b.z) * keep;
  }
  vFrom = p; vSize = size;
  vPos = vec3(p.x, 0., p.y) + o * size;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vPos;
varying vec2 vFrom;
varying float vSize;
uniform vec3 uCam;
uniform vec4 uClip;
uniform float uTime, uMirrorOn, uFlat;
uniform sampler2D uMirror;
uniform mat4 uMirrorMat;
uniform vec4 uHull[HULLS], uHullB[HULLS];
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
${SWELL}
/** Half width of a hull at a share of its length from the stern */
float plan(float t) { return t < .5 ? mix(.76, 1., smoothstep(0., .42, t)) : pow(max(0., 1. - pow((t - .5) * 2., 2.7)), .85); }
/** Broken, stringy foam */
float lace(vec2 p) {
  vec2 q = p + vec2(vnoise(p * .7), vnoise(p * .7 + 9.)) * 1.6;
  float a = 1. - abs(vnoise(q) * 2. - 1.), b = 1. - abs(vnoise(q * 2.3 + 4.) * 2. - 1.);
  return a * .6 + b * .4;
}
void main() {
  if (uClip.w < .99 || uClip.y > .5) discard;
  vec2 p = vPos.xz;
  float d = distance(vPos, uCam);
  vec3 v = normalize(uCam - vPos);
  // --- Shape of the surface, worked out exactly for every pixel ---
  vec2 g = vec2(0.);
  float fold = 0., high = 0.;
  for (int i = 0; i < WAVES; i++) {
    vec4 a = uWaveA[i], b = uWaveB[i];
    float keep = smoothstep(.9, .3, d * a.z * .0016);
    float t = dot(a.xy, vFrom) * a.z - b.x * uSea + b.w;
    g += a.xy * cos(t) * b.y * a.z * keep;
    fold += sin(t) * b.y * b.z * a.z;
    high += sin(t) * b.y;
  }
  g *= vSize * mix(1., .4, smoothstep(80., 700., d)); fold *= vSize;
  float storm = stormAt(p);
  float far = 1. / (1. + d * .013);
  vec2 q = p * .55 + vec2(uTime * .5, uTime * .32);
  float amp = (.11 + storm * .1) * mix(.35, 1., clamp(vSize, 0., 1.));
  for (int i = 0; i < 4; i++) {
    float e = .12, h = vnoise(q);
    g += vec2(vnoise(q + vec2(e, 0.)) - h, vnoise(q + vec2(0., e)) - h) / e * amp * far;
    q = mat2(.8, .6, -.6, .8) * q * 2.07 + vec2(uTime * .37, -uTime * .28); amp *= .72;
  }
  vec3 n = normalize(vec3(-g.x, 1., -g.y));
  // Far waves seen edge-on would show their backs: lean them towards the eye instead.
  n = normalize(n + v * max(.06 - dot(n, v), 0.) * 1.6);

  // --- Hulls: no water inside, foam along the sides, a wake behind ---
  float churn = 0., glassy = 0.;
  for (int i = 0; i < HULLS; i++) {
    vec4 a = uHull[i], b = uHullB[i];
    if (b.x < 1.) continue;
    vec2 r = p - a.xy;
    if (dot(r, r) > 26000.) continue;
    float s = sin(a.z), c = cos(a.z);
    float on = dot(r, vec2(s, c)), side = abs(r.x * c - r.y * s);
    float t = on / b.x + .5, half_ = b.y * .5;
    if (t > -.01 && t < 1.) {
      float w = half_ * plan(clamp(t, 0., 1.));
      if (side < w * .93 && b.w > .5) discard;
      churn += smoothstep(.7 + a.w * .07 * smoothstep(1., .3, t), 0., side - w) * (.3 + a.w * .035) * smoothstep(0., .6, a.w) * smoothstep(-.01, .12, t) * step(0., side - w * .9);
    }
    // Bow wave spreading back at a fixed angle, and churned water dead astern
    float back = b.x * .47 - on;
    if (back > 0. && a.w > .8) {
      float arm = half_ * .15 + back * .31;
      float age = back / (a.w * 7. + 8.);
      churn += smoothstep(1.6 + back * .05, 0., abs(side - arm)) * exp(-age * 2.1) * a.w * .075;
      float tail = back - b.x * .9;
      if (tail > 0.) {
        float w = half_ * .55 + tail * .06;
        churn += smoothstep(w, w * .25, side) * exp(-tail / (a.w * 5. + 3.)) * min(a.w * .075, .75) * smoothstep(0., 2.5, tail + 1.);
        glassy += smoothstep(w * 1.2, w * .5, side) * exp(-tail / (a.w * 14. + 8.));
      }
    }
  }

  // --- Colour ---
  float deep = max(vPos.y - heightAt(p), 0.);
  float sun = hillLight(p, 1.) * sunShadow(vPos, vec3(0., 1., 0.), d, ign(gl_FragCoord.xy), 5);
  vec3 ambient = skyLight(vec3(0., 1., 0.));
  vec3 sand = vec3(.42, .36, .24) * exp(-deep * vec3(.55, .16, .13));
  vec3 body = mix(sand + vec3(.02, .2, .2) * (1. - exp(-deep * .35)), vec3(.004, .036, .062), 1. - exp(-deep * .16));
  body = mix(body, vec3(.012, .035, .042), storm * .8);
  vec3 c = body * (uSunCol * sun * max(uSun.y, .1) * .42 + ambient);
  // Sunlight through the thin tops of waves
  float back = pow(max(dot(-v, normalize(vec3(uSun.x, .12, uSun.z))), 0.), 3.);
  c += vec3(.01, .16, .13) * uSunCol * sun * max(high * vSize + .25, 0.) * (back * .6 + .05) * (1. - storm * .6);
  float fr = .02 + .98 * pow(1. - max(dot(n, v), 0.), 5.);
  fr *= mix(1., .72, smoothstep(30., 900., d));
  vec3 r = reflect(-v, n); r.y = abs(r.y) + .02;
  vec3 sky = envAt(normalize(r), .035 + .05 * smoothstep(60., 1200., d));
  if (uMirrorOn > .5) {
    vec4 m = uMirrorMat * vec4(vPos.x + n.x * (3. + d * .12), 0., vPos.z + n.z * (3. + d * .12), 1.);
    vec2 u = m.xy / m.w;
    vec4 seen = texture2D(uMirror, u);
    float ok = step(.0, u.x) * step(u.x, 1.) * step(0., u.y) * step(u.y, 1.);
    sky = mix(sky, seen.rgb, ok * .8 * smoothstep(900., 300., d));
  }
  c = mix(c, sky, fr);
  c += uSunCol * sun * ggx(n, v, uSun, mix(.13, .24, smoothstep(40., 900., d))) * .055;

  // --- Foam ---
  vec2 fp = vFrom * .8 - g * 1.2;
  float web = lace(fp + uTime * .05), fine = lace(fp * 3.1 + 7.);
  float caps = smoothstep(.42, .95, fold + storm * .16) * smoothstep(.4, .75, web * .7 + fine * .4);
  float edge = deep + sin(uTime * .7 + vnoise(p * .09) * 7.) * .28;
  float surf = smoothstep(1.5, .25, edge) * smoothstep(.45, .7, web * .6 + fine * .4) + smoothstep(.34, .06, edge) * .8;
  surf += smoothstep(.25, .0, abs(edge - 1.9 - vnoise(p * .2) * .8)) * .35 * fine;
  float wake = clamp(churn, 0., 1.) * smoothstep(.72 - churn * .3, 1. - churn * .16, web * .55 + fine * .55);
  float foam = clamp(max(max(caps * .85, surf), wake) , 0., 1.) * mix(1., .55, smoothstep(200., 1500., d));
  vec3 white = vec3(.82, .86, .88) * (uSunCol * sun * .3 + ambient * .95);
  c = mix(c, white, foam);
  c = mix(c, c * 1.15 + ambient * .01, glassy * .25);
  gl_FragColor = vec4(max(c, 0.), 1.);
}`

/** Rings around the camera: tight nearby, wide far out. The gap to the next ring rides in y. */
function rings() {
  const R = 190
  const S = 256
  const pos: number[] = []
  const index: number[] = []
  for (let j = 0; j <= R; j++) {
    const t = j / R
    const r = 0.6 * (Math.exp(t * 9.35) - 1) + t * 22
    const gap = Math.max((0.6 * 9.35 * Math.exp(t * 9.35) + 22) / R, (r * Math.PI * 2) / S)
    for (let i = 0; i < S; i++) {
      const a = ((i + (j % 2) * 0.5) / S) * Math.PI * 2
      pos.push(Math.sin(a) * r, gap, Math.cos(a) * r)
    }
  }
  for (let j = 0; j < R; j++)
    for (let i = 0; i < S; i++) {
      const n = (i + 1) % S
      const [a, b, c, d] = [j * S + i, j * S + n, (j + 1) * S + i, (j + 1) * S + n]
      if (j % 2) index.push(a, c, d, a, d, b)
      else index.push(a, c, b, b, c, d)
    }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  return g
}

/** Open sea: the same waves the ships ride on, with depth, foam and wakes. */
export class Ocean {
  readonly mesh: Mesh
  readonly uniforms

  constructor(waves: readonly WaveLike[]) {
    this.uniforms = {
      ...U,
      uWaveA: { value: waves.map((w) => new Vector4(w.dx, w.dz, w.k, 0)) },
      uWaveB: { value: waves.map((w) => new Vector4(w.w, w.amp, w.steep, w.phase)) },
      uStormAt: { value: new Vector3(1e5, 1e5, 1) },
      uSea: { value: 0 },
      /** x, z, heading, speed */
      uHull: { value: Array.from({ length: HULLS }, () => new Vector4()) },
      /** Length, beam, -, 1 if water is kept out */
      uHullB: { value: Array.from({ length: HULLS }, () => new Vector4()) },
    }
    const defines = { WAVES: waves.length, HULLS }
    this.mesh = new Mesh(
      rings(),
      new ShaderMaterial({
        uniforms: this.uniforms,
        defines,
        vertexShader: VERT,
        fragmentShader: FRAG,
        side: 2,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5
  }
  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as ShaderMaterial).dispose()
  }
}
