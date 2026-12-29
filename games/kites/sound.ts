import { clamp } from '../../engine/core/math'
import type { Settings } from './save'
import type { PlaceId } from './sim/festival'

const _ = null
type Row = readonly (number | null)[]
/** Tunes made up for these festivals: steps from the root */
const BANDS: Record<PlaceId, { bpm: number; root: number; lead: Row; low: Row }> = {
  // Two big drums and a reed pipe
  jaipur: {
    bpm: 118,
    root: 196,
    lead: [
      0,
      _,
      2,
      4,
      _,
      4,
      7,
      _,
      9,
      _,
      7,
      4,
      2,
      _,
      4,
      _,
      7,
      _,
      9,
      12,
      _,
      9,
      7,
      _,
      4,
      7,
      4,
      2,
      0,
      _,
      _,
      _,
    ],
    low: [0, _, _, 0, _, 0, _, _, 0, _, _, 0, 0, _, 0, _],
  },
  // A long zither, few notes, much air
  weifang: {
    bpm: 66,
    root: 220,
    lead: [
      0,
      _,
      _,
      3,
      5,
      _,
      _,
      _,
      7,
      _,
      10,
      _,
      7,
      _,
      5,
      _,
      3,
      _,
      _,
      5,
      0,
      _,
      _,
      _,
      12,
      _,
      10,
      _,
      7,
      _,
      _,
      _,
    ],
    low: [0, _, _, _, _, _, _, _, 7, _, _, _, _, _, _, _],
  },
  // Bronze bars that interlock
  bali: {
    bpm: 126,
    root: 233,
    lead: [
      0, 1, 5, 1, 7, 5, 8, 7, 5, 7, 1, 5, 0, 1, 0, 5, 12, 8, 7, 8, 5, 7, 5, 1, 7, 8, 5, 7, 1, 5, 0,
      1,
    ],
    low: [0, _, _, _, 7, _, _, _, 5, _, _, _, 7, _, _, _],
  },
}

/** Wind, the hum of the line, a crowd and a band. Everything is made here; there are no sound files. */
export class Sound {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private tune!: GainNode
  private noise!: AudioBuffer
  private wind!: { g: GainNode; f: BiquadFilterNode }
  private crowd!: { g: GainNode; f: BiquadFilterNode }
  private hum!: { g: GainNode; o: OscillatorNode; p: OscillatorNode }
  private next = 0
  private step = 0
  private rub = 0
  private place: PlaceId = 'jaipur'
  private readonly s: Settings

