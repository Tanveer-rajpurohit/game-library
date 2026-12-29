import type { Game } from '../game'
import { formatTime, type Ride } from '../sim/ride'
import { CAST } from '../view/cast'
import { type Trace, trace } from './trace'

const $ = (id: string) => document.getElementById(id)!
const SVG = 'http://www.w3.org/2000/svg'

/** The readout over the ride. Touches the page only when a value changes. */
export class Hud {
  private readonly game: Game
  private readonly shown = new Map<string, string>()
  private readonly dots: SVGCircleElement[] = []
  private line: Trace | null = null
  private of: Ride | null = null
  private left = 0
  private quiet = 0

  constructor(game: Game) {
    this.game = game
  }
  private text(id: string, v: string) {
    if (this.shown.get(id) === v) return false
    this.shown.set(id, v)
    $(id).textContent = v
    return true
  }
  private pop(id: string, v: string) {
    if (!this.text(id, v)) return false
    const el = $(id)
    el.classList.remove('tick')
    if (!v) return false
    void el.offsetWidth
    el.classList.add('tick')
    return true
  }
  private begin(ride: Ride) {
    this.of = ride
    this.line = trace(ride.route, 96, 176)
    const svg = $('trace')
    svg.setAttribute('viewBox', '0 0 96 176')
    const p = document.createElementNS(SVG, 'path')
    p.setAttribute('d', this.line.path)
    const under = p.cloneNode() as SVGPathElement
    under.classList.add('under')
    svg.replaceChildren(under, p)
    this.dots.length = 0
    for (const e of ride.entries) {
      const c = document.createElementNS(SVG, 'circle')
      c.setAttribute('r', e.rival ? '3.5' : '5.5')
      if (!e.rival) c.classList.add('me')
      svg.append(c)
      this.dots.push(c)
    }
    this.left = 0
    this.pop('shout', '')
    this.pop('count', '')
  }
  /** Who is closest, and how far. */
  private gap(ride: Ride) {
    const me = ride.player
    if (ride.mode === 'free') return 'Free ride'
    if (me.time) return `P${me.place}`
    const s = me.rider.spot.s
    const near = ride.entries
      .filter((e) => e.rival && !e.time)
      .map((e) => ({ name: CAST[e.who].name, d: e.rider.spot.s - s }))
      .sort((a, b) => Math.abs(a.d) - Math.abs(b.d))[0]
    if (!near) return `P${me.place}`
    const m = Math.round(Math.abs(near.d))
    return `P${me.place}, ${near.name} ${m} m ${near.d > 0 ? 'ahead' : 'behind'}`
  }

  update(dt: number) {
    const { ride, phase, sound, input } = this.game
    if (!ride) return
    if (ride !== this.of && phase !== 'menu') this.begin(ride)
    const me = ride.player
    const riding = phase === 'riding'
    const count = !riding
      ? ''
      : ride.clock < 0
        ? ride.clock > -3
          ? String(Math.ceil(-ride.clock))
          : ''
        : ride.clock < 0.9
          ? 'Go'
          : ''
    if (this.pop('count', count)) sound.count(count === 'Go')
    this.text('clock', formatTime(Math.max(0, me.time || ride.clock)))
    this.quiet -= dt
    // Four times a second is as fast as anyone can read a changing distance.
    if (this.quiet <= 0) {
      this.quiet = 0.25
      this.text('gap', this.gap(ride))
    }
    this.text('speed', String(Math.round(me.rider.speed * 3.6)))
    this.text('score', String(ride.score))
    const { chain } = ride
    this.pop(
      'chain',
      chain.count
        ? `+${chain.points}${chain.count > 1 ? ` × ${(1 + (chain.count - 1) * 0.25).toFixed(2).replace(/0$/, '')}` : ''}`
        : '',
    )
    ride.entries.forEach((e, k) => {
      const [x, y] = this.line?.at(e.rider.spot.i) ?? [0, 0]
      this.dots[k]?.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`)
    })
    this.left -= dt
    const next = ride.shouts.pop()
    ride.shouts.length = 0
    if (next) {
      this.shown.delete('shout')
      this.pop('shout', next.text)
      this.left = 1.4
    } else if (me.time) this.pop('shout', 'Finish')
    else if (riding && ride.clock > 4 && me.rider.speed < 1.2 && !me.rider.down)
      this.pop(
        'shout',
        input.touch ? 'Pause to get back on the road' : 'Press R to get back on the road',
      )
    else if (this.left <= 0) this.pop('shout', '')
  }
}
