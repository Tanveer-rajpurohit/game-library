import { clamp } from '../../engine/core/math'
import { type Commands, type Mode, quiet } from './sim/voyage'

export type Action = 'pause' | 'mute' | 'map'
/** What each key does at sea, and on foot. */
const SEA: Record<string, string> = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'raise',
  ArrowUp: 'raise',
  KeyS: 'lower',
  ArrowDown: 'lower',
  KeyQ: 'fireL',
  KeyE: 'fireR',
  KeyF: 'swap',
  Space: 'use',
  Enter: 'use',
}
const FOOT: Record<string, string> = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyJ: 'light',
  KeyI: 'heavy',
  KeyE: 'heavy',
  KeyK: 'block',
  KeyL: 'dodge',
  ShiftLeft: 'dodge',
  ShiftRight: 'dodge',
  Space: 'use',
  Enter: 'use',
}

/** Keys, mouse, gamepad and touch, turned into orders for the ship or moves for the captain. */
export class Input {
  readonly commands: Commands = quiet()
  active = false
  touch = false
  mode: Mode = 'sail'
  /** How far the view was dragged since last asked */
  look = { x: 0, y: 0, zoom: 0 }
  onAction: (a: Action) => void = () => {}
  onDevice: () => void = () => {}
  onMenu: (move: -1 | 0 | 1) => void = () => {}
  private readonly held = new Set<string>()
  private readonly hit = new Set<string>()
  private steer = 0
  /** Orders for more or less sail since the last step: every tap counts, however quick */
  private sheets = 0

