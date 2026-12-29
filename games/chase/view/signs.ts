import { picture } from '../../downhill/view/board'
import type { CityId } from '../sim/city'

/** Words, ground and ink of each sign. All shops are made up. */
type Sign = readonly [string, string, string, string?]
const SIGNS: Record<CityId, readonly Sign[]> = {
  delhi: [
    ['CHAI', '#e23d1f', '#fff3d6', 'hot since morning'],
    ['KITES', '#f2a20d', '#5b1212', 'string and paper'],
    ['TAILOR', '#0f7a6c', '#fff3d6', 'ready by Tuesday'],
    ['RADIO', '#233a8f', '#ffd23e', 'mended here'],
    ['SPICE', '#b3212b', '#ffe08a', 'smell first'],
    ['LASSI', '#f7f0dc', '#c2185b', 'sweet or salt'],
    ['BOOKS', '#6b2a75', '#ffe9b8', 'old and older'],
    ['SHOES', '#d8541a', '#fff7e6', 'both feet'],
  ],
  neon: [
    ['夜空', '#0a0716', '#ff3d8b', 'YOZORA'],
    ['猫', '#0a0716', '#ffd23e', 'CAT BAR'],
    ['湯', '#0a0716', '#39d5ff', 'BATH'],
    ['うどん', '#0a0716', '#ff7a2f', 'UDON'],
    ['星', '#0a0716', '#b06bff', 'STAR 5F'],
    ['酒場', '#0a0716', '#ff4545', 'LAST DROP'],
    ['本', '#0a0716', '#3dffb0', 'BOOKS'],
    ['月', '#0a0716', '#ffe9a8', 'MOON'],
  ],
  hill: [
    ['PAN', '#ffb800', '#4a1d5c', 'caliente'],
    ['FLORES', '#e8368f', '#fff6e0', 'todo el año'],
    ['CAFÉ', '#0c8f8a', '#fff6e0', 'con vista'],
    ['HELADOS', '#fff6e0', '#e8368f', 'dos bolas'],
    ['DISCOS', '#4a1d5c', '#ffb800', 'nuevos y usados'],
    ['PESCA', '#1668c7', '#fff6e0', 'de hoy'],
    ['BARBERO', '#f0532d', '#fff6e0', 'sin prisa'],
    ['HOTEL', '#fff6e0', '#1668c7', 'tres camas'],
  ],
}
const FACE: Record<CityId, string> = {
  delhi: "'Rubik Doodle Shadow', 'Bagel Fat One'",
  neon: "'Dela JP', 'Tilt Neon'",
  hill: "'Bagel Fat One'",
}
/** Eight wide signs, then eight tall ones, then six stickers and two spare squares, on one sheet. */
export const signSheet = (id: CityId) =>
  picture(2048, 2048, (g) => {
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    SIGNS[id].forEach(([word, back, ink, line], k) => {
      // Wide: 512 by 256
      const x = (k % 4) * 512
      const y = Math.floor(k / 4) * 256
      board(g, id, x, y, 512, 256, back, ink)
      text(g, id, word, x + 256, y + (line ? 112 : 132), 420, word.length > 4 ? 124 : 158, ink)
      g.font = `600 38px ${id === 'neon' ? "'Tilt Neon'" : "'Bricolage Grotesque'"}, sans-serif`
      g.fillStyle = ink
      if (line) g.fillText(line, x + 256, y + 212, 440)
      // Tall: 256 by 768
      const tx = k * 256
      board(g, id, tx, 512, 256, 768, back, ink)
      const letters = [...word]
      const step = Math.min(210, 660 / letters.length)
      letters.forEach((c, i) => {
        text(
          g,
          id,
          c,
          tx + 128,
          512 + 384 + (i - (letters.length - 1) / 2) * step,
          200,
          step * 0.94,
          ink,
        )
      })
    })
    STICKERS.forEach((draw, k) => {
      g.save()
      g.translate(k * 340 + 170, 1290 + 170)
      draw(g)
      g.restore()
    })
    // An empty frame: this is where a sticker belongs.
    g.save()
    g.translate(170, 1640 + 170)
    g.lineWidth = 26
    g.setLineDash([64, 34])
    g.strokeStyle = '#ff2f92'
    g.beginPath()
    g.roundRect(-138, -138, 276, 276, 56)
    g.stroke()
    g.setLineDash([])
    g.lineCap = 'round'
    g.lineWidth = 34
    g.beginPath()
    g.moveTo(0, -58)
    g.lineTo(0, 58)
    g.moveTo(-58, 0)
    g.lineTo(58, 0)
    g.stroke()
    g.restore()
  })
