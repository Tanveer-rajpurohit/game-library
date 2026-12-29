import {
  BufferGeometry,
  type CanvasTexture,
  Float32BufferAttribute,
  type Matrix4,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three'
import { LIGHT, NOISE, SHADOW, SKY } from '../../../engine/render/glsl'
import { U } from '../../../engine/render/uniforms'
import { HEIGHT, HILLSHADE } from '../../../engine/world/terrain'

export type RGB = readonly [number, number, number]
export const hex = (h: string): RGB => {
  const n = Number.parseInt(h.slice(1), 16)
  return [16, 8, 0].map((s) => (((n >> s) & 255) / 255) ** 2.2) as unknown as RGB
}
/** What a face is made of */
export const PLAIN = 0
export const WALL = 1
export const ROOF = 2
export const SIGN = 3
export const GLOW = 4
export const CLOTH = 5

/** Collects boxes, shapes and walls of one part of town into a single mesh. */
export class Bricks {
  readonly pos: number[] = []
  readonly nor: number[] = []
  readonly tint: number[] = []
  readonly info: number[] = []
  readonly more: number[] = []
  readonly index: number[] = []

  /** Four corners, anticlockwise from bottom left as seen from outside. `uv`: left, bottom, right, top. */
  quad(
    c: readonly (readonly [number, number, number])[],
    n: readonly [number, number, number],
    tint: RGB,
    gloss: number,
    kind: number,
    seed: number,
    uv: readonly [number, number, number, number],
    more: readonly [number, number] = [0, 0],
  ) {
    const i = this.pos.length / 3
    const at = [
      [uv[0], uv[1]],
      [uv[2], uv[1]],
      [uv[2], uv[3]],
      [uv[0], uv[3]],
    ]
    for (let k = 0; k < 4; k++) {
      this.pos.push(...c[k])
      this.nor.push(...n)
      this.tint.push(...tint, gloss)
      this.info.push(at[k][0], at[k][1], kind, seed)
      this.more.push(...more)
    }
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  /** A box by its middle and full size, turned by `yaw`. */
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    tint: RGB,
    gloss = 0.15,
    yaw = 0,
    kind = PLAIN,
    seed = 0,
  ) {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)]
    const p = (a: number, b: number, e: number) =>
      [x + (a * w * c + e * d * s) / 2, y + (b * h) / 2, z + (e * d * c - a * w * s) / 2] as [
        number,
        number,
        number,
      ]
    const n = (a: number, b: number, e: number) =>
      [a * c + e * s, b, e * c - a * s] as [number, number, number]
    const f = (q: [number, number, number][], m: [number, number, number], l: number, t: number) =>
      this.quad(q, m, tint, gloss, kind, seed, [0, 0, l, t], [l, t])
    f([p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)], n(0, 0, 1), w, h)
    f([p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1)], n(0, 0, -1), w, h)
    f([p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1)], n(1, 0, 0), d, h)
    f([p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1)], n(-1, 0, 0), d, h)
    f([p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1)], n(0, 1, 0), w, d)
    f([p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1)], n(0, -1, 0), w, d)
  }
  /** A thin bar from one point to another. */
  bar(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    r: number,
    tint: RGB,
    gloss = 0.3,
    kind = PLAIN,
  ) {
    const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    const u = new Vector3(0, 1, 0)
    if (Math.abs(d.y) > d.length() * 0.9) u.set(1, 0, 0)
    const s = new Vector3().crossVectors(d, u).normalize().multiplyScalar(r)
    const t = new Vector3().crossVectors(s, d).normalize().multiplyScalar(r)
    const rim = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ]
    const p = (e: readonly [number, number, number], k: number) => {
      const [i, j] = rim[k % 4]
      return [e[0] + s.x * i + t.x * j, e[1] + s.y * i + t.y * j, e[2] + s.z * i + t.z * j] as [
        number,
        number,
        number,
      ]
    }
    for (let k = 0; k < 4; k++) {
      const [i, j] = [(rim[k][0] + rim[(k + 1) % 4][0]) / 2, (rim[k][1] + rim[(k + 1) % 4][1]) / 2]
      const n = new Vector3(s.x * i + t.x * j, s.y * i + t.y * j, s.z * i + t.z * j).normalize()
      this.quad(
        [p(a, k), p(b, k), p(b, k + 1), p(a, k + 1)],
        [n.x, n.y, n.z],
        tint,
        gloss,
        kind,
        0,
        [0, 0, 1, 1],
      )
    }
  }
  shape(g: BufferGeometry, m: Matrix4, tint: RGB, gloss = 0.3, kind = PLAIN, seed = 0) {
    const p = g.getAttribute('position')
    const n = g.getAttribute('normal')
    const u = g.getAttribute('uv')
    const at = this.pos.length / 3
    const v = new Vector3()
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k).applyMatrix4(m)
      this.pos.push(v.x, v.y, v.z)
      v.fromBufferAttribute(n, k).transformDirection(m)
      this.nor.push(v.x, v.y, v.z)
      this.tint.push(...tint, gloss)
      this.info.push(u ? u.getX(k) : 0, u ? u.getY(k) : 0, kind, seed)
      this.more.push(0, 0)
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) this.index.push(at + g.index.getX(k))
    else for (let k = 0; k < p.count; k++) this.index.push(at + k)
  }
  build() {
    const g = new BufferGeometry()
    const set = (name: string, a: number[], n: number) =>
      g.setAttribute(name, new Float32BufferAttribute(a, n))
    set('position', this.pos, 3)
    set('normal', this.nor, 3)
    set('tint', this.tint, 4)
    set('info', this.info, 4)
    set('more', this.more, 2)
    g.setIndex(this.index)
    g.computeBoundingSphere()
    return g
  }
}

