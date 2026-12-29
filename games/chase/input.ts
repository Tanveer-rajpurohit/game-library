import { clamp } from '../../engine/core/math'
import { type Moves, still } from './sim/runner'

export type Action = 'pause' | 'mute' | 'again'
const KEYS: Record<string, string> = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  Space: 'jump',
  ShiftLeft: 'slide',
  ShiftRight: 'slide',
  KeyC: 'slide',
}

/** Keys, mouse, gamepad and touch, turned into a direction, a jump and a slide. */
export class Input {
  readonly moves: Moves = still()
  active = false
  touch = false
  /** How far the view was turned since last asked, in pixels of mouse movement */
  readonly look = { x: 0, y: 0 }
  onAction: (a: Action) => void = () => {}
  onDevice: () => void = () => {}
  onMenu: (move: -1 | 0 | 1) => void = () => {}
  private readonly held = new Set<string>()
  /** Pressed since the last step, even if let go already */
  private readonly hit = new Set<string>()
  private stick = { id: -1, x0: 0, y0: 0, x: 0, y: 0 }
  private view = { id: -1, x: 0, y: 0 }
  private before: boolean[] = []
  private readonly surface: HTMLElement
  /** The mouse is let go by the game itself, not with Escape */
  private letGo = false
  /** When Escape last freed the mouse: that press already paused the game */
  private freed = -1e9
  /** The button that closed a card must be let go before it means jump */
  private fresh = true

  constructor(surface: HTMLElement) {
    this.surface = surface
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement) return
      if (!this.letGo && this.active) {
        this.freed = performance.now()
        this.onAction('pause')
      }
      this.letGo = false
    })
    addEventListener('keydown', (e) => {
      if (e.repeat || document.querySelector('dialog[open]')) return
      if (e.code === 'KeyP' || (e.code === 'Escape' && performance.now() - this.freed > 400))
        this.onAction('pause')
      if (e.code === 'KeyN') this.onAction('mute')
      if (e.code === 'KeyR') this.onAction('again')
      const k = KEYS[e.code]
      if (!k) return
      this.device(false)
      this.press(k, true)
      if (this.active) e.preventDefault()
    })
    addEventListener('keyup', (e) => {
      const k = KEYS[e.code]
      if (k) this.press(k, false)
    })
    addEventListener('blur', () => this.release())
    addEventListener('pointerdown', (e) => this.device(e.pointerType === 'touch'), true)
    surface.addEventListener('contextmenu', (e) => e.preventDefault())
    surface.addEventListener('pointerdown', (e) => {
      if (!this.active) return
      if (e.pointerType !== 'touch') return this.lock()
      surface.setPointerCapture(e.pointerId)
      if (e.clientX < innerWidth * 0.45 && this.stick.id < 0)
        this.stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: 0, y: 0 }
      else if (this.view.id < 0) this.view = { id: e.pointerId, x: e.clientX, y: e.clientY }
    })
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stick.id) {
        this.stick.x = clamp((e.clientX - this.stick.x0) / 48, -1, 1)
        this.stick.y = clamp((e.clientY - this.stick.y0) / 48, -1, 1)
      } else if (e.pointerId === this.view.id) {
        this.look.x += (e.clientX - this.view.x) * 1.7
        this.look.y += (e.clientY - this.view.y) * 1.3
        this.view.x = e.clientX
        this.view.y = e.clientY
      } else if (this.active && e.pointerType === 'mouse') {
        this.look.x += e.movementX
        this.look.y += e.movementY
      }
    })
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.stick.id) this.stick = { id: -1, x0: 0, y0: 0, x: 0, y: 0 }
      if (e.pointerId === this.view.id) this.view.id = -1
    }
    surface.addEventListener('pointerup', end)
    surface.addEventListener('pointercancel', end)
  }
  /** Holds the mouse, so that turning never stops at the edge of the screen. */
  lock() {
    if (this.touch || document.pointerLockElement === this.surface) return
    Promise.resolve(this.surface.requestPointerLock?.()).catch(() => {})
  }
  free() {
    if (document.pointerLockElement !== this.surface) return
    this.letGo = true
    document.exitPointerLock()
  }
  private device(touch: boolean) {
    if (touch === this.touch) return
    this.touch = touch
    this.onDevice()
  }
  release() {
    this.fresh = false

    this.held.clear()
    this.hit.clear()
    this.stick = { id: -1, x0: 0, y0: 0, x: 0, y: 0 }
    this.view.id = -1
    Object.assign(this.moves, still())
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
    const axis = (k: number) => (Math.abs(pad.axes[k]) < 0.14 ? 0 : pad.axes[k])
    return {
      on,
      hit: (i: number) => on[i] && !was[i],
      x: axis(0),
      y: axis(1),
      rx: axis(2),
      ry: axis(3),
    }
  }
  readMenu() {
    this.hit.clear()
    this.look.x = this.look.y = 0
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
  /** `yaw`: which way the camera looks, so that up on the stick means away from it. */
  read(dt: number, yaw: number) {
    const { held, hit, moves: m } = this
    const p = this.pad()
    const has = (k: string) => held.has(k)
    if (p) {
      this.look.x += p.rx * dt * 1300
      this.look.y += p.ry * dt * 800
      if (p.hit(9)) this.onAction('pause')
      if (p.hit(8)) this.onAction('again')
    }
    let x = (has('right') ? 1 : 0) - (has('left') ? 1 : 0) + this.stick.x + (p?.x ?? 0)
    let y = (has('up') ? 1 : 0) - (has('down') ? 1 : 0) - this.stick.y - (p?.y ?? 0)
    const l = Math.max(1, Math.hypot(x, y))
    x /= l
    y /= l
    // Left is +x here, so right on the stick is the other way.
    m.x = Math.sin(yaw) * y - Math.cos(yaw) * x
    m.z = Math.cos(yaw) * y + Math.sin(yaw) * x
    if (!p?.on[0]) this.fresh = true
    m.jump = has('jump') || hit.has('jump') || (this.fresh && !!p?.on[0])
    m.slide = has('slide') || hit.has('slide') || !!p?.on[1] || !!p?.on[5] || !!p?.on[7]
  }
  /** Quick taps count for one step, even if they came and went between two of them. */
  settle() {
    this.hit.clear()
  }
}
