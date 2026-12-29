import './ui/style.css'
import { leaveCleanly } from '../../engine/leave'
import { Game, type Phase } from './game'
import { LOOKS } from './looks'
import { formatTime } from './sim/ride'
import { MAP_IDS } from './sim/roads'
import { Hud } from './ui/hud'
import { Menu } from './ui/menu'
import { settings } from './ui/settings'
import { CAST } from './view/cast'
import { LETTERS } from './view/road'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const PAGES = ['menu', 'paused', 'results'] as const

function broken(title: string, text: string) {
  for (const id of ['loading', 'hud', 'touch', 'count', ...PAGES]) $(id).hidden = true
  $<HTMLDialogElement>('settings').close()
  $('broken').hidden = false
  $('broken-title').textContent = title
  $('broken-text').textContent = text
  $('reload').focus()
}
$('reload').onclick = () => location.reload()

/** Filled in again as each rival crosses the line. */
function card(game: Game) {
  const rows = [...game.ride!.entries].sort((a, b) => a.place - b.place)
  $('card').replaceChildren(
    ...rows.map((e) => {
      const tr = document.createElement('tr')
      if (!e.rival) tr.className = 'me'
      const text = [
        String(e.place),
        e.rival ? CAST[e.who].name : 'You',
        e.time ? formatTime(e.time) : 'Still riding',
      ]
      for (const t of text)
        tr.append(Object.assign(document.createElement('td'), { textContent: t }))
      return tr
    }),
  )
}
const following = (game: Game) => MAP_IDS[(MAP_IDS.indexOf(game.save.map) + 1) % MAP_IDS.length]

function results(game: Game) {
  const ride = game.ride!
  const { place, time } = ride.player
  const race = ride.mode === 'race'
  $('results-title').textContent = race
    ? ['You won', 'Second place', 'Third place', 'Fourth place', 'Last place'][place - 1]
    : `${ride.score} points`
  $('results-line').textContent = game.newBest
    ? `${formatTime(time)}. Your best on this road.`
    : `${formatTime(time)} down ${LOOKS[game.save.map].name}.`
  $('finishers').hidden = !race
  card(game)
  const tally: [string, string][] = [
    ['Top speed', `${Math.round(ride.best.top * 3.6)} km/h`],
    ['Close calls', String(ride.best.near)],
    ['Best run of tricks', String(ride.best.chain)],
    ['Falls', String(ride.best.falls)],
  ]
  if (race) tally.unshift(['Points', String(ride.score)])
  $('tally').replaceChildren(
    ...tally.map(([a, b]) => {
      const d = document.createElement('div')
      d.append(
        Object.assign(document.createElement('dt'), { textContent: a }),
        Object.assign(document.createElement('dd'), { textContent: b }),
      )
      return d
    }),
  )
  $('next').textContent = `Next road: ${LOOKS[following(game)].name}`
}

/** The game, or nothing if this browser cannot draw it. */
function start() {
  try {
    const game = new Game($<HTMLCanvasElement>('view'))
    const gl = game.stage.pipe.renderer.getContext()
    return gl.getExtension('EXT_color_buffer_float') ? game : null
  } catch {
    return null
  }
}

async function boot() {
  const game = start()
  if (!game) {
    broken(
      'No 3D here',
      'This browser cannot draw the game. Try a current version of Chrome, Edge, Firefox or Safari, with hardware acceleration switched on.',
    )
    return
  }
  Object.assign(window, { game })
  leaveCleanly(game.stage.pipe.renderer)
  let leaving = false
  addEventListener('pagehide', () => {
    leaving = true
  })

  let lost = false
  $('view').addEventListener('webglcontextlost', (e) => {
    if (leaving) return
    e.preventDefault()
    lost = true
    game.halt()
    broken(
      'The picture was lost',
      'The graphics card stopped answering. Reload to carry on. Your best times are safe.',
    )
  })
  // Banners, signs and lorries are painted with the game's own typefaces.
  await Promise.all([
    ...Object.values(LETTERS).map((f) => document.fonts.load(f)),
    document.fonts.load(
      "400 100px 'Dela JP'",
      '坂道珈琲豆腐薬屋猫湯花火夜空月星本魚米酒場うどんそば',
    ),
    document.fonts.load("700 100px 'Bricolage Grotesque'"),
  ])
  await game.loadPeople()
  const hud = new Hud(game)
  const menu = new Menu(game)
  settings(game)

  const device = () => {
    document.body.classList.toggle('touching', game.input.touch)
    $('touch').hidden = !(game.input.touch && game.phase === 'riding')
  }
  game.input.onDevice = device
  let was: Phase = 'loading'
  /** Riders who have finished */
  let home = 0
  game.onPhase = (p) => {
    for (const id of PAGES) $(id).hidden = p !== id
    $('hud').hidden = p !== 'riding'
    hud.update(0)
    if (p === 'menu' && was !== 'loading') menu.refresh()
    if (p === 'results') results(game)
    if (p !== 'riding') {
      const first = { menu: 'start', paused: 'resume', results: 'rematch', loading: 'start' }[p]
      $(first).focus({ preventScroll: true })
    } else (document.activeElement as HTMLElement | null)?.blur()
    device()
    was = p
  }
  game.onFrame = (dt) => {
    if (game.phase !== 'menu') hud.update(dt)
    if (game.phase === 'results') {
      const now = game.ride!.entries.filter((e) => e.time).length
      if (now !== home) card(game)
      home = now
    }
    if (game.phase === 'riding') $('t-hint').style.opacity = game.ride!.clock > 4 ? '0' : '1'
  }

  $('resume').onclick = () => game.resume()
  $('again').onclick = $('rematch').onclick = () => game.start()
  $('p-reset').onclick = () => {
    game.resume()
    game.reset()
  }
  $('p-camera').onclick = () => {
    game.view = (game.view + 1) % 3
    game.resume()
  }
  $('quit').onclick = $('home').onclick = () => game.menu()
  $('next').onclick = async () => {
    game.choose({ map: following(game) })
    game.menu()
    await menu.travel()
  }
  $('t-pause').onclick = () => game.pause()
  // A second finger never makes a click while the first is down, so touch counts at once.
  $('t-pause').addEventListener('pointerdown', () => game.pause())
  for (const b of document.querySelectorAll<HTMLElement>('[data-hold]')) {
    const name = b.dataset.hold!
    b.addEventListener('pointerdown', (e) => {
      b.setPointerCapture(e.pointerId)
      game.input.press(name, true)
    })
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      b.addEventListener(end, () => game.input.press(name, false))
    }
    b.addEventListener('contextmenu', (e) => e.preventDefault())
  }
  // Gamepad on menus: move the focus through whatever is open.
  game.input.onMenu = (move) => {
    const open =
      document.querySelector('dialog[open]') ?? PAGES.map((p) => $(p)).find((e) => !e.hidden)
    if (!open) return
    const list = [...open.querySelectorAll<HTMLElement>('button:not(:disabled), input, a')].filter(
      (e) => e.checkVisibility(),
    )
    const now = list.indexOf(document.activeElement as HTMLElement)
    if (move === 0) list[now]?.click()
    else list[(now + move + list.length) % list.length]?.focus()
  }

  await menu.travel(true)
  if (lost) return
  game.run()
  game.menu()
}
boot().catch((e) => {
  console.error(e)
  broken(
    'The game could not start',
    'Something needed for the game did not load. Check your connection and reload.',
  )
})
