import { picture } from './board'
import type { Builder, RGB } from './build'

const hex = (h: string): RGB => {
  const n = Number.parseInt(h.slice(1), 16)
  return [16, 8, 0].map((s) => (((n >> s) & 255) / 255) ** 2.2) as unknown as RGB
}
const WALLS = [
  '#46535f',
  '#5d6e78',
  '#3f4a50',
  '#7d8a80',
  '#c7805c',
  '#8d5a49',
  '#a8b3a8',
  '#6a5670',
  '#e3b79c',
  '#4a6b78',
  '#d9d3c0',
].map(hex)
const TRIMS = ['#2e353b', '#54424c', '#7fb5c9', '#b23a5e', '#d6a83e', '#e8e2d2'].map(hex)
const GLASS = hex('#a9d4da')
const DARK = hex('#2b2c36')
const PIPE = hex('#7c8a93')

/** Sixteen made-up shop signs, drawn in the game's own hand. */
const SIGNS: readonly (readonly [string, string, string, string])[] = [
  ['珈琲', 'KOHI', '#b23a5e', '#ffe9c9'],
  ['湯', 'BATH', '#2f6f8f', '#ffffff'],
  ['豆腐', 'TOFU', '#e8e2d2', '#2b2c36'],
  ['花火', 'BOOM', '#e4572e', '#fff2c4'],
  ['猫', 'CAT 24H', '#d6a83e', '#2b2c36'],
  ['酒場', 'BAR', '#5b3b6b', '#ffb3a0'],
  ['うどん', 'UDON', '#f3efe2', '#b23a2a'],
  ['本', 'BOOKS', '#3d6b52', '#f5efd8'],
  ['月', 'MOON', '#2b2c4a', '#f1d169'],
  ['魚', 'FISH', '#4a9db3', '#ffffff'],
  ['米', 'RICE', '#ffffff', '#b23a5e'],
  ['夜空', 'YOZORA', '#33305c', '#ff9fb8'],
  ['薬屋', 'PILLS', '#58a06a', '#ffffff'],
  ['そば', 'SOBA', '#7a4632', '#ffe0ac'],
  ['星', 'STAR 2F', '#eaa23b', '#46222f'],
  ['坂道', 'STEEP', '#c94f6d', '#fff4e6'],
]
export const tokyoSigns = () =>
  picture(2048, 2048, (g) => {
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    SIGNS.forEach(([jp, en, back, ink], k) => {
      const x = (k % 4) * 512
      const y = Math.floor(k / 4) * 512
      g.fillStyle = back
      g.fillRect(x, y, 512, 512)
      g.fillStyle = ink
      const size = jp.length > 2 ? 150 : jp.length > 1 ? 210 : 290
      g.font = `400 ${size}px 'Dela JP', 'Dela Gothic One', sans-serif`
      g.fillText(jp, x + 256, y + 218)
      g.font = "400 84px 'Dela Gothic One', sans-serif"
      g.fillText(en, x + 256, y + 420, 460)
      g.strokeStyle = ink
      g.lineWidth = 10
      g.strokeRect(x + 18, y + 18, 476, 476)
      if (k % 3 === 0) {
        g.beginPath()
        g.moveTo(x + 60, y + 350)
        g.lineTo(x + 452, y + 350)
        g.stroke()
      }
    })
  })
const cell = (k: number) => {
  const x = (k % 4) / 4
  const y = 1 - (Math.floor(k / 4) + 1) / 4
  return [x, y, x + 0.25, y + 0.25] as const
}

