import { clamp } from '../../../engine/core/math'
import type { Game } from '../game'
import { type Event, NEAR, STRETCH } from '../sim/festival'

const $ = (id: string) => document.getElementById(id)!
export const clock = (s: number) => {
  const t = Math.max(0, Math.ceil(s))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}
export const MEDALS = ['', 'Bronze', 'Silver', 'Gold'] as const
const put = (e: HTMLElement, s: string) => {
  if (e.textContent !== s) e.textContent = s
}
const show = (e: HTMLElement, on: boolean) => {
  if (e.hidden === on) e.hidden = !on
}
const pop = (e: HTMLElement) => {
  e.classList.remove('pop')
  void e.offsetWidth
  e.classList.add('pop')
}
const level = (e: HTMLElement, k: number, hot = false) => {
  ;(e.querySelector('i') as HTMLElement).style.scale = `${clamp(k, 0, 1)} 1`
  // The label sits at the right end: dark on a full bar, light on an empty one
  e.classList.toggle('low', k < 0.9)
  e.classList.toggle('hot', hot)
}

/** Everything written over the picture while flying. */
export class Hud {
  private readonly game: Game
  private readonly sky: HTMLCanvasElement
  private quiet = 0
  private medal = 0
  private turned = 0
  private ran = 0
  private flown = 0

  constructor(game: Game) {
    this.game = game
    this.sky = $('sky') as HTMLCanvasElement
  }
  reset() {
    const f = this.game.fest
    this.medal = this.turned = this.ran = this.flown = 0
    this.say('')
    show($('medal'), false)
    show($('duel'), false)
    show($('crew'), f.id === 'bali')
    show($('clock'), f.mode === 'contest')
    show($('score'), f.mode === 'contest')
    this.sky.getContext('2d')!.clearRect(0, 0, this.sky.width, this.sky.height)
  }
  private say(text: string, secs = 1.7) {
    this.quiet = secs
    put($('say'), text)
    if (text) pop($('say'))
  }
  heard(e: Event) {
    if (e.kind === 'cut') this.say(e.mine ? 'Cut!' : 'They cut you')
    if (e.kind === 'loot') this.say(e.text)
    if (e.kind === 'figure') this.say(e.text, 2.2)
    if (e.kind === 'down') this.say('Down. Up again soon')
    if (e.kind === 'snap') this.say('The line snapped')
  }
  update(dt: number) {
    const { game } = this
    const f = game.fest
    const { me } = f
    this.quiet -= dt
    if (this.quiet < 0) put($('say'), '')
    put($('clock'), clock(f.left))
    put($('score'), String(Math.round(f.score)))
    put($('metres').querySelector('b')!, String(Math.round(me.line)))
    level($('pull'), me.flying ? me.tight : 0, me.tight > 0.75)
    put(
      $('task'),
      f.mode === 'free'
        ? 'Just flying'
        : f.id === 'jaipur'
          ? `${f.cuts} cut${f.loot ? `, ${f.loot} hooked` : ''}`
          : f.id === 'weifang'
            ? f.figure
            : me.line < STRETCH
              ? `Let out ${STRETCH} m of line`
              : f.inside
                ? 'Hold it there'
                : 'Bring it into the ring',
    )
    if (f.medal !== this.medal) {
      this.medal = f.medal
      show($('medal'), f.medal > 0)
      $('medal').dataset.m = String(f.medal)
      put($('medal').querySelector('span')!, MEDALS[f.medal])
      if (f.medal) pop($('medal'))
    }
    const c = f.clashes.find((q) => q.a === me)
    show($('duel'), !!c)
    if (c) {
      level($('mine'), me.life)
      level($('theirs'), c.b.life)
    }
    if (f.id === 'bali') level($('crew'), f.crew, f.crew < 0.25)
    this.hint(dt, !!c)
    this.draw()
  }
  /** One line about what helps right now, until it has been done a while. */
  private hint(dt: number, clash: boolean) {
    const { game } = this
    const { me, id, crew } = game.fest
    const h = game.input.hands
    const touch = game.input.touch
    const [pull, give, lean] = touch
      ? ['Pull', 'Let run', 'drag left or right']
      : ['W', 'S', 'A or D']
    if (me.flying) this.flown += dt
    if (h.lean && me.flying) this.turned += dt
    if (h.give && me.flying) this.ran += dt
    let text = ''
    if (me.state === 'ready') text = `${touch ? 'Hold Pull' : `Hold ${pull}`} to take off`
    else if (!me.flying) text = ''
    else if (clash) text = `Lines crossed. Keep yours running: hold ${give}, or ${pull}`
    else if (id === 'bali' && crew < 0.2) text = `The crew needs a breath. Let go of ${pull}`
    else if (me.tight > 0.85) text = `Too tight. Let it run with ${give}`
    else if (this.flown > 3 && this.ran < 1.2) text = `${give} lets line out and makes it loose`
    else if (this.flown > 3 && this.turned < 1.5)
      text = touch
        ? `On a loose line, ${lean} to turn the nose`
        : `On a loose line, ${lean} turns the nose`
    else if (this.flown < 24 && this.turned >= 1.5)
      text = `Pull when the nose points where you want to go`
    put($('help'), text)
  }

