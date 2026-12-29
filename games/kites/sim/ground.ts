import { rng, smoothstep } from '../../../engine/core/math'
import type { Noise } from '../../../engine/core/noise'
import type { LandDef } from '../../../engine/sim/land'
import type { Rule, Rules } from '../../../engine/sim/scatter'
import type { PlaceId } from './festival'

/** Houses of old Jaipur stand in blocks of this size. */
export const BLOCK = 13
export interface Roof {
  x: number
  z: number
  w: number
  d: number
  y: number
  mix: number
}
/** Roofs that people stand on, by block: yours, and those of the other flyers */
const FIXED: Record<string, number> = {
  '0,0': 12,
  '-1,0': 11.2,
  '1,0': 12.8,
  '-2,-1': 11.8,
  '2,-1': 10.8,
  '0,-2': 13.4,
}
export const ROOFS: ReadonlyMap<string, Roof> = (() => {
  const m = new Map<string, Roof>()
  const r = rng(77)
  for (let i = -16; i <= 16; i++)
    for (let j = -7; j <= 26; j++) {
      const key = `${i},${j}`
      const [a, b, c, mix] = [r(), r(), r(), r()]
      if (!FIXED[key] && a < 0.04) continue
      m.set(key, {
        x: i * BLOCK,
        z: j * BLOCK,
        w: BLOCK - 1.6 - (FIXED[key] ? 0 : b * 1.8),
        d: BLOCK - 1.6 - (FIXED[key] ? 0 : c * 1.8),
        y: FIXED[key] ?? 6.4 + Math.floor(a * 2.6) * 3.1 + b * 0.8,
        mix,
      })
    }
  return m
})()
function roofAt(x: number, z: number) {
  const o = ROOFS.get(`${Math.round(x / BLOCK)},${Math.round(z / BLOCK)}`)
  return o && Math.abs(x - o.x) < o.w / 2 && Math.abs(z - o.z) < o.d / 2 ? o.y : 0
}

/** Steep, lonely hills, as on a scroll. x, z, radius, height */
const PEAKS = [
  [-260, 520, 95, 260],
  [-90, 700, 120, 360],
  [150, 560, 80, 210],
  [320, 760, 150, 430],
  [-480, 800, 170, 390],
  [520, 540, 110, 250],
  [40, 1000, 170, 470],
  [-300, 1150, 200, 520],
  [330, 1200, 210, 500],
] as const
const river = (x: number) => 175 + Math.sin(x * 0.008) * 32 + Math.sin(x * 0.021) * 9
const shore = (x: number) => 34 + x * 0.36 + Math.sin(x * 0.02) * 9

const SHAPES: Record<PlaceId, (n: Noise, x: number, z: number) => number> = {
  // Flat town, and dry hills with a fort behind it
  jaipur: (n, x, z) => {
    const far = smoothstep(330, 760, Math.hypot(x * 0.8, z))
    return far * (60 + n.ridge(x / 330 + 3, z / 330, 4) * 210)
  },
  weifang: (n, x, z) => {
    let y = n.fbm(x / 90, z / 90, 3) * 0.7
    y -= 5 * smoothstep(24, 10, Math.abs(z - river(x)))
    for (const [px, pz, r, h] of PEAKS) {
      const d = Math.hypot(x - px, z - pz) / r
      if (d < 1.6)
        y +=
          h *
          smoothstep(1.25, 0.12, d + n.fbm(x / 60, z / 60, 3) * 0.34) *
          (0.8 + n.ridge(x / 70, z / 70, 3) * 0.36)
    }
    return y
  },
  bali: (n, x, z) => {
    const out = z - shore(x)
    const beach =
      out > 0
        ? -out * 0.055
        : Math.min(2.2, -out * 0.035) + smoothstep(-40, -140, out) * n.fbm(x / 60, z / 60, 3) * 5
    // The volcano across the water
    const v = Math.hypot(x + 900, z - 1500)
    const cone =
      v < 900
        ? 620 * Math.max(0, 1 - v / 900) ** 1.7 * (0.9 + n.ridge(x / 160, z / 160, 3) * 0.2) - 6
        : -99
    return Math.max(-16, beach, cone)
  },
}
export const WATER: Record<PlaceId, number | undefined> = {
  jaipur: undefined,
  weifang: -2.6,
  bali: -0.4,
}
export const landOf = (id: PlaceId): LandDef => ({
  seed: 41,
  routes: [],
  ...(WATER[id] === undefined ? {} : { water: WATER[id] }),
  shape: (n, x, z) => SHAPES[id](n, x, z),
  lumps: id === 'jaipur' ? 0 : 0.12,
  bank: 0,
  crests: 0,
  grade: 1,
})
const none: Rule = { gap: 60, clear: 0, steep: 0, size: [1, 1], chance: () => 0 }
export const RULES: Record<PlaceId, Rules> = {
  jaipur: { tree: none, rock: none, tuft: none },
  weifang: {
    tree: {
      gap: 13,
      clear: 0,
      steep: 0.5,
      size: [0.8, 1.35],
      chance: (_, x, z) =>
        Math.hypot(x, z) < 60 || Math.abs(z - river(x)) < 22 || Math.hypot(x, z) > 620
          ? 0
          : Math.abs(Math.abs(z - river(x)) - 34) < 12
            ? 0.62
            : 0.07,
    },
    rock: {
      gap: 40,
      clear: 0,
      steep: 2,
      size: [0.8, 2.6],
      chance: (_, x, z) => (Math.abs(Math.abs(z - river(x)) - 24) < 5 ? 0.4 : 0),
    },
    tuft: {
      gap: 2.6,
      clear: 0,
      steep: 0.5,
      size: [0.5, 1.1],
      chance: (_, x, z) =>
        Math.hypot(x, z) > 9 && Math.hypot(x, z) < 130 && Math.abs(z - river(x)) > 18 ? 0.34 : 0,
    },
  },
  bali: {
    tree: {
      gap: 8.5,
      clear: 0,
      steep: 0.7,
      size: [0.85, 1.4],
      chance: (_, x, z) => {
        const out = z - shore(x)
        return Math.hypot(x, z) < 22 || Math.hypot(x, z) > 520 || out > -9
          ? 0
          : out > -34
            ? 0.3
            : 0.55
      },
    },
    rock: {
      gap: 50,
      clear: 0,
      steep: 2,
      size: [0.8, 2.4],
      chance: (_, x, z) => (Math.abs(z - shore(x)) < 12 && Math.abs(x) > 60 ? 0.4 : 0),
    },
    tuft: {
      gap: 4,
      clear: 0,
      steep: 0.6,
      size: [0.6, 1.2],
      chance: (_, x, z) =>
        z - shore(x) < -16 && Math.hypot(x, z) < 160 && Math.hypot(x, z) > 14 ? 0.35 : 0,
    },
  },
}
/** What a kite can come down on. `land`: height of the bare ground. */
export const groundOf = (id: PlaceId, land: (x: number, z: number) => number) =>
  id === 'jaipur' ? roofAt : (x: number, z: number) => Math.max(land(x, z), WATER[id] ?? -99)
