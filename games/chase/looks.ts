import { smoothstep } from '../../engine/core/math'
import type { LandDef } from '../../engine/sim/land'
import type { Rules } from '../../engine/sim/scatter'
import type { Look, RGB } from '../../engine/world/look'
import { cityOf } from './sim/chase'
import type { CityId } from './sim/city'

const none = { gap: 60, clear: 0, steep: 0, size: [1, 1] as [number, number], chance: () => 0 }
export const RULES: Rules = { tree: none, rock: none, tuft: none }
/** Streets of the town, and what lies beyond it. */
export const LANDS: Record<CityId, LandDef> = {
  delhi: { seed: 5, routes: [], shape: () => 0, lumps: 0, bank: 0, crests: 0, grade: 1 },
  neon: { seed: 6, routes: [], shape: () => 0, lumps: 0, bank: 0, crests: 0, grade: 1 },
  hill: {
    seed: 7,
    routes: [],
    water: -3,
    lumps: 0,
    bank: 0,
    crests: 0,
    grade: 1,
    shape: (n, x, z) => {
      const y = cityOf('hill').ground(x, z)
      // The harbour below, and mountains behind
      const sea = Math.max(0, -z - 118 + Math.sin(x * 0.01) * 14)
      const far = Math.max(0, Math.hypot(x, z) - 330)
      return (
        Math.max(-24, y - sea * 0.22) +
        far * 0.22 * smoothstep(-150, 260, z) * (0.7 + n.ridge(x / 300, z / 300, 4) * 0.9)
      )
    },
  },
}
const ground = (a: string, b: string, c: string) =>
  ({ kind: 'asphalt', tint: [a, b, c], relief: 0.8 }) as const
const base = {
  line: '',
  tile: [4, 4, 12, 4] as const,
  soft: { amount: 0, colour: [1, 1, 1] as RGB },
  glints: 0,
  worn: [0.2, 0.18, 0.15] as RGB,
  press: [0, 0] as const,
  puddles: 0,
  lamps: 0,
  weather: 'dust' as const,
  spray: [0.8, 0.74, 0.62] as RGB,
  thick: 0.4,
  dirt: { colour: [0.4, 0.35, 0.3] as RGB, rate: 0, snow: 0 },
  tree: {
    kind: 'broadleaf' as const,
    leaf: [
      [0.1, 0.15, 0.03],
      [0.3, 0.35, 0.08],
    ] as [RGB, RGB],
    bark: [0.15, 0.1, 0.07] as RGB,
    snow: 0,
  },
  tuft: { dry: [0.1, 0.1, 0.04] as RGB, tip: [0.3, 0.3, 0.1] as RGB, height: 0.4 },
  rock: { colour: [0.3, 0.28, 0.26] as RGB, cap: [0.3, 0.3, 0.2] as RGB, capped: 0 },
}
export const LOOKS: Record<CityId, Look> = {
  /** Pencil on paper, with a wash of colour where there is colour. */
  delhi: {
    ...base,
    name: 'Old Delhi',
    sun: { turn: -52, up: 38, colour: [5.2, 4.7, 3.9] },
    zenith: [0.24, 0.42, 0.68],
    horizon: [0.66, 0.68, 0.66],
    glow: [0.9, 0.88, 0.82],
    bounce: [0.3, 0.26, 0.2],
    clouds: [0.62, 0.8, 0.5, 1],
    stars: 0,
    haze: {
      sun: [0.8, 0.76, 0.66],
      far: [0.7, 0.72, 0.7],
      density: 0.0008,
      height: 200,
      shafts: 0,
    },
    grade: { exposure: 0.62, contrast: 1, saturation: 1.1, shadows: [1, 1, 1], lights: [1, 1, 1] },
    bloom: 0,
    layers: [
      ground('#9a8a72', '#ab9b82', '#bcac92'),
      ground('#9a8a72', '#ab9b82', '#bcac92'),
      ground('#8a7c68', '#9a8b75', '#aa9a82'),
      ground('#9a8a72', '#ab9b82', '#bcac92'),
    ],
    wet: 0,
    mirror: false,
    ink: { line: [0.03, 0.027, 0.04], marker: 0.3, steps: 4, how: 'sketch' },
    accent: '#d81b72',
  },
  /** A wet night under far too many signs, as real as it gets. */
  neon: {
    ...base,
    name: 'Neon Quarter',
    sun: { turn: 130, up: 46, colour: [0.55, 0.7, 1.05] },
    zenith: [0.03, 0.045, 0.1],
    horizon: [0.16, 0.1, 0.23],
    glow: [0.08, 0.08, 0.14],
    bounce: [0.17, 0.09, 0.15],
    clouds: [0.75, 0.9, 0.5, 0.7],
    stars: 0,
    haze: {
      sun: [0.09, 0.055, 0.12],
      far: [0.085, 0.045, 0.11],
      density: 0.0042,
      height: 60,
      shafts: 0.4,
    },
    grade: {
      exposure: 1.18,
      contrast: 1.08,
      saturation: 1.12,
      shadows: [0.94, 0.98, 1.1],
      lights: [1.03, 1, 0.98],
    },
    bloom: 0.24,
    layers: [
      ground('#15171a', '#1e2024', '#282a2e'),
      ground('#15171a', '#1e2024', '#282a2e'),
      ground('#15171a', '#1e2024', '#282a2e'),
      ground('#15171a', '#1e2024', '#282a2e'),
    ],
    wet: 1,
    mirror: true,
    accent: '#ff2f7d',
  },
  /** Paint and sun, no lines. */
  hill: {
    ...base,
    name: 'Cerro Alegría',
    sun: { turn: 38, up: 34, colour: [6.6, 4.9, 3.1] },
    zenith: [0.1, 0.62, 1.15],
    horizon: [0.75, 1.1, 1.2],
    glow: [1.75, 1.6, 1.45],
    bounce: [0.4, 0.2, 0.32],
    clouds: [0.55, 0.7, 0.5, 1],
    stars: 0,
    haze: {
      sun: [1.15, 1.1, 1.0],
      far: [0.6, 0.98, 1.15],
      density: 0.0013,
      height: 240,
      shafts: 0,
    },
    grade: {
      exposure: 0.56,
      contrast: 1,
      saturation: 1.22,
      shadows: [0.8, 0.72, 1.12],
      lights: [1.03, 1, 0.94],
    },
    bloom: 0,
    layers: [
      ground('#c98f6c', '#d9a37e', '#e8b892'),
      ground('#c98f6c', '#d9a37e', '#e8b892'),
      ground('#a86f86', '#b98096', '#c890a6'),
      ground('#c98f6c', '#d9a37e', '#e8b892'),
    ],
    wet: 0,
    mirror: false,
    water: { deep: [0.015, 0.16, 0.34], shallow: [0.06, 0.42, 0.5], waves: 0.4 },
    ink: { line: [0.12, 0.03, 0.14], marker: 0, steps: 3, how: 'poster' },
    accent: '#e8368f',
  },
}
