import {
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  NearestFilter,
  NoToneMapping,
  PerspectiveCamera as Perspective,
  type PerspectiveCamera,
  type Scene,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import type { Look } from '../world/look'
import { HEIGHT, HILLSHADE } from '../world/terrain'
import { LIGHT, NOISE, SHADOW, SKY } from './glsl'
import { Pass } from './pass'
import { Shadows } from './shadows'
import { U } from './uniforms'

export interface Quality {
  name: 'High' | 'Medium' | 'Low'
  /** Most pixels drawn, in millions */
  pixels: number
  samples: number
  shadow: number
  shadowFar: readonly [number, number, number]
  /** Steps through the air for light shafts */
  shafts: number
  blur: number
  mirror: number
  trees: number
  ground: number
  trail: number
}
export const QUALITY: readonly Quality[] = [
  {
    name: 'High',
    pixels: 2.1,
    samples: 4,
    shadow: 2048,
    shadowFar: [15, 62, 280],
    shafts: 20,
    blur: 12,
    mirror: 0.5,
    trees: 1,
    ground: 1024,
    trail: 2048,
  },
  {
    name: 'Medium',
    pixels: 1.45,
    samples: 4,
    shadow: 1536,
    shadowFar: [13, 50, 190],
    shafts: 12,
    blur: 8,
    mirror: 0.35,
    trees: 0.75,
    ground: 1024,
    trail: 1536,
  },
  {
    name: 'Low',
    pixels: 0.8,
    samples: 0,
    shadow: 1024,
    shadowFar: [12, 40, 130],
    shafts: 8,
    blur: 6,
    mirror: 0.25,
    trees: 0.5,
    ground: 512,
    trail: 1024,
  },
]

const DEPTH = /* glsl */ `
uniform highp sampler2D uDepth;
uniform mat4 uUnproject;
vec3 worldAt(vec2 uv, float z) {
  vec4 q = uUnproject * vec4(vec3(uv, z) * 2. - 1., 1.);
  return q.xyz / q.w;
}
`
const AIR = /* glsl */ `
uniform vec3 uHazeSun, uHazeFar;
uniform vec3 uHaze;
uniform float uWater;
/** How much air lies between two points, thinner higher up */
float airBetween(vec3 a, vec3 b, float base) {
  float l = distance(a, b), y0 = a.y - base, y1 = b.y - base;
  float k = 1. / uHaze.y;
  float d = y1 - y0;
  float e0 = exp(-clamp(y0 * k, -1.5, 8.)), e1 = exp(-clamp(y1 * k, -1.5, 8.));
  float m = abs(d) < .5 ? e0 : (e0 - e1) / (d * k);
  return l * uHaze.x * clamp(m, 0., 4.);
}
vec3 hazeCol(vec3 d) {
  float s = max(dot(d, uSun), 0.);
  return mix(uHazeFar, uHazeSun, .05 + .95 * pow(s, 6.));
}
`

/** Light shafts: walks through the air and asks, at each step, whether the sun reaches it. */
const SHAFTS = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uCam;
uniform float uTime, uFrame, uShaft, uBase;
${DEPTH}
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
${AIR}
void main() {
  float z = texture2D(uDepth, vUv).r;
  vec3 to = worldAt(vUv, z);
  vec3 ray = to - uCam;
  float l = min(length(ray), uShadowFar.z * .8);
  vec3 d = normalize(ray);
  float grain = ign(gl_FragCoord.xy + 5.588 * mod(uFrame, 32.));
  float s = max(dot(d, uSun), 0.);
  float phase = .1 + 1.15 * pow(s, 7.) + .4 * pow(s, 2.);
  float lit = 0., lamp = 0.;
  float last = 0.;
  for (int i = 0; i < STEPS; i++) {
    float t = (float(i) + grain) / float(STEPS);
    t = t * t * l;
    float w = t - last; last = t;
    vec3 p = uCam + d * t;
    float thick = exp(-max(p.y - uBase, 0.) / (uHaze.y * .55));
    thick *= .55 + .9 * vnoise3(p * .07 + vec3(uTime * .12, 0., 0.));
    if (phase > .12) {
      int c = t < uShadowFar.x ? 0 : t < uShadowFar.y ? 1 : 2;
      vec3 q = (uShadowMat[c] * vec4(p, 1.)).xyz;
      float open = shadowTap(c, q);
      if (t > 60.) open *= hillLight(p.xz, p.y - heightAt(p.xz));
      lit += open * thick * w;
    }
    if (uLamp > 0.) lamp += lampAt(p) * thick * w * exp(-t * .035);
  }
  vec3 c = uSunCol * lit * phase * uShaft * .001;
  c += vec3(1., .85, .64) * lamp * .0016;
  gl_FragColor = vec4(min(c, vec3(20.)), 1.);
}`

/** Soft shade where things meet: looks at the depth around each point for anything standing over it. */
const SHADE = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec2 uRes;
uniform vec3 uCam;
uniform float uFrame, uReach, uFlat;
${DEPTH}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
vec3 at(vec2 u) { return worldAt(u, texture2D(uDepth, u).r); }
void main() {
  float z = texture2D(uDepth, vUv).r;
  vec3 p = worldAt(vUv, z);
  float d = distance(p, uCam);
  if (z >= 1. || d > 160. || uFlat > .5) { gl_FragColor = vec4(1.); return; }
  vec2 px = 1.5 / uRes;
  vec3 r = at(vUv + vec2(px.x, 0.)) - p, l = p - at(vUv - vec2(px.x, 0.));
  vec3 u = at(vUv + vec2(0., px.y)) - p, b = p - at(vUv - vec2(0., px.y));
  // The nearer neighbour is on the same surface, the other may be past an edge.
  vec3 n = normalize(cross(dot(r, r) < dot(l, l) ? r : l, dot(u, u) < dot(b, b) ? u : b));
  float turn = ign(gl_FragCoord.xy + 5.3 * mod(uFrame, 8.)) * 6.2832;
  float shut = 0.;
  float wide = uReach * uRes.y * .9 / d;
  for (int i = 0; i < 12; i++) {
    float k = (float(i) + .5) / 12., a = turn + float(i) * 2.39996;
    vec2 o = vec2(cos(a), sin(a)) * sqrt(k) * min(wide, uRes.y * .16) / uRes;
    vec3 v = at(vUv + o) - p;
    float q = dot(v, v);
    shut += max(dot(v, n) - .02 - d * .0009, 0.) / (q + .03) * smoothstep(uReach * uReach * 2.4, 0., q);
  }
  float open = clamp(1. - shut * .3 * uReach, 0., 1.);
  gl_FragColor = vec4(vec3(mix(open * open, 1., smoothstep(90., 160., d))), 1.);
}`

/** Evens out the grain of the light shafts without smearing them over edges. */
const SMOOTH = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap;
uniform highp sampler2D uDepth;
uniform vec2 uStep, uNear;
float lin(float z) { return uNear.x * uNear.y / (uNear.y - z * (uNear.y - uNear.x)); }
void main() {
  float z = lin(texture2D(uDepth, vUv).r);
  vec4 s = vec4(0); float t = 0.;
  for (int i = -4; i <= 4; i++) {
    vec2 u = vUv + uStep * float(i);
    float w = exp(-float(i * i) * .09) * max(.02, 1. - abs(lin(texture2D(uDepth, u).r) - z) / (z * .12 + .5));
    s += texture2D(uMap, u) * w; t += w;
  }
  gl_FragColor = s / t;
}`

/** Scene, air, shafts and spray put together. Alpha marks things that must stay sharp. */
const JOIN = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap, uShafts, uSpray, uContact;
uniform vec3 uCam;
uniform float uBase;
${DEPTH}
${SKY}
${AIR}
void main() {
  vec4 m = texture2D(uMap, vUv);
  vec3 c = clamp(m.rgb, 0., 60.);
  if (c != c) c = vec3(0);
  float z = texture2D(uDepth, vUv).r;
  vec3 to = worldAt(vUv, z), d = normalize(to - uCam);
  c *= mix(vec3(1.), vec3(texture2D(uContact, vUv).r), .85);
  float air = z >= 1. ? .3 * exp(-max(d.y, 0.) * 18.) + step(d.y, 0.) : 1. - exp(-airBetween(uCam, to, uBase));
  c = mix(c, hazeCol(d), clamp(air, 0., 1.));
  c += texture2D(uShafts, vUv).rgb;
  vec4 s = texture2D(uSpray, vUv);
  c = c * (1. - s.a) + s.rgb;
  gl_FragColor = vec4(c, m.a * (1. - s.a) + s.a);
}`

/** Smears each pixel along the way it moved since the last frame. Cars are left sharp. */
const MOTION = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap;
uniform vec2 uRes;
uniform mat4 uWas;
uniform float uBlur, uFrame;
${DEPTH}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main() {
  vec4 c = texture2D(uMap, vUv);
  float z = min(texture2D(uDepth, vUv).r, .99999);
  vec4 was = uWas * vec4(worldAt(vUv, z), 1.);
  vec2 v = (vUv - (was.xy / was.w * .5 + .5)) * uBlur;
  v = was.w > 0. ? v : vec2(0);
  float l = length(v * uRes);
  v *= min(1., .045 * uRes.y / max(l, .001));
  if (l < .7 || c.a < .5) { gl_FragColor = c; return; }
  float grain = ign(gl_FragCoord.xy + 3.7 * mod(uFrame, 16.)) - .5;
  vec3 s = c.rgb; float t = 1.;
  for (int i = 0; i < TAPS; i++) {
    float k = (float(i) + .5 + grain) / float(TAPS) - .5;
    vec4 q = textureLod(uMap, vUv + v * k, 0.);
    float w = smoothstep(.4, .9, q.a);
    s += q.rgb * w; t += w;
  }
  gl_FragColor = vec4(s / t, 1.);
}`

const DOWN = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap;
uniform vec2 uPx;
uniform float uFirst;
vec3 tap(vec2 o) {
  vec3 c = clamp(texture2D(uMap, vUv + o * uPx).rgb, 0., 60.);
  // One very bright pixel must not make the whole glow flicker.
  return uFirst > .5 ? c / (1. + max(c.r, max(c.g, c.b)) * .12) : c;
}
void main() {
  vec3 c = tap(vec2(0)) * .125;
  c += (tap(vec2(-1, -1)) + tap(vec2(1, -1)) + tap(vec2(-1, 1)) + tap(vec2(1, 1))) * .125;
  c += (tap(vec2(-2, -2)) + tap(vec2(2, -2)) + tap(vec2(-2, 2)) + tap(vec2(2, 2))) * .03125;
  c += (tap(vec2(-2, 0)) + tap(vec2(2, 0)) + tap(vec2(0, 2)) + tap(vec2(0, -2))) * .0625;
  gl_FragColor = vec4(c, 1.);
}`
const UP = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap, uMore;
uniform vec2 uPx;
vec3 tap(vec2 o) { return texture2D(uMore, vUv + o * uPx).rgb; }
void main() {
  vec3 c = tap(vec2(0)) * .25 + (tap(vec2(-1, 0)) + tap(vec2(1, 0)) + tap(vec2(0, -1)) + tap(vec2(0, 1))) * .125
    + (tap(vec2(-1, -1)) + tap(vec2(1, -1)) + tap(vec2(-1, 1)) + tap(vec2(1, 1))) * .0625;
  gl_FragColor = vec4(mix(texture2D(uMap, vUv).rgb, c, .62), 1.);
}`

/** Film: exposure, glow, tone curve, grade, vignette, grain, and a last smoothing of edges. */
const FILM = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap, uBloom;
uniform vec2 uRes;
uniform vec4 uGrade;
uniform vec3 uLow, uHigh, uInk;
uniform float uTime, uFade, uSmooth, uRush, uFlat, uGrain, uSteps, uBrush;
uniform vec3 uLineInk, uCam;
uniform mat4 uUnproject;
uniform highp sampler2D uDepth;
float inoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  #define Q(o) fract(sin(dot(i + o, vec2(127.1, 311.7))) * 43758.5453)
  return mix(mix(Q(vec2(0)), Q(vec2(1, 0)), f.x), mix(Q(vec2(0, 1)), Q(vec2(1)), f.x), f.y);
}
vec3 curve(vec3 c) {
  // AgX: keeps bright colours from turning into flat neon.
  const mat3 IN = mat3(.842479062253094, .0423282422610123, .0423756549057051,
    .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104);
  const mat3 OUT = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438,
    -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116);
  c = IN * max(c, 1e-10);
  c = clamp((log2(c) + 12.47393) / 16.5, 0., 1.);
  vec3 a = c * c, b = a * a;
  c = 15.5 * b * a - 40.14 * b * c + 31.96 * b - 6.868 * a * c + .4298 * a + .1191 * c - .00232;
  // A touch more punch than the neutral curve
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = pow(max(c, 0.), vec3(uGrade.y * 1.22));
  l = dot(c, vec3(.2126, .7152, .0722));
  c = l + (c - l) * uGrade.z * 1.28;
  return OUT * c;
}
vec3 look(vec2 u) { return texture2D(uMap, u).rgb; }
float lum(vec3 c) { c = c * uGrade.x; return dot(c / (1. + c), vec3(.299, .587, .114)); }
float zAt(vec2 u) { return texture2D(uDepth, u).r; }
/** Outlines where depth breaks or folds, and where colour changes sharply. */
float outline(vec2 u, float wide) {
  // Whole pixels only: depth cannot be read in between without making false creases.
  vec2 e = max(1., floor(wide + .5)) / uRes;
  u = (floor(u * uRes) + .5) / uRes;
  float z = zAt(u), room = max(1. - z, 1e-6);
  // Flat faces are straight lines in this depth, so only edges and creases give anything.
  float a = zAt(u + vec2(e.x, 0.)) + zAt(u - vec2(e.x, 0.)) - 2. * z;
  float b = zAt(u + vec2(0., e.y)) + zAt(u - vec2(0., e.y)) - 2. * z;
  float cut = smoothstep(.035, .1, (abs(a) + abs(b)) / room);
  float fold = smoothstep(.006, .02, (abs(a) + abs(b)) / room) * .6 * smoothstep(1e-3, 6e-3, room);
  float l0 = lum(look(u + vec2(e.x, 0.))), l1 = lum(look(u - vec2(e.x, 0.)));
  float l2 = lum(look(u + vec2(0., e.y))), l3 = lum(look(u - vec2(0., e.y)));
  float tone = smoothstep(.13, .3, length(vec2(l0 - l1, l2 - l3)));
  return z >= 1. ? 0. : max(max(cut, fold), tone * .8);
}
vec3 comic(vec2 at) {
  float unit = uRes.y / 720.;
  // A hand is never perfectly steady.
  vec2 shake = vec2(inoise(at * uRes / unit * .045), inoise(at * uRes / unit * .045 + 40.)) - .5;
  vec2 u = at + shake * 2.6 * unit / uRes;
  vec2 e = 1.6 * unit / uRes;
  vec3 c = zAt(at) >= 1. ? look(at) : look(at) * .4 + (look(at + vec2(e.x, 0.)) + look(at - vec2(e.x, 0.)) + look(at + vec2(0., e.y)) + look(at - vec2(0., e.y))) * .15;
  bool sky = zAt(at) >= 1.;
  c = max(c, 0.) * (sky ? 1. : uGrade.x);
  // Light in a few clean steps, colour left alone
  float l = max(max(c.r, c.g), c.b) + 1e-4;
  float t = sky ? l : min(1.42 * l / (1. + l * .62), 1.);
  float s = t * uSteps, i = floor(s), f = smoothstep(.42, .58, fract(s));
  c = c / l * mix(t, (i + f + .12) / uSteps, sky ? 0. : .8);
  float g = dot(c, vec3(.2126, .7152, .0722));
  c = max(g + (c - g) * uGrade.z, 0.);
  // Shadows get slanted pen strokes.
  vec2 q = at * uRes / unit;
  float pen = smoothstep(.34, .2, abs(fract((q.x + q.y * 1.1 + inoise(q * .03) * 9.) / 9.) - .5) * 1.4 - .02);
  float dark = smoothstep(.13, .05, g) * (sky ? 0. : 1.);
  c = mix(c, uLineInk, pen * dark * .45);
  float thick = (.75 + .7 * inoise(q * .02 + 9.)) * unit;
  c = mix(c, uLineInk, outline(u, thick) * .93);
  // Speed lines from the edges when it gets fast
  vec2 r = at - vec2(.5, .47);
  float a = atan(r.y * uRes.y / uRes.x, r.x);
  float ray = step(.86, inoise(vec2(a * 46., floor(uTime * 14.) * 7.3)));
  c = mix(c, vec3(1.), ray * smoothstep(.34, .72, length(r * vec2(1., .82)) + inoise(vec2(a * 80., uTime * 9.)) * .1) * uRush * .75);
  return c;
}
vec3 spot(vec2 u) {
  vec4 q = uUnproject * vec4(vec3(u, zAt(u)) * 2. - 1., 1.);
  return q.xyz / q.w;
}
/** Pencil strokes: a little bent, pressed harder here than there, and never quite touching. */
float strokes(vec2 q, float turn) {
  q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q;
  q.y += (inoise(vec2(q.x * .11, floor(q.y * .25) * 3.1)) - .5) * 1.5;
  float row = floor(q.y);
  float press = inoise(vec2(q.x * .13 + row * 5.7, row * 1.37));
  float thin = .2 + .2 * press;
  float w = fwidth(q.y);
  if (w > .8) return thin * press;
  return smoothstep(thin + w, thin - w * .5, abs(fract(q.y) - .5)) * smoothstep(.12, .5, press);
}
vec3 sketch(vec2 at) {
  float unit = uRes.y / 720.;
  vec2 px = at * uRes / unit;
  // Drawn again a few times a second, as in a hand-made film
  float beat = floor(uTime * 6.);
  vec2 a = vec2(inoise(px * .02 + beat * 7.7), inoise(px * .02 + 40. + beat * 3.1)) - .5;
  vec2 b = vec2(inoise(px * .013 + 80. - beat * 5.3), inoise(px * .013 + 20. + beat * 9.1)) - .5;
  bool sky = zAt(at) >= 1.;
  vec2 e = 2.2 * unit / uRes;
  vec2 m = at + a * 3. * unit / uRes;
  vec3 c = look(m) * .4 + (look(m + e) + look(m - e) + look(m + vec2(e.x, -e.y)) + look(m + vec2(-e.x, e.y))) * .15;
  c = max(c, 0.) * uGrade.x;
  float l = dot(c, vec3(.25, .65, .1));
  float light = pow(min(1.5 * l / (1. + l * .55), 1.), .52);
  float dark = 1. - light;
  float tooth = inoise(gl_FragCoord.xy * .55) * .6 + inoise(gl_FragCoord.xy * .21 + 9.) * .4;
  vec3 paper = vec3(.9, .845, .735) * (.955 + .07 * inoise(px * .012) + .03 * (tooth - .5));
  vec3 o = paper;
  vec3 lead = vec3(.034, .03, .042);
  // The page is not drawn to its edge.
  vec2 rim = min(at, 1. - at) * vec2(uRes.x / uRes.y, 1.);
  float page = smoothstep(.0, .11, min(rim.x, rim.y) + (inoise(px * .03) - .5) * .06);
  if (!sky) {
    vec3 p = spot(at);
    vec3 n = abs(normalize(cross(dFdx(p), dFdy(p))));
    vec2 q = n.y > .6 ? p.xz : n.x > n.z ? p.zy : p.xy;
    // Strokes lie on the walls and roofs; further away they are drawn larger, one size blending into the next.
    float far = max(log2(distance(p, uCam) / 5.), -1.5);
    float size = exp2(-floor(far)) * 15., k = smoothstep(.25, .75, fract(far));
    vec2 q0 = q * size, q1 = q * size * .5 + 17.;
    vec3 t = smoothstep(vec3(.2, .5, .68), vec3(.42, .62, .8), vec3(dark + (tooth - .5) * .12));
    float s = 0.;
    if (t.x > 0.) s += t.x * .5 * mix(strokes(q0, .72), strokes(q1, .72), k);
    if (t.y > 0.) s += t.y * .55 * mix(strokes(q0, -.6), strokes(q1, -.6), k);
    if (t.z > 0.) s += t.z * .6 * mix(strokes(q0 * 1.25, .1), strokes(q1 * 1.25, .1), k);
    s += smoothstep(.72, .95, dark) * .4;
    float near = exp(-max(distance(p, uCam) - 60., 0.) * .008);
    o = mix(o, lead, clamp(s, 0., .92) * (.72 + .5 * tooth) * page * mix(.4, 1., near));
    // Colour is a wash laid over it afterwards, a touch out of place, and only where there is real colour.
    vec3 w = max(look(at + (b * 7. + vec2(1.6, -1.2)) * mix(.12, 1., near) * unit / uRes), 0.) * uGrade.x;
    float hi = max(w.r, max(w.g, w.b)), lo = min(w.r, min(w.g, w.b));
    float rich = (hi - lo) / max(hi, .001);
    // Air takes colour away with distance, so far things count as colourful sooner.
    float wash = smoothstep(mix(.2, .5, near), mix(.5, .82, near), rich) * smoothstep(.015, .1, hi);
    float pool = .78 + .4 * inoise(px * .035 + 5.) - .1 * tooth;
    o *= mix(vec3(1.), pow(w / max(hi, .001), vec3(mix(2.2, .8, near))) * 1.02, clamp(wash * pool, 0., 1.) * mix(.8, 1., near));
    float air = 1. - exp(-max(distance(p, uCam) - 50., 0.) * .0045);
    o = mix(o, paper, air * .62 * (1. - wash * .6));
    vec2 h = unit / uRes;
    vec2 u = at + a * 3.4 * h, r = .5 / uRes;
    float line = max((outline(u - r, 1.2 * unit) + outline(u + r, 1.2 * unit)) * .5, outline(at + b * 6. * h, 1. * unit) * .6);
    o = mix(o, lead, line * (.66 + .5 * tooth) * page * (1. - air * .6));
  } else {
    // Sky: loose, wide strokes where it is deep, bare paper in the clouds
    float deep = smoothstep(.42, .75, c.b / max(max(c.r, c.g), .001) * .5);
    o = mix(o, vec3(.36, .55, .72), deep * .3 * (.7 + .5 * inoise(px * .02)) * page);
    o = mix(o, lead, strokes(px * vec2(.1, .13), .35) * deep * .1 * page);
    vec2 h = unit / uRes;
    o = mix(o, lead, outline(at + a * 3.4 * h, 1.2 * unit) * .8 * page);
  }
  return o;
}
/** Flat colour, few steps of light, no lines. Shade leans to violet, light to the sun. */
vec3 poster(vec2 at) {
  vec3 c = max(look(at), 0.) * uGrade.x;
  if (zAt(at) >= 1.) return min(c, 1.);
  float l = max(max(c.r, c.g), c.b) + 1e-4;
  float t = min(1.5 * l / (1. + l * .7), 1.);
  float s = t * uSteps, i = floor(s), w = clamp(fwidth(s), .02, .2);
  float r = (i + smoothstep(.5 - w, .5 + w, fract(s)) + .1) / uSteps;
  c = c / l * mix(t, r, .82);
  float g = dot(c, vec3(.2126, .7152, .0722));
  c = max(g + (c - g) * uGrade.z, 0.);
  return c * mix(uLow, uHigh, smoothstep(.08, .4, g));
}
/** Thin ink on wet paper: tone pools and bleeds, hills sink into mist, and only strong colour keeps its colour. */
vec3 wash(vec2 at) {
  float unit = uRes.y / 720.;
  vec2 px = at * uRes / unit;
  // Wet edges wander.
  vec2 bleed = (vec2(inoise(px * .028), inoise(px * .028 + 31.)) - .5) * 9. + (vec2(inoise(px * .13), inoise(px * .13 + 17.)) - .5) * 3.5;
  vec2 h = unit / uRes;
  bool sky = zAt(at) >= 1.;
  vec2 u = at + bleed * h * (sky ? 0. : 1.);
  vec3 c = vec3(0.);
  for (int i = 0; i < 6; i++) { float a = float(i) * 1.047; c += look(u + vec2(cos(a), sin(a)) * 3.2 * h); }
  c = (c / 6. * .75 + look(u) * .25) * uGrade.x;
  float l = dot(c, vec3(.25, .65, .1));
  float light = pow(min(1.5 * l / (1. + l * .55), 1.), .5);
  float fibre = inoise(px * vec2(.7, .22)) * .5 + inoise(px * vec2(.21, .8) + 9.) * .5;
  vec3 paper = vec3(.905, .87, .785) * (.965 + .05 * inoise(px * .01) + .035 * (fibre - .5));
  vec3 ink = vec3(.035, .04, .05);
  if (sky) {
    // Clouds are paper left bare in a grey sky.
    float grey = smoothstep(.95, .45, light) * .5 + .08 * inoise(px * vec2(.004, .012) + 3.);
    return mix(paper, vec3(.52, .6, .63), clamp(grey, 0., .55) * (.75 + .5 * inoise(px * .02)));
  }
  vec3 p = spot(at);
  float d = distance(p, uCam);
  // Four strengths of ink, each with a darker rim where it dried
  float far = 1. - exp(-max(d - 26., 0.) * .0052);
  float dark = (1. - light) * 1.12 + (fibre - .5) * .08 + (inoise(px * .05) - .5) * .13 * smoothstep(.1, .5, 1. - light);
  // Hills: one loaded stroke each, darkest at the top, nothing left at the foot
  float hill = smoothstep(130., 420., d) * smoothstep(12., 230., p.y);
  dark = mix(dark, .2 + .42 * smoothstep(20., 260., p.y) + (1. - light) * .5 + (inoise(px * vec2(.03, .012)) - .5) * .22, hill);
  float s = clamp(dark, 0., 1.) * 4., f = fract(s);
  float tone = (floor(s) + smoothstep(.35, .65, f)) / 4.;
  float rim = smoothstep(.12, 0., abs(f - .5)) * .1;
  // Mist lies low and in bands between the hills.
  float mist = clamp(far * (.75 + .4 * inoise(vec2(px.x * .004, px.y * .03) + 5.)), 0., 1.) * mix(1., mix(.5, .74, smoothstep(500., 1100., d)), smoothstep(14., 190., p.y));
  float k = clamp(pow(tone, 1.35) * .92 + rim, 0., 1.) * (1. - mist * .86);
  vec3 o = mix(paper, ink, k * (.82 + .3 * fibre));
  vec3 w = max(look(at + bleed * .5 * h), 0.) * uGrade.x;
  float hi = max(w.r, max(w.g, w.b)), lo = min(w.r, min(w.g, w.b));
  float rich = smoothstep(mix(.55, .3, far), mix(.85, .6, far), (hi - lo) / max(hi, .001)) * smoothstep(.01, .08, hi);
  // Colour sinks in unevenly, darker along its edge.
  vec3 dye = pow(w / max(hi, .001), vec3(mix(.9, 1.7, far))) * mix(.62, 1., light);
  o = mix(o, paper * dye * 1.04 + .015, rich * (.8 + .25 * inoise(px * .06)) * (1. - mist * .35));
  // Brush lines: heavy where the brush was pressed, broken where it ran dry
  float press = .5 + 1.6 * inoise(px * .017 + 60.);
  float line = outline(at + bleed * .35 * h, press * 1.5 * unit) * smoothstep(.16, .42, inoise(px * vec2(.05, .11)) + .28 * press);
  return mix(o, ink, clamp(line, 0., 1.) * .82 * (1. - mist * .8) * (1. - hill * .8));
}
/** Oil paint: each spot takes the calmest patch next to it, so edges stay and detail turns into strokes. */
vec3 oil(vec2 at) {
  float unit = uRes.y / 720. * uBrush;
  vec2 q = at * uRes / unit;
  float turn = inoise(q * .012) * 6.28;
  mat2 r = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec3 best = vec3(0.); float least = 1e9;
  for (int s = 0; s < 4; s++) {
    vec2 w = vec2(s == 0 || s == 3 ? 1. : -1., s < 2 ? 1. : -1.);
    vec3 m = vec3(0.); float v = 0.;
    for (int i = 0; i < 9; i++) {
      vec2 o = r * (vec2(float(i % 3) * 1.9, float(i / 3) * .95) * w) * unit / uRes;
      vec3 c = look(at + o);
      m += c; float l = lum(c); v += l * l;
    }
    m /= 9.;
    float a = lum(m);
    v = abs(v / 9. - a * a);
    if (v < least) { least = v; best = m; }
  }
  return best;
}
void main() {
  if (uFlat > .5) {
    vec3 k = uFlat > 3.5 ? wash(vUv) : uFlat > 2.5 ? poster(vUv) : uFlat > 1.5 ? sketch(vUv) : comic(vUv);
    k = clamp(k, 0., 1.);
    k = mix(k * 12.92, 1.055 * pow(k, vec3(1. / 2.4)) - .055, step(.0031308, k));
    float paper = inoise(gl_FragCoord.xy * .9) - .5;
    k += paper * .02 * uGrain;
    gl_FragColor = vec4(mix(k, uInk, uFade), 1.);
    return;
  }
  vec2 px = 1. / uRes;
  vec3 c = uBrush > 0. ? oil(vUv) : look(vUv);
  if (uSmooth > .5 && uBrush <= 0.) {
    // Finds jagged edges and blends along them.
    vec3 a = look(vUv + px * vec2(-1, -1)), b = look(vUv + px * vec2(1, -1)), d = look(vUv + px * vec2(-1, 1)), e = look(vUv + px * vec2(1, 1));
    float la = lum(a), lb = lum(b), ld = lum(d), le = lum(e), lc = lum(c);
    float lo = min(lc, min(min(la, lb), min(ld, le))), hi = max(lc, max(max(la, lb), max(ld, le)));
    if (hi - lo > max(.03, hi * .1)) {
      vec2 dir = vec2(-((la + lb) - (ld + le)), (la + ld) - (lb + le));
      float k = 1. / (min(abs(dir.x), abs(dir.y)) + max((la + lb + ld + le) * .03, .008));
      dir = clamp(dir * k, -6., 6.) * px;
      vec3 r = .5 * (look(vUv + dir * -.1667) + look(vUv + dir * .1667));
      vec3 s = r * .5 + .25 * (look(vUv - dir * .5) + look(vUv + dir * .5));
      float ls = lum(s);
      c = ls < lo || ls > hi ? r : s;
    }
  }
  vec2 q = vUv - .5;
  // Colours split very slightly towards the corners, as in a real lens.
  float split = dot(q, q) * (.0022 + uRush * .003);
  if (uBrush <= 0.) { c.r = mix(c.r, look(vUv - q * split).r, .8); c.b = mix(c.b, look(vUv + q * split).b, .8); }
  c += texture2D(uBloom, vUv).rgb * uGrade.w;
  float r2 = dot(q * vec2(.85, 1.), q * vec2(.85, 1.));
  c *= uGrade.x * (1. - r2 * .78);
  c = curve(c);
  float l = dot(c, vec3(.2126, .7152, .0722));
  c *= mix(uLow, uHigh, smoothstep(.1, .8, l));
  c = pow(clamp(c, 0., 1.), vec3(2.2));
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
    if (uBrush > 0.) {
    // Ridges of paint catch the light, over a woven canvas.
    vec2 p = gl_FragCoord.xy / (uRes.y / 720.);
    float turn = inoise(p / uBrush * .012) * 6.28;
    vec2 w = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p;
    float ridge = inoise(w * vec2(.09, .75)) - inoise(w * vec2(.09, .75) + vec2(.0, .55));
    float weave = sin(p.x * 2.2) * sin(p.y * 2.2);
    c *= 1. + ridge * .17 + weave * .018;
  }
  float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61., vec2(12.9898, 78.233))) * 43758.5453) - .5;
  c += g * .022 * uGrain * (1. - l * .6);
  c = mix(c, uInk, uFade);
  gl_FragColor = vec4(c, 1.);
}`

const half = (w = 1, h = 1) =>
  new WebGLRenderTarget(w, h, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  })
