import { clamp, lerp, smoothstep } from '../../../engine/core/math'
import type { Noise } from '../../../engine/core/noise'
import type { LandDef } from '../../../engine/sim/land'
import type { Rules } from '../../../engine/sim/scatter'
import type { Storm } from './sea'

export interface Island {
  id: string
  name: string
  x: number
  z: number
  /** Radius of the beach, and height of the hill */
  r: number
  h: number
  kind: 'port' | 'wild' | 'boss'
  /** Where treasure is buried, from the middle */
  dig?: readonly [number, number]
}
export const ISLANDS: readonly Island[] = [
  { id: 'lantern', name: 'Lantern Bay', x: 120, z: -520, r: 150, h: 38, kind: 'port' },
  { id: 'hog', name: 'Hog Isle', x: -420, z: 60, r: 120, h: 30, kind: 'wild', dig: [38, 40] },
  { id: 'gull', name: 'Gull Rock', x: 560, z: 40, r: 58, h: 24, kind: 'wild' },
  {
    id: 'crescent',
    name: 'Palm Crescent',
    x: 980,
    z: -640,
    r: 170,
    h: 26,
    kind: 'wild',
    dig: [-60, 52],
  },
  { id: 'cinder', name: 'Cinder', x: -1180, z: -420, r: 230, h: 150, kind: 'wild', dig: [120, 78] },
  { id: 'salt', name: 'Saltmarket', x: 900, z: 760, r: 190, h: 46, kind: 'port' },
  { id: 'bone', name: 'Bone Cay', x: -560, z: 900, r: 130, h: 34, kind: 'wild', dig: [-34, -44] },
  { id: 'skull', name: 'Skull Rock', x: -1360, z: 1320, r: 150, h: 96, kind: 'boss' },
]
export const island = (id: string) => ISLANDS.find((i) => i.id === id)!
export const STORM: Storm = { x: -1360, z: 1320, r: 620 }
/** Nobody sails off the edge of the chart. */
export const EDGE = 1850
export const SEABED = -26

/** Height of islands and seabed. The jetty side of a port faces the middle of the sea. */
function shape(n: Noise, x: number, z: number) {
  let y = SEABED + n.fbm(x / 210, z / 210, 3) * 5
  for (const i of ISLANDS) {
    const dx = x - i.x
    const dz = z - i.z
    if (dx * dx + dz * dz > (i.r * 2.1) ** 2) continue
    const a = Math.atan2(dx, dz)
    // A wandering coast: bays and points
    const coast =
      i.r * (1 + n.fbm(Math.sin(a) * 1.6 + i.x * 0.01, Math.cos(a) * 1.6 + i.z * 0.01, 3) * 0.34)
    let d = Math.hypot(dx, dz) / coast
    if (i.id === 'crescent')
      d = Math.max(d, 1.25 - Math.hypot(dx - i.r * 0.55, dz + i.r * 0.1) / (i.r * 0.62))
    const beach = lerp(SEABED, 2.6, smoothstep(1.75, 0.94, d))
    const rise = smoothstep(0.86, 0.1, d)
    const rough = n.ridge(x / 90 + 4, z / 90, 4)
    let hill = i.h * rise ** 1.35 * (0.62 + rough * 0.6)
    if (i.id === 'cinder') hill -= smoothstep(0.2, 0.02, d) * 46
    if (i.kind === 'port')
      hill *= smoothstep(-0.25, 0.75, 1 - (dx * -i.x + dz * -i.z) / (Math.hypot(i.x, i.z) * i.r))
    y = Math.max(y, beach + hill)
  }
  return y
}
const on = (x: number, z: number, d: number) => {
  for (const i of ISLANDS) {
    if (Math.hypot(x - i.x, z - i.z) < i.r * 1.4) {
      if (i.dig && Math.hypot(x - i.x - i.dig[0], z - i.z - i.dig[1]) < 7) return 0
      if (i.kind === 'port' && jettySide(i, x, z) > 0.5 && Math.hypot(x - i.x, z - i.z) > i.r * 0.4)
        return 0
      return d
    }
  }
  return 0
}
/** 1 straight towards the harbour of a port, -1 behind it */
export const jettySide = (i: Island, x: number, z: number) => {
  const l = Math.hypot(i.x, i.z) || 1
  const d = Math.hypot(x - i.x, z - i.z) || 1
  return ((x - i.x) * -i.x + (z - i.z) * -i.z) / (l * d)
}
export const RULES: Rules = {
  tree: {
    gap: 7,
    clear: 0,
    steep: 0.75,
    size: [0.75, 1.25],
    chance: (l, x, z) =>
      on(x, z, l.height(x, z) < 30 ? 0.62 : 0.3) * clamp((l.height(x, z) - 1.4) / 2, 0, 1),
  },
  rock: { gap: 13, clear: 0, steep: 1.6, size: [0.5, 2.6], chance: (_, x, z) => on(x, z, 0.3) },
  tuft: {
    gap: 2.1,
    clear: 0,
    steep: 0.9,
    size: [0.6, 1.3],
    chance: (l, x, z) => on(x, z, 0.62) * clamp((l.height(x, z) - 2.4) / 1.5, 0, 1),
  },
}
export const SEAS: LandDef = {
  seed: 77,
  routes: [],
  shape,
  lumps: 0.5,
  bank: 0,
  crests: 0,
  grade: 1,
  water: 0,
}
