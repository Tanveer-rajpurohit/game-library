import { Vector3 } from 'three'
import { clamp } from '../../../engine/core/math'
import type { Game } from '../game'
import { type Event, multiple } from '../sim/chase'

const $ = (id: string) => document.getElementById(id)!
export const clock = (s: number) => {
  const t = Math.max(0, s)
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
}
/** Writes only when the text changes: the page is laid out again each time. */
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

/** Everything written over the picture while running. */
export class Hud {
  private readonly game: Game
  private readonly v = new Vector3()
  private quiet = 0
  private last = 0
  private readonly learnt = new Set<string>()

  constructor(game: Game) {
    this.game = game
  }
  /** A new run: clean slate */
  reset() {
    const g = this.game.chase
    $('stickers').replaceChildren(...g.stickers.map(() => document.createElement('li')))
    show($('stickers'), g.mode === 'stick')
    show($('lives'), g.mode !== 'free')
    show($('chain'), false)
    this.say('')
    this.lives()
    $('clock').hidden = g.mode === 'free'
  }
  private lives() {
    const g = this.game.chase
    $('lives')
      .querySelectorAll('i')
      .forEach((e, k) => {
        e.classList.toggle('gone', k >= g.lives)
      })
  }
  private say(text: string, secs = 1.6) {
    this.quiet = secs
    put($('say'), text)
    if (text) pop($('say'))
  }
  heard(e: Event) {
    const g = this.game.chase
    if (e.kind === 'trick') {
      show($('chain'), true)
      put($('chain').querySelector('b')!, e.text)
      pop($('chain').querySelector('b')!)
    }
    if (e.kind === 'stick') {
      $('stickers')
        .querySelectorAll('li')
        .forEach((li, k) => {
          li.classList.toggle('on', k < g.stickers.length - e.left)
        })
      this.lives()
      const go = e.left === 1 ? 'One to go' : `${e.left} to go`
      this.say(e.left ? (e.back ? `${go}, and a chance back` : go) : 'Now get to the party')
    }
    if (e.kind === 'tag') {
      this.lives()
      this.say(
        g.lives > 1 ? 'Tagged. Two chances left' : g.lives === 1 ? 'Tagged. Last chance' : 'Caught',
      )
    }
    if (e.kind === 'win') this.say('Made it', 3)
    if (e.kind === 'feat' && e.mine) this.learnt.add(e.feat.kind)
  }
  update(dt: number) {
    const { game, v } = this
    const g = game.chase
    const cam = game.stage.camera
    put($('clock'), clock(g.clock))
    put($('score'), String(Math.round(g.score)))
    // Counting down
    const n = g.clock < 0 ? String(Math.ceil(-g.clock / 0.8)) : g.clock < 0.7 ? 'Go' : ''
    if ($('count').textContent !== n) {
      put($('count'), n)
      if (n) pop($('count'))
    }
    this.quiet -= dt
    if (this.quiet < 0 && $('say').textContent) put($('say'), '')
    // Chain of moves
    if (g.chain.count) {
      show($('chain'), true)
      put(
        $('chain').querySelector('span')!,
        `${g.chain.points} x ${multiple(g.chain.count).toFixed(1)}`,
      )
      ;($('chain').querySelector('i') as HTMLElement).style.scale =
        `${clamp(g.chain.left / 2.6, 0, 1)} 1`
    } else show($('chain'), false)
    put(
      $('goal'),
      g.mode === 'stick'
        ? g.left
          ? ''
          : 'Get to the party'
        : g.mode === 'endless'
          ? 'Stay free as long as you can'
          : 'Nobody is after you',
    )
    this.hint()
    // --- The way ahead ---
    const goal = g.goal()
    const mark = $('marker')
    show(mark, !!goal && g.phase === 'run')
    if (goal) {
      const d = Math.hypot(goal.x - g.me.x, goal.z - g.me.z)
      v.set(goal.x, goal.y + (goal.exit ? 2.6 : 0.95), goal.z).project(cam)
      const behind = v.z > 1
      const [w, h] = [innerWidth, innerHeight]
      let x = v.x * (behind ? -1 : 1)
      let y = v.y * (behind ? -1 : 1)
      const edge = Math.max(Math.abs(x) / 0.86, Math.abs(y) / 0.64)
      const off = behind || edge > 1
      if (off) {
        const k = 1 / Math.max(edge, 0.001)
        x *= k
        y *= k
      }
      mark.style.translate = `${((x + 1) / 2) * w}px ${((1 - y) / 2) * h}px`
      mark.classList.toggle('off', off)
      mark.style.setProperty('--turn', `${off ? Math.atan2(x * w, y * h) : Math.PI}rad`)
      mark.classList.toggle('party', goal.exit)
      put(mark.querySelector('span')!, d < 4 ? '' : `${Math.round(d)} m`)
    }
    // --- Who is right behind you ---
    const box = $('close')
    while (box.children.length < g.cops.length) box.append(document.createElement('i'))
    g.cops.forEach((c, k) => {
      const e = box.children[k] as HTMLElement
      const dx = c.body.x - g.me.x
      const dz = c.body.z - g.me.z
      const d = Math.hypot(dx, dz)
      // Angle on screen: 0 is ahead, positive to the right
      const a = -(Math.atan2(dx, dz) - game.yaw)
      const seen = Math.cos(a) > 0.55
      const k2 = c.wait > 0 || seen ? 0 : clamp(1.3 - d / 15, 0, 1)
      e.style.opacity = String(k2)
      if (k2) e.style.rotate = `${a}rad`
    })
  }
  /** One line at a time about what can be done right here, until it has been done once. */
  private hint() {
    const { game } = this
    const g = game.chase
    const m = g.me
    this.last -= 1
    if (this.last > 0) return
    this.last = 12
    const touch = game.input.touch
    const jump = touch ? 'Jump' : 'Space'
    const slide = touch ? 'Slide' : 'Shift'
    const l = this.learnt
    let text = ''
    if (g.clock > 0 && g.phase === 'run') {
      const near = (a: { x: number; z: number }[], r: number) =>
        a.some((p) => Math.hypot(p.x - m.x, p.z - m.z) < r)
      if (!l.has('jump'))
        text = touch
          ? 'Tap Jump at an edge. Hold it to jump further'
          : 'Space to jump. Hold it to jump further'
      else if (
        !l.has('zip') &&
        near(
          g.city.zips.map((z) => ({ x: z.x0, z: z.z0 })),
          5,
        )
      )
        text = `${jump} under the cable to ride it`
      else if (m.y < g.city.ground(m.x, m.z) + 1 && near(g.city.pipes, 6))
        text = `Run at a pipe and press ${jump} to climb up`
      else if (!l.has('roll') && m.mood === 'air' && m.vy < -6)
        text = `Hold ${slide} to roll when you land`
      else if (!l.has('wall') && l.has('vault') && g.clock > 25)
        text = `Hold ${jump} against a wall to run along it`
    }
    put($('help'), text)
  }
}
