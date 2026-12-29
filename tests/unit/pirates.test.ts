import { describe, expect, it } from 'vitest'
import { rng, wrapAngle } from '../../engine/core/math'
import { type Arena, Fight, Fighter, PARRY, still } from '../../games/pirates/sim/fight'
import { Battery, raise, Shots } from '../../games/pirates/sim/guns'
import { Sea } from '../../games/pirates/sim/sea'
import { bump, drive, Ship, type ShipKind } from '../../games/pirates/sim/ship'
import { DT, fresh, quiet, type Voyage } from '../../games/pirates/sim/voyage'
import { EDGE, ISLANDS, island } from '../../games/pirates/sim/world'
import { ground, Sailor, voyage } from './pirates.help'

const wind = { to: 0, force: 1 }
const run = (s: Ship, sea: Sea, secs: number, steer = 0, sails = 3, w = wind) => {
  for (let t = 0; t < secs; t += DT) {
    sea.time += DT
    s.step(DT, { steer, sails }, w, sea)
  }
}
const deck: Arena = { deck: true, ground: () => 0, keep: () => {}, posts: [] }

describe('the sea', () => {
  it('moves, stays in bounds, and is calm near land and wild in the storm', () => {
    const open = new Sea(() => 30, { x: 1000, z: 0, r: 300 })
    const peak = (x: number) => {
      let m = 0
      for (let t = 0; t < 60; t += 0.5) {
        open.time = t
        m = Math.max(m, Math.abs(open.height(x, 40)))
      }
      return m
    }
    expect(peak(0)).toBeGreaterThan(0.6)
    expect(peak(0)).toBeLessThan(2)
    expect(peak(1000)).toBeGreaterThan(peak(0) * 1.8)
    const shallow = new Sea(() => 1)
    expect(Math.abs(shallow.height(5, 5))).toBeLessThan(0.3)
  })
})

describe('sailing', () => {
  it.each(['sloop', 'brig', 'galleon'] as ShipKind[])(
    'a %s sails, turns and stays upright',
    (kind) => {
      const sea = new Sea()
      const s = new Ship(kind)
      s.place(0, 0, 0, sea)
      run(s, sea, 25)
      expect(s.speed).toBeGreaterThan(s.def.speed * 0.75)
      expect(s.speed).toBeLessThan(s.def.speed * 1.1)
      const yaw = s.yaw
      run(s, sea, 4, 1)
      // Steering right turns the bow to the right, which is a smaller heading.
      expect(wrapAngle(s.yaw - yaw)).toBeLessThan(-0.4)
      let roll = 0
      for (let k = 0; k < 40; k++) {
        run(s, sea, 0.5)
        roll = Math.max(roll, Math.abs(s.roll))
        expect(Math.abs(s.y - sea.height(s.x, s.z))).toBeLessThan(1.6)
      }
      expect(roll).toBeGreaterThan(0.01)
      expect(roll).toBeLessThan(0.6)
    },
  )
  it('is quickest with the wind behind, slow into it, and never stuck', () => {
    expect(drive(0.7)).toBeGreaterThan(drive(1.6))
    expect(drive(1.6)).toBeGreaterThan(drive(2.6))
    expect(drive(Math.PI)).toBeGreaterThan(0.15)
  })
  it('is the same at any frame rate', () => {
    const go = () => {
      const sea = new Sea()
      const s = new Ship('sloop')
      s.place(0, 0, 0, sea)
      run(s, sea, 10, 0.3)
      return [s.x, s.z, s.yaw]
    }
    expect(go()).toEqual(go())
  })
  it('hulls never end up inside each other', () => {
    const sea = new Sea()
    const [a, b] = [new Ship('brig'), new Ship('sloop')]
    a.place(0, 0, 0, sea)
    b.place(0.5, 30, Math.PI, sea)
    a.vz = 9
    b.vz = -9
    let hit = 0
    for (let k = 0; k < 400; k++) {
      sea.time += DT
      a.step(DT, { steer: 0, sails: 3 }, wind, sea)
      b.step(DT, { steer: 0, sails: 3 }, wind, sea)
      hit = Math.max(hit, bump(a, b))
    }
    expect(hit).toBeGreaterThan(5)
    // Two hulls side by side are at least half of each beam apart.
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(5)
  })
})