const SWAY = /* glsl */ `
uniform float uTime;
attribute vec4 info;
vec3 sway(vec3 p) {
  if (info.z < 4.5) return p;
  // Hung from its top edge
  float low = 1. - info.y;
  float w = sin(uTime * 2.1 + info.w * 40. + p.x * .7) * .6 + sin(uTime * 3.7 + info.w * 17. + info.x * 4.) * .4;
  return p + vec3(w, -abs(w) * .3, w * .7) * low * low * .16;
}`
const VERT = /* glsl */ `
attribute vec4 tint;
attribute vec2 more;
${SWAY}
varying vec3 vPos, vNor;
varying vec4 vTint, vInfo;
varying vec2 vMore;
invariant gl_Position;
void main() {
  vPos = sway(position); vNor = normal; vTint = tint; vInfo = info; vMore = more;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vPos, vNor;
varying vec4 vTint, vInfo;
varying vec2 vMore;
uniform vec3 uCam;
uniform vec4 uClip;
uniform float uWater, uFlat, uTime, uFloor, uBay, uMirrorOn, uMirrorY, uDusk;
uniform int uStyle;
uniform sampler2D uSigns, uMirror;
uniform mat4 uMirrorMat;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
float box(vec2 p, vec2 lo, vec2 hi) { vec2 s = step(lo, p) * step(p, hi); return s.x * s.y; }
/** Is this point of the wall inside the opening? Some are arched. */
float hole(vec2 q, float w, float lo, float hi, float arch) {
  float top = hi;
  if (arch > .5) top = hi - w * .75 + sqrt(max(w * w - q.x * q.x, 0.)) * .75;
  return step(abs(q.x), w) * step(lo, q.y) * step(q.y, top);
}
float ripple(vec2 p) {
  // Rings of single raindrops
  float s = 0.;
  for (int i = 0; i < 2; i++) {
    vec2 g = p * (2.3 + float(i) * 1.7) + float(i) * 7.3, c = floor(g);
    vec2 h = hash22(c);
    float t = fract(uTime * (.9 + h.y * .6) + h.x * 9.);
    float d = length(fract(g) - .3 - h * .4) - t * .42;
    s += sin(d * 46.) * smoothstep(.07, .0, abs(d)) * (1. - t);
  }
  return s;
}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  vec3 n = normalize(vNor), v = normalize(uCam - vPos);
  if (!gl_FrontFacing) n = -n;
  float kind = vInfo.z, seed = vInfo.w;
  float d = distance(vPos, uCam);
  Surf s;
  s.albedo = vTint.rgb; s.rough = mix(.94, .15, clamp(vTint.a, 0., 1.)); s.metal = 0.; s.thin = 0.; s.through = vec3(1.); s.ao = 1.;
  vec3 own = vec3(0.);
  float still = 1.;
  if (kind > .5 && kind < 1.5) {
    // --- A wall with everything in it ---
    vec2 p = vInfo.xy, size = vMore;
    float fl = floor(p.y / uFloor), y = p.y - fl * uFloor;
    float bays = max(1., floor(size.x / uBay)), bay = size.x / bays;
    float cx = floor(clamp(p.x / bay, 0., bays - .001)), x = p.x - (cx + .5) * bay;
    float id = hash12(vec2(cx * 7.1 + fl * 13.7, seed * 91.3)), id2 = hash12(vec2(fl * 3.3 + 5., cx * 11.9 + seed * 37.7));
    bool street = fl < .5;
    vec3 side = normalize(cross(vec3(0., 1., 0.), n));
    vec3 vt = vec3(dot(v, side), v.y, max(dot(v, n), .08));
    // Plaster, dirt from above and damp from below
    float worn = fbm(vPos.xz * .3 + vPos.y * .23 + seed * 9., 3);
    float fine = d < 45. ? vnoise(p * 9. + seed * 50.) : .5;
    vec3 wall = vTint.rgb * (.86 + .28 * worn) * (.95 + .1 * fine);
    float run = vnoise(vec2(p.x * 2.6 + seed * 20., p.y * .16));
    float drip = smoothstep(.56, .85, run) * smoothstep(1.2, .0, size.y - p.y) + smoothstep(.62, .9, run) * .3;
    if (uStyle == 0) {
      // Old plaster falls off and shows the brick.
      float bare = smoothstep(.6, .64, fbm(p * .55 + seed * 31., 4) + smoothstep(1.6, 0., p.y) * .1);
      vec2 b = vec2(p.x + mod(floor(p.y / .085), 2.) * .12, p.y);
      vec2 j = abs(fract(b / vec2(.24, .085)) - .5) * vec2(.24, .085);
      vec3 brick = mix(vec3(.3, .1, .055), vec3(.42, .17, .09), hash12(floor(b / vec2(.24, .085)))) * mix(1., .55, step(.112, j.x) + step(.036, j.y));
      wall = mix(wall * (1. - drip * .45), brick, bare);
      wall *= mix(.62, 1., smoothstep(0., 1.4, p.y + worn));
    } else if (uStyle == 1) {
      vec2 t = abs(fract(p / vec2(1.2, .8)) - .5);
      wall *= 1. - .3 * max(step(.488, t.x), step(.482, t.y)) * smoothstep(40., 10., d);
      wall *= (1. - drip * .55) * mix(.7, 1., smoothstep(0., 2.5, p.y));
      s.rough = mix(.75, .32, smoothstep(.4, .7, worn));
        } else if (uStyle == 3) {
      // Pink plaster with white painted borders, bands of flowers between the floors
      wall *= (1. - drip * .22) * mix(.78, 1., smoothstep(0., 1.6, p.y + worn));
      float band = y / uFloor;
      float line = step(abs(band - .955), .012) + step(abs(band - .845), .01);
      vec2 f = vec2(fract(p.x / .46) - .5, (band - .9) * uFloor / .46);
      float petal = step(length(f), .3 + .1 * cos(atan(f.y, f.x) * 5.)) * step(.1, length(f));
      float edge = step(size.x * .5 - .16, abs(p.x - size.x * .5)) * step(abs(size.x * .5 - .11 - abs(p.x - size.x * .5)), .03);
      wall = mix(wall, vec3(.86, .8, .7), clamp(line + petal * smoothstep(60., 15., d) + edge, 0., 1.) * .85);
    } else {
      wall *= 1. - drip * .1;
      // A painted band along the foot of the house
      vec3 band = seed > .5 ? vec3(.7, .66, .6) : wall * vec3(.45, .42, .6);
      wall = mix(band, wall, step(.9 + floor(seed * 3.) * .15, p.y));
    }
    s.albedo = wall;
    // What this bay holds
    float w = min(bay * .5 - .22, mix(.42, .72, hash12(vec2(seed * 17., 3.)))), lo = .85, hi = 2.15, arch = 0., deep = .2;
    float any = step(.1, id);
    bool shop = street && id > (uStyle == 2 ? .72 : .3) && bay > 1.9 && p.y > 0.;
    bool door = street && !shop && id2 > .55;
    if (uStyle == 0) { arch = step(.45, hash12(vec2(seed * 5., 8.))); hi = 2.2 + arch * .25; }
    if (uStyle == 3) { arch = 1.; hi = 2.45; w = min(w, .5); }
    if (uStyle == 1) { w = min(bay * .5 - .12, .95); lo = .75; hi = 2.45; deep = .14; }
    if (shop) { w = bay * .5 - .16; lo = .02; hi = 2.6; arch = 0.; any = 1.; deep = .3; }
    else if (door) { w = .5; lo = .0; hi = 2.15; any = 1.; }
    if (p.y < 0. || size.y - (fl + 1.) * uFloor < -.35) any = 0.;
    vec2 q = vec2(x, y);
    float open = hole(q, w, lo, hi, arch) * any;
    float rim = hole(q, w + .1, lo - .09, hi + .1, arch) * any - open;
    if (rim > .5) {
      s.albedo = uStyle >= 2 ? vec3(.86, .81, .72) : uStyle == 1 ? wall * .35 : wall * 1.25 + .05;
      s.ao = .95;
    }
    if (open > .5) {
      // Look into the recess: the far end shifts against the front as you move.
      vec2 in_ = q - vt.xy / vt.z * deep;
      if (hole(in_, w, lo, hi, arch) < .5) {
        s.albedo = wall * .72; s.ao = .55;
      } else {
        float mx = in_.x / w, my = (in_.y - lo) / (hi - lo);
        s.ao = mix(.62, 1., smoothstep(0., .25, min(1. - abs(mx), 1. - my)));
        if (shop) {
          float up = uStyle == 1 ? step(.35, id2) : step(.6, id2);
          float rib = abs(fract(in_.y / .11) - .5) * 2.;
          vec3 paint = .5 + .5 * cos(6.28 * (id * 3.7 + vec3(0., .33, .62)));
          if (up < .5) { s.albedo = mix(vec3(.3), paint, uStyle == 1 ? .15 : .55) * mix(.55, 1., rib) * .55; s.rough = .5; }
          else {
            // Shelves of goods in a lit room
            vec2 g = in_ - vt.xy / vt.z * 1.6;
            vec2 c = floor(g / vec2(.21, .33));
            vec3 goods = .5 + .5 * cos(6.28 * (hash12(c + seed * 9.) + vec3(.0, .3, .6)));
            float shelf = step(.12, fract(g.y / .33));
            vec3 room = mix(vec3(.05, .04, .035), goods * goods * .6, step(.25, hash12(c * 1.7)) * shelf) * step(abs(g.x), w * 1.6);
            s.albedo = room; own = room * (uDusk > .5 ? vec3(5.5, 4.2, 2.6) : vec3(.25));
            s.rough = .1;
          }
        } else if (door) {
          vec3 paint = uStyle == 2 ? mix(vec3(.02, .14, .34), vec3(.5, .06, .05), step(.5, id)) : vec3(.05, .16, .13) + vec3(.16, .05, 0.) * id2;
          float pan = box(abs(vec2(mx, fract(my * 2.) * 2. - 1.)), vec2(.18, 0.), vec2(.82, .8));
          s.albedo = paint * mix(.75, 1.1, pan) * mix(1., .25, step(abs(mx), .025)); s.rough = .5;
        } else if (uStyle == 1) {
          // Rooms with people still up
          float lit = step(.52, id2) * step(.12, id);
          vec2 g = in_ - vt.xy / vt.z * 2.2;
          float bar = step(abs(abs(mx) - .0), .025) + step(.965, abs(mx)) + step(abs(my - .72), .012);
          vec3 lamp = id > .72 ? vec3(.55, .85, 1.) : id > .3 ? vec3(1., .68, .36) : vec3(1., .42, .5);
          float h = clamp((g.y - lo + 1.) / 3., 0., 1.);
          vec3 room = lamp * (.35 + .65 * h) * (.6 + .5 * hash12(floor(g / vec2(.9, .7)) + id * 9.));
          room *= mix(1., .16, step(length((g - vec2((id2 - .75) * 3., lo + .55)) * vec2(1.9, .9)), .5) * step(.8, id2));
          float blind = step(.42, id) * step(my, 1.) * step(1. - fract(id * 7.) * .9, my);
          room = mix(room, lamp * .55 * (.7 + .3 * step(.3, fract(in_.y / .07))), blind);
          s.albedo = mix(vec3(.02, .025, .03), vec3(.05), bar); s.rough = .07;
          own = room * lit * (1. - min(bar, 1.)) * 1.5;
          s.metal = 0.;
        } else {
          // Shutters, half of them closed; behind the rest it is dark and cool
          float shut = step(id2, uStyle == 0 ? .5 : uStyle == 3 ? .62 : .32);
          vec3 paint = uStyle == 3 ? mix(vec3(.03, .16, .1), vec3(.05, .14, .24), step(.6, seed)) : uStyle == 0 ? mix(vec3(.04, .17, .13), vec3(.08, .16, .3), step(.5, seed)) : mix(vec3(.02, .2, .22), mix(vec3(.4, .05, .04), vec3(.05, .12, .35), step(.66, seed)), step(.33, seed));
          float slat = abs(fract(in_.y / .075) - .5) * 2.;
          float bar = max(step(abs(mx), .035), max(step(.94, abs(mx)), step(abs(my - .62), .02)));
          s.albedo = shut > .5 ? paint * mix(.5, 1.05, slat) * mix(1., .3, step(abs(mx), .03)) : mix(vec3(.016, .02, .026), uStyle == 0 ? paint : vec3(.7, .68, .62), bar);
          s.rough = shut > .5 || bar > .5 ? .7 : .08;
          if (uStyle == 0 && shut < .5) {
            float grill = max(step(.85, abs(fract(in_.x / .13) * 2. - 1.)), step(.9, abs(fract(in_.y / .4) * 2. - 1.)));
            s.albedo = mix(s.albedo, vec3(.06, .065, .07), grill * smoothstep(50., 20., d));
          }
        }
      }
    }
    s.ao *= mix(.45, 1., smoothstep(-.2, 2.2, p.y));
  } else if (kind > 1.5 && kind < 2.5) {
    // --- Something to run on ---
    vec2 p = vPos.xz;
    float big = fbm(p * .33 + seed * 20., 4), fine = vnoise(p * 7.) * .6 + vnoise(p * 23.) * .4;
        if (uStyle == 0 || uStyle == 3) {
      s.albedo = vTint.rgb * (.72 + .5 * big) * (.88 + .24 * fine);
      vec2 t = abs(fract(p / 1.05) - .5);
      s.albedo *= 1. - .28 * step(.485, max(t.x, t.y)) * step(.4, seed);
      s.albedo *= 1. - smoothstep(.55, .75, big) * .3;
    } else if (uStyle == 1) {
      vec2 t = abs(fract(p / vec2(1.6, 6.)) - .5);
      s.albedo = vTint.rgb * (.7 + .5 * big) * (.85 + .3 * fine) * (1. - .35 * step(.49, t.x));
      float pool = smoothstep(.44, .56, big) * step(.9, n.y);
      s.albedo *= mix(.7, .4, pool);
      s.rough = mix(.42, .03, pool);
      float drop = d < 26. ? ripple(p) * smoothstep(26., 8., d) : 0.;
      n = normalize(n + vec3(drop, 0., drop * .6) * .055 * mix(.4, 1., pool) + vec3(fine - .5, 0., big - .5) * .05 * (1. - pool));
      if (uMirrorOn > .5 && n.y > .8 && abs(vPos.y - uMirrorY) < .12) {
        vec4 q = uMirrorMat * vec4(vPos + vec3(n.x, 0., n.z) * (1.4 + d * .05), 1.);
        vec3 m = textureLod(uMirror, q.xy / q.w, mix(3.6, 0., pool)).rgb;
        float f = .035 + .965 * pow(1. - max(dot(n, v), 0.), 5.);
        own += m * f * mix(.55, 1., pool);
        still = mix(.5, .15, pool);
      }
    } else {
      vec2 g = p / .42; g.x += mod(floor(g.y), 2.) * .5;
      vec2 t = abs(fract(g) - .5);
      s.albedo = vTint.rgb * (.86 + .2 * step(.62, hash12(floor(g) + seed * 9.))) * (1. - .3 * step(.462, max(t.x, t.y)) * smoothstep(46., 12., d));
    }
    if (uFlat < .5 || uFlat > 1.5) s.albedo *= mix(.7, 1., smoothstep(.0, .5, min(min(vInfo.x, vMore.x - vInfo.x), min(vInfo.y, vMore.y - vInfo.y))));
  } else if (kind > 2.5 && kind < 3.5) {
    vec4 t = texture2D(uSigns, vInfo.xy);
    if (t.a < .5) discard;
    vec3 c = pow(t.rgb, vec3(2.2));
    s.albedo = c; s.rough = .5;
    // Tubes buzz now and then.
    float buzz = seed > .86 ? .55 + .45 * step(.3, fract(sin(floor(uTime * 11.) * 12.7 + seed * 99.) * 437.)) : 1.;
    own = c * vTint.a * buzz;
  } else if (kind > 3.5 && kind < 4.5) {
    own = vTint.rgb * vTint.a; s.albedo = vTint.rgb * .5; s.rough = .4;
  } else if (kind > 4.5) {
    s.thin = .8; s.rough = .95;
    s.albedo *= .9 + .2 * vnoise(vInfo.xy * 5. + seed * 9.);
  } else {
    float g = vnoise3(vPos * 3.1) * .6 + vnoise3(vPos * 13.) * .4;
    s.albedo *= .82 + .36 * g;
    if (uStyle == 1) s.rough *= .7;
  }
  s.n = n;
  s.ao *= mix(.62, 1., smoothstep(-1., .3, n.y));
  if (uFlat > .5) s.rough = max(s.rough, .85);
  float above = vPos.y - heightAt(vPos.xz);
  float sun = hillLight(vPos.xz, above);
  if (sun > 0.) sun *= sunShadow(vPos, n, d, ign(gl_FragCoord.xy), 8);
  vec3 c = shade(s, vPos, v, sun);
  if (kind > 1.5 && kind < 2.5 && uMirrorOn > .5 && still < 1.) c = mix(c, c * .8, 1. - still);
  gl_FragColor = vec4(max(c + own, 0.), 1.);
}`