  private stick = { id: -1, x0: 0, y0: 0, x: 0, y: 0 }
  private view = { id: -1, x: 0, y: 0 }
  private before: boolean[] = []
  private readonly surface: HTMLElement
  /** The mouse is let go by the game itself, not with Escape */
  private letGo = false
  /** When Escape last freed the mouse: that press already paused the game */
  private freed = -1e9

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
      if (e.code === 'KeyM') this.onAction('map')
      if (e.code === 'KeyN') this.onAction('mute')
      const k = this.keys[e.code]
      if (!k) return
      this.device(false)
      this.press(k, true)
      if (this.active) e.preventDefault()
    })
    addEventListener('keyup', (e) => {
      for (const m of [SEA, FOOT]) if (m[e.code]) this.press(m[e.code], false)
    })
    addEventListener('blur', () => this.release())
    addEventListener('pointerdown', (e) => this.device(e.pointerType === 'touch'), true)
    surface.addEventListener('contextmenu', (e) => e.preventDefault())
    surface.addEventListener('pointerdown', (e) => {
      if (!this.active) return
      surface.setPointerCapture(e.pointerId)
      if (e.pointerType === 'touch' && e.clientX < innerWidth * 0.45 && this.stick.id < 0) {
        this.stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: 0, y: 0 }
        return
      }
      if (this.view.id < 0) this.view = { id: e.pointerId, x: e.clientX, y: e.clientY }
      // On foot the mouse looks round without end, so the pointer is held.
      if (e.pointerType === 'mouse' && this.onFoot && !document.pointerLockElement)
        Promise.resolve(surface.requestPointerLock?.()).catch(() => {})
    })
    // On foot the mouse fights: left to cut, right to guard, also both at once.
    surface.addEventListener('mousedown', (e) => {
      if (this.active && this.onFoot && !this.touch && e.button !== 1)
        this.press(e.button === 2 ? 'block' : 'light', true)
    })
    addEventListener('mouseup', (e) => {
      if (!this.touch && e.button !== 1) this.press(e.button === 2 ? 'block' : 'light', false)
    })
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stick.id) {
        this.stick.x = clamp((e.clientX - this.stick.x0) / 52, -1, 1)
        this.stick.y = clamp((e.clientY - this.stick.y0) / 52, -1, 1)
      } else if (e.pointerId === this.view.id && !document.pointerLockElement) {
        this.look.x += e.clientX - this.view.x
        this.look.y += e.clientY - this.view.y
        this.view.x = e.clientX
        this.view.y = e.clientY
      } else if (this.active && this.onFoot && e.pointerType === 'mouse') {
        // Fighting needs both hands, so there the view follows the mouse without holding a button.
        this.look.x += e.movementX * 0.55
        this.look.y += e.movementY * 0.4
      }
    })
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.stick.id) this.stick = { id: -1, x0: 0, y0: 0, x: 0, y: 0 }
      if (e.pointerId === this.view.id) this.view.id = -1
    }
    surface.addEventListener('pointerup', end)
    surface.addEventListener('pointercancel', end)
    surface.addEventListener(
      'wheel',
      (e) => {
        if (this.active) this.look.zoom += Math.sign(e.deltaY)
      },
      { passive: true },
    )
  }
  private get onFoot() {
    return this.mode === 'fight' || this.mode === 'ashore'
  }
  private get keys() {
    return this.onFoot ? FOOT : SEA
  }
  private device(touch: boolean) {
    if (touch === this.touch) return
    this.touch = touch
    this.onDevice()
  }
  /** Gives the mouse pointer back. */
  free() {
    if (document.pointerLockElement !== this.surface) return
    this.letGo = true
    document.exitPointerLock()
  }
  release() {
    this.held.clear()
    this.hit.clear()
    this.steer = this.sheets = 0

    this.stick = { id: -1, x0: 0, y0: 0, x: 0, y: 0 }
    this.view.id = -1
    Object.assign(this.commands, quiet())
  }
  press(name: string, down: boolean) {
    if (!down) this.held.delete(name)
    else {
      if (!this.held.has(name)) {
        this.hit.add(name)
        if (name === 'raise') this.sheets++
        if (name === 'lower') this.sheets--
      }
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
    const p = this.pad()
    if (!p) return
    const open = document.querySelector<HTMLDialogElement>('dialog[open]')
    if (p.hit(9) || p.hit(1) || p.hit(8)) {
      // Whatever lies on top is closed first, and nothing else happens.
      if (open) return open.close()
      if (p.hit(9)) this.onAction('pause')
    }
    if (p.hit(0)) this.onMenu(0)
    if (p.hit(12) || p.hit(14)) this.onMenu(-1)
    if (p.hit(13) || p.hit(15)) this.onMenu(1)
  }
  /** Presses are kept until `settle`, because on a fast screen many frames pass between two steps.
   *  `yaw`: which way the camera looks, so that up on the stick means away from it. */
  read(dt: number, yaw: number) {
    const c = this.commands
    const { held, hit } = this
    const p = this.pad()
    const has = (k: string) => held.has(k)
    const tap = (k: string) => hit.has(k)
    if (p) {
      this.look.x += p.rx * dt * 620
      this.look.y += p.ry * dt * 380
      if (p.hit(9)) this.onAction('pause')
      if (p.hit(8)) this.onAction('map')
    }
    c.use ||= tap('use') || !!p?.hit(0)
    c.using = has('use') || !!p?.on[0]
    if (this.onFoot) {
      let x = (has('right') ? 1 : 0) - (has('left') ? 1 : 0) + this.stick.x + (p?.x ?? 0)
      let y = (has('up') ? 1 : 0) - (has('down') ? 1 : 0) - this.stick.y - (p?.y ?? 0)
      const l = Math.max(1, Math.hypot(x, y))
      x /= l
      y /= l
      const m = c.moves
      // Left is +x here, so right on the stick is the other way.
      m.x = Math.sin(yaw) * y - Math.cos(yaw) * x
      m.z = Math.cos(yaw) * y + Math.sin(yaw) * x
      m.light ||= tap('light') || !!p?.hit(2)
      m.heavy ||= tap('heavy') || !!p?.hit(3)
      m.dodge ||= tap('dodge') || !!p?.hit(1)
      m.block = has('block') || !!p?.on[4] || !!p?.on[6]
      c.steer = c.sails = 0
      c.left = c.right = c.swap = false
    } else {
      const want = (has('right') ? 1 : 0) - (has('left') ? 1 : 0)
      this.steer += (want - this.steer) * (1 - Math.exp(-dt * 5))
      c.steer = clamp(this.steer + this.stick.x + (p?.x ?? 0), -1, 1)
      if (p?.hit(12)) this.sheets++
      if (p?.hit(13)) this.sheets--
      c.sails = this.sheets
      c.left ||= tap('fireL') || !!p?.hit(4) || !!p?.hit(6)
      c.right ||= tap('fireR') || !!p?.hit(5) || !!p?.hit(7)
      c.swap ||= tap('swap') || !!p?.hit(3)
      Object.assign(c.moves, quiet().moves)
    }
    hit.clear()
  }
  /** Presses count once, however many steps a frame has. */
  settle() {
    const c = this.commands
    c.use = c.left = c.right = c.swap = false
    c.sails = this.sheets = 0
    c.moves.light = c.moves.heavy = c.moves.dodge = false
  }
}
