import './ui/style.css'
import { leaveCleanly } from '../../engine/leave'
import { CAST } from '../downhill/view/cast'
import { Game, type Phase } from './game'
import { LOOKS } from './looks'
import { type Settings, slot, write } from './save'
import { LEVELS, MODES, type Mode } from './sim/chase'
import { CITY_IDS } from './sim/city'
import { clock, Hud } from './ui/hud'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const CARDS = ['menu', 'paused', 'done'] as const
const MODE_NAMES: Record<Mode, readonly [string, string]> = {
  stick: [
    'Stickers',
    'Put up six stickers, then get to the party. Three tags and it is over, but stickers can win chances back.',
  ],
  endless: ['Survive', 'No stickers. Stay free as long as you can. More officers keep coming.'],
  free: ['Free run', 'The roofs are yours. Nobody is after you.'],
}

function broken(title: string, text: string) {
  for (const id of ['loading', 'hud', 'touch', ...CARDS]) $(id).hidden = true
  $<HTMLDialogElement>('settings').close()
  $('broken').hidden = false
  $('broken-title').textContent = title
  $('broken-text').textContent = text
  $('reload').focus()
}
$('reload').onclick = () => location.reload()

/** A row of choices, one of them picked. */
function choices(
  box: HTMLElement,
  name: string,
  list: readonly (readonly [string, string])[],
  now: string,
) {
  box.replaceChildren(
    ...list.map(([value, text]) => {
      const l = document.createElement('label')
      const i = Object.assign(document.createElement('input'), {
        type: 'radio',
        name,
        value,
        checked: value === now,
      })
      l.dataset.value = value
      l.append(i, Object.assign(document.createElement('span'), { textContent: text }))
      return l
    }),
  )
}
const row = (id: string) => $(id).querySelector<HTMLElement>('div')!

function settings(game: Game) {
  const box = $<HTMLDialogElement>('settings')
  const s = game.save.settings
  choices(
    row('quality'),
    'quality',
    [
      ['auto', 'Auto'],
      ['High', 'High'],
      ['Medium', 'Medium'],
      ['Low', 'Low'],
    ],
    s.quality,
  )
  const line = () => {
    $('quality-line').textContent =
      s.quality === 'auto'
        ? `Auto picks for you. Now: ${game.stage.pipe.quality.name}.`
        : 'Lower is smoother on older computers.'
  }
  game.stage.onQuality = line
  const input = (id: string) => $<HTMLInputElement>(id)
  const sync = () => {
    input('volume').value = String(s.volume)
    input('look').value = String(s.look)
    for (const k of ['muted', 'shake', 'flip'] as const) input(k).checked = s[k]
    line()
  }
  box.addEventListener('input', (e) => {
    const i = e.target as HTMLInputElement
    if (i.id === 'volume') {
      s.volume = Number(i.value)
      s.muted = false
      input('muted').checked = false
    }
    if (i.id === 'look') s.look = Number(i.value)
    if (i.id === 'muted' || i.id === 'shake' || i.id === 'flip') s[i.id] = i.checked
    if (i.name === 'quality') {
      s.quality = i.value as Settings['quality']
      game.stage.setQuality(s.quality)
      line()
    }
    game.sound.volume()
    write(game.save)
  })
  for (const b of document.querySelectorAll<HTMLElement>('[data-settings]'))
    b.onclick = () => {
      sync()
      box.showModal()
    }
}

function menu(game: Game) {
  const p = game.save.pick
  choices(
    row('city'),
    'city',
    CITY_IDS.map((c) => [c, LOOKS[c].name] as const),
    p.city,
  )
  choices(
    row('who'),
    'who',
    CAST.map((c, k) => [String(k), c.name] as const),
    String(p.who),
  )
  choices(
    row('mode'),
    'mode',
    MODES.map((m) => [m, MODE_NAMES[m][0]] as const),
    p.mode,
  )
  choices(
    row('level'),
    'level',
    LEVELS.map((l) => [l, l] as const),
    p.level,
  )
  const line = () => {
    const b = game.save.best[slot(p)]
    const best =
      !b || p.mode === 'free'
        ? ''
        : p.mode === 'stick'
          ? b.time
            ? ` Your best: ${clock(b.time)}.`
            : ''
          : ` Your best: ${clock(b.time)}.`
    $('mode-line').textContent = MODE_NAMES[p.mode][1] + best
    $('level').hidden = p.mode === 'free'
  }
  $('pick').addEventListener('change', (e) => {
    const i = e.target as HTMLInputElement
    game.sound.unlock()
    game.sound.click()
    if (i.name === 'mode') p.mode = i.value as Mode
    if (i.name === 'level') p.level = i.value as typeof p.level
    if (i.name === 'who') p.who = Number(i.value)
    if (i.name === 'city') {
      p.city = i.value as typeof p.city
      void travel(game)
    } else game.deal()
    write(game.save)
    line()
  })
  $('pick').addEventListener('submit', (e) => {
    e.preventDefault()
    if (!$<HTMLButtonElement>('start').disabled) game.start()
  })
  return () => {
    line()
    $('start').focus({ preventScroll: true })
  }
}
/** Changing city takes a moment; running waits for it. */
let trip = 0
async function travel(game: Game) {
  const mine = ++trip
  const b = $<HTMLButtonElement>('start')
  b.disabled = true
  b.textContent = 'On the way'
  try {
    await game.go(game.save.pick.city)
  } finally {
    if (mine === trip) {
      b.disabled = false
      b.textContent = 'Run'
    }
  }
}