function board(
  g: CanvasRenderingContext2D,
  id: CityId,
  x: number,
  y: number,
  w: number,
  h: number,
  back: string,
  ink: string,
) {
  g.fillStyle = back
  g.fillRect(x, y, w, h)
  g.strokeStyle = ink
  if (id === 'neon') {
    g.save()
    g.shadowColor = ink
    g.shadowBlur = 26
    g.lineWidth = 7
    g.strokeRect(x + 20, y + 20, w - 40, h - 40)
    g.restore()
  } else {
    g.lineWidth = id === 'delhi' ? 5 : 10
    g.strokeRect(x + 16, y + 16, w - 32, h - 32)
    if (id === 'delhi') g.strokeRect(x + 28, y + 28, w - 56, h - 56)
  }
}
function text(
  g: CanvasRenderingContext2D,
  id: CityId,
  s: string,
  x: number,
  y: number,
  most: number,
  size: number,
  ink: string,
) {
  g.font = `400 ${size}px ${FACE[id]}, sans-serif`
  g.fillStyle = ink
  if (id === 'neon') {
    g.save()
    g.shadowColor = ink
    g.shadowBlur = 40
    g.fillText(s, x, y, most)
    g.shadowBlur = 14
    g.fillStyle = '#fff'
    g.globalAlpha = 0.72
    g.fillText(s, x, y, most)
    g.restore()
  } else g.fillText(s, x, y, most)
}
/** Where things are on the sheet: left, bottom, right, top. The sheet is stored upside down. */
const area = (x: number, y: number, w: number, h: number) =>
  [x / 2048, 1 - (y + h) / 2048, (x + w) / 2048, 1 - y / 2048] as const
export const wide = (k: number) =>
  area((k % 4) * 512 + 2, Math.floor((k % 8) / 4) * 256 + 2, 508, 252)
export const tall = (k: number) => area((k % 8) * 256 + 2, 514, 252, 764)
export const sticker = (k: number) => area((k % 6) * 340, 1290, 340, 340)
export const frame = () => area(0, 1640, 340, 340)

