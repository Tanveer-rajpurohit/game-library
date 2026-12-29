import './ui/style.css'
import { leaveCleanly } from '../../engine/leave'
import { CAST } from '../downhill/view/cast'
import { Game, type Phase } from './game'
import { LOOKS } from './looks'
import { PAINTS, type Settings, slot, write } from './save'
import { LEVELS, MODES, PLACE_IDS, PLACES, type PlaceId } from './sim/festival'
import type { Kind } from './sim/kite'
import { Hud, MEDALS } from './ui/hud'
import { badge } from './view/sails'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const CARDS = ['menu', 'paused', 'done'] as const
const LINES: Record<PlaceId, string> = {
  jaipur: '14 January. Everybody is on the roof. Cross lines with the others and cut them loose.',
  weifang: 'A field by the river. Draw figures in the sky, from lantern to lantern.',
  bali: 'The great kites need a whole crew. Hold yours in the ring for as long as you can.',
}
const NAMES: Record<Kind, string> = {
  patang: 'Fighter',
  swallow: 'Swallow',
  dragon: 'Dragon',
  bebean: 'Fish',
  janggan: 'Bird with a long tail',
}

function broken(title: string, text: string) {
  for (const id of ['loading', 'hud', 'sky', 'touch', ...CARDS]) $(id).hidden = true
  $<HTMLDialogElement>('settings').close()
  $('broken').hidden = false
  $('broken-title').textContent = title
  $('broken-text').textContent = text
  $('reload').focus()
}
$('reload').onclick = () => location.reload()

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
  box.addEventListener('input', (e) => {
    const i = e.target as HTMLInputElement
    if (i.id === 'volume') {
      s.volume = Number(i.value)
      s.muted = false
      input('muted').checked = false
    }
    if (i.id === 'muted') s.muted = i.checked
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
      input('volume').value = String(s.volume)
      input('muted').checked = s.muted
      line()
      box.showModal()
    }
}

function menu(game: Game) {
  const p = game.save.pick
  choices(
    row('place'),
    'place',
    PLACE_IDS.map((c) => [c, LOOKS[c].name] as const),
    p.place,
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
    MODES.map((m) => [m, m === 'contest' ? 'Contest' : 'Just fly'] as const),
    p.mode,
  )
  choices(
    row('level'),
    'level',
    LEVELS.map((l) => [l, l] as const),
    p.level,
  )
  /** Pictures of the kites that fly here */
  const kites = () => {
    const now = p.kite[p.place]
    row('kite').replaceChildren(
      ...PLACES[p.place].kites.flatMap((kind) =>
        Array.from({ length: PAINTS[kind] }, (_, paint) => {
          const l = document.createElement('label')
          const i = Object.assign(document.createElement('input'), {
            type: 'radio',
            name: 'kite',
            value: `${kind}-${paint}`,
            checked: now.kind === kind && now.paint === paint,
          })
          l.append(
            i,
            Object.assign(new Image(), {
              src: badge(kind, paint),
              alt: `${NAMES[kind]} ${paint + 1}`,
            }),
          )
          return l
        }),
      ),
    )
  }
  const line = () => {
    const b = game.save.best[slot(p)]
    $('place-line').textContent =
      LINES[p.place] +
      (b?.score && p.mode === 'contest'
        ? ` Your best: ${b.score}${b.medal ? `, ${MEDALS[b.medal].toLowerCase()}` : ''}.`
        : '')
  }
  kites()
  $('pick').addEventListener('change', (e) => {
    const i = e.target as HTMLInputElement
    game.sound.unlock()
    game.sound.click()
    if (i.name === 'mode') p.mode = i.value as typeof p.mode
    if (i.name === 'level') p.level = i.value as typeof p.level
    if (i.name === 'who') p.who = Number(i.value)
    if (i.name === 'kite') {
      const [kind, paint] = i.value.split('-')
      p.kite[p.place] = { kind: kind as Kind, paint: Number(paint) }
    }
    if (i.name === 'place') {
      p.place = i.value as PlaceId
      kites()
      void travel(game)
    } else if (document.body.dataset.place === p.place) game.deal()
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
/** Changing place takes a moment; flying waits for it. */
let trip = 0
async function travel(game: Game) {
  const mine = ++trip
  const b = $<HTMLButtonElement>('start')
  b.disabled = true
  b.textContent = 'On the way'
  try {
    await game.go(game.save.pick.place)
  } finally {
    if (mine === trip) {
      b.disabled = false
      b.textContent = 'Fly'
    }
  }
}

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
  const f = game.fest
  $('done-title').textContent = f.medal ? MEDALS[f.medal] : 'Not this time'
  const next = (f.place.medals as readonly number[])[f.medal]
  $('done-line').textContent =
    `${game.record ? 'Your best yet. ' : ''}${next ? `${MEDALS[f.medal + 1]} takes ${next} points.` : 'There is nothing above gold.'}`
  const facts: [string, string][] = [['Points', String(f.score)]]
  if (f.id === 'jaipur')
    facts.push(
      ['Lines cut', String(f.cuts)],
      ['Kites hooked', String(f.loot)],
      ['Kites lost', String(f.losses)],
    )
  if (f.id === 'weifang') facts.push(['Figures', String(f.figures)])
  if (f.id === 'bali') facts.push(['In the ring', `${Math.round(f.held)} s`])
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
      'The graphics card stopped answering. Reload to carry on. Your best scores are saved.',
    )
  })
  await Promise.all(
    [
      "400 40px 'Modak'",
      "400 40px 'Ma Shan Zheng'",
      "400 40px 'Chicle'",
      "600 40px 'Bricolage Grotesque'",
    ].map((f) => document.fonts.load(f)),
  )
  document.body.dataset.place = game.save.pick.place
  game.onPlace = (id) => {
    document.body.dataset.place = id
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
    $('hud').hidden = $('sky').hidden = p !== 'playing'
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
  const again = () => {
    before = 'menu'
    game.start()
  }
  $('resume').onclick = () => game.resume()
  $('p-again').onclick = $('again').onclick = again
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
