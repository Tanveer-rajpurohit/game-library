import { ConeGeometry, SphereGeometry } from 'three'
import { Hard, mat } from './board'

type RGB = readonly [number, number, number]
export const HATS = ['Plain', 'Cat', 'Mushroom', 'Chick', 'Horns'] as const
const WHITE: RGB = [0.8, 0.78, 0.72]
const BLACK: RGB = [0.012, 0.012, 0.014]

/** Open-face helmet, sized to sit on any head, with something silly on top. Origin at the head joint. */
export function helmetShape(colour: RGB, hat = 0) {
  const h = new Hard()
  const ball = new SphereGeometry(1, 20, 14)
  const dome = new SphereGeometry(1, 26, 16, 0, Math.PI * 2, 0, Math.PI * 0.6)
  h.add(dome, mat(0, 0.108, 0.012, 0.104, 0.122, 0.132, 0, -0.12), colour, 0.72)
  const rim = new SphereGeometry(1, 26, 3, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.055)
  h.add(rim, mat(0, 0.108, 0.012, 0.1065, 0.1245, 0.1345, 0, -0.12), [0.03, 0.03, 0.032], 0.3)
  const eye = (x: number, y: number, z: number, r: number) => {
    h.add(ball, mat(x, y, z, r, r, r * 0.6), WHITE, 0.6)
    h.add(ball, mat(x * 0.96, y, z + r * 0.42, r * 0.55, r * 0.55, r * 0.4), BLACK, 0.8)
  }
  if (hat === 0) {
    const slot = new SphereGeometry(1, 8, 6)
    for (const x of [-1, 1])
      for (const z of [0.05, -0.03])
        h.add(
          slot,
          mat(x * 0.056, 0.208, z, 0.008, 0.006, 0.026, 0, 0, x * -0.5),
          [0.015, 0.015, 0.016],
          0.1,
        )
  }
  if (hat === 1) {
    const ear = new ConeGeometry(1, 1, 4, 1)
    for (const x of [-1, 1]) {
      h.add(ear, mat(x * 0.072, 0.252, 0.01, 0.042, 0.1, 0.026, 0, 0, x * -0.32), colour, 0.6)
      h.add(
        ear,
        mat(x * 0.073, 0.248, 0.022, 0.026, 0.07, 0.018, 0, 0, x * -0.32),
        [0.75, 0.3, 0.32],
        0.2,
      )
    }
  }
  if (hat === 2) {
    // A wide cap with white dots, and eyes that look where you are going
    const cap = new SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)
    h.add(cap, mat(0, 0.15, 0.0, 0.215, 0.165, 0.215), colour, 0.75)
    h.add(cap, mat(0, 0.152, 0.0, 0.214, 0.03, 0.214, 0, Math.PI), [0.72, 0.62, 0.5], 0.2)
    for (let k = 0; k < 14; k++) {
      const a = k * 2.4
      const up = 0.25 + ((k * 0.37) % 0.7)
      const r = Math.sqrt(1 - up * up)
      h.add(
        ball,
        mat(
          Math.cos(a) * r * 0.213,
          0.15 + up * 0.163,
          Math.sin(a) * r * 0.213,
          0.018,
          0.018,
          0.018,
        ),
        WHITE,
        0.4,
      )
    }
    eye(-0.06, 0.215, 0.185, 0.032)
    eye(0.06, 0.215, 0.185, 0.032)
  }
  if (hat === 3) {
    const yellow: RGB = [0.85, 0.52, 0.03]
    h.add(ball, mat(0, 0.29, -0.005, 0.07, 0.068, 0.075), yellow, 0.1)
    h.add(ball, mat(0, 0.365, 0.018, 0.05, 0.048, 0.05), yellow, 0.1)
    h.add(
      new ConeGeometry(1, 1, 8),
      mat(0, 0.36, 0.075, 0.014, 0.035, 0.014, 0, Math.PI / 2),
      [0.85, 0.24, 0.02],
      0.4,
    )
    for (const x of [-1, 1]) {
      h.add(ball, mat(x * 0.03, 0.378, 0.056, 0.008, 0.008, 0.006), BLACK, 0.8)
      h.add(
        ball,
        mat(x * 0.068, 0.292, -0.015, 0.018, 0.034, 0.045, 0, 0.4),
        [0.78, 0.42, 0.02],
        0.1,
      )
    }
  }
  if (hat === 4) {
    for (const x of [-1, 1])
      for (let k = 0; k < 16; k++) {
        const t = k / 15
        const a = -0.35 + t * 1.75
        const r = 0.027 * (1 - t * 0.86)
        h.add(
          ball,
          mat(
            x * (0.062 + Math.cos(a) * 0.075),
            0.2 + Math.sin(a) * 0.1 + t * 0.03,
            0.012,
            r,
            r,
            r,
          ),
          WHITE,
          0.5,
        )
      }
  }
  return h.build()
}
