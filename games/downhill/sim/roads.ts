import { smoothstep } from '../../../engine/core/math'
import type { Noise } from '../../../engine/core/noise'
import type { LandDef } from '../../../engine/sim/land'
import { Route, type RouteDef } from '../../../engine/sim/route'
import { patch, type Rules } from '../../../engine/sim/scatter'

export const MAP_IDS = ['coast', 'tokyo', 'desert', 'himalaya'] as const
export type MapId = (typeof MAP_IDS)[number]
export interface Place extends LandDef {
  rules: Rules
  /** 1 is dry, clean tarmac */
  grip: number
  trunk: number
  /** Chance of an animal on the road, per kilometre */
  cows: number
  goats: number
  /** Vehicles per kilometre, each way, and which ones live here */
  traffic: number
  kinds: readonly ('truck' | 'bus' | 'auto' | 'jeep')[]
  /** Which edges have something solid along them */
  walls: 'right' | 'both' | 'none'
}

const FOLD = 0.6
const line = (id: string, points: RouteDef['points'], crests = 0.4): RouteDef => ({
  id,
  name: id,
  line: '',
  half: 4.1,
  crests,
  // Drawn long, then folded up: the bends get tight enough to need a slide.
  points: points.map(([x, z]) => [x * 0.86, z * FOLD] as const),
})

const ROADS: Record<MapId, RouteDef> = {
  coast: line('coast', [
    [0, -1640],
    [-20, -1440],
    [90, -1270],
    [60, -1090],
    [-110, -1000],
    [-170, -850],
    [-40, -720],
    [130, -640],
    [170, -480],
    [40, -360],
    [-140, -300],
    [-190, -130],
    [-50, -10],
    [120, 60],
    [150, 230],
    [10, 340],
    [-150, 400],
    [-170, 570],
    [-20, 670],
    [130, 750],
    [120, 920],
    [-30, 1010],
    [-90, 1170],
    [10, 1330],
    [20, 1560],
  ]),
  himalaya: line(
    'himalaya',
    [
      [120, -1660],
      [150, -1430],
      [40, -1230],
      [-120, -1090],
      [-110, -900],
      [60, -770],
      [190, -620],
      [130, -430],
      [-60, -330],
      [-210, -190],
      [-160, 10],
      [30, 110],
      [190, 240],
      [160, 430],
      [-20, 540],
      [-170, 680],
      [-120, 870],
      [60, 990],
      [100, 1180],
      [0, 1350],
      [-10, 1600],
    ],
    0.7,
  ),
  tokyo: line('tokyo', [
    [-60, -1620],
    [-50, -1420],
    [80, -1290],
    [190, -1150],
    [120, -1000],
    [-60, -930],
    [-200, -830],
    [-190, -670],
    [-20, -580],
    [160, -510],
    [200, -350],
    [60, -240],
    [-130, -190],
    [-210, -40],
    [-90, 90],
    [100, 140],
    [200, 280],
    [110, 430],
    [-80, 480],
    [-190, 620],
    [-90, 770],
    [90, 840],
    [130, 1010],
    [10, 1150],
    [-20, 1340],
    [0, 1570],
  ]),
  desert: line(
    'desert',
    [
      [60, -1650],
      [30, -1430],
      [-110, -1280],
      [-160, -1110],
      [-20, -980],
      [150, -890],
      [180, -710],
      [30, -590],
      [-150, -500],
      [-180, -320],
      [-30, -190],
      [150, -120],
      [190, 60],
      [50, 190],
      [-130, 270],
      [-170, 450],
      [-30, 580],
      [140, 660],
      [160, 850],
      [20, 970],
      [-110, 1090],
      [-60, 1280],
      [40, 1420],
      [40, 1620],
    ],
    0.5,
  ),
}

/** Middle of the road's weave at every z, so the mountain can rise on one side and drop on the other. */
function weave(def: RouteDef) {
  const r = new Route(def)
  const at = new Float32Array(129)
  for (let k = 0; k < 129; k++) {
    const z = (k - 64) * 32
    let sum = 0
    let w = 1e-6
    for (let i = 0; i < r.n; i += 3) {
      const g = Math.exp(-(((r.z[i] - z) / 260) ** 2))
      sum += r.x[i] * g
      w += g
    }
    at[k] = sum / w
  }
  return (z: number) => {
    const f = Math.min(127.999, Math.max(0, z / 32 + 64))
    const i = Math.floor(f)
    return at[i] + (at[i + 1] - at[i]) * (f - i)
  }
}

/** Mountain on the left, valley on the right, everything falling towards +z. */
function mountain(
  def: RouteDef,
  o: {
    drop: number
    up: number
    down: number
    river: number
    peaks: number
    rough: number
    /** The valley never climbs again: open sea or plain */
    open?: boolean
  },
) {
  let mid: ((z: number) => number) | null = null
  return (n: Noise, x: number, z: number, d: readonly number[]) => {
    mid ??= weave(def)
    const east = x - mid(z)
    const near = smoothstep(20, 170, d[0])
    const left = Math.max(0, east - 130)
    const right = Math.max(0, -east - 150)
    const roll = n.fbm(x / 260, z / 260, 4) * o.rough * (0.35 + near * 0.65)
    const ridges = n.ridge(x / 520 + 2.2, z / 520, 5)
    let h = (-z * o.drop) / FOLD + east * 0.05 + roll
    h += left * o.up * (0.65 + ridges * 0.9) + smoothstep(250, 1100, left) * ridges * o.peaks
    const fall = Math.min(o.river, right * o.down * (0.75 + n(x / 140, z / 140) * 0.35))
    // Past the river the far wall of the valley climbs again.
    h -= fall
    if (!o.open) h += smoothstep(620, 1500, right) * (o.river + (0.4 + ridges) * o.peaks)
    return h
  }
}

