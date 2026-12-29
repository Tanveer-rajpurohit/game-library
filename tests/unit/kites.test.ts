import { describe, expect, it } from 'vitest'
import { clean } from '../../games/kites/save'
import { Festival, LEVELS, PLACE_IDS, PLACES, Player } from '../../games/kites/sim/festival'
import {
  BUILDS,
  DT,
  type Hands,
  type Kind,
  Kite,
  meet,
  rest,
  v3,
  Wind,
} from '../../games/kites/sim/kite'
import { Pilot, sky } from '../../games/kites/sim/pilot'

const KINDS = Object.keys(BUILDS) as Kind[]
const windOf = (k: Kind) => (k === 'bebean' || k === 'janggan' ? 9.2 : 7.5)
const up = (kind: Kind, secs: number, wind = new Wind(windOf(kind), 0.2), line = 50) => {
  const k = new Kite(kind, v3(0, 10, 0))
  const p = new Pilot(1)
  k.ready(wind)
  for (let t = 0; t < secs; t += DT) {
    wind.time += DT
    k.step(p.step(k, wind, 0, 0.8, line, DT), wind)
  }
  return { k, wind }
}
const fly = (k: Kite, wind: Wind, secs: number, h: Partial<Hands>) => {
  for (let t = 0; t < secs; t += DT) {
    wind.time += DT
    k.step({ ...rest(), ...h }, wind)
  }
}

describe('a kite', () => {
  it.each(KINDS)('%s takes off, climbs and stays up', (kind) => {
    const { k, wind } = up(kind, 25)
    expect(k.state).toBe('fly')
    expect(sky(k.hand, k.p, wind.to).up).toBeGreaterThan(0.5)
    expect(k.line).toBeGreaterThan(28)
  })
  it('never gets further away than its line is long', () => {
    const { k, wind } = up('patang', 15)
    for (let t = 0; t < 10; t += DT) {
      k.step(
        { ...rest(), pull: t % 2 < 1 ? 1 : 0, give: t % 2 < 1 ? 0 : 1, lean: Math.sin(t) },
        wind,
      )
      expect(Math.hypot(k.p.x - k.hand.x, k.p.y - k.hand.y, k.p.z - k.hand.z)).toBeLessThan(
        k.line + 0.05,
      )
    }
  })
  it('spins on a loose line and flies straight on a tight one', () => {
    const a = up('patang', 14)
    const nose = a.k.nose
    fly(a.k, a.wind, 0.45, { give: 1, lean: 1 })
    expect(Math.abs(a.k.nose - nose)).toBeGreaterThan(0.6)
    const b = up('patang', 14)
    b.k.nose = 0.9
    b.k.turn = 0
    const side = sky(b.k.hand, b.k.p, 0).side
    fly(b.k, b.wind, 1, { pull: 1 })
    // Nose to the left, so it goes left.
    expect(sky(b.k.hand, b.k.p, 0).side).toBeGreaterThan(side + 0.05)
  })
  it('leaning the hand left turns the nose left, right turns it right', () => {
    for (const s of [-1, 1]) {
      const { k, wind } = up('swallow', 16)
      const was = k.nose
      fly(k, wind, 0.4, { give: 0.4, lean: s })
      expect(Math.sign(k.nose - was)).toBe(s)
    }
  })
  it('snaps when it is held too hard for too long, and not from one gust', () => {
    const { k, wind } = up('patang', 15)
    k.pull = k.build.strong * 1.3
    k.step(rest(), wind)
    expect(k.state).toBe('fly')
    const storm = new Wind(26, 0)
    fly(k, storm, 6, { pull: 1 })
    expect(['snapped', 'down']).toContain(k.state)
  })
  it('a cut kite drifts down and away', () => {
    const { k, wind } = up('patang', 18)
    k.life = 0
    const z = k.p.z
    fly(k, wind, 1, {})
    expect(k.state).toBe('cut')
    fly(k, wind, 25, {})
    expect(k.p.z).toBeGreaterThan(z + 8)
    expect(k.p.y).toBeLessThan(2)
  })
  it('knows where two lines cross', () => {
    const w = new Wind(6, 0)
    const [a, b] = [new Kite('patang', v3(-10, 0, 0)), new Kite('patang', v3(10, 0, 0))]
    a.ready(w)
    b.ready(w)
    Object.assign(a.p, v3(10, 20, 20))
    Object.assign(b.p, v3(-10, 20, 20))
    expect(meet(a, b).gap).toBeLessThan(0.01)
    Object.assign(b.p, v3(30, 20, 20))
    expect(meet(a, b).gap).toBeGreaterThan(5)
  })
})

