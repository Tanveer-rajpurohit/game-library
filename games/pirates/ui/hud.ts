import { Vector3 } from 'three'
import { clamp, wrapAngle } from '../../../engine/core/math'
import type { Game } from '../game'
import type { Captain } from '../sim/captain'
import type { Event } from '../sim/voyage'
import { ISLANDS } from '../sim/world'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const NAMES: Record<Captain['role'], string> = {
  trader: 'Trader',
  raider: 'Raider',
  navy: 'Navy',
  vixen: 'The Vixen',
  boss: 'The Old Regret',
}

/** The readout over the game. Touches the page only when something changes. */
export class Hud {
  private readonly game: Game
  private readonly shown = new Map<string, string>()
  private readonly strip = $<HTMLCanvasElement>('strip').getContext('2d')!
  private readonly tags: { box: HTMLElement; name: HTMLElement; bar: HTMLElement }[] = []
  private left = 0
  private queue: string[] = []
  private readonly v = new Vector3()

  constructor(game: Game) {
    this.game = game
    for (let k = 0; k < 7; k++) {
      const box = document.createElement('div')
      const name = document.createElement('span')
      const bar = document.createElement('i')
      box.className = 'tag'
      box.append(name, bar)
      $('tags').append(box)
      this.tags.push({ box, name, bar })
    }
  }
  private once(key: string, v: string, set: (v: string) => void) {
    if (this.shown.get(key) === v) return
    this.shown.set(key, v)
    set(v)
  }
  private text(id: string, v: string) {
    this.once(id, v, () => {
      $(id).textContent = v
    })
  }
  private level(id: string, k: number) {
    this.once(id, k.toFixed(2), (v) => {
      const box = $(id)
      box.querySelector('i')!.style.scale = `${v} 1`
      box.classList.toggle('low', k < 0.3)
    })
  }
  say(text: string) {
    if (this.queue.at(-1) !== text) this.queue.push(text)
    if (this.queue.length > 3) this.queue.shift()
    if (this.queue.length > 1) this.left = Math.min(this.left, 1.1)
  }
  heard(e: Event) {
    if (e.kind === 'say') this.say(e.text)
    if (e.kind === 'gold') this.say(`+${e.amount} gold`)
  }

  update(dt: number) {
    const { voyage: v, phase, input } = this.game
    if (!v) return
    const sea = v.mode === 'sail'
    const foot = v.mode === 'fight' || v.mode === 'ashore'
    this.once('mode', `${sea}${foot}`, () => {
      for (const id of ['ship', 'helm', 'guns']) $(id).hidden = !sea
      $('me').hidden = !foot
    })
    this.left -= dt
    if (this.left <= 0) {
      const next = this.queue.shift() ?? ''
      this.once('say', next, () => {
        const el = $('say')
        el.textContent = next
        el.classList.remove('tick')
        void el.offsetWidth
        if (next) el.classList.add('tick')
      })
      this.left = next ? 2.6 : 0
    }
    const s = v.ship
    const goal = v.goal()
    this.text(
      'goal',
      v.mode === 'fight'
        ? `${v.fight!.left(1)} left on deck`
        : v.mode === 'ashore'
          ? this.ashore()
          : goal.text,
    )
    this.level('hull', s.hull / s.most)
    this.level('canvas', s.canvas)
    this.text('gold', `${v.progress.gold} gold`)
    this.once('speed', String(Math.round(Math.abs(s.speed) * 1.94)), (t) => {
      $('speed').firstElementChild!.textContent = t
    })
    this.once('sails', String(v.sails), () => {
      ;[...$('sails').children].forEach((c, k) => {
        c.classList.toggle('on', k < v.sails)
      })
    })
    this.text('shot', v.shot === 'round' ? 'Round shot: breaks hulls' : 'Chain shot: tears sails')
    for (const [id, side] of [
      ['gunL', 'left'],
      ['gunR', 'right'],
    ] as const) {
      const wait = v.guns.wait[side] / (v.guns.reload + 0.75)
      this.once(id, (1 - wait).toFixed(2), (t) => {
        $(id).querySelector('i')!.style.scale = `1 ${t}`
      })
      this.once(`${id}ready`, String(wait <= 0), (t) => {
        $(id).classList.toggle('ready', t === 'true')
      })
      this.once(`${id}aim`, String(!!v.aim(side)), (t) =>
        $(id).classList.toggle('aim', t === 'true'),
      )
    }
    if (foot && v.fight) {
      const me = v.fight.me
      this.level('health', Math.max(0, me.health / me.most))
    }
    const p = phase === 'playing' ? v.prompt : null
    this.once('use', p ? p.text + p.hold + input.touch : '', () => {
      const b = $('use')
      b.hidden = !p
      if (!p) return
      const able = !/^(Slow|Not)/.test(p.text)
      b.classList.toggle('able', able)
      b.replaceChildren(p.text)
      if (able && !input.touch)
        b.append(
          Object.assign(document.createElement('kbd'), {
            textContent: p.hold ? 'Hold space' : 'Space',
          }),
        )
    })
    this.once('dig', v.digging.toFixed(2), (t) => $('use').style.setProperty('--done', t))
    this.course()
    this.names()
  }
  private ashore() {
    const v = this.game.voyage
    const n = v.fight!.left(1)
    if (n) return `${n} to beat`
    if (v.cross()) return 'Find the red cross'
    if (v.shore?.island.id === 'gull' && v.castaway()) return 'Someone is waving'
    return 'Nothing left here. Back to the boat'
  }

