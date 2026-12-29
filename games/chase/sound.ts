import { clamp } from '../../engine/core/math'
import type { Settings } from './save'
import type { CityId } from './sim/city'
import type { Feat } from './sim/runner'

/** A tune for each town: steps from the root, speed, and who plays it. */
interface Band {
  bpm: number
  root: number
  bass: readonly (number | null)[]
  lead: readonly (number | null)[]
  wave: OscillatorType
  swing: number
}
const _ = null
const BANDS: Record<CityId, Band> = {
  // Hand drums and a plucked string over a drone
  delhi: {
    bpm: 132,
    root: 146.8,
    bass: [0, _, _, 0, _, _, 7, _, 0, _, _, 0, _, 5, _, 7],
    lead: [
      0,
      _,
      1,
      4,
      _,
      5,
      4,
      _,
      7,
      _,
      8,
      7,
      5,
      4,
      1,
      _,
      0,
      _,
      1,
      4,
      5,
      _,
      7,
      _,
      8,
      11,
      8,
      7,
      5,
      4,
      1,
      0,
    ],
    wave: 'sawtooth',
    swing: 0.12,
  },
  // Fast, dark and electric
  neon: {
    bpm: 164,
    root: 110,
    bass: [0, 0, 12, 0, 0, 12, 0, 0, 3, 3, 15, 3, -2, -2, 10, -2],
    lead: [
      _,
      _,
      12,
      _,
      15,
      _,
      10,
      _,
      _,
      _,
      12,
      _,
      7,
      _,
      10,
      _,
      _,
      _,
      12,
      _,
      15,
      _,
      19,
      _,
      17,
      _,
      15,
      _,
      12,
      10,
      _,
      _,
    ],
    wave: 'square',
    swing: 0,
  },
  // Sun, brass and a walking bass
  hill: {
    bpm: 108,
    root: 130.8,
    bass: [0, _, _, 7, _, _, 12, _, 5, _, _, 12, _, _, 7, _],
    lead: [
      4,
      _,
      _,
      7,
      _,
      _,
      9,
      _,
      7,
      _,
      4,
      _,
      _,
      _,
      _,
      _,
      5,
      _,
      _,
      9,
      _,
      _,
      12,
      _,
      11,
      _,
      7,
      _,
      _,
      _,
      4,
      2,
    ],
    wave: 'triangle',
    swing: 0.06,
  },
}