const tree = (
  gap: number,
  clear: number,
  steep: number,
  size: [number, number],
  at: number,
  most: number,
) => ({
  gap,
  clear,
  steep,
  size,
  chance: (l: Parameters<typeof patch>[0], x: number, z: number) => patch(l, x, z, 120, at) * most,
})

export const PLACES: Record<MapId, Place> = {
  coast: {
    seed: 31,
    ledge: { rise: 15, drop: 34 },
    lumps: 0.25,
    bank: 0,
    crests: 0.4,
    grade: 0.13,
    fall: 0.045,
    water: -205,
    routes: [ROADS.coast],
    shape: mountain(ROADS.coast, {
      drop: 0.1,
      up: 0.62,
      down: 2.4,
      river: 520,
      peaks: 150,
      rough: 22,
      open: true,
    }),
    grip: 1,
    trunk: 0.28,
    cows: 0,
    goats: 0.8,
    traffic: 2.2,
    kinds: ['jeep', 'bus', 'jeep', 'truck'],
    walls: 'right',
    rules: {
      tree: tree(9, 9, 0.75, [0.6, 1.1], -0.02, 0.55),
      rock: { gap: 16, clear: 3, steep: 1.3, size: [0.5, 2.2], chance: () => 0.16 },
      tuft: {
        gap: 2.2,
        clear: 0.6,
        within: 30,
        steep: 1,
        size: [0.5, 1.1],
        chance: (l, x, z) => patch(l, x, z, 26, 0) * 0.5,
      },
    },
  },
  tokyo: {
    seed: 45,
    lumps: 0.05,
    bank: 0,
    crests: 0.3,
    grade: 0.13,
    fall: 0.045,
    routes: [ROADS.tokyo],
    shape: mountain(ROADS.tokyo, {
      drop: 0.095,
      up: 0.08,
      down: 0.06,
      river: 40,
      peaks: 60,
      rough: 6,
      open: true,
    }),
    grip: 1,
    trunk: 0.28,
    cows: 0,
    goats: 0,
    traffic: 2.6,
    kinds: ['jeep', 'truck', 'jeep', 'bus'],
    walls: 'both',
    rules: {
      tree: tree(24, 15, 0.9, [0.4, 0.6], 0.1, 0.25),
      rock: { gap: 60, clear: 30, steep: 1, size: [0.3, 0.5], chance: () => 0 },
      tuft: { gap: 5, clear: 1.2, within: 3, steep: 1, size: [0.8, 1.4], chance: () => 0.4 },
    },
  },
  desert: {
    seed: 12,
    ledge: { rise: 5, drop: 7 },
    lumps: 0.15,
    bank: 0,
    crests: 0.9,
    grade: 0.135,
    fall: 0.045,
    routes: [ROADS.desert],
    shape: mountain(ROADS.desert, {
      drop: 0.1,
      up: 0.06,
      down: 0.06,
      river: 30,
      peaks: 70,
      rough: 30,
      open: true,
    }),
    grip: 1,
    trunk: 0.3,
    cows: 0,
    goats: 0,
    traffic: 2.4,
    kinds: ['truck', 'jeep', 'truck'],
    walls: 'none',
    rules: {
      tree: tree(70, 14, 0.4, [0.5, 0.8], 0.3, 0),
      rock: { gap: 26, clear: 5, steep: 1.2, size: [0.4, 2.4], chance: () => 0.12 },
      tuft: { gap: 6, clear: 1, within: 24, steep: 1, size: [0.4, 0.8], chance: () => 0.1 },
    },
  },
  himalaya: {
    seed: 77,
    ledge: { rise: 13, drop: 26 },
    lumps: 0.5,
    bank: 0,
    crests: 0.7,
    grade: 0.135,
    fall: 0.045,
    routes: [ROADS.himalaya],
    shape: mountain(ROADS.himalaya, {
      drop: 0.105,
      up: 0.55,
      down: 0.5,
      river: 190,
      peaks: 620,
      rough: 34,
    }),
    grip: 0.95,
    trunk: 0.2,
    cows: 0.4,
    goats: 1.4,
    traffic: 1.8,
    kinds: ['truck', 'jeep', 'jeep', 'bus'],
    walls: 'right',
    rules: {
      tree: tree(26, 5, 0.6, [0.5, 1], 0.16, 0.3),
      rock: {
        gap: 8.5,
        clear: 1.9,
        steep: 1.5,
        size: [0.35, 2],
        chance: (l, x, z) => 0.1 + patch(l, x, z, 60, 0) * 0.4,
      },
      tuft: {
        gap: 2.8,
        clear: 0.7,
        within: 32,
        steep: 1,
        size: [0.5, 1.1],
        chance: (l, x, z) => patch(l, x, z, 30, 0.05) * 0.5,
      },
    },
  },
}