  /** Lanterns to fly through, or the ring to stay in, drawn on the sky. */
  private draw() {
    const { game, sky } = this
    const f = game.fest
    const on = f.mode === 'contest' && f.id !== 'jaipur'
    if (!on) return
    const [w, h] = [innerWidth, innerHeight]
    const dpr = Math.min(2, devicePixelRatio || 1)
    if (sky.width !== Math.round(w * dpr) || sky.height !== Math.round(h * dpr)) {
      sky.width = Math.round(w * dpr)
      sky.height = Math.round(h * dpr)
    }
    const g = sky.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    const at = (side: number, up: number) => {
      const p = game.onScreen(side, up, 60)
      return p ? ([p.x * w, p.y * h] as const) : null
    }
    const size = (side: number, up: number, r: number) => {
      const [a, b] = [at(side, up), at(side, up + r)]
      return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0
    }
    if (f.id === 'weifang') {
      const next = f.lanterns.findIndex((l) => !l.lit)
      // The way through, as one soft stroke
      g.beginPath()
      f.lanterns.forEach((l, k) => {
        const p = at(l.side, l.up)
        if (p) k ? g.lineTo(...p) : g.moveTo(...p)
      })
      g.lineJoin = g.lineCap = 'round'
      g.lineWidth = 3
      g.setLineDash([2, 10])
      g.strokeStyle = 'rgb(195 32 42 / 0.6)'
      g.stroke()
      g.setLineDash([])
      f.lanterns.forEach((l, k) => {
        const p = at(l.side, l.up)
        if (
          !p ||
          (l.lit &&
            k !== next - 1 &&
            next > 0 &&
            f.lanterns.findIndex((q) => q.side === l.side && q.up === l.up && !q.lit) >= 0)
        )
          return
        const r = size(l.side, l.up, NEAR) * (k === next ? 0.86 : 0.5)
        lantern(g, p[0], p[1], r, l.lit, k === next)
      })
      return
    }
    const q = f.window
    const p = at(q.side, q.up)
    if (!p) return
    const r = size(q.side, q.up, q.r)
    g.lineWidth = f.inside ? 9 : 5
    g.strokeStyle = 'rgb(23 19 31 / 0.6)'
    g.beginPath()
    g.arc(p[0], p[1], r, 0, 7)
    g.stroke()
    g.lineWidth = f.inside ? 5 : 2.5
    g.strokeStyle = f.inside ? '#ffd23e' : '#fff'
    if (!f.inside) g.setLineDash([16, 12])
    g.stroke()
    g.setLineDash([])
  }
}
function lantern(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  lit: boolean,
  next: boolean,
) {
  g.save()
  g.translate(x, y)
  g.globalAlpha = lit ? 0.4 : next ? 1 : 0.62
  const s = r / 50
  g.scale(s, s)
  if (next) {
    g.lineWidth = 6
    g.strokeStyle = '#c3202a'
    g.beginPath()
    g.arc(0, 0, 58, 0, 7)
    g.stroke()
  }
  g.fillStyle = lit ? '#e8b23a' : '#c3202a'
  g.beginPath()
  g.ellipse(0, 0, 32, 27, 0, 0, 7)
  g.fill()
  g.strokeStyle = 'rgb(20 16 14 / 0.65)'
  g.lineWidth = 3
  for (const w of [32, 15]) {
    g.beginPath()
    g.ellipse(0, 0, w, 27, 0, 0, 7)
    g.stroke()
  }
  g.fillStyle = '#2a2220'
  g.fillRect(-13, -33, 26, 8)
  g.fillRect(-13, 25, 26, 8)
  g.beginPath()
  g.moveTo(0, 33)
  g.lineTo(0, 52)
  g.moveTo(0, -33)
  g.lineTo(0, -44)
  g.stroke()
  g.restore()
}