/** Feet, wind, whistles and a band for each town. Everything is made here; there are no sound files. */
export class Sound {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private tune!: GainNode
  private noise!: AudioBuffer
  private wind!: { g: GainNode; f: BiquadFilterNode }
  private rain!: GainNode
  private next = 0
  private step = 0
  private whistle = 0
  private city: CityId = 'delhi'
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
    const loop = (type: BiquadFilterType, f: number) => {
      const s = c.createBufferSource()
      s.buffer = this.noise
      s.loop = true
      const b = c.createBiquadFilter()
      b.type = type
      b.frequency.value = f
      const g = c.createGain()
      g.gain.value = 0
      s.connect(b).connect(g).connect(this.master)
      s.start()
      return { g, f: b }
    }
    this.wind = loop('bandpass', 500)
    this.rain = loop('highpass', 3800).g
    this.volume()
  }
  volume() {
    if (!this.ctx) return
    const v = this.s.muted ? 0 : this.s.volume
    this.master.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.04)
  }
  private get on() {
    return this.ctx?.state === 'running'
  }
  /** One short burst of noise */
  private puff(
    f: number,
    q: number,
    level: number,
    long: number,
    type: BiquadFilterType = 'bandpass',
    when = 0,
    to = this.master,
  ) {
    if (!this.on) return
    const c = this.ctx!
    const t = c.currentTime + when
    const s = c.createBufferSource()
    s.buffer = this.noise
    const b = c.createBiquadFilter()
    b.type = type
    b.frequency.value = f
    b.Q.value = q
    const g = c.createGain()
    g.gain.setValueAtTime(level, t)
    g.gain.exponentialRampToValueAtTime(1e-4, t + long)
    s.connect(b).connect(g).connect(to)
    s.start(t, Math.random() * 1.5, long + 0.05)
  }
  private tone(
    f: number,
    to: number,
    level: number,
    long: number,
    type: OscillatorType = 'sine',
    when = 0,
    out = this.master,
  ) {
    if (!this.on) return
    const c = this.ctx!
    const t = c.currentTime + when
    const o = c.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(f, t)
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + long)
    const g = c.createGain()
    g.gain.setValueAtTime(1e-4, t)
    g.gain.exponentialRampToValueAtTime(level, t + 0.008)
    g.gain.exponentialRampToValueAtTime(1e-4, t + long)
    o.connect(g).connect(out)
    o.start(t)
    o.stop(t + long + 0.02)
  }
  place(id: CityId) {
    this.city = id
    this.step = 0
  }

  /** heat: 0 nobody near, 1 a hand on the shoulder */
  update(
    dt: number,
    o: { on: boolean; speed: number; heat: number; zip: boolean; playing: boolean },
  ) {
    if (!this.on) return
    const c = this.ctx!
    const t = c.currentTime
    const w = o.on ? clamp((o.speed - 4) / 10, 0, 1) : 0
    this.wind.g.gain.setTargetAtTime(w * 0.16 + (o.zip ? 0.12 : 0), t, 0.12)
    this.wind.f.frequency.setTargetAtTime(420 + o.speed * 60 + (o.zip ? 900 : 0), t, 0.1)
    this.rain.gain.setTargetAtTime(this.city === 'neon' ? 0.035 : 0, t, 0.4)
    this.tune.gain.setTargetAtTime(o.playing ? 0.34 + o.heat * 0.18 : 0.2, t, 0.3)
    this.whistle -= dt
    if (o.on && o.heat > 0.35 && this.whistle < 0) {
      this.whistle = 2.4 - o.heat * 1.4 + Math.random()
      this.blow(0.1 + o.heat * 0.1)
    }
    this.band(o.heat)
  }
  /** A pea whistle, two short blasts */
  private blow(level: number) {
    for (const [w, l] of [
      [0, 0.16],
      [0.22, 0.34],
    ]) {
      const c = this.ctx!
      const t = c.currentTime + w
      const o = c.createOscillator()
      const m = c.createOscillator()
      const d = c.createGain()
      o.frequency.value = 2350
      m.frequency.value = 38
      d.gain.value = 170
      m.connect(d).connect(o.frequency)
      const g = c.createGain()
      g.gain.setValueAtTime(1e-4, t)
      g.gain.linearRampToValueAtTime(level * 0.5, t + 0.02)
      g.gain.setValueAtTime(level * 0.5, t + l - 0.04)
      g.gain.linearRampToValueAtTime(1e-4, t + l)
      o.connect(g).connect(this.master)
      for (const q of [o, m]) {
        q.start(t)
        q.stop(t + l + 0.02)
      }
    }
  }
  /** Plays a little ahead of time, so the beat never stumbles. */
  private band(heat: number) {
    const c = this.ctx!
    const b = BANDS[this.city]
    const beat = 60 / b.bpm / 4
    if (this.next < c.currentTime) this.next = c.currentTime + 0.05
    while (this.next < c.currentTime + 0.14) {
      const w = this.next - c.currentTime + (this.step % 2 ? beat * b.swing : 0)
      const s = this.step % 16
      const bass = b.bass[s]
      const note = b.lead[this.step % b.lead.length]
      const f = (n: number) => b.root * 2 ** (n / 12)
      const out = this.tune
      if (bass !== null)
        this.tone(
          f(bass) / 2,
          f(bass) / 2,
          0.42,
          beat * 2.2,
          this.city === 'neon' ? 'sawtooth' : 'triangle',
          w,
          out,
        )
      const rest = Math.floor(this.step / 64) % 4 === 3 && heat < 0.3
      if (note !== null && !rest) {
        this.tone(
          f(note) * 2,
          f(note) * 2,
          0.13,
          this.city === 'delhi' ? 0.34 : beat * 1.8,
          b.wave,
          w,
          out,
        )
        if (this.city === 'delhi')
          this.tone(f(note) * 2.01, f(note) * 2, 0.07, 0.5, 'triangle', w, out)
      }
      if (this.city === 'delhi') {
        // Two hand drums
        if ([0, 3, 6, 10, 12].includes(s))
          this.tone(s % 6 ? 190 : 120, s % 6 ? 160 : 70, 0.4, 0.17, 'sine', w, out)
        if ([2, 4, 7, 8, 11, 14, 15].includes(s)) this.puff(1900, 5, 0.2, 0.05, 'bandpass', w, out)
      } else {
        if (s % 4 === 0 && (this.city === 'neon' || s % 8 === 0))
          this.tone(150, 42, 0.6, 0.16, 'sine', w, out)
        if (s % 8 === 4) this.puff(1700, 0.8, 0.28, 0.13, 'bandpass', w, out)
        if (s % 2 === 0 || heat > 0.5)
          this.puff(8000, 1, s % 4 === 2 ? 0.12 : 0.06, 0.035, 'highpass', w, out)
      }
      this.step++
      this.next += beat
    }
  }

  feat(f: Feat, mine: boolean, far: number) {
    if (!this.on) return
    const k = (mine ? 1 : 0.5) * clamp(1.15 - far / 22, 0, 1)
    if (k < 0.03) return
    const n = 0.9 + Math.random() * 0.2
    if (f.kind === 'step')
      this.puff(240 * n, 1.2, 0.34 * k * clamp(f.size, 0.4, 1.1), 0.07, 'lowpass')
    if (f.kind === 'jump' || f.kind === 'leap') this.puff(900 * n, 0.8, 0.13 * k, 0.16)
    if (f.kind === 'land') {
      this.puff(190, 1, 0.7 * k * Math.min(1, f.size), 0.14, 'lowpass')
      this.tone(95, 45, 0.3 * k * Math.min(1, f.size), 0.12)
    }
    if (f.kind === 'roll')
      for (let i = 0; i < 3; i++) this.puff(330 - i * 50, 1, 0.42 * k, 0.12, 'lowpass', i * 0.1)
    if (f.kind === 'slide') this.puff(1500, 0.7, 0.2 * k, 0.5)
    if (f.kind === 'vault' || f.kind === 'climb') this.puff(520 * n, 1.4, 0.3 * k, 0.09)
    if (f.kind === 'wall')
      for (let i = 0; i < 3; i++) this.puff(420, 1.3, 0.3 * k, 0.06, 'bandpass', i * 0.11)
    if (f.kind === 'zip') this.tone(700, 1500, 0.07 * k, 0.5, 'sawtooth')
    if (f.kind === 'bounce') this.tone(140, 520, 0.36 * k, 0.28, 'triangle')
    if (f.kind === 'fall') {
      this.puff(130, 1, 0.9 * k, 0.24, 'lowpass')
      this.tone(80, 36, 0.4 * k, 0.24)
    }
  }
  click() {
    this.puff(2400, 2, 0.1, 0.03)
  }
  trick(n: number) {
    // Climbs with each move in the chain
    const f = 520 * 2 ** ([0, 2, 4, 7, 9, 12, 14, 16, 19][Math.min(8, n)] / 12)
    this.tone(f, f, 0.12, 0.13, 'triangle')
  }
  stick() {
    this.puff(3000, 1, 0.42, 0.07)
    for (const [k, n] of [0, 4, 7, 12].entries())
      this.tone(660 * 2 ** (n / 12), 660 * 2 ** (n / 12), 0.13, 0.22, 'triangle', 0.05 + k * 0.06)
  }
  tag() {
    this.tone(420, 110, 0.34, 0.5, 'sawtooth')
    this.puff(700, 0.8, 0.4, 0.2)
  }
  end(won: boolean) {
    const n = won ? [0, 4, 7, 12, 7, 12, 16] : [7, 5, 3, 0, -5]
    n.forEach((k, i) => {
      this.tone(
        392 * 2 ** (k / 12),
        392 * 2 ** (k / 12),
        0.18,
        0.3,
        'square',
        i * (won ? 0.11 : 0.18),
      )
    })
  }
}
