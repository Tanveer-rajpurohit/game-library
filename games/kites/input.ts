import { clamp } from '../../engine/core/math'
import { type Hands, rest } from './sim/kite'

export type Action = 'pause' | 'mute' | 'again'
const KEYS: Record<string, string> = {
  KeyW: 'pull',
  ArrowUp: 'pull',
  KeyS: 'give',
  ArrowDown: 'give',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'jerk',
  KeyC: 'close',
  ShiftLeft: 'close',
  ShiftRight: 'close',
}

/** Two hands on a line: pull, let run, lean left or right, and a short tug. */
export class Input {
  readonly hands: Hands = rest()
  active = false
  touch = false
  /** Look closely at the kite */
  close = false
  onAction: (a: Action) => void = () => {}
  onDevice: () => void = () => {}
  onMenu: (move: -1 | 0 | 1) => void = () => {}
  private readonly held = new Set<string>()
  private readonly hit = new Set<string>()
  private drag = { id: -1, x: 0, lean: 0 }
  private before: boolean[] = []

  constructor(surface: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.repeat || document.querySelector('dialog[open]')) return
      if (e.code === 'Escape' || e.code === 'KeyP') this.onAction('pause')
      if (e.code === 'KeyN') this.onAction('mute')
      if (e.code === 'KeyR') this.onAction('again')
      const k = KEYS[e.code]
      if (!k) return
      this.device(false)
      this.press(k, true)
      if (this.active) e.preventDefault()
    })
    addEventListener('keyup', (e) => {
      if (KEYS[e.code]) this.press(KEYS[e.code], false)
    })
    addEventListener('blur', () => this.release())
    addEventListener('pointerdown', (e) => this.device(e.pointerType === 'touch'), true)
    surface.addEventListener('contextmenu', (e) => e.preventDefault())
    // Mouse: left button pulls, right lets run, and moving sideways leans the hand.
    surface.addEventListener('mousedown', (e) => {
      if (this.active && !this.touch && e.button !== 1)
        this.press(e.button === 2 ? 'mgive' : 'mpull', true)
    })
    addEventListener('mouseup', (e) => {
      this.press(e.button === 2 ? 'mgive' : 'mpull', false)
    })
    surface.addEventListener('pointerdown', (e) => {
      if (!this.active || e.pointerType !== 'touch' || this.drag.id >= 0) return
      surface.setPointerCapture(e.pointerId)
      this.drag = { id: e.pointerId, x: e.clientX, lean: 0 }
    })
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.drag.id)
        this.drag.lean = clamp((this.drag.x - e.clientX) / 60, -1, 1)
    })
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.drag.id) this.drag = { id: -1, x: 0, lean: 0 }
    }
    surface.addEventListener('pointerup', end)
    surface.addEventListener('pointercancel', end)
  }
  private device(touch: boolean) {
    if (touch === this.touch) return
    this.touch = touch
    this.onDevice()
  }
  release() {
    this.held.clear()
    this.hit.clear()
    this.drag = { id: -1, x: 0, lean: 0 }
    this.close = false
    Object.assign(this.hands, rest())
  }
  press(name: string, down: boolean) {
    if (!down) this.held.delete(name)
    else {
      if (!this.held.has(name)) this.hit.add(name)
      this.held.add(name)
    }
  }
  private pad() {
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard')
    if (!pad) return null
    const on = pad.buttons.map((b) => b.pressed)
    const was = this.before
    this.before = on
    if (on.some(Boolean)) this.device(false)
    const soft = (k: number) => pad.buttons[k]?.value ?? (on[k] ? 1 : 0)
    return {
      on,
      hit: (i: number) => on[i] && !was[i],
      x: Math.abs(pad.axes[0]) < 0.14 ? 0 : pad.axes[0],
      soft,
    }
  }
  readMenu() {
    this.hit.clear()
    const p = this.pad()
    if (!p) return
    const open = document.querySelector<HTMLDialogElement>('dialog[open]')
    if (p.hit(9) || p.hit(1)) {
      if (open) return open.close()
      if (p.hit(9)) this.onAction('pause')
    }
    if (p.hit(0)) this.onMenu(0)
    if (p.hit(12) || p.hit(14)) this.onMenu(-1)
    if (p.hit(13) || p.hit(15)) this.onMenu(1)
  }
  read() {
    const { held, hit, hands: h } = this
    const p = this.pad()
    const has = (k: string) => held.has(k) || hit.has(k)
    if (p?.hit(9)) this.onAction('pause')
    if (p?.hit(8)) this.onAction('again')
    h.pull = Math.max(has('pull') || has('mpull') ? 1 : 0, p?.soft(7) ?? 0)
    h.give = Math.max(has('give') || has('mgive') ? 1 : 0, p?.soft(6) ?? 0)
    // Left is positive, as on the sky.
    h.lean = clamp(
      (has('left') ? 1 : 0) - (has('right') ? 1 : 0) + this.drag.lean - (p?.x ?? 0),
      -1,
      1,
    )
    h.jerk = has('jerk') || !!p?.on[0]
    this.close = has('close') || !!p?.on[2]
  }
  settle() {
    this.hit.clear()
  }
}