/** A narrow street of shops and flats down both sides of the hill. */
export function tokyo(b: Builder) {
  const { route, rand } = b
  const { half } = route
  const pick = <T>(l: readonly T[]) => l[Math.floor(rand() * l.length)]
  for (const way of [1, -1]) {
    let s = route.start - 60
    while (s < route.finish + 130) {
      const wide = 5.5 + rand() * 5
      const deep = 6.5 + rand() * 2.5
      const mid = s + wide / 2
      const from = half + 2.2 + rand() * 0.7
      const side = way * (from + deep / 2)
      s += wide + (rand() < 0.16 ? 2.6 : 0.12)
      const p = b.at(mid, side)
      if (!b.clear(p.x, p.z, mid, deep * 0.5 + half + 4.5)) continue
      const floors = 2 + Math.floor(rand() ** 1.6 * 5)
      const high = floors * 3 + 0.8
      const base = b.route.at(mid).y - p.y
      const wall = pick(WALLS)
      const trim = pick(TRIMS)
      const front = way * from
      /** Something on the front wall: along, up, size, how far it stands out */
      const face = (
        on: number,
        up: number,
        w: number,
        h: number,
        out: number,
        tint: RGB,
        pic?: readonly number[],
      ) => {
        if (pic)
          b.put(b.sheet, mid, front - way * (out + 0.02), base + up, [w, h, 1], [1, 1, 1], {
            on,
            turn: (-way * Math.PI) / 2,
            pic,
          })
        b.put(b.box, mid, front - way * (out / 2 - 0.05), base + up, [out + 0.1, h, w], tint, {
          on,
        })
      }
      b.put(b.box, mid, side, base + high / 2 - 2.5, [deep, high + 5, wide], wall)
      b.put(b.box, mid, side, base + high + 0.12, [deep + 0.3, 0.3, wide + 0.2], trim)
      // Ground floor: a shop, a shutter or a garage
      const shop = rand()
      if (shop < 0.55) {
        face(-wide * 0.14, 1.25, wide * 0.5, 2.1, 0.06, GLASS)
        face(-wide * 0.14, 1.25, 0.07, 2.1, 0.12, trim)
        face(wide * 0.3, 1.1, wide * 0.2, 2.2, 0.08, trim)
        face(
          0,
          2.85,
          wide * 0.9,
          0.8,
          0.22,
          trim,
          cell(Math.floor(rand() * 16)).map((v, i) =>
            i === 1 ? v + 0.02 : i === 3 ? v - 0.02 : v,
          ),
        )
        b.put(b.box, mid, front - way * 0.75, base + 2.36, [1.4, 0.07, wide * 0.86], pick(TRIMS), {
          roll: way * -0.24,
        })
      } else if (shop < 0.8) {
        for (let k = 0; k < 9; k++) face(0, 0.2 + k * 0.27, wide * 0.7, 0.05, 0.08, trim)
      } else {
        face(0, 1.2, wide * 0.6, 2.3, 0.05, DARK)
      }
      // Upper floors
      for (let f = 1; f < floors; f++) {
        const y = f * 3 + 1.7
        const n = Math.max(1, Math.round(wide / 2.7))
        const kind = rand()
        for (let k = 0; k < n; k++) {
          const on = ((k + 0.5) / n - 0.5) * wide * 0.92
          face(on, y, 1.35, 1.45, 0.05, GLASS)
          face(on, y, 0.06, 1.45, 0.1, trim)
          face(on, y - 0.78, 1.55, 0.09, 0.16, trim)
          if (rand() < 0.22) face(on + 0.2, y - 1.15, 0.85, 0.6, 0.45, hex('#d9d9d0'))
        }
        if (kind < 0.3) {
          // Balcony with bars
          face(0, y - 0.95, wide * 0.92, 0.1, 0.95, trim)
          for (let k = 0; k <= 10; k++)
            b.put(b.box, mid, front - way * 0.92, base + y - 0.5, [0.04, 0.9, 0.04], trim, {
              on: (k / 10 - 0.5) * wide * 0.9,
            })
          b.put(b.box, mid, front - way * 0.92, base + y - 0.05, [0.07, 0.07, wide * 0.92], trim)
        } else if (kind < 0.5) {
          for (let k = 0; k < 5; k++) face(0, f * 3 + 0.2 + k * 0.16, wide * 0.98, 0.04, 0.05, trim)
        }
      }
      // Signs that hang over the street, and a drainpipe
      if (rand() < 0.62) {
        const y = 4.2 + rand() * Math.max(0, high - 7)
        const h = 1.1 + rand() * 0.9
        const on = (rand() - 0.5) * wide * 0.7
        const pic = cell(Math.floor(rand() * 16))
        for (const t of [0, Math.PI])
          b.put(b.sheet, mid, front - way * 0.95, base + y, [h, h, 1], [1, 1, 1], {
            on: on + (t ? -0.09 : 0.09),
            turn: t,
            pic,
          })
        b.put(b.box, mid, front - way * 0.95, base + y, [h + 0.08, h + 0.08, 0.16], DARK, { on })
        b.put(b.box, mid, front - way * 0.25, base + y, [0.5, 0.06, 0.06], PIPE, { on })
      }
      b.put(b.pole, mid, front - way * 0.12, base + high / 2, [0.12, high, 0.12], PIPE, {
        on: wide * 0.46,
      })
      // Roof clutter
      const roof = rand()
      if (roof < 0.3) {
        b.put(b.pole, mid, side, base + high + 1.5, [1.9, 1.9, 1.9], hex('#8fb0b5'))
        for (const x of [-0.7, 0.7])
          b.put(b.box, mid, side + x, base + high + 0.5, [0.1, 0.9, 1.3], DARK)
      } else if (roof < 0.6) {
        b.put(b.box, mid, side, base + high + 0.7, [2.2, 1.2, 1.6], hex('#c3c8c0'), {
          on: wide * 0.15,
        })
      } else if (roof < 0.75) {
        b.put(b.box, mid, front + way * 0.4, base + high + 1.5, [0.2, 2.6, wide * 0.8], DARK)
        b.put(
          b.sheet,
          mid,
          front + way * 0.28,
          base + high + 1.5,
          [wide * 0.8, 2.6, 1],
          [1, 1, 1],
          { turn: (-way * Math.PI) / 2, pic: cell(Math.floor(rand() * 16)) },
        )
      }
      // On the pavement: vending machine, plants, a sandwich board
      const thing = rand()
      const out = front - way * 0.55
      const on = (rand() - 0.5) * wide * 0.7
      if (thing < 0.2) {
        const c = hex(pick(['#e4572e', '#f3efe2', '#4a9db3']))
        b.put(b.box, mid, out, base + 0.95, [0.75, 1.9, 1.05], c, { on })
        b.put(b.box, mid, out - way * 0.36, base + 1.3, [0.06, 0.85, 0.85], GLASS, {
          on,
          glow: 0.3,
        })
      } else if (thing < 0.5) {
        b.put(b.pole, mid, out, base + 0.25, [0.5, 0.5, 0.5], hex('#a7a99d'), { on })
        b.put(b.stone, mid, out, base + 0.85, [0.9, 0.95, 0.9], hex('#8d8f2e'), { on })
      } else if (thing < 0.62) {
        b.put(b.sheet, mid, out - way * 0.1, base + 0.6, [0.8, 1, 1], [1, 1, 1], {
          on,
          turn: Math.PI,
          pic: cell(Math.floor(rand() * 16)),
        })
        b.put(b.box, mid, out - way * 0.1, base + 0.6, [0.84, 1.04, 0.05], DARK, { on: on + 0.05 })
      }
    }
  }
  // --- Pipe railings along both pavements ---
  for (let s = route.start - 20; s < route.finish + 60; s += 2.4) {
    for (const way of [1, -1]) {
      const x = way * (half + 1.2)
      b.put(b.pole, s, x, 0.45, [0.07, 0.95, 0.07], PIPE, { flat: true })
      for (const y of [0.55, 0.9])
        b.put(b.pole, s, x, y, [0.06, 2.45, 0.06], PIPE, {
          on: 1.2,
          pitch: Math.PI / 2 + slope(b, s),
          flat: true,
        })
    }
  }
  // --- Lamps with round globes, and wires everywhere ---
  const tops: [number, number][] = []
  for (let s = route.start - 10; s < route.finish + 30; s += 27) {
    const way = tops.length % 2 ? 1 : -1
    const x = way * (half + 1.75)
    b.put(b.pole, s, x, 3.4, [0.16, 7.4, 0.16], hex('#7fb5c9'), { flat: true })
    b.put(b.box, s, x - way * 0.8, 7, [1.7, 0.1, 0.1], hex('#7fb5c9'), { flat: true })
    b.put(b.ball, s, x - way * 1.6, 6.55, [0.75, 0.75, 0.75], hex('#e8c6a8'), { flat: true })
    b.put(b.pole, s + 9, -x, 4.3, [0.26, 9.2, 0.26], hex('#6b6a66'), { flat: true })
    b.put(b.pole, s + 9, -x, 7.4, [0.62, 0.95, 0.62], hex('#8b8a84'), { on: 0.4, flat: true })
    tops.push([s + 9, -x])
  }
  for (let k = 0; k + 1 < tops.length; k++) {
    const [s0, x0] = tops[k]
    const [s1, x1] = tops[k + 1]
    for (const [up, dx] of [
      [8.6, 0],
      [8.2, 0.3],
      [7.9, -0.2],
    ] as const) {
      const N = 8
      for (let q = 0; q < N; q++) {
        const P = (t: number) => {
          const p = route.at(s0 + (s1 - s0) * t, x0 + (x1 - x0) * t + dx)
          return [p.x, p.y + up - 4 * t * (1 - t) * 0.8, p.z] as const
        }
        const u = P(q / N)
        const w = P((q + 1) / N)
        const d = [w[0] - u[0], w[1] - u[1], w[2] - u[2]]
        const l = Math.hypot(...d)
        b.world(
          b.box,
          s0,
          (u[0] + w[0]) / 2,
          (u[1] + w[1]) / 2,
          (u[2] + w[2]) / 2,
          [0.035, 0.035, l],
          DARK,
          Math.atan2(d[0], d[2]),
          { pitch: -Math.asin(d[1] / l) },
        )
      }
    }
  }
}
const slope = (b: Builder, s: number) => Math.atan2(b.route.at(s).y - b.route.at(s + 2.4).y, 2.4)
