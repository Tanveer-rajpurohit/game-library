import { type CanvasTexture, Group, Mesh, type Object3D } from 'three'
import type { Land } from '../../../engine/sim/land'
import { type Route, STEP } from '../../../engine/sim/route'
import type { Look } from '../../../engine/world/look'
import type { MapId } from '../sim/roads'
import { castMaterial, picture } from './board'
import { Builder, type RGB } from './build'
import { coast, desert, himalaya } from './places'
import { tokyo, tokyoSigns } from './tokyo'

/** Lettering that belongs to each road */
export const LETTERS: Record<MapId, string> = {
  coast: '400 100px Shrikhand',
  tokyo: "400 100px 'Dela Gothic One'",
  desert: '400 100px Monoton',
  himalaya: '400 100px Bungee',
}
const font = (map: MapId, px: number) => LETTERS[map].replace('100px', `${px}px`)

/** Bend arrows and the two banners. */
function boards(map: MapId, accent: string): CanvasTexture {
  return picture(2048, 1024, (g) => {
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    for (const [k, d] of [
      [0, -1],
      [1, 1],
    ] as const) {
      const x = k * 512
      g.fillStyle = map === 'desert' ? '#0b0b10' : '#f6f4ee'
      g.fillRect(x, 0, 512, 256)
      g.strokeStyle = accent
      g.lineWidth = 50
      for (const o of [-130, 0, 130]) {
        g.beginPath()
        g.moveTo(x + 256 + o - d * 36, 40)
        g.lineTo(x + 256 + o + d * 36, 128)
        g.lineTo(x + 256 + o - d * 36, 216)
        g.stroke()
      }
    }
    for (const [k, text, fill, ink] of [
      [0, 'Start', '#f6f4ee', '#15161a'],
      [1, 'Finish', accent, '#ffffff'],
    ] as const) {
      const y = 512 + k * 256
      g.fillStyle = fill
      g.fillRect(0, y, 2048, 256)
      g.fillStyle = ink
      g.font = font(map, 176)
      g.fillText(text, 1024, y + 134)
      for (let a = 0; a < 6; a++)
        for (let b = 0; b < 4; b++)
          if ((a + b) % 2) for (const q of [0, 1664]) g.fillRect(q + a * 64, y + b * 64, 64, 64)
    }
  })
}

/** Everything built beside one road. */
export class Road {
  readonly group = new Group()
  readonly casts: Object3D[] = []
  readonly map: MapId
  private readonly trash: { dispose(): void }[] = []

  constructor(land: Land, route: Route, map: MapId, look: Look) {
    this.map = map
    const b = new Builder(land, route, route.n + map.length * 31)
    const steel: RGB = [0.25, 0.26, 0.27]
    for (const [s, n] of [
      [route.start, 0],
      [route.finish, 1],
    ] as const) {
      const w = route.half + (map === 'tokyo' ? 1.9 : 1.3)
      const up = map === 'tokyo' ? 5.6 : 4.4
      for (const x of [w, -w])
        for (const d of [-0.2, 0.2])
          b.put(b.pole, s, x, up / 2, [0.08, up + 1.4, 0.08], steel, {
            on: d,
            gloss: 0.6,
            flat: true,
          })
      const v = n ? 0 : 0.25
      for (const [turn, on] of [
        [Math.PI, -0.05],
        [0, 0.05],
      ])
        b.put(b.sheet, s, 0, up, [w * 2, 1.2, 1], [1, 1, 1], {
          turn,
          on,
          pic: [0, v, 1, v + 0.25],
          flat: true,
        })
      for (const y of [up - 0.62, up + 0.62])
        b.put(b.box, s, 0, y, [w * 2, 0.06, 0.06], steel, { flat: true })
    }
    let last = 0
    for (let i = 14; i < route.n - 14; i++) {
      const s = i * STEP
      const k = route.bend[i]
      if (Math.abs(k) < 0.015 || s - last < 13 || s < route.start + 30 || s > route.finish - 15)
        continue
      if (Math.abs(k) < Math.abs(route.bend[i - 1]) * 0.75) continue
      last = s
      const left = k > 0
      const out = left ? 1.9 : 1.5
      b.board(
        s,
        (route.half + out) * (left ? -1 : 1),
        left ? [0, 0.75, 0.25, 1] : [0.25, 0.75, 0.5, 1],
        1.15,
        0.58,
        1.15,
        Math.PI + (left ? 0.4 : -0.4),
      )
    }
    this.take(b.finish(look, this.own(boards(map, look.accent))))
    const more = new Builder(land, route, 99)
    let extra: Mesh[] = []
    if (map === 'coast') coast(more)
    if (map === 'tokyo') tokyo(more)
    if (map === 'desert') extra = desert(more)
    if (map === 'himalaya') extra = himalaya(more)
    this.take(more.finish(look, map === 'tokyo' ? this.own(tokyoSigns()) : {}))
    for (const e of extra) {
      this.group.add(e)
      const cm = castMaterial()
      const c = new Mesh(e.geometry, cm)
      c.frustumCulled = false
      this.casts.push(c)
      this.trash.push(e.geometry, e.material as { dispose(): void } & Mesh['material'] as never, cm)
    }
  }
  private own(pic: CanvasTexture) {
    this.trash.push(pic)
    return { pic }
  }
  private take(o: ReturnType<Builder['finish']>) {
    this.group.add(o.group)
    this.casts.push(...o.casts)
    this.trash.push(...o.trash)
  }
  dispose() {
    for (const t of this.trash) t.dispose()
  }
}
