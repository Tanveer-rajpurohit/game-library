import { clamp, damp } from '../../engine/core/math'
import { type Controls, idle } from './sim/rider'

export type Action = 'camera' | 'pause' | 'reset' | 'mute'
const KEYS: Record<string, string> = {
  KeyW: 'tuck',
  ArrowUp: 'tuck',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyS: 'slide',
  ArrowDown: 'slide',
  Space: 'slide',
  ShiftLeft: 'jump',
  ShiftRight: 'jump',
  KeyJ: 'jump',
  KeyQ: 'shuvit',
  KeyE: 'kickflip',
  KeyF: 'grab',
}
const ACTIONS: Record<string, Action> = {
  KeyC: 'camera',
  KeyP: 'pause',
  Escape: 'pause',
  KeyR: 'reset',
  KeyM: 'mute',
}

/** Keys, gamepad and touch, turned into the same lean, tuck and slide. */
export class Input {
  readonly controls: Controls = idle()
  active = false
  touch = false
  onAction: (a: Action) => void = () => {}
  onDevice: () => void = () => {}
  onMenu: (move: -1 | 0 | 1) => void = () => {}
  private readonly held = new Set<string>()
  private key = 0
  private drag = { id: -1, from: 0, x: 0 }
  private before: boolean[] = []

  constructor(surface: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.repeat || document.querySelector('dialog[open]')) return
      const a = ACTIONS[e.code]
      if (a) this.onAction(a)
      if (!KEYS[e.code]) return
      this.device(false)
      this.held.add(KEYS[e.code])
      if (this.active) e.preventDefault()
    })
    addEventListener('keyup', (e) => {
      if (KEYS[e.code]) this.held.delete(KEYS[e.code])
    })
    addEventListener('blur', () => {
      this.held.clear()
      this.release()
    })
    addEventListener('pointerdown', (e) => this.device(e.pointerType === 'touch'), true)
    const move = (e: TouchEvent) => {
      if (!this.active) return
      for (const t of e.changedTouches) {
        if (e.type === 'touchstart' && this.drag.id < 0)
          this.drag = { id: t.identifier, from: t.clientX, x: 0 }
        if (t.identifier === this.drag.id)
          this.drag.x = clamp((t.clientX - this.drag.from) / 60, -1, 1)
      }
      e.preventDefault()
    }
    surface.addEventListener('touchstart', move, { passive: false })
    surface.addEventListener('touchmove', move, { passive: false })
    const end = (e: TouchEvent) => {
      for (const t of e.changedTouches)
        if (t.identifier === this.drag.id) this.drag = { id: -1, from: 0, x: 0 }
    }
    surface.addEventListener('touchend', end)
    surface.addEventListener('touchcancel', end)
  }
  private device(touch: boolean) {
    if (touch === this.touch) return
    this.touch = touch
    this.onDevice()
  }
  release() {
    this.key = 0
    this.drag = { id: -1, from: 0, x: 0 }
    Object.assign(this.controls, idle())
  }
  press(name: string, down: boolean) {
    if (down) this.held.add(name)
    else this.held.delete(name)
  }
  private pad() {
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard')
    if (!pad) return null
    const on = pad.buttons.map((b) => b.pressed)
    const was = this.before
    this.before = on
    return { pad, on, hit: (i: number) => on[i] && !was[i] }
  }
  readMenu() {
    const p = this.pad()
    if (!p) return
    if (p.hit(9) && !document.querySelector('dialog[open]')) this.onAction('pause')
    if (p.hit(0)) this.onMenu(0)
    if (p.hit(12) || p.hit(14)) this.onMenu(-1)
    if (p.hit(13) || p.hit(15)) this.onMenu(1)
  }
  read(dt: number, speed: number, air: boolean) {
    const h = this.held
    const c = this.controls
    const want = (h.has('right') ? 1 : 0) - (h.has('left') ? 1 : 0)
    this.key = damp(
      this.key,
      want,
      want === 0 || want * this.key < 0 ? 11 : 6.5 - Math.min(speed, 30) * 0.08,
      dt,
    )
    let steer = this.key + Math.sign(this.drag.x) * Math.abs(this.drag.x) ** 1.3
    c.tuck = h.has('tuck') || (this.touch && !h.has('slide') && !h.has('jump'))
    c.slide = h.has('slide')
    c.jump = h.has('jump')
    c.trick = h.has('kickflip')
      ? 'kickflip'
      : h.has('shuvit')
        ? 'shuvit'
        : h.has('grab')
          ? 'grab'
          : null
    // One jump button on a phone: tap it again in the air for a kickflip.
    if (this.touch && air && h.has('jump')) c.trick = 'kickflip'
    const p = this.pad()
    if (p) {
      const x = p.pad.axes[0]
      if (Math.abs(x) > 0.3 || p.on.some(Boolean)) this.device(false)
      const dead = Math.abs(x) < 0.1 ? 0 : (x - Math.sign(x) * 0.1) / 0.9
      steer += Math.sign(dead) * Math.abs(dead) ** 1.4
      c.tuck ||= p.pad.buttons[7].value > 0.2
      c.slide ||= p.pad.buttons[6].value > 0.2
      c.jump ||= p.on[0]
      if (p.on[2]) c.trick = 'kickflip'
      if (p.on[3]) c.trick = 'shuvit'
      if (p.on[1]) c.trick = 'grab'
      if (p.hit(5)) this.onAction('camera')
      if (p.hit(8)) this.onAction('reset')
      if (p.hit(9)) this.onAction('pause')
    }
    c.steer = clamp(steer, -1, 1)
  }
}