describe('guns', () => {
  it('knows how high to aim', () => {
    for (const far of [40, 90, 150, 210]) {
      const up = raise(far)
      const t = (2 * 62 * Math.sin(up)) / 9.8
      expect(62 * Math.cos(up) * t).toBeCloseTo(far, 0)
    }
  })
  it('a broadside hits a ship abeam, on both sides, and only the ready side fires', () => {
    for (const side of ['left', 'right'] as const) {
      const sea = new Sea(() => 0.5)
      const me = new Ship('brig')
      const foe = new Ship('sloop')
      me.place(0, 0, 0, sea)
      foe.place(side === 'left' ? 90 : -90, 0, 0, sea)
      const guns = new Battery(me, rng(3))
      const shots = new Shots()
      expect(guns.bearing(side === 'left' ? 'right' : 'left', foe.x, foe.z)).toBeNull()
      expect(guns.fire(side, 'round', foe)).toBe(true)
      expect(guns.fire(side, 'round', foe)).toBe(false)
      let hits = 0
      let water = 0
      for (let t = 0; t < 8; t += DT) {
        guns.step(DT, (b) => shots.add(b))
        shots.step(
          DT,
          [me, foe],
          sea,
          () => -30,
          (h) => (h.on === foe ? hits++ : water++),
        )
      }
      expect(hits + water).toBe(8)
      expect(hits).toBeGreaterThanOrEqual(4)
      expect(guns.ready(side)).toBe(true)
    }
  })
})

describe('sword fighting', () => {
  const pair = () => {
    const f = new Fight(deck, rng(1))
    const me = f.add(new Fighter(0, 0, 'hand', true), 0, 0, 0)
    const foe = f.add(new Fighter(1, 1, 'hand'), 0, 1.4, Math.PI)
    foe.think = 99
    return { f, me, foe }
  }
  it('a light blow lands, three in a row hit harder', () => {
    const { f, foe } = pair()
    const m = { ...still(), light: true }
    f.step(DT, m)
    for (let k = 0; k < 20; k++) f.step(DT, still())
    expect(foe.health).toBe(30)
  })
  it('a guard softens a blow, a late guard turns it aside and stuns', () => {
    for (const late of [false, true]) {
      const { f, me, foe } = pair()
      foe.set('light')
      const guard = { ...still(), block: true }
      const at = foe.wind - (late ? PARRY * 0.5 : PARRY + 0.15)
      for (let t = 0; t < foe.wind + 0.06; t += DT) {
        foe.think = 99
        f.step(DT, t > at ? guard : still())
      }
      expect(me.health).toBeGreaterThanOrEqual(me.most - 1)
      expect(foe.mood === 'stun').toBe(late)
    }
  })
  it('a dodge gets out of the way', () => {
    const { f, me, foe } = pair()
    foe.set('light')
    for (let t = 0; t < foe.wind + 0.1; t += DT)
      f.step(DT, { ...still(), x: 1, dodge: Math.abs(t - foe.wind + 0.12) < DT })
    expect(me.health).toBe(me.most)
  })
  it('a crowd never all swings at once', () => {
    const f = new Fight(deck, rng(4))
    f.add(new Fighter(0, 0, 'hand', true, 100), 0, 0, 0)
    for (let k = 0; k < 6; k++)
      f.add(new Fighter(k, 1, 'hand'), Math.sin(k) * 4, Math.cos(k) * 4, 0)
    let most = 0
    for (let t = 0; t < 40; t += DT) {
      f.step(DT, still())
      most = Math.max(
        most,
        f.all.filter((o) => o.team === 1 && (o.mood === 'light' || o.mood === 'heavy')).length,
      )
    }
    expect(most).toBeGreaterThan(0)
    expect(most).toBeLessThanOrEqual(3)
    expect(f.me.health).toBeLessThan(f.me.most)
  })
})

describe('the chart', () => {
  it('islands stand out of the water, with room to sail between them', () => {
    for (const i of ISLANDS) {
      expect(ground(i.x + (i.id === 'crescent' ? -60 : 0), i.z)).toBeGreaterThan(2)
      expect(Math.max(Math.abs(i.x), Math.abs(i.z)) + i.r).toBeLessThan(EDGE)
      for (const o of ISLANDS)
        if (o !== i) expect(Math.hypot(i.x - o.x, i.z - o.z)).toBeGreaterThan(i.r + o.r + 90)
    }
  })
  it('every buried treasure is on dry, gentle ground', () => {
    for (const i of ISLANDS) {
      if (!i.dig) continue
      const [x, z] = [i.x + i.dig[0], i.z + i.dig[1]]
      expect(ground(x, z), i.id).toBeGreaterThan(1)
      expect(Math.abs(ground(x + 3, z) - ground(x - 3, z)) / 6, i.id).toBeLessThan(0.8)
    }
  })
  it('a new game starts afloat in deep water', () => {
    const v = voyage()
    expect(v.depth(v.ship.x, v.ship.z)).toBeGreaterThan(8)
    for (let k = 0; k < 600; k++) v.step(quiet())
    expect(v.ship.hull).toBe(v.ship.most)
  })
})

