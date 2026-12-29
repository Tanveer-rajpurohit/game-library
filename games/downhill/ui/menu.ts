import type { Game } from '../game'
import { LOOKS } from '../looks'
import type { Mode } from '../sim/ride'
import { formatTime } from '../sim/ride'
import { LEVELS, type Level } from '../sim/rival'
import { MAP_IDS, type MapId } from '../sim/roads'
import { CAST, COLOURS } from '../view/cast'
import { HATS } from '../view/hats'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
/** A real radio button, so keys and screen readers just work. */
function choice(name: string, value: string, label: string) {
  const l = document.createElement('label')
  const i = Object.assign(document.createElement('input'), { type: 'radio', name, value })
  const s = document.createElement('span')
  s.textContent = label
  l.append(i, s)
  return l
}
const css = (c: readonly number[]) =>
  `rgb(${c.map((v) => Math.round(255 * Math.min(1, v) ** (1 / 2.2))).join(' ')})`

/** The white card: road, rider, colours, kind of ride. */
export class Menu {
  private readonly game: Game
  private loading = false

  constructor(game: Game) {
    this.game = game
    const into = (id: string) => $(id).querySelector('div')!
    MAP_IDS.forEach((id) => {
      const l = choice('map', id, LOOKS[id].name)
      l.dataset.map = id
      into('maps').append(l)
    })
    CAST.forEach((c, k) => {
      into('cast').append(choice('who', String(k), c.name))
    })
    HATS.forEach((h, k) => {
      into('hat').append(choice('hat', String(k), h))
    })
    for (const part of ['helmet', 'deck'] as const) {
      COLOURS.forEach((c, k) => {
        const l = choice(part, String(k), c.name)
        l.style.setProperty('--dab', css(c.rgb))
        into(part).append(l)
      })
    }
    into('mode').append(choice('mode', 'race', 'Race'), choice('mode', 'free', 'On my own'))
    for (const l of LEVELS) into('level').append(choice('level', l, l))
    this.refresh()
    $('pick').addEventListener('change', (e) => this.changed(e.target as HTMLInputElement))
    $('pick').addEventListener('submit', (e) => {
      e.preventDefault()
      if (!this.loading) game.start()
    })
  }

  private async changed(i: HTMLInputElement) {
    const { game } = this
    game.sound.unlock()
    game.sound.click()
    const v = i.value
    if (i.name === 'map') game.choose({ map: v as MapId })
    // A new rider arrives in their own colours.
    if (i.name === 'who')
      game.choose({ who: +v, helmet: CAST[+v].helmet, deck: CAST[+v].deck, hat: CAST[+v].hat })
    if (i.name === 'helmet') game.choose({ helmet: +v })
    if (i.name === 'hat') game.choose({ hat: +v })
    if (i.name === 'deck') game.choose({ deck: +v })
    if (i.name === 'mode') game.choose({ mode: v as Mode })
    if (i.name === 'level') game.choose({ level: v as Level })
    this.refresh()
    if (i.name === 'map') await this.travel()
    else if (!this.loading) game.line()
  }

  /** Fades out, builds the chosen road, fades back in. */
  async travel(first = false) {
    const { game } = this
    const wanted = game.save.map
    const start = $<HTMLButtonElement>('start')
    this.loading = true
    start.disabled = true
    start.textContent = 'Building the road'
    game.stage.covered = true
    const bar = (n: number) => {
      $('loading-bar').style.scale = `${n} 1`
    }
    bar(0)
    const box = $('loading')
    if (!first) {
      box.classList.add('part')
      while (!game.stage.dark) await new Promise((r) => setTimeout(r, 16))
      box.hidden = false
    }
    // Waiting may have let a newer choice in. An old request must not cancel that one.
    if (game.save.map !== wanted) return
    const done = await game.loadMap(wanted, bar)
    if (!done || game.save.map !== wanted) return
    box.hidden = true
    game.stage.covered = false
    this.loading = false
    start.disabled = false
    start.textContent = 'Start'
    if (document.activeElement === document.body && game.phase === 'menu') start.focus()
  }

  refresh() {
    const s = this.game.save
    const now: Record<string, string> = {
      map: s.map,
      who: String(s.who),
      helmet: String(s.helmet),
      deck: String(s.deck),
      hat: String(s.hat),
      mode: s.mode,
      level: s.level,
    }
    for (const i of $('pick').querySelectorAll('input')) i.checked = now[i.name] === i.value
    $('level').hidden = s.mode === 'free'
    document.documentElement.dataset.map = s.map
    document.documentElement.style.setProperty('--accent', LOOKS[s.map].accent)
    const best = s.best[`${s.map}/${s.mode}`]
    const line = LOOKS[s.map].line
    $('map-line').textContent = !best
      ? line
      : `${line} Your best: ${s.mode === 'race' ? formatTime(best.time) : `${best.score} points`}.`
  }
}