describe('the festivals', () => {
  const play = (
    id: (typeof PLACE_IDS)[number],
    kind: Kind,
    level: (typeof LEVELS)[number],
    seed: number,
    hands?: Hands,
  ) => {
    const f = new Festival(id, 'contest', level, kind, seed)
    const p = new Player(1)
    for (let t = 0; f.phase === 'fly' && t < 400; t += DT)
      f.step(hands && f.me.flying && (id !== 'jaipur' || f.me.line > 45) ? hands : p.step(f))
    return f
  }
  for (const id of PLACE_IDS)
    for (const kind of PLACES[id].kites)
      it(`${id} with a ${kind}: a good flyer wins something, on every level`, () => {
        for (const level of LEVELS) {
          let best = 0
          for (const seed of [1, 2]) {
            const f = play(id, kind, level, seed)
            expect(f.phase).toBe('over')
            best = Math.max(best, f.medal)
          }
          expect(best, level).toBeGreaterThan(0)
        }
      })
  it('doing nothing wins nothing', () => {
    for (const id of PLACE_IDS)
      expect(play(id, PLACES[id].kites[0], 'Fresh', 3, rest()).medal, id).toBe(0)
  })
  it('in Jaipur the others cut a kite that just hangs there', () => {
    let lost = 0
    for (const seed of [1, 2, 3]) lost += play('jaipur', 'patang', 'Wild', seed, rest()).losses
    expect(lost).toBeGreaterThan(0)
  })
  it('a line that holds still burns through first', () => {
    const f = new Festival('jaipur', 'contest', 'Fresh', 'patang', 1)
    f.rivals.length = 1
    const r = f.rivals[0].kite
    f.me.go('fly')
    // Two lines pressed together: theirs runs, mine does not.
    for (const k of [f.me, r]) k.pull = 6
    const mid = v3(-8, 30, 26)
    for (const k of [f.me, r])
      Object.assign(k.p, v3(mid.x * 2 - k.hand.x, mid.y * 2 - k.hand.y, mid.z * 2 - k.hand.z))
    f.me.line = r.line = 200
    f.clashes.push({ a: f.me, b: r, at: v3(), t: 0 })
    r.reel = -9
    f.me.reel = 0
    ;(f as unknown as { rub(): void }).rub()
    expect(f.me.life).toBeLessThan(r.life)
  })
  it('the crew in Bali runs out of breath and gets it back', () => {
    const f = new Festival('bali', 'free', 'Fresh', 'bebean', 1)
    for (let t = 0; t < 14; t += DT) f.step({ ...rest(), pull: 1 })
    expect(f.crew).toBeLessThan(0.35)
    for (let t = 0; t < 9; t += DT) f.step(rest())
    expect(f.crew).toBeGreaterThan(0.7)
  })
  it('is the same every time', () => {
    const [a, b] = [play('jaipur', 'patang', 'Fresh', 7), play('jaipur', 'patang', 'Fresh', 7)]
    expect(a.score).toBe(b.score)
    expect(a.me.p).toEqual(b.me.p)
  })
})

describe('what is stored', () => {
  it('takes only what makes sense', () => {
    const bad = clean({
      settings: { volume: -3, quality: 1 },
      pick: {
        place: 'moon',
        level: 'Storm',
        who: 99,
        kite: { bali: { kind: 'patang', paint: 40 }, weifang: { kind: 'dragon', paint: 9 } },
      },
      best: { 'bali-Fresh': { score: 1e99, medal: 12 }, other: 3 },
    })
    expect(bad.settings).toEqual({ volume: 0, muted: false, quality: 'auto' })
    expect(bad.pick).toMatchObject({ place: 'jaipur', level: 'Fresh', who: 5 })
    expect(bad.pick.kite.bali).toEqual({ kind: 'bebean', paint: 2 })
    expect(bad.pick.kite.weifang).toEqual({ kind: 'dragon', paint: 1 })
    expect(bad.best).toEqual({ 'bali-Fresh': { score: 1e6, medal: 3 } })
    expect(clean('nonsense').pick.place).toBe('jaipur')
  })
})
