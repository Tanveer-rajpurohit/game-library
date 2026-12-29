import { clamp } from '../../engine/core/math'
import type { Settings } from './save'

interface Hiss {
  set(f: number, q: number, level: number, t: number): void
}
type Wave = OscillatorType
/** Notes of a minor tune, as steps from A. Fiddle over a slow drum: played by the game itself. */
const TUNE = [0, 3, 7, 12, 10, 7, 8, 7, 5, 3, 5, 7, 0, -2, 0, 3, 5, 7, 10, 8, 7, 5, 3, 2]

/** Sea, wind, guns, steel and a shanty. Everything is made here; there are no sound files. */
export class Sound {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private noise!: AudioBuffer
  private sea!: Hiss
  private wash!: Hiss
  private wind!: Hiss
  private rain!: Hiss
  private creak = 2
  private gull = 3
  private beat = 0
  private bar = 0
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
    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    this.sea = this.hiss('lowpass')
    this.wash = this.hiss('bandpass')
    this.wind = this.hiss('bandpass')
    this.rain = this.hiss('highpass')
    this.volume()
  }
  private hiss(type: BiquadFilterType): Hiss {
    const c = this.ctx!
    const s = c.createBufferSource()
    s.buffer = this.noise
    s.loop = true
    const b = c.createBiquadFilter()
    b.type = type
    const g = c.createGain()
    g.gain.value = 0
    s.connect(b).connect(g).connect(this.master)
    s.start(0, Math.random() * 2)
    return {
      set(f, q, level, t) {
        b.frequency.setTargetAtTime(f, t, 0.12)
        b.Q.setTargetAtTime(q, t, 0.12)
        g.gain.setTargetAtTime(level, t, 0.15)
      },
    }
  }
  volume() {
    if (!this.ctx) return
    const v = this.s.muted ? 0 : this.s.volume
    this.master.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.04)
  }
  private get on() {
    return this.ctx?.state === 'running'
  }

  /** speed 0 to 1, storm 0 to 1, danger: is somebody shooting? */
  update(
    dt: number,
    o: { on: boolean; speed: number; storm: number; danger: boolean; ashore: boolean },
  ) {
    const c = this.ctx
    if (!c || !this.on) return
    const t = c.currentTime
    const k = o.on ? 1 : 0.45
    const swell = 0.75 + 0.25 * Math.sin(t * 0.55)
    this.sea.set(
      190 + o.storm * 160 + 60 * swell,
      0.5,
      (o.ashore ? 0.2 : 0.34 + o.storm * 0.3) * swell * k,
      t,
    )
    this.wash.set(850 + o.speed * 700, 0.5, (o.ashore ? 0.05 * swell : o.speed * 0.17) * k, t)
    this.wind.set(420 + o.storm * 260 + Math.sin(t * 0.9) * 90, 1.1, (0.035 + o.storm * 0.2) * k, t)
    this.rain.set(4300, 0.3, o.storm * 0.12 * k, t)
    this.creak -= dt
    if (this.creak < 0 && !o.ashore) {
      this.creak = 2 + Math.random() * 5
      this.groan(70 + Math.random() * 50, 0.5 + Math.random() * 0.6, 0.05)
    }
    this.gull -= dt
    if (this.gull < 0) {
      this.gull = 5 + Math.random() * 10
      if (o.storm < 0.3)
        for (let q = 0; q < 3; q++)
          this.tone(1500 - q * 90, 950 - q * 60, 0.24, 0.014, q * 0.3, 'sawtooth')
      else if (Math.random() < 0.6) this.thunder()
    }
    this.beat -= dt
    if (this.beat < 0) {
      this.beat += o.danger ? 0.21 : 0.33
      this.play(o.danger)
    }
  }
  private play(danger: boolean) {
    const k = this.bar++
    const step = k % 24
    const root = [0, 0, -4, -5][Math.floor(k / 48) % 4]
    const f = (n: number) => 220 * 2 ** ((n + root) / 12)
    // Drum on the strong beats, a drone under everything, and the tune with holes in it
    if (step % 6 === 0) this.burst(150, 45, 0.24, danger ? 0.34 : 0.13)
    if (danger && step % 6 === 3) this.burst(420, 160, 0.1, 0.14)
    if (step === 0) for (const n of [-12, -5]) this.string(f(n), 24 * (danger ? 0.21 : 0.33), 0.018)
    const rest = (Math.floor(k / 24) * 7 + step * 5) % 11 > (danger ? 8 : 6)
    if (!rest)
      this.string(f(TUNE[step] + (Math.floor(k / 96) % 2 ? 12 : 0)), 0.36, danger ? 0.034 : 0.026)
  }
  private string(f: number, len: number, level: number) {
    const c = this.ctx!
    const t = c.currentTime
    const o = c.createOscillator()
    const v = c.createOscillator()
    const d = c.createGain()
    const b = c.createBiquadFilter()
    const g = c.createGain()
    o.type = 'sawtooth'
    o.frequency.value = f
    v.frequency.value = 5.6
    d.gain.value = f * 0.007
    b.type = 'lowpass'
    b.frequency.value = Math.min(3200, f * 5)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(level, t + 0.05)
    g.gain.setValueAtTime(level, t + len * 0.7)
    g.gain.linearRampToValueAtTime(0, t + len)
    v.connect(d).connect(o.frequency)
    o.connect(b).connect(g).connect(this.master)
    for (const n of [o, v]) {
      n.start(t)
      n.stop(t + len + 0.05)
    }
  }
  private tone(
    from: number,
    to: number,
    len: number,
    level: number,
    wait = 0,
    type: Wave = 'triangle',
  ) {
    const c = this.ctx
    if (!c || !this.on) return
    const o = c.createOscillator()
    const g = c.createGain()
    const t = c.currentTime + wait
    o.type = type
    o.frequency.setValueAtTime(from, t)
    o.frequency.exponentialRampToValueAtTime(to, t + len)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(level, t + Math.min(0.012, len * 0.2))
    g.gain.exponentialRampToValueAtTime(0.0004, t + len)
    o.connect(g).connect(this.master)
    o.start(t)
    o.stop(t + len + 0.02)
  }
  private burst(
    from: number,
    to: number,
    len: number,
    level: number,
    type: BiquadFilterType = 'lowpass',
    wait = 0,
  ) {
    const c = this.ctx
    if (!c || !this.on || level < 0.002) return
    const s = c.createBufferSource()
    s.buffer = this.noise
    const b = c.createBiquadFilter()
    const t = c.currentTime + wait
    b.type = type
    b.frequency.setValueAtTime(from, t)
    b.frequency.exponentialRampToValueAtTime(to, t + len)
    const g = c.createGain()
    g.gain.setValueAtTime(level, t)
    g.gain.exponentialRampToValueAtTime(0.0004, t + len)
    s.connect(b).connect(g).connect(this.master)
    s.start(t, Math.random() * 2)
    s.stop(t + len)
  }
  private groan(f: number, len: number, level: number) {
    this.tone(f, f * 1.25, len, level, 0, 'sawtooth')
  }
  private thunder() {
    this.burst(900, 40, 2.8, 0.5)
    this.burst(260, 30, 2.6, 0.5, 'lowpass', 0.25)
  }
  /** near: 1 beside you, 0 out of earshot */
  gun(near: number) {
    this.burst(2600, 60, 0.75, 0.85 * near)
    this.tone(120, 32, 0.45, 0.5 * near, 0, 'sine')
  }
  splash(near: number) {
    this.burst(2200, 500, 0.7, 0.2 * near, 'bandpass', 0.02)
  }
  crack(near: number) {
    this.burst(3400, 300, 0.22, 0.6 * near)
    this.burst(900, 90, 0.5, 0.5 * near, 'lowpass', 0.02)
  }
  tear(near: number) {
    this.burst(1400, 5200, 0.35, 0.28 * near, 'bandpass')
  }
  blow(how: string, near: number, heavy: boolean) {
    if (how === 'hit') {
      this.burst(heavy ? 700 : 1100, 110, 0.18, 0.5 * near)
      this.burst(5200, 2600, 0.09, 0.14 * near, 'highpass')
    } else if (how === 'out') this.tone(420, 160, 0.4, 0.09 * near, 0, 'sawtooth')
    else {
      // Steel on steel, brighter when turned aside
      const f = how === 'parry' ? 2900 : 2050
      for (const m of [1, 1.51, 2.33])
        this.tone(f * m, f * m * 0.985, how === 'parry' ? 0.6 : 0.26, (0.075 * near) / m, 0, 'sine')
      this.burst(7000, 3000, 0.05, 0.2 * near, 'highpass')
    }
  }
  swing = () => this.burst(500, 2400, 0.14, 0.1, 'bandpass')
  step = (wood: boolean) => this.burst(wood ? 520 : 1500, wood ? 120 : 500, 0.07, wood ? 0.1 : 0.05)
  dig = () => this.burst(1900, 380, 0.2, 0.16, 'bandpass')
  coins = () => {
    for (let k = 0; k < 7; k++)
      this.tone(
        2300 + Math.random() * 2600,
        2200 + Math.random() * 1500,
        0.12,
        0.05,
        k * 0.055 + Math.random() * 0.03,
        'sine',
      )
  }
  good = () => {
    ;[0, 4, 7, 12].forEach((n, k) => {
      this.tone(440 * 2 ** (n / 12), 440 * 2 ** (n / 12), 0.4, 0.08, k * 0.11)
    })
  }
  bad = () => {
    ;[0, -3, -7].forEach((n, k) => {
      this.tone(330 * 2 ** (n / 12), 320 * 2 ** (n / 12), 0.5, 0.09, k * 0.2)
    })
  }
  click = () => this.tone(520, 560, 0.05, 0.08)
  bell = () => {
    for (const m of [1, 2.4, 3.9]) this.tone(620 * m, 618 * m, 1.6, 0.08 / m, 0, 'sine')
  }
  near = (x: number, z: number, ex: number, ez: number, reach = 420) =>
    clamp(1 - Math.hypot(x - ex, z - ez) / reach, 0, 1) ** 1.4
}
