import { clamp, smoothstep } from '../../../engine/core/math'

/** One wave train: direction, length and share of the height. The shader gets the same numbers. */
export interface Wave {
  dx: number
  dz: number
  /** Turns per metre, times 2 pi */
  k: number
  /** Turns per second, times 2 pi */
  w: number
  amp: number
  /** How far crests lean forward, 0 to 1 */
  steep: number
  phase: number
}
const make = (deg: number, long: number, amp: number, steep: number, phase: number): Wave => {
  const a = (deg * Math.PI) / 180
  const k = (Math.PI * 2) / long
  return { dx: Math.sin(a), dz: Math.cos(a), k, w: Math.sqrt(9.81 * k), amp, steep, phase }
}
/** Heights are for a fresh breeze. Storms and shelter scale all of them. */
export const WAVES: readonly Wave[] = [
  make(18, 74, 0.62, 0.7, 0),
  make(41, 49, 0.42, 0.75, 1.9),
  make(-12, 33, 0.27, 0.8, 4.2),
  make(63, 23, 0.19, 0.85, 0.7),
  make(-38, 15.5, 0.12, 0.9, 2.8),
  make(28, 10.3, 0.085, 0.9, 5.1),
  make(-70, 7.1, 0.05, 0.9, 3.3),
  make(85, 4.9, 0.034, 0.9, 1.2),
]
/** Where the weather is always bad: middle and size. */
export interface Storm {
  x: number
  z: number
  r: number
}

/** The moving surface of the water, the same for every ship, ball and camera. */
export class Sea {
  time = 0
  storm: Storm
  readonly depth: (x: number, z: number) => number

  constructor(
    depth: (x: number, z: number) => number = () => 30,
    storm: Storm = { x: 1e5, z: 1e5, r: 1 },
  ) {
    this.depth = depth
    this.storm = storm
  }
  /** 0 far away, 1 in the thick of it */
  stormy(x: number, z: number) {
    const { storm } = this
    return smoothstep(storm.r, storm.r * 0.55, Math.hypot(x - storm.x, z - storm.z))
  }
  /** How big the waves are here: small near land, huge in the storm */
  swell(x: number, z: number) {
    return clamp(this.depth(x, z) / 11, 0.12, 1) * (1 + this.stormy(x, z) * 1.5)
  }
  height(x: number, z: number) {
    const size = this.swell(x, z)
    // Crests lean forward, so look for the piece of water that ended up here.
    let px = x
    let pz = z
    for (let turn = 0; turn < 2; turn++) {
      let ox = 0
      let oz = 0
      for (const v of WAVES) {
        const c =
          Math.cos((v.dx * px + v.dz * pz) * v.k - v.w * this.time + v.phase) *
          v.amp *
          v.steep *
          size
        ox += v.dx * c
        oz += v.dz * c
      }
      px = x - ox
      pz = z - oz
    }
    let y = 0
    for (const v of WAVES)
      y += Math.sin((v.dx * px + v.dz * pz) * v.k - v.w * this.time + v.phase) * v.amp
    return y * size
  }
}
