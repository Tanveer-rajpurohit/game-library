import { clamp, wrapAngle } from '../../../engine/core/math'
import type { Rank } from './fight'
import type { Battery, Side } from './guns'
import type { Helm, Ship, Wind } from './ship'
import { drive } from './ship'

export type Role = 'trader' | 'raider' | 'navy' | 'vixen' | 'boss'
/** Steers and fights a ship the player does not control. */
export class Captain {
  readonly ship: Ship
  readonly guns: Battery
  readonly role: Role
  readonly helm: Helm = { steer: 0, sails: 2 }
  /** Where it is heading when nothing is going on */
  goal: { x: number; z: number }
  angry = false
  /** Who is still aboard to fight, once a boarding has thinned them out */
  gang: { rank: Rank; health: number }[] | null = null
  /** 0 to 1: how well it shoots and how close it dares to come */
  readonly nerve: number
  private side: Side = 'left'
  private mind = 0

  constructor(
    ship: Ship,
    guns: Battery,
    role: Role,
    goal: { x: number; z: number },
    nerve: number,
  ) {
    this.ship = ship
    this.guns = guns
    this.role = role
    this.goal = goal
    this.nerve = nerve
  }

  step(dt: number, foe: Ship | null, wind: Wind, depth: (x: number, z: number) => number) {
    const { ship, helm } = this
    this.mind -= dt
    let want = Math.atan2(this.goal.x - ship.x, this.goal.z - ship.z)
    helm.sails = 2
    if (foe?.afloat) {
      const dx = foe.x - ship.x
      const dz = foe.z - ship.z
      const d = Math.hypot(dx, dz)
      const to = Math.atan2(dx, dz)
      if (this.role === 'trader') {
        // Run, on whichever heading away from trouble the wind likes best.
        let best = -9
        for (let k = -4; k <= 4; k++) {
          const h = to + Math.PI + k * 0.3
          const v = drive(wind.to - h) - Math.abs(k) * 0.05
          if (v > best) {
            best = v
            want = h
          }
        }
        helm.sails = 3
      } else {
        const near = 62 + (1 - this.nerve) * 46
        if (d > near * 2.1) {
          want = to
          helm.sails = 3
        } else {
          // Swing round so that one side of guns faces the other ship, and keep it there.
          if (this.mind <= 0) {
            this.mind = 7
            const l = Math.abs(wrapAngle(to - Math.PI / 2 - ship.yaw))
            const r = Math.abs(wrapAngle(to + Math.PI / 2 - ship.yaw))
            this.side =
              this.guns.wait.left > 2 && this.guns.wait.right < 1
                ? 'right'
                : l < r
                  ? 'left'
                  : 'right'
          }
          const closer = clamp((d - near) / near, -0.7, 0.7)
          want = this.side === 'left' ? to - Math.PI / 2 + closer : to + Math.PI / 2 - closer
          helm.sails = d < near * 0.8 ? 3 : 2
        }
      }
      if (d < 175)
        for (const s of ['left', 'right'] as const) {
          const off = this.guns.bearing(s, foe.x, foe.z)
          if (off !== null && Math.abs(off) < 0.42 && this.guns.ready(s))
            this.guns.fire(s, this.role === 'raider' && foe.canvas > 0.6 ? 'chain' : 'round', foe)
        }
    }
    // Shallow water ahead matters more than any plan.
    const v = Math.max(5, ship.speed)
    const safe = (h: number) => {
      let worst = 99
      for (const t of [2.5, 5, 8.5, 12])
        worst = Math.min(worst, depth(ship.x + Math.sin(h) * v * t, ship.z + Math.cos(h) * v * t))
      return worst
    }
    const need = ship.def.deep + 3.5
    if (safe(ship.yaw) < need || safe(want) < need) {
      let best = -1e9
      let pick = want
      for (let k = -8; k <= 8; k++) {
        const h = ship.yaw + k * 0.38
        const score =
          Math.min(safe(h), 14) * 3 - Math.abs(wrapAngle(h - want)) * 4 - Math.abs(k) * 0.4
        if (score > best) {
          best = score
          pick = h
        }
      }
      want = pick
      helm.sails = Math.min(helm.sails, 2)
    }
    helm.steer = clamp(-wrapAngle(want - ship.yaw) * 2.2, -1, 1)
  }
}
