import type { Game } from '../game'
import type { Settings } from '../save'
import { write } from '../save'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

export function settings(game: Game) {
  const box = $<HTMLDialogElement>('settings')
  const s = game.save.settings
  for (const v of ['auto', 'High', 'Medium', 'Low']) {
    const l = document.createElement('label')
    const i = Object.assign(document.createElement('input'), {
      type: 'radio',
      name: 'quality',
      value: v,
    })
    i.checked = v === s.quality
    const t = document.createElement('span')
    t.textContent = v === 'auto' ? 'Auto' : v
    l.append(i, t)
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
  for (const b of document.querySelectorAll<HTMLElement>('[data-settings]')) {
    b.onclick = () => {
      sync()
      box.showModal()
    }
  }
}
