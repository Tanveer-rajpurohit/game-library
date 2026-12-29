import { clamp, wrapAngle } from '../../engine/core/math'
import { Land } from '../../engine/sim/land'
import { type Commands, fresh, type Progress, quiet, Voyage } from '../../games/pirates/sim/voyage'
import { island, SEAS } from '../../games/pirates/sim/world'

let kept: Land | null = null
export const land = () => {
  kept ??= Land.now(SEAS)
  return kept
}
export const ground = (x: number, z: number) => land().height(x, z)
export const voyage = (p: Partial<Progress> = {}, seed = 5) =>
  new Voyage(ground, { ...fresh(), ...p }, seed)

/** Plays like a careful person: goes where the marker points, fights when it must. */
export class Sailor {
  readonly c: Commands = quiet()
  private t = 0
  /** Where it was a while ago, to notice being stuck */
  step(v: Voyage) {
    const { c } = this
    Object.assign(c, quiet())
    this.t++
    if (v.mode === 'port') return this.shop(v)
    if (v.mode === 'fight' || v.mode === 'ashore') this.walk(v)
    else this.sail(v)
    v.step(c)
  }
  private shop(v: Voyage) {
    v.repair()
    if (v.chartForSale()) v.buyChart()
    const spare = () =>
      v.progress.gold -
      (v.progress.pieces.includes('salt') ? 0 : v.progress.pieces.includes('vixen') ? 500 : 0)
    for (const m of v.forHire()) if (spare() > m.price + 60) v.hire(m.id)
    for (const u of ['guns', 'hull', 'sails'] as const)
      if (spare() > v.upgradePrice(u) + 80) v.upgrade(u)
    if (spare() > 1300) v.buyShip('brig')
    v.leave()
    this.rest = 60 * 300
  }
  private rest = 60 * 200
  private sail(v: Voyage) {
    const { c } = this
    const s = v.ship
    this.rest--
    const foes = v.captains
      .filter((o) => o.ship.afloat)
      .map((o) => ({ o, d: Math.hypot(o.ship.x - s.x, o.ship.z - s.z) }))
      .sort((a, b) => a.d - b.d)
    const weak = s.hull / s.most < 0.45
    let to = v.goal() as { x: number; z: number }
    const poor =
      v.progress.pieces.includes('vixen') &&
      !v.progress.pieces.includes('salt') &&
      v.progress.gold < 500
    const story = foes.find((f) => f.o.role === 'vixen' || f.o.role === 'boss')
    const prey = foes.find(
      (f) => f.d < 700 && (f.o.role === 'raider' || (poor && f.o.role === 'trader') || f.o.angry),
    )
    const foe = story && story.d < 500 ? story : prey && (prey.d < 330 || poor) ? prey : null
    if (weak || (v.progress.gold > 420 && this.rest < 0 && !foe)) {
      const l = island('lantern')
      const q = island('salt')
      to = Math.hypot(l.x - s.x, l.z - s.z) < Math.hypot(q.x - s.x, q.z - s.z) ? l : q
    }
    let want = Math.atan2(to.x - s.x, to.z - s.z)
    let sails = 3
    if (foe && !weak) {
      const e = foe.o.ship
      const at = Math.atan2(e.x - s.x, e.z - s.z)
      if (v.boardable(foe.o) || e.hull / e.most < 0.45) {
        want = at
        sails = foe.d < 48 ? 1 : 3
      } else if (foe.d > 120) want = at
      else {
        const l = Math.abs(wrapAngle(at - Math.PI / 2 - s.yaw))
        const r = Math.abs(wrapAngle(at + Math.PI / 2 - s.yaw))
        const near = clamp((foe.d - 70) / 70, -0.6, 0.6)
        want = l < r ? at - Math.PI / 2 + near : at + Math.PI / 2 - near
        sails = 2
      }
      for (const side of ['left', 'right'] as const) {
        const off = v.guns.bearing(side, e.x, e.z)
        if (off !== null && foe.d < 150 && Math.abs(off) < 0.4 && e.hull / e.most > 0.4)
          c[side] = true
      }
    } else if (Math.hypot(to.x - s.x, to.z - s.z) < 330) sails = 1
    // Look ahead for shallows.
    const speed = Math.max(5, s.speed)
    const safe = (h: number) =>
      Math.min(
        ...[2, 4, 7, 11].map((t) =>
          v.depth(s.x + Math.sin(h) * speed * t, s.z + Math.cos(h) * speed * t),
        ),
      )
    if (safe(want) < s.def.deep + 3 || safe(s.yaw) < s.def.deep + 3) {
      const close = Math.hypot(to.x - s.x, to.z - s.z) < 330 && !foe
      if (close) sails = 0
      let best = -1e9
      for (let k = -8; k <= 8; k++) {
        const h = s.yaw + k * 0.38
        const score = Math.min(12, safe(h)) * 3 - Math.abs(wrapAngle(h - want)) * 4
        if (score > best) {
          best = score
          want = h
        }
      }
    }
    if (v.prompt && !/Slow|Not/.test(v.prompt.text)) {
      const i = to as { name?: string }
      if (
        /Board/.test(v.prompt.text) ||
        v.prompt.text.includes(i.name ?? '~') ||
        v.goal().text.includes(v.prompt.text.replace(/^(Land on|Enter) /, ''))
      )
        c.use = true
    }
    if (v.prompt && /Slow/.test(v.prompt.text)) {
      const name = v.prompt.text.replace(/^Slow down to land at /, '')
      if (
        /board/.test(v.prompt.text) ||
        v.goal().text.includes(name) ||
        (to as { name?: string }).name === name
      )
        sails = 0
    }
    c.steer = clamp(-wrapAngle(want - s.yaw) * 2, -1, 1)
    c.sails = Math.sign(sails - v.sails) as -1 | 0 | 1
  }
  private walk(v: Voyage) {
    const { c } = this
    const f = v.fight!
    const me = f.me
    const yaw = v.prize ? v.prize.ship.yaw : 0
    const foe = f.nearest(me)
    let dx = 0
    let dz = 0
    if (foe) {
      dx = foe.x - me.x
      dz = foe.z - me.z
      const d = Math.hypot(dx, dz)
      const danger = f.all.some(
        (o) =>
          o.team === 1 &&
          (o.mood === 'light' || o.mood === 'heavy') &&
          !o.struck &&
          Math.hypot(o.x - me.x, o.z - me.z) < 2.4,
      )
      if (danger && this.t % 3) c.moves.block = true
      else if (d < 1.6 && this.t % 14 === 0) c.moves.light = true
      if (d < 1.3) dx = dz = 0
    } else {
      const to = v.cross() ?? (v.shore?.island.id === 'gull' ? v.castaway() : null) ?? v.shore
      if (to) {
        dx = to.x - me.x
        dz = to.z - me.z
        if (Math.hypot(dx, dz) < 1.4) dx = dz = 0
      }
      c.using = true
      c.use = this.t % 30 === 0
    }
    const l = Math.hypot(dx, dz) || 1
    // Commands are in world directions
    const [x, z] = [dx / l, dz / l]
    c.moves.x = dx || dz ? x * Math.cos(yaw) + z * Math.sin(yaw) : 0
    c.moves.z = dx || dz ? -x * Math.sin(yaw) + z * Math.cos(yaw) : 0
  }
}
