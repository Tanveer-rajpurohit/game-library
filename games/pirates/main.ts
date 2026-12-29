import './ui/style.css'
import { leaveCleanly } from '../../engine/leave'
import { Game, type Phase } from './game'
import { type Settings, write } from './save'
import { CREW, mate } from './sim/crew'
import { type Mode, PIECES } from './sim/voyage'
import { chart } from './ui/chart'
import { Hud } from './ui/hud'
import { port } from './ui/port'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const CARDS = ['menu', 'paused', 'port', 'won'] as const

function broken(title: string, text: string) {
  for (const id of ['loading', 'hud', 'touch', ...CARDS]) $(id).hidden = true
  for (const id of ['settings', 'chart']) $<HTMLDialogElement>(id).close()
  $('broken').hidden = false
  $('broken-title').textContent = title
  $('broken-text').textContent = text
  $('reload').focus()
}
$('reload').onclick = () => location.reload()

function settings(game: Game) {
  const box = $<HTMLDialogElement>('settings')
  const s = game.save.settings
  for (const v of ['auto', 'High', 'Medium', 'Low']) {
    const l = document.createElement('label')
    const i = Object.assign(document.createElement('input'), {
      type: 'radio',
      name: 'quality',
      value: v,
      checked: v === s.quality,
    })
    l.append(
      i,
      Object.assign(document.createElement('span'), { textContent: v === 'auto' ? 'Auto' : v }),
    )
    $('quality').querySelector('.row')!.append(l)
  }
  const line = () => {
    $('quality-line').textContent =
      s.quality === 'auto'
        ? `Auto picks for you. Now: ${game.stage.pipe.quality.name}.`
        : 'Lower is smoother on older computers.'
  }
  game.stage.onQuality = line
  const sync = () => {
    $<HTMLInputElement>('volume').value = String(s.volume)
    $<HTMLInputElement>('muted').checked = s.muted
    $<HTMLInputElement>('shake').checked = s.shake
    line()
  }
  box.addEventListener('input', (e) => {
    const i = e.target as HTMLInputElement
    if (i.id === 'volume') {
      s.volume = Number(i.value)
      s.muted = false
      $<HTMLInputElement>('muted').checked = false
    }
    if (i.id === 'muted') s.muted = i.checked
    if (i.id === 'shake') s.shake = i.checked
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

/** The first card: carry on, or choose a captain. */
function menu(game: Game) {
  let who = 'crow'
  for (const m of CREW) {
    const l = document.createElement('label')
    const i = Object.assign(document.createElement('input'), {
      type: 'radio',
      name: 'who',
      value: m.id,
    })
    l.append(i, Object.assign(document.createElement('span'), { textContent: m.name }))
    $('cast').querySelector('.crew')!.append(l)
  }
  const show = (choosing: boolean) => {
    const v = game.save.voyage
    $('carry').hidden = choosing || !v
    $('pick').hidden = !choosing && !!v
    $('back').hidden = !v
    $('replace').hidden = !v

    if (v) {
      const left = PIECES - v.pieces.length
      $('carry-line').textContent =
        `${mate(v.captain).name}, ${v.gold} gold. ${v.won ? 'The sea is yours.' : left ? `${v.pieces.length} of ${PIECES} chart pieces.` : 'The chart is whole.'}`
    }
    if (choosing || !v) choose(who)
  }
  const choose = (id: string) => {
    who = id
    for (const i of $('cast').querySelectorAll('input')) i.checked = i.value === id
    $('perk').textContent = `${mate(id).job}. ${mate(id).perk}.`
    game.preview(id)
  }
  $('cast').addEventListener('change', (e) => {
    game.sound.unlock()
    game.sound.click()
    choose((e.target as HTMLInputElement).value)
  })
  $('pick').addEventListener('submit', (e) => {
    e.preventDefault()
    game.start(who)
  })
  $('continue').onclick = () => game.start(null)
  $('fresh').onclick = () => {
    show(true)
    $('cast').querySelector<HTMLInputElement>('input:checked')?.focus()
  }
  $('back').onclick = () => {
    if (game.save.voyage) game.begin(game.save.voyage)
    show(false)
    $('continue').focus()
  }
  return () => {
    show(false)
    $(game.save.voyage ? 'continue' : 'start').focus({ preventScroll: true })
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
      'The graphics card stopped answering. Reload to carry on. Your voyage is saved.',
    )
  })
  await Promise.all(
    ["700 40px 'Grenze Gotisch'", "600 40px 'Bricolage Grotesque'"].map((f) =>
      document.fonts.load(f),
    ),
  )
  const bar = (n: number) => {
    $('loading-bar').style.scale = `${n} 1`
  }
  await game.load(bar)
  if (lost) return
  const hud = new Hud(game)
  const home = menu(game)
  settings(game)

  const device = () => {
    const on =
      game.input.touch &&
      game.phase === 'playing' &&
      ['sail', 'fight', 'ashore'].includes(game.voyage.mode)
    document.body.classList.toggle('touching', game.input.touch)
    $('touch').hidden = !on
    $('touch').classList.toggle('foot-on', game.voyage.mode !== 'sail')
  }
  game.input.onDevice = device
  /** Shows the one card that belongs to where we are. */
  const cards = (p: Phase, m: Mode) => {
    const open =
      p === 'menu'
        ? 'menu'
        : p === 'paused'
          ? 'paused'
          : p === 'playing' && (m === 'port' || m === 'won')
            ? m
            : null
    for (const id of CARDS) $(id).hidden = id !== open
    $('hud').hidden = p !== 'playing' || !!open
    if (open === 'menu') home()
    if (open === 'port') port(game)
    if (open === 'won') {
      const v = game.voyage.progress
      $('won-line').textContent =
        `${mate(v.captain).name} took the Old Regret. ${v.sunk} ships sunk, ${v.boarded} boarded, ${v.gold} gold aboard.`
    }
    const first = { paused: 'resume', port: 'leave', won: 'sail-on' }[open as string]
    if (first) $(first).focus({ preventScroll: true })
    else if (!open) (document.activeElement as HTMLElement | null)?.blur()
    device()
  }
  game.onPhase = (p) => cards(p, game.voyage.mode)
  game.onMode = (m) => cards(game.phase, m)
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
  const openChart = () => {
    const box = $<HTMLDialogElement>('chart')
    if (box.open) return box.close()
    if (game.phase !== 'playing' && game.phase !== 'paused') return
    if (game.phase === 'playing') game.pause()
    chart(game, $<HTMLCanvasElement>('map'))
    $('map-line').textContent = `${game.voyage.goal().text}.`
    box.showModal()
    box.onclose = () => game.resume()
  }
  game.onMap = openChart
  addEventListener(
    'keydown',
    (e) => {
      if (e.code !== 'KeyM' || !$<HTMLDialogElement>('chart').open) return
      // The same key must not open it again on its way down the page.
      e.stopImmediatePropagation()
      $<HTMLDialogElement>('chart').close()
    },
    true,
  )

  $('resume').onclick = () => game.resume()
  $('p-map').onclick = $('t-map').onclick = openChart
  $('t-pause').onclick = () => game.pause()
  // A second finger never makes a click while the first is down, so touch counts at once.
  $('t-pause').addEventListener('pointerdown', () => game.pause())
  $('quit').onclick = $('won-home').onclick = () => {
    game.voyage.carryOn()
    game.store()
    game.begin(game.save.voyage!)
    game.menu()
  }
  $('leave').onclick = () => {
    game.voyage.leave()
    game.store()
  }
  $('sail-on').onclick = () => game.voyage.carryOn()
  const hold = (b: HTMLElement, name: string) => {
    b.addEventListener('pointerdown', (e) => {
      b.setPointerCapture(e.pointerId)
      game.input.press(name, true)
    })
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      b.addEventListener(end, () => game.input.press(name, false))
    b.addEventListener('contextmenu', (e) => e.preventDefault())
  }
  for (const b of document.querySelectorAll<HTMLElement>('[data-press]')) hold(b, b.dataset.press!)
  hold($('use'), 'use')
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
