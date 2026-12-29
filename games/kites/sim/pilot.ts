import { clamp, wrapAngle } from '../../../engine/core/math'
import { type Hands, type Kite, rest, type V3, type Wind } from './kite'

/** Where a kite hangs on the sky: degrees-like angles from the hand. `side` positive to the left of downwind. */
export function sky(hand: V3, p: V3, to: number) {
  const [x, y, z] = [p.x - hand.x, p.y - hand.y, p.z - hand.z]
  return {
    side: wrapAngle(Math.atan2(x, z) - to),
    up: Math.atan2(y, Math.hypot(x, z)),
    far: Math.hypot(x, y, z),
  }
}
export function spot(hand: V3, side: number, up: number, far: number, to: number): V3 {
  const c = Math.cos(up) * far
  return {
    x: hand.x + Math.sin(to + side) * c,
    y: hand.y + Math.sin(up) * far,
    z: hand.z + Math.cos(to + side) * c,
  }
}

/** Hands that know how to fly: turn on a loose line, go on a tight one. */
export class Pilot {
  readonly hands: Hands = rest()
  /** 0 slow and clumsy, 1 expert */
  readonly skill: number
  private wait = 0
  private keep = { pull: 0, give: 0, lean: 0 }
  constructor(skill = 1) {
    this.skill = skill
  }
  /** Flies towards a place on the sky, with about `line` metres out. */
  step(k: Kite, wind: Wind, side: number, up: number, line: number, dt: number) {
    const h = this.hands
    h.jerk = false
    if (k.state === 'ready') {
      h.pull = 1
      h.give = h.lean = 0
      return h
    }
    this.wait -= dt
    if (this.wait > 0) return Object.assign(h, this.keep)
    // People do not think 120 times a second.
    this.wait = 0.03 + (1 - this.skill) * 0.16
    const now = sky(k.hand, k.p, wind.to)
    const left = wrapAngle(side - now.side) * Math.cos(now.up)
    const rise = up - now.up
    const far = Math.hypot(left, rise)
    const want = Math.atan2(left, rise)
    // Look a moment ahead, or the nose swings past.
    const nose = wrapAngle(k.nose + k.turn * (0.1 + (1 - this.skill) * 0.05))
    const off = wrapAngle(want - nose)
    const ko = this.keep
    ko.pull = ko.give = ko.lean = 0
    const calm = k.build.tail > 0
    const low = now.up < 0.35 && Math.abs(nose) > 1.4
    if (far < 0.05 && Math.abs(nose) < 0.6 && !low) {
      // There: let line out or take it in, and otherwise just hold on
      if (k.line < line - 1.5) ko.give = 0.75
      else if (k.line > line + 4) ko.pull = 0.55
      else ko.pull = k.tight < 0.09 ? 0.3 : 0
    } else if (Math.abs(off) < (low ? 0.5 : 0.75)) {
      ko.pull = clamp(0.45 + far * 1.6, 0, 1)
      if (k.line < line - 1.5 && rise > -0.1 && k.tight > 0.2) {
        ko.pull = 0
        ko.give = 0.55
      }
    } else {
      ko.lean = clamp(off * 1.6, -1, 1)
      ko.give = calm ? 0.12 : 0.22
    }
    // Before it breaks, let it run.
    if (k.tight > 0.72) {
      ko.pull = 0
      ko.give = Math.max(ko.give, 0.6)
    }
    return Object.assign(h, ko)
  }
}