export function townMaterial(style: number, floor: number, bay: number, signs: CanvasTexture) {
  return new ShaderMaterial({
    uniforms: {
      ...U,
      uStyle: { value: style },
      uFloor: { value: floor },
      uBay: { value: bay },
      uSigns: { value: signs },
      uDusk: { value: style === 1 ? 1 : 0 },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: 2,
  })
}
export const townCast = () =>
  new ShaderMaterial({
    uniforms: { uTime: U.uTime },
    vertexShader: `${SWAY}
void main() { gl_Position = projectionMatrix * viewMatrix * vec4(sway(position), 1.); }`,
    fragmentShader: 'void main() { gl_FragColor = vec4(1.); }',
    side: 2,
  })
/** Depth only, drawn before the walls themselves. */
export const townFirst = () =>
  new ShaderMaterial({
    uniforms: { uTime: U.uTime, uClip: U.uClip },
    vertexShader: `${SWAY}
varying vec3 vPos;
invariant gl_Position;
void main() { vPos = sway(position); gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.); }`,
    fragmentShader:
      'varying vec3 vPos; uniform vec4 uClip; void main() { if (dot(vec4(vPos, 1.), uClip) < 0.) discard; gl_FragColor = vec4(0.); }',
    side: 2,
    colorWrite: false,
  })
export function still<T extends Mesh>(m: T) {
  m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false
  return m
}
export const meshes = (g: BufferGeometry, a: ShaderMaterial, b: ShaderMaterial) =>
  [still(new Mesh(g, a)), still(new Mesh(g, b))] as const