/** The game, or nothing if this browser cannot draw it. */
function make() {
  try {
    const game = new Game($<HTMLCanvasElement>('view'))
    return game.stage.pipe.renderer.getContext().getExtension('EXT_color_buffer_float')
      ? game
      : null
  } catch {
    return null
  }
}

function results(game: Game) {
  const g = game.chase
  const won = g.phase === 'won'
  $('done-title').textContent = won ? 'You made it' : g.mode === 'endless' ? 'Good run' : 'Caught'
  $('done-line').textContent = game.record
    ? 'Your best yet.'
    : won
      ? 'The party can start.'
      : g.mode === 'endless'
        ? 'They got you in the end.'
        : g.left
          ? `${g.left === 1 ? 'One sticker' : `${g.left} stickers`} left. They will not go up by themselves.`
          : 'So close to the party.'
  const facts: [string, string][] = [
    ['Time', clock(g.clock)],
    ['Points', String(Math.round(g.score))],
    ['Best chain', String(g.best.chain)],
    ['Close calls', String(g.best.close)],
  ]
  $('facts').replaceChildren(
    ...facts.map(([a, b]) => {
      const d = document.createElement('div')
      d.append(
        Object.assign(document.createElement('dt'), { textContent: a }),
        Object.assign(document.createElement('dd'), { textContent: b }),
      )
      return d
    }),
  )
}

async function boot() {
  const game = make()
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
      'The graphics card stopped answering. Reload to carry on. Your best times are saved.',
    )
  })
  await Promise.all(
    [
      "400 40px 'Bagel Fat One'",
      "400 40px 'Tilt Neon'",
      "400 40px 'Rubik Doodle Shadow'",
      "600 40px 'Bricolage Grotesque'",
    ].map((f) => document.fonts.load(f)),
  )
  await document.fonts.load("400 40px 'Dela JP'", '夜空猫湯うどん星酒場本月')
  document.body.dataset.city = game.save.pick.city
  game.onPlace = (id) => {
    document.body.dataset.city = id
  }
  await game.load((n) => {
    $('loading-bar').style.scale = `${n} 1`
  })
  if (lost) return
  const hud = new Hud(game)
  const home = menu(game)
  settings(game)

  const device = () => {
    document.body.classList.toggle('touching', game.input.touch)
    $('touch').hidden = !(game.input.touch && game.phase === 'playing')
  }
  game.input.onDevice = device
  let before: Phase = 'loading'
  game.onPhase = (p) => {
    for (const id of CARDS) $(id).hidden = id !== p
    $('hud').hidden = p !== 'playing'
    if (p === 'playing' && before !== 'paused') hud.reset()
    if (p === 'done') results(game)
    if (p === 'menu') home()
    const first = { paused: 'resume', done: 'again' }[p as string]
    if (first) $(first).focus({ preventScroll: true })
    else if (p === 'playing') (document.activeElement as HTMLElement | null)?.blur()
    before = p
    device()
  }
  game.onEvent = (e) => hud.heard(e)
  game.onFrame = (dt) => {
    if (game.phase === 'playing') hud.update(dt)
  }
  // A key still held from the game must not press the button of the card that just opened.
  addEventListener(
    'keydown',
    (e) => {
      if (e.repeat && (e.code === 'Space' || e.code === 'Enter')) e.preventDefault()
    },
    true,
  )
  $('resume').onclick = () => game.resume()
  $('p-again').onclick = $('again').onclick = () => {
    before = 'menu'
    game.start()
  }
  $('quit').onclick = $('home').onclick = () => game.menu()
  $('t-pause').onclick = () => game.pause()
  // A second finger never makes a click while the first is down, so touch counts at once.
  $('t-pause').addEventListener('pointerdown', () => game.pause())
  for (const b of document.querySelectorAll<HTMLElement>('[data-press]')) {
    b.addEventListener('pointerdown', (e) => {
      b.setPointerCapture(e.pointerId)
      game.input.press(b.dataset.press!, true)
    })
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      b.addEventListener(end, () => game.input.press(b.dataset.press!, false))
    b.addEventListener('contextmenu', (e) => e.preventDefault())
  }
  // Gamepad on cards: move the focus through whatever is open.
  game.input.onMenu = (move) => {
    const open =
      document.querySelector('dialog[open]') ?? CARDS.map((c) => $(c)).find((e) => !e.hidden)
    if (!open) return
    const list = [...open.querySelectorAll<HTMLElement>('button:not(:disabled), input, a')].filter(
      (e) => e.checkVisibility(),
    )
    const now = list.indexOf(document.activeElement as HTMLElement)
    if (move === 0) list[now]?.click()
    else list[(now + move + list.length) % list.length]?.focus()
  }
  $('loading').hidden = true
  $<HTMLButtonElement>('start').disabled = false
  game.stage.covered = false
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