const v = <T>(value: T) => ({ value })

/** Draws one frame: shadows, mirror, scene, air, blur, glow and film look. */
export class Pipeline {
  readonly renderer: WebGLRenderer
  quality: Quality = QUALITY[0]
  shadows!: Shadows
  width = 1
  height = 1
  private frame = 0
  private main!: WebGLRenderTarget
  private mirror: WebGLRenderTarget
  private readonly shaftA = half()
  private readonly shaftB = half()
  private readonly shadeA = half()
  private readonly shadeB = half()
  readonly spray = half()
  private readonly joined = half()
  private readonly moved = half()
  private readonly downs = [0, 1, 2, 3, 4, 5].map(() => half())
  private readonly ups = [0, 1, 2, 3, 4].map(() => half())
  private readonly was = new Matrix4()
  private readonly now = new Matrix4()
  private fresh = true
  private readonly mirrorCam = new Perspective()
  /** Shared by every step that needs to know where a pixel is in the world */
  readonly view = {
    uDepth: v<DepthTexture | null>(null),
    uUnproject: v(new Matrix4()),
    uRes: v(new Vector2()),
    uFrame: v(0),
    uBase: v(0),
    uNear: v(new Vector2(0.25, 7000)),
  }
  private readonly air = {
    uHazeSun: v(new Vector3()),
    uHazeFar: v(new Vector3()),
    uHaze: v(new Vector3()),
    uShaft: v(1),
  }
  readonly film = {
    uMap: v(this.moved.texture),
    uBloom: v(this.ups[0].texture),
    uRes: this.view.uRes,
    uGrade: v(new Vector4(1, 1, 1, 0.1)),
    uLow: v(new Vector3(1, 1, 1)),
    uHigh: v(new Vector3(1, 1, 1)),
    uInk: v(new Vector3(0.05, 0.055, 0.065)),
    uTime: U.uTime,
    uFade: v(1),
    uSmooth: v(1),
    uRush: v(0),
    uFlat: U.uFlat,
    uLineInk: U.uLineInk,
    uGrain: v(1),
    uSteps: v(4),
    uBrush: v(0),
    uDepth: this.view.uDepth,
    uUnproject: this.view.uUnproject,
    uCam: U.uCam,
  }
  readonly blur = v(0.5)
  private shaftPass!: Pass
  private motionPass!: Pass
  /** How far apart two surfaces can be and still shade each other, metres */
  readonly reach = v(0.9)
  private readonly shadePass = new Pass(
    { ...this.view, uCam: U.uCam, uFlat: U.uFlat, uReach: this.reach },
    SHADE,
  )
  private readonly smoothPass = new Pass(
    { uMap: v(this.shaftA.texture), uStep: v(new Vector2()), ...this.view },
    SMOOTH,
  )
  private readonly joinPass: Pass
  private readonly downPass = new Pass(
    { uMap: v(this.moved.texture), uPx: v(new Vector2()), uFirst: v(0) },
    DOWN,
  )
  private readonly upPass = new Pass(
    { uMap: v(this.moved.texture), uMore: v(this.moved.texture), uPx: v(new Vector2()) },
    UP,
  )
  private readonly filmPass = new Pass(this.film, FILM)

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    })
    // Direct3D prints harmless notes for every shader; ask for them with #shaders.
    this.renderer.debug.checkShaderErrors = location.hash === '#shaders'
    this.renderer.toneMapping = NoToneMapping
    this.renderer.autoClear = false
    this.renderer.setClearColor(0, 0)
    this.mirror = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
    })
    U.uMirror.value = this.mirror.texture
    this.joinPass = new Pass(
      {
        ...U,
        ...this.view,
        ...this.air,
        uMap: v(null),
        uShafts: v(this.shaftA.texture),
        uContact: v(this.shadeA.texture),
        uSpray: v(this.spray.texture),
      },
      JOIN,
    )
  }

  setQuality(q: Quality) {
    this.quality = q
    this.shadows?.dispose()
    this.shadows = new Shadows(q.shadow, q.shadowFar)
    this.shaftPass?.dispose()
    this.motionPass?.dispose()
    this.shaftPass = new Pass({ ...U, ...this.view, ...this.air }, SHAFTS, {
      defines: { STEPS: q.shafts },
    })
    this.motionPass = new Pass(
      { uMap: v(this.joined.texture), uWas: v(this.was), uBlur: this.blur, ...this.view },
      MOTION,
      { defines: { TAPS: q.blur } },
    )
    this.film.uSmooth.value = 1
    this.main?.depthTexture?.dispose()
    this.main?.dispose()
    const depth = new DepthTexture(1, 1, UnsignedIntType)
    depth.minFilter = depth.magFilter = NearestFilter
    this.main = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      samples: q.samples,
      depthTexture: depth,
    })
    this.view.uDepth.value = depth
    this.joinPass.material.uniforms.uMap.value = this.main.texture
    this.resize()
  }

  setLook(look: Look) {
    const { haze, grade } = look
    this.air.uHazeSun.value.set(...haze.sun)
    this.air.uHazeFar.value.set(...haze.far)
    this.air.uHaze.value.set(haze.density, haze.height, 0)
    this.air.uShaft.value = haze.shafts
    this.film.uGrade.value.set(grade.exposure, grade.contrast, grade.saturation, look.bloom)
    this.film.uGrain.value = look.grain ?? 1
    this.film.uSteps.value = look.ink?.steps ?? 4
    this.film.uBrush.value = look.brush ?? 0
    this.film.uLow.value.set(...grade.shadows)
    this.film.uHigh.value.set(...grade.lights)
    this.cut()
  } /** Changes the air without changing place, for weather that comes and goes. */
  haze(density: number, sun: readonly number[], far: readonly number[], shafts: number) {
    this.air.uHaze.value.x = density
    this.air.uHazeSun.value.set(sun[0], sun[1], sun[2])
    this.air.uHazeFar.value.set(far[0], far[1], far[2])
    this.air.uShaft.value = shafts
  }
  /** Compiles every shader side by side, so the first frame does not have to do it one by one. */
  async warm(scene: Scene, casters: Scene, spray: Scene, camera: PerspectiveCamera) {
    const { renderer: r } = this
    const jobs = [
      this.shaftPass.warm(r, this.shaftA),
      this.shadePass.warm(r, this.shadeA),
      this.smoothPass.warm(r, this.shaftB),
      this.joinPass.warm(r, this.joined),
      this.motionPass.warm(r, this.moved),
      this.downPass.warm(r, this.moved),
      this.upPass.warm(r, this.moved),
      this.filmPass.warm(r, null),
    ]
    r.setRenderTarget(this.main)
    jobs.push(r.compileAsync(scene, camera), r.compileAsync(casters, camera))
    r.setRenderTarget(this.spray)
    jobs.push(r.compileAsync(spray, camera))
    r.setRenderTarget(null)
    // Only a head start: if the driver never answers, the first frame compiles what is left.
    await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 6000))])
  }

  /** The view jumped, so nothing should smear into the next frame. */
  cut() {
    this.fresh = true
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let w = window.innerWidth * dpr
    let h = window.innerHeight * dpr
    const over = Math.sqrt((w * h) / (this.quality.pixels * 1e6))
    if (over > 1) {
      w /= over
      h /= over
    }
    w = Math.max(2, Math.round(w))
    h = Math.max(2, Math.round(h))
    this.width = w
    this.height = h
    this.renderer.setSize(w, h, false)
    this.main.setSize(w, h)
    this.joined.setSize(w, h)
    this.moved.setSize(w, h)
    const hw = Math.ceil(w / 2)
    const hh = Math.ceil(h / 2)
    for (const t of [this.shaftA, this.shaftB, this.shadeA, this.shadeB, this.spray])
      t.setSize(hw, hh)
    this.downs.forEach((t, k) => {
      t.setSize(Math.max(2, hw >> k), Math.max(2, hh >> k))
    })
    this.ups.forEach((t, k) => {
      t.setSize(Math.max(2, hw >> k), Math.max(2, hh >> k))
    })
    const m = this.quality.mirror
    this.mirror.setSize(Math.ceil(w * m), Math.ceil(h * m))
    this.view.uRes.value.set(w, h)
    this.fresh = true
  }

  /** Draws the world upside down as seen in a flat wet road at height y. */
  private reflect(scene: Scene, camera: PerspectiveCamera, y: number, hide: () => () => void) {
    const cam = this.mirrorCam
    // Drawn upside down, so that surfaces still face the right way after mirroring.
    cam.projectionMatrix.makeScale(1, -1, 1).multiply(camera.projectionMatrix)
    const flip = new Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * y, 0, 0, 1, 0, 0, 0, 0, 1)
    cam.matrixAutoUpdate = false
    cam.matrixWorldAutoUpdate = false
    cam.matrixWorldInverse.copy(camera.matrixWorldInverse).multiply(flip)
    cam.matrixWorld.copy(cam.matrixWorldInverse).invert()
    U.uMirrorMat.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix)
      .multiply(camera.matrixWorldInverse)
      .multiply(flip)
    const show = hide()
    U.uClip.value.set(0, 1, 0, -y + 0.05)
    const on = U.uMirrorOn.value
    U.uMirrorOn.value = 0
    // Three lamps are plenty in a puddle.
    const lamps = U.uGlows.value
    U.uGlows.value = Math.min(lamps, 3)
    // A picture cannot be read while it is being drawn.
    U.uMirror.value = null
    const { renderer } = this
    renderer.setRenderTarget(this.mirror)
    renderer.clear()
    renderer.render(scene, cam)
    U.uClip.value.set(0, 0, 0, 1)
    U.uMirrorOn.value = on
    U.uGlows.value = lamps
    U.uMirror.value = this.mirror.texture
    show()
  }

  render(
    scene: Scene,
    casters: Scene,
    spray: Scene,
    camera: PerspectiveCamera,
    mirrorY: number | null,
    hide: () => () => void,
  ) {
    const { renderer: r, view } = this
    this.frame++
    view.uFrame.value = this.frame
    view.uBase.value = Math.min(camera.position.y - 1.5, view.uBase.value || camera.position.y)
    view.uBase.value += (camera.position.y - 2 - view.uBase.value) * 0.02
    camera.updateMatrixWorld()
    this.now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    view.uUnproject.value.copy(this.now).invert()
    if (this.fresh) {
      this.was.copy(this.now)
      view.uBase.value = camera.position.y - 2
      this.fresh = false
    }
    this.shadows.render(r, casters, camera)
    U.uMirrorOn.value = mirrorY === null ? 0 : 1
    if (mirrorY !== null) this.reflect(scene, camera, mirrorY, hide)

    r.setRenderTarget(this.main)
    r.clear()
    r.render(scene, camera)

    r.setRenderTarget(this.spray)
    r.clear()
    r.render(spray, camera)

    this.shaftPass.run(r, this.shaftA)
    this.shadePass.run(r, this.shadeA)
    const s = this.smoothPass.material.uniforms
    s.uMap.value = this.shadeA.texture
    s.uStep.value.set(1 / this.shadeA.width, 0)
    this.smoothPass.run(r, this.shadeB)
    s.uMap.value = this.shadeB.texture
    s.uStep.value.set(0, 1 / this.shadeA.height)
    this.smoothPass.run(r, this.shadeA)
    s.uMap.value = this.shaftA.texture
    s.uStep.value.set(1 / this.shaftA.width, 0)
    this.smoothPass.run(r, this.shaftB)
    s.uMap.value = this.shaftB.texture
    s.uStep.value.set(0, 1 / this.shaftA.height)
    this.smoothPass.run(r, this.shaftA)
    this.joinPass.run(r, this.joined)
    this.motionPass.run(r, this.moved)

    const d = this.downPass.material.uniforms
    this.downs.forEach((t, k) => {
      const from = k ? this.downs[k - 1] : this.moved
      d.uMap.value = from.texture
      d.uPx.value.set(1 / from.width, 1 / from.height)
      d.uFirst.value = k ? 0 : 1
      this.downPass.run(r, t)
    })
    const u = this.upPass.material.uniforms
    for (let k = 4; k >= 0; k--) {
      const more = k === 4 ? this.downs[5] : this.ups[k + 1]
      u.uMap.value = this.downs[k].texture
      u.uMore.value = more.texture
      u.uPx.value.set(1 / more.width, 1 / more.height)
      this.upPass.run(r, this.ups[k])
    }
    this.filmPass.run(r, null)
    this.was.copy(this.now)
  }
}