  constructor(s: Settings) {
    this.s = s
  }
  sleep(quiet: boolean) {
    if (quiet) void this.ctx?.suspend()
    else void this.ctx?.resume()
  }
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    try {
      this.ctx = new AudioContext()
    } catch {
      return
    }
    const c = this.ctx
    const limit = c.createDynamicsCompressor()
    limit.threshold.value = -14
    limit.connect(c.destination)
    this.master = c.createGain()
    this.master.gain.value = 0
    this.master.connect(limit)
    this.tune = c.createGain()
    this.tune.gain.value = 0
    this.tune.connect(this.master)
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const loop = (f: number, q: number) => {
      const s = c.createBufferSource()
      s.buffer = this.noise
      s.loop = true
      const b = c.createBiquadFilter()
      b.type = 'bandpass'
      b.frequency.value = f
      b.Q.value = q
      const g = c.createGain()
      g.gain.value = 0
      s.connect(b).connect(g).connect(this.master)
      s.start(0, Math.random())
      return { g, f: b }
    }
    this.wind = loop(420, 0.6)
    this.crowd = loop(820, 0.9)
    const g = c.createGain()
    g.gain.value = 0
    const o = c.createOscillator()
    const p = c.createOscillator()
    o.type = 'triangle'
    p.type = 'sine'
    o.connect(g)
    p.connect(g)
    g.connect(this.master)
    o.start()
    p.start()
    this.hum = { g, o, p }
    this.volume()
  }
  volume() {
    if (!this.ctx) return
    const v = this.s.muted ? 0 : this.s.volume
    this.master.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.04)
  }
  go(id: PlaceId) {
    this.place = id
    this.step = 0
  }
  private get on() {
    return this.ctx?.state === 'running'
  }
  private tone(
    f: number,
    level: number,
    long: number,
    type: OscillatorType,
    when = 0,
    out: AudioNode = this.master,
    to = f,
  ) {
    if (!this.on) return
    const c = this.ctx!
    const t = c.currentTime + when
    const o = c.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(f, t)
    if (to !== f) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + long)
    const g = c.createGain()
    g.gain.setValueAtTime(1e-4, t)
    g.gain.exponentialRampToValueAtTime(level, t + 0.008)
    g.gain.exponentialRampToValueAtTime(1e-4, t + long)
    o.connect(g).connect(out)
    o.start(t)
    o.stop(t + long + 0.02)
  }
  private puff(
    f: number,
    q: number,
    level: number,
    long: number,
    when = 0,
    out: AudioNode = this.master,
  ) {
    if (!this.on) return
    const c = this.ctx!
    const t = c.currentTime + when
    const s = c.createBufferSource()
    s.buffer = this.noise
    const b = c.createBiquadFilter()
    b.type = 'bandpass'
    b.frequency.value = f
    b.Q.value = q
    const g = c.createGain()
    g.gain.setValueAtTime(level, t)
    g.gain.exponentialRampToValueAtTime(1e-4, t + long)
    s.connect(b).connect(g).connect(out)
    s.start(t, Math.random() * 1.5, long + 0.05)
  }

  update(
    dt: number,
    o: {
      playing: boolean
      gust: number
      tight: number
      line: number
      big: boolean
      clash: boolean
      reel: number
    },
  ) {
    if (!this.on) return
    const t = this.ctx!.currentTime
    this.wind.g.gain.setTargetAtTime(0.05 + clamp(o.gust - 0.7, 0, 1) * 0.12, t, 0.2)
    this.wind.f.frequency.setTargetAtTime(300 + o.gust * 260, t, 0.3)
    this.crowd.g.gain.setTargetAtTime(this.place === 'weifang' ? 0.012 : 0.022, t, 0.5)
    // A tight line sings, a long one lower; giants growl.
    const f = (o.big ? 62 : 190) + (o.tight * (o.big ? 90 : 420)) / (1 + o.line * 0.006)
    this.hum.o.frequency.setTargetAtTime(f, t, 0.08)
    this.hum.p.frequency.setTargetAtTime(f * 2.01, t, 0.08)
    this.hum.g.gain.setTargetAtTime(
      o.playing ? clamp(o.tight - 0.12, 0, 1) * (o.big ? 0.16 : 0.055) : 0,
      t,
      0.1,
    )
    this.tune.gain.setTargetAtTime(o.playing ? 0.26 : 0.32, t, 0.4)
    this.rub -= dt
    if (o.clash && this.rub < 0) {
      this.rub = 0.05
      this.puff(2600 + Math.random() * 1500, 6, 0.12 + Math.min(0.2, Math.abs(o.reel) * 0.03), 0.06)
    }
    this.band()
  }
  private band() {
    const c = this.ctx!
    const b = BANDS[this.place]
    const beat = 60 / b.bpm / 4
    if (this.next < c.currentTime) this.next = c.currentTime + 0.05
    while (this.next < c.currentTime + 0.14) {
      const w = this.next - c.currentTime
      const s = this.step % 16
      const n = b.lead[this.step % 32]
      const low = b.low[s]
      const f = (k: number) => b.root * 2 ** (k / 12)
      const out = this.tune
      const rest = Math.floor(this.step / 32) % 4 === 3
      if (this.place === 'jaipur') {
        if (low !== null) this.tone(105, 0.5, 0.2, 'sine', w, out, 58)
        if ([2, 6, 7, 10, 14].includes(s)) this.tone(260, 0.24, 0.09, 'sine', w, out, 210)
        if (s % 2 === 0) this.puff(3200, 4, 0.05, 0.04, w, out)
        if (n !== null && !rest) {
          this.tone(f(n) * 2, 0.075, beat * 2.6, 'sawtooth', w, out)
          this.tone(f(n) * 2.012, 0.05, beat * 2.6, 'square', w, out)
        }
      } else if (this.place === 'weifang') {
        if (n !== null) {
          this.tone(f(n) * 1.02, 0.2, 1.7, 'triangle', w, out, f(n))
          this.tone(f(n) * 2, 0.07, 0.8, 'sine', w, out)
        }
        if (low !== null) this.tone(f(low) / 2, 0.16, 2.6, 'triangle', w, out)
      } else {
        // Two bars a hair apart make bronze shimmer.
        if (n !== null && !(rest && s % 2))
          for (const [m, l] of [
            [2, 0.1],
            [2.022, 0.09],
            [5.43, 0.025],
          ])
            this.tone(f(n) * m, l, 0.4, 'sine', w, out)
        if (low !== null)
          for (const [m, l] of [
            [0.5, 0.26],
            [0.507, 0.2],
          ])
            this.tone(f(low) * m, l, 1.6, 'sine', w, out)
        if (s % 4 === 2) this.tone(170, 0.2, 0.1, 'sine', w, out, 120)
      }
      this.step++
      this.next += beat
    }
  }
  click() {
    this.puff(2400, 2, 0.1, 0.03)
  }
  private cheer(level: number, long: number) {
    for (let k = 0; k < 7; k++)
      this.puff(
        600 + Math.random() * 900,
        2.2,
        level * (0.5 + Math.random() * 0.5),
        long,
        Math.random() * 0.25,
      )
  }
  cut(mine: boolean) {
    this.puff(3800, 2, 0.4, 0.08)
    this.tone(mine ? 880 : 420, 0.2, 0.4, 'triangle', 0, this.master, mine ? 1500 : 130)
    if (mine) this.cheer(0.32, 1.1)
  }
  good(n = 0) {
    const f = 587 * 2 ** ([0, 2, 5, 7, 9, 12][n % 6] / 12)
    this.tone(f, 0.16, 0.5, 'triangle')
    this.tone(f * 1.5, 0.08, 0.6, 'sine', 0.06)
  }
  figure() {
    for (const [k, n] of [0, 4, 7, 12].entries())
      this.tone(587 * 2 ** (n / 12), 0.14, 0.5, 'triangle', k * 0.08)
    this.cheer(0.24, 0.9)
  }
  thud() {
    this.puff(160, 1, 0.6, 0.2)
    this.tone(90, 0.3, 0.2, 'sine', 0, this.master, 45)
  }
  snap() {
    this.puff(3000, 1.5, 0.6, 0.12)
    this.tone(700, 0.25, 0.3, 'sawtooth', 0, this.master, 90)
  }
  end(medal: number) {
    ;(medal ? [0, 4, 7, 12, 16] : [4, 2, 0]).forEach((k, i) => {
      this.tone(440 * 2 ** (k / 12), 0.17, 0.4, 'triangle', i * 0.13)
    })
    if (medal) this.cheer(0.36, 1.8)
  }
}