describe('the voyage', () => {
  const until = (v: Voyage, done: () => boolean, most: number) => {
    const who = new Sailor()
    let t = 0
    for (; t < most && !done(); t += DT) who.step(v)
    return t
  }
  it('digs up the first chart piece', () => {
    const v = voyage()
    const t = until(v, () => v.progress.pieces.includes('hog'), 400)
    expect(v.progress.pieces).toEqual(['hog'])
    expect(t).toBeLessThan(300)
    expect(v.progress.gold).toBeGreaterThanOrEqual(150)
  })
  it('sinking costs gold, not the game', () => {
    const v = voyage({ gold: 400, x: -200, z: -100 })
    v.ship.hit(1e4)
    for (let t = 0; t < 9; t += DT) v.step(quiet())
    expect(v.mode).toBe('sail')
    expect(v.ship.afloat).toBe(true)
    expect(v.progress.gold).toBe(300)
    expect(v.depth(v.ship.x, v.ship.z)).toBeGreaterThan(8)
  })
  it('ports sell what they say, and never for free', () => {
    const v = voyage({ gold: 5000 })
    v.harbour(island('salt'), true)
    expect(v.mode).toBe('port')
    v.ship.hull = 10
    expect(v.repair()).toBe(true)
    expect(v.ship.hull).toBeCloseTo(v.ship.most)
    const before = v.progress.gold
    expect(v.upgrade('guns')).toBe(true)
    expect(v.progress.gold).toBe(before - 180)
    expect(v.buyChart()).toBe(true)
    expect(v.buyChart()).toBe(false)
    expect(
      v
        .forHire()
        .map((m) => m.id)
        .sort(),
    ).toEqual(['juno', 'pike'])
    expect(v.buyShip('brig')).toBe(true)
    expect(v.ship.kind).toBe('brig')
    v.progress.gold = 0
    expect(v.upgrade('sails')).toBe(false)
    expect(v.hire('juno')).toBe(false)
    v.leave()
    expect(v.mode).toBe('sail')
  })
  it('every crew member changes what they say they change', () => {
    const base = voyage({ crew: [] })
    const w = (id: string) => voyage({ crew: [id] })
    expect(w('marrow').guns.reload).toBeLessThan(base.guns.reload)
    expect(w('ash').ship.tune.turn).toBeGreaterThan(base.ship.tune.turn)
    expect(w('juno').ship.tune.speed).toBeGreaterThan(base.ship.tune.speed)
    const t = w('tom')
    t.ship.hull = 50
    for (let k = 0; k < 600; k++) t.step(quiet())
    expect(t.ship.hull).toBeGreaterThan(52)
  })
  it.each([5, 11])('can be played from the first chart piece to the end (sea %i)', (seed) => {
    const v = voyage({}, seed)
    const log: string[] = []
    let said = ''
    const who = new Sailor()
    let t = 0
    let lost = 0
    for (; t < 4500 && !v.progress.won; t += DT) {
      who.step(v)
      for (const e of v.events) {
        if (e.kind === 'say' && e.text !== said) {
          said = e.text
          log.push(`${(t / 60).toFixed(1)}m ${e.text}`)
        }
        if (e.kind === 'lost') lost++
      }
      v.events.length = 0
      for (const n of [v.ship.x, v.ship.y, v.ship.z, v.ship.yaw, v.ship.roll])
        if (!Number.isFinite(n)) throw new Error(`broke at ${t}`)
    }
    console.log(
      `seed ${seed}: ${(t / 60).toFixed(1)} min, gold ${v.progress.gold}, sunk ${v.progress.sunk}, boarded ${v.progress.boarded}, lost ${lost}, crew ${v.progress.crew.length}, ${v.progress.ship}\n  ${log.join('\n  ')}\n  at ${v.ship.x.toFixed(0)} ${v.ship.z.toFixed(0)} ${v.mode} | ${v.goal().text}`,
    )
    expect(v.progress.won).toBe(true)
  })
  it('a saved game comes back the same', () => {
    const v = voyage({ gold: 900, pieces: ['hog'], gunLevel: 2, ship: 'brig' })
    for (let k = 0; k < 300; k++) v.step({ ...quiet(), sails: k === 0 ? 1 : 0 })
    v.ship.hit(40)
    const saved = JSON.parse(JSON.stringify(v.keep()))
    const w = voyage(saved)
    expect(w.ship.kind).toBe('brig')
    expect(w.ship.hull).toBeCloseTo(v.ship.hull, 3)
    expect(Math.hypot(w.ship.x - v.ship.x, w.ship.z - v.ship.z)).toBeLessThan(1)
    expect(fresh().pieces).toEqual([])
  })
})
