import type { Game } from '../game'
import { EDGE, ISLANDS, STORM } from '../sim/world'

/** Draws the sea as an old chart: real coastlines, your ship, and where to go. */
export function chart(game: Game, c: HTMLCanvasElement) {
  const v = game.voyage
  const g = c.getContext('2d')!
  const S = c.width
  const k = S / (EDGE * 2)
  // North is up; west is on the left, which is +x here.
  const X = (x: number) => S / 2 - x * k
  const Z = (z: number) => S / 2 - z * k
  g.fillStyle = '#fff'
  g.fillRect(0, 0, S, S)
  g.strokeStyle = '#e4e4e8'
  g.lineWidth = 2
  for (let q = 1; q < 8; q++)
    for (const [a, b, d, e] of [
      [(q * S) / 8, 0, (q * S) / 8, S],
      [0, (q * S) / 8, S, (q * S) / 8],
    ]) {
      g.beginPath()
      g.moveTo(a, b)
      g.lineTo(d, e)
      g.stroke()
    }
  const STEP = 5
  for (let y = 0; y < S; y += STEP)
    for (let x = 0; x < S; x += STEP) {
      const h = v.ground((S / 2 - x) / k, (S / 2 - y) / k)
      if (h < -9) continue
      g.fillStyle = h < 0.2 ? '#dbe9ee' : h < 5 ? '#d9d3c4' : h < 40 ? '#a9a695' : '#6f6d64'
      g.fillRect(x, y, STEP, STEP)
    }
  // The storm: rough strokes round and round
  g.strokeStyle = '#8f8f9a'
  g.lineWidth = 3
  for (let r = 0.2; r < 1; r += 0.13) {
    g.beginPath()
    for (let a = 0; a < 6.3; a += 0.12) {
      const q = STORM.r * r * k * (1 + Math.sin(a * 7 + r * 20) * 0.035)
      g.lineTo(X(STORM.x) + Math.cos(a) * q, Z(STORM.z) + Math.sin(a) * q)
    }
    g.setLineDash([22, 16])
    g.stroke()
  }
  g.setLineDash([])
  g.textAlign = 'center'
  for (const i of ISLANDS) {
    if (
      i.dig &&
      !v.progress.dug.includes(i.id) &&
      (i.id !== 'crescent' && i.id !== 'cinder' ? true : v.has('sol'))
    ) {
      const [x, y] = [X(i.x + i.dig[0]), Z(i.z + i.dig[1])]
      g.strokeStyle = '#b3261e'
      g.lineWidth = 9
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(x - 13, y - 13)
      g.lineTo(x + 13, y + 13)
      g.moveTo(x + 13, y - 13)
      g.lineTo(x - 13, y + 13)
      g.stroke()
    }
    g.fillStyle = '#0f0f12'
    g.font = "700 38px 'Grenze Gotisch', serif"
    g.fillText(i.name, X(i.x), Z(i.z) + i.r * k + 40)
  }
  const to = v.goal()
  g.strokeStyle = '#0f0f12'
  g.lineWidth = 5
  g.setLineDash([3, 14])
  g.lineCap = 'round'
  g.beginPath()
  g.moveTo(X(v.ship.x), Z(v.ship.z))
  g.lineTo(X(to.x), Z(to.z))
  g.stroke()
  g.setLineDash([])
  g.save()
  g.translate(X(v.ship.x), Z(v.ship.z))
  g.rotate(-v.ship.yaw)
  g.fillStyle = '#b3261e'
  g.beginPath()
  g.moveTo(0, -26)
  g.lineTo(14, 18)
  g.lineTo(0, 9)
  g.lineTo(-14, 18)
  g.fill()
  g.restore()
}