  /** A strip of compass: islands, ships and where to go, by bearing. */
  private course() {
    const { voyage: v, yaw } = this.game
    const g = this.strip
    const W = 880
    g.clearRect(0, 0, W, 104)
    if (v.mode === 'fight') return
    const me = v.mode === 'ashore' ? v.fight!.me : v.ship
    const X = (h: number) => W / 2 - (wrapAngle(h - yaw) / 1.25) * (W / 2)
    const edge = (x: number) => clamp(1 - (Math.abs(x - W / 2) / (W / 2)) ** 4, 0, 1)
    g.textAlign = 'center'
    g.lineJoin = 'round'
    const write = (t: string, x: number, y: number, size: number, weight = 600) => {
      g.font = `${weight} ${size}px 'Bricolage Grotesque', sans-serif`
      g.lineWidth = 6
      g.strokeStyle = 'rgb(15 15 18 / 0.8)'
      g.strokeText(t, x, y)
      g.fillStyle = '#fff'
      g.fillText(t, x, y)
    }
    for (let k = 0; k < 24; k++) {
      const x = X((k * Math.PI) / 12)
      if (x < 0 || x > W) continue
      g.globalAlpha = edge(x)
      if (k % 6 === 0) write(['N', 'W', 'S', 'E'][k / 6], x, 38, 34, 700)
      else {
        g.fillStyle = 'rgb(15 15 18 / 0.8)'
        g.fillRect(x - 3, 16, 6, 20)
        g.fillStyle = '#fff'
        g.fillRect(x - 1, 18, 2, 16)
      }
    }
    if (v.mode === 'sail') {
      const reach = v.has('sol') ? 1400 : 800
      for (const i of ISLANDS) {
        const d = Math.hypot(i.x - me.x, i.z - me.z)
        const x = X(Math.atan2(i.x - me.x, i.z - me.z))
        if (d > reach || x < 60 || x > W - 60 || v.goal().text.includes(i.name)) continue
        g.globalAlpha = edge(x) * 0.95
        write(i.name, x, 92, 24)
      }
      const sees = v.has('sol') ? 700 : 420
      for (const c of v.captains) {
        const d = Math.hypot(c.ship.x - me.x, c.ship.z - me.z)
        const x = X(Math.atan2(c.ship.x - me.x, c.ship.z - me.z))
        if (d > sees || !c.ship.afloat || x < 0 || x > W) continue
        g.globalAlpha = edge(x)
        g.beginPath()
        g.moveTo(x, 50)
        g.lineTo(x - 11, 66)
        g.lineTo(x + 11, 66)
        g.closePath()
        g.lineWidth = 6
        g.strokeStyle = 'rgb(15 15 18 / 0.8)'
        g.stroke()
        g.fillStyle = v.hostile(c) ? '#ff5a47' : '#fff'
        g.fill()
      }
    }
    const to =
      v.mode === 'ashore'
        ? (v.cross() ?? (v.shore?.island.id === 'gull' ? v.castaway() : null) ?? v.shore!)
        : v.goal()
    const d = Math.hypot(to.x - me.x, to.z - me.z)
    const raw = X(Math.atan2(to.x - me.x, to.z - me.z))
    const x = clamp(raw, 40, W - 40)
    g.globalAlpha = 1
    g.beginPath()
    g.moveTo(x, 74)
    g.lineTo(x - 13, 54)
    g.lineTo(x, 60)
    g.lineTo(x + 13, 54)
    g.closePath()
    g.lineWidth = 7
    g.strokeStyle = 'rgb(15 15 18 / 0.85)'
    g.stroke()
    g.fillStyle = '#ffd23e'
    g.fill()
    write(`${Math.round(d / 10) * 10} m`, x, 100, 24)
    g.globalAlpha = 1
  }

  /** Name and strength over ships and foes. */
  private names() {
    const { voyage: v, stage } = this.game
    const list: { x: number; y: number; z: number; name: string; k: number; bad: boolean }[] = []
    if (v.mode === 'sail')
      for (const c of v.captains) {
        const d = Math.hypot(c.ship.x - v.ship.x, c.ship.z - v.ship.z)
        if (d < 330 && c.ship.afloat)
          list.push({
            x: c.ship.x,
            y: c.ship.y + c.ship.def.deck + c.ship.def.masts[0][1] * 0.62,
            z: c.ship.z,
            name: v.weak(c) ? `${NAMES[c.role]}, ready to board` : NAMES[c.role],
            k: c.ship.hull / c.ship.most,
            bad: v.hostile(c),
          })
      }
    else if (v.fight)
      for (const f of v.fight.all) {
        if (f.team === 0 || !f.up) continue
        const p = v.toWorld(f.x, f.y + 2.12, f.z)
        list.push({
          ...p,
          name:
            f.rank === 'captain' ? (v.prize?.role === 'boss' ? 'Mother Thunder' : 'Captain') : '',
          k: f.health / f.most,
          bad: true,
        })
      }
    this.tags.forEach((t, k) => {
      const o = list[k]
      let on = false
      if (o) {
        this.v.set(o.x, o.y, o.z).project(stage.camera)
        on = this.v.z < 1 && Math.abs(this.v.x) < 0.95 && Math.abs(this.v.y) < 0.95
        if (on) {
          t.box.style.translate = `${((this.v.x + 1) / 2) * innerWidth}px ${((1 - this.v.y) / 2) * innerHeight}px`
          this.once(`tag${k}`, o.name + o.bad, () => {
            t.name.textContent = o.name
            t.box.classList.toggle('bad', o.bad)
          })
          this.once(`bar${k}`, o.k.toFixed(2), (s) => {
            t.bar.style.setProperty('--k', s)
          })
        }
      }
      this.once(`on${k}`, String(on), () => {
        t.box.hidden = !on
      })
    })
  }
}