type Draw = (g: CanvasRenderingContext2D) => void
const blob = (g: CanvasRenderingContext2D, fill: string, path: () => void) => {
  g.lineJoin = 'round'
  g.beginPath()
  path()
  g.closePath()
  g.lineWidth = 34
  g.strokeStyle = '#fff'
  g.stroke()
  g.lineWidth = 12
  g.strokeStyle = '#17131f'
  g.stroke()
  g.fillStyle = fill
  g.fill()
}
const dot = (
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  c: string,
) => {
  g.fillStyle = c
  g.beginPath()
  g.ellipse(x, y, rx, ry, 0, 0, 7)
  g.fill()
}
const line = (g: CanvasRenderingContext2D, w: number, c: string, path: () => void) => {
  g.lineWidth = w
  g.strokeStyle = c
  g.lineCap = 'round'
  g.beginPath()
  path()
  g.stroke()
}
const INK = '#17131f'
/** Six stickers, cut out with a white edge: a melting smile, a cat, a tape, a ghost, a shoe, a slice. */
const STICKERS: readonly Draw[] = [
  (g) => {
    blob(g, '#ffd23e', () => {
      g.arc(0, -10, 112, Math.PI, 0)
      g.bezierCurveTo(116, 40, 92, 40, 90, 84)
      g.bezierCurveTo(88, 118, 60, 118, 56, 84)
      g.bezierCurveTo(52, 62, 34, 62, 30, 96)
      g.bezierCurveTo(24, 142, -10, 142, -14, 96)
      g.bezierCurveTo(-18, 62, -44, 66, -48, 88)
      g.bezierCurveTo(-54, 120, -88, 110, -90, 76)
      g.bezierCurveTo(-92, 40, -116, 40, -112, -10)
    })
    for (const x of [-38, 38]) dot(g, x, -34, 13, 24, INK)
    line(g, 12, INK, () => g.arc(0, 2, 56, 0.25, Math.PI - 0.25))
  },
  (g) => {
    blob(g, '#ff7a2f', () => {
      g.moveTo(-104, -112)
      g.lineTo(-44, -72)
      g.quadraticCurveTo(0, -84, 44, -72)
      g.lineTo(104, -112)
      g.quadraticCurveTo(128, 20, 92, 74)
      g.quadraticCurveTo(0, 138, -92, 74)
      g.quadraticCurveTo(-128, 20, -104, -112)
    })
    blob2(g)
  },
  (g) => {
    blob(g, '#39c6d6', () => g.roundRect(-128, -84, 256, 168, 24))
    g.fillStyle = '#fff6e0'
    g.fillRect(-100, -58, 200, 74)
    g.fillStyle = INK
    g.font = "400 46px 'Bagel Fat One', sans-serif"
    g.textAlign = 'center'
    g.fillText('LOUD', 0, -18)
    for (const x of [-52, 52]) {
      dot(g, x, 48, 24, 24, INK)
      dot(g, x, 48, 9, 9, '#fff6e0')
    }
  },
  (g) => {
    blob(g, '#f4f0ff', () => {
      g.arc(0, -30, 92, Math.PI, 0)
      g.lineTo(92, 100)
      g.lineTo(58, 72)
      g.lineTo(28, 108)
      g.lineTo(0, 74)
      g.lineTo(-28, 108)
      g.lineTo(-58, 72)
      g.lineTo(-92, 100)
    })
    // Sunglasses
    g.fillStyle = '#ff2f92'
    g.beginPath()
    g.roundRect(-78, -62, 68, 42, 14)
    g.roundRect(10, -62, 68, 42, 14)
    g.fill()
    line(g, 10, '#ff2f92', () => {
      g.moveTo(-14, -50)
      g.lineTo(14, -50)
    })
    line(g, 10, INK, () => g.arc(6, 4, 22, 0.1, 2.6))
  },
  (g) => {
    blob(g, '#7be04b', () => {
      g.moveTo(-120, -56)
      g.lineTo(-50, -68)
      g.quadraticCurveTo(-20, -10, 60, 0)
      g.quadraticCurveTo(128, 8, 124, 60)
      g.lineTo(-120, 60)
    })
    g.fillStyle = '#fff'
    g.fillRect(-122, 44, 246, 26)
    for (let k = 0; k < 3; k++)
      line(g, 10, '#fff', () => {
        g.moveTo(-34 + k * 24, -40 + k * 14)
        g.lineTo(-8 + k * 24, -62 + k * 16)
      })
  },
  (g) => {
    blob(g, '#ffc64a', () => {
      g.moveTo(-110, -84)
      g.quadraticCurveTo(0, -132, 110, -84)
      g.lineTo(6, 124)
    })
    line(g, 26, '#c8602a', () => {
      g.moveTo(-100, -84)
      g.quadraticCurveTo(0, -126, 100, -84)
    })
    for (const [x, y] of [
      [-40, -44],
      [34, -36],
      [-4, 22],
    ])
      dot(g, x, y, 21, 21, '#e23d1f')
  },
]
function blob2(g: CanvasRenderingContext2D) {
  for (const x of [-42, 42]) {
    dot(g, x, -8, 22, 26, '#fff')
    dot(g, x + 6, -4, 11, 18, INK)
  }
  dot(g, 0, 26, 12, 8, INK)
  line(g, 9, INK, () => {
    g.moveTo(-28, 44)
    g.quadraticCurveTo(-14, 62, 0, 44)
    g.quadraticCurveTo(14, 62, 28, 44)
  })
}
