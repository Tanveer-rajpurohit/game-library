import { clamp } from '../../engine/core/math'
import type { Settings } from './save'
import type { Ride } from './sim/ride'
import type { Moment } from './sim/rider'
import type { MapId } from './sim/roads'
import { VEHICLES } from './sim/traffic'

/** Wheels, wind, slides, horns, birds and rain. Everything is synthesised. */
export class Sound {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private noise!: AudioBuffer
  private wheels!: Hiss
  private low!: Hiss
  private wind!: Hiss
  private slide!: Hiss
  private rain!: Hiss
  private motor!: { o: OscillatorNode; p: OscillatorNode; g: GainNode; f: BiquadFilterNode }
  private bird = 0
  private readonly s: Settings

  constructor(s: Settings) {
    this.s = s
  }
  get running() {
    return this.ctx?.state === 'running'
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
    limit.threshold.value = -12
    limit.connect(c.destination)
    this.master = c.createGain()
    this.master.gain.value = 0
    this.master.connect(limit)
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    this.wheels = hiss(c, this.master, this.noise, 'bandpass')
    this.low = hiss(c, this.master, this.noise, 'lowpass')
    this.wind = hiss(c, this.master, this.noise, 'bandpass')
    this.slide = hiss(c, this.master, this.noise, 'bandpass')
    this.rain = hiss(c, this.master, this.noise, 'highpass')
    const o = c.createOscillator()
    const p = c.createOscillator()
    const f = c.createBiquadFilter()
    const g = c.createGain()
    o.type = 'sawtooth'
    p.type = 'square'
    f.type = 'lowpass'
    f.frequency.value = 340
    g.gain.value = 0
    o.connect(f)
    p.connect(f)
    f.connect(g).connect(this.master)
    o.start()
    p.start()
    this.motor = { o, p, g, f }
    this.volume()
  }
  volume() {
    if (!this.ctx) return
    const v = this.s.muted ? 0 : this.s.volume
    this.master.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.04)
  }

  update(on: boolean, ride: Ride, map: MapId, dt: number) {
    const c = this.ctx
    if (c?.state !== 'running') return
    const t = c.currentTime
    const r = ride.player.rider
    const k = on ? 1 : 0
    const fast = clamp(r.speed / 28, 0, 1)
    const roll = r.mood === 'air' || r.down ? 0 : k
    // Hard wheels on tarmac: a grain that climbs with speed over a deep rumble
    this.wheels.set(700 + fast * 2100, 0.7, roll * fast * (r.offRoad ? 0.3 : 0.17), t)
    this.low.set(110 + fast * 190, 0.8, roll * fast * 0.5, t)
    this.wind.set(
      320 + fast * 900 + Math.sin(t * 1.7) * 60,
      0.5,
      k * fast * fast * (0.34 - r.tuck * 0.1),
      t,
    )
    const deep = r.mood === 'slide' ? Math.abs(Math.sin(r.skew)) : 0
    this.slide.set(1500 + fast * 500, 1.6, k * deep * clamp(r.speed / 9, 0, 1) * 0.42, t)
    this.rain.set(5200, 0.3, 0, t)
    // The closest engine on the road
    let near = 0
    let size = 1
    let shift = 1
    for (const v of ride.traffic.vehicles) {
      const dx = v.x - r.x
      const dz = v.z - r.z
      const d = Math.hypot(dx, dz)
      const n = clamp(1 - d / 45, 0, 1)
      if (n > near) {
        near = n
        size = VEHICLES[v.kind].long
        const way = (v.up ? -1 : 1) * v.v
        shift = 1 + clamp(((r.speed - way) * (v.s > r.spot.s ? 1 : -1)) / 340, -0.12, 0.12)
      }
    }
    const f = (size > 3 ? 34 : size > 1.6 ? 58 : 76) * shift
    this.motor.o.frequency.setTargetAtTime(f, t, 0.05)
    this.motor.p.frequency.setTargetAtTime(f * 1.504, t, 0.05)
    this.motor.g.gain.setTargetAtTime(k * near * near * 0.34, t, 0.06)
    this.bird -= dt
    if (on && this.bird < 0 && (map === 'coast' || map === 'tokyo')) {
      this.bird = 1.2 + Math.random() * 4
      if (fast < 0.75) this.chirp()
    }
  }
  private chirp() {
    const n = 2 + Math.floor(Math.random() * 3)
    const f = 2300 + Math.random() * 1700
    for (let k = 0; k < n; k++) this.tone(f, f * (0.8 + Math.random() * 0.5), 0.07, 0.018, k * 0.11)
  }
  private tone(
    from: number,
    to: number,
    len: number,
    level: number,
    wait = 0,
    type: OscillatorType = 'sine',
  ) {
    const c = this.ctx
    if (c?.state !== 'running') return
    const o = c.createOscillator()
    const g = c.createGain()
    const t = c.currentTime + wait
    o.type = type
    o.frequency.setValueAtTime(from, t)
    o.frequency.exponentialRampToValueAtTime(to, t + len)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(level, t + Math.min(0.012, len * 0.2))
    g.gain.setValueAtTime(level, t + len * 0.7)
    g.gain.exponentialRampToValueAtTime(0.0005, t + len)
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
  ) {
    const c = this.ctx
    if (c?.state !== 'running') return
    const s = c.createBufferSource()
    s.buffer = this.noise
    const b = c.createBiquadFilter()
    b.type = type
    b.frequency.setValueAtTime(from, c.currentTime)
    b.frequency.exponentialRampToValueAtTime(to, c.currentTime + len)
    const g = c.createGain()
    g.gain.setValueAtTime(level, c.currentTime)
    g.gain.exponentialRampToValueAtTime(0.0005, c.currentTime + len)
    s.connect(b).connect(g).connect(this.master)
    s.start(0, Math.random())
    s.stop(c.currentTime + len)
  }
  moment(m: Moment, near: number, mine: boolean) {
    if (near < 0.05) return
    if (m.kind === 'jump') this.burst(2600, 500, 0.07, 0.5 * near)
    if (m.kind === 'land') {
      this.burst(900, 90, 0.16, 0.6 * near)
      this.burst(3200, 900, 0.05, 0.3 * near)
    }
    if (m.kind === 'push') this.burst(1600, 500, 0.14, 0.16 * near, 'bandpass')
    if (m.kind === 'fall') {
      this.burst(1500, 80, 0.5, 0.8 * near)
      this.burst(4200, 1200, 0.7, 0.22 * near, 'bandpass')
    }
    if (!mine) return
    if (m.kind === 'near') this.burst(500, 2600, 0.24, 0.3, 'bandpass')
    if (m.kind === 'trick') this.tone(660, 990, 0.12, 0.09, 0, 'triangle')
    if (m.kind === 'slide') this.tone(520, 620, 0.09, 0.06, 0, 'triangle')
  }
  /** Indian lorry horns play a little tune; rickshaws just honk. */
  horn(kind: string, near: number) {
    const l = 0.05 + near * 0.13
    if (kind === 'truck' || kind === 'bus') {
      const notes = kind === 'truck' ? [392, 494, 587, 494, 392] : [349, 440, 349, 440]
      notes.forEach((f, k) => {
        this.tone(f, f, 0.13, l, k * 0.13, 'sawtooth')
        this.tone(f * 1.26, f * 1.26, 0.13, l * 0.6, k * 0.13, 'square')
      })
    } else {
      const f = kind === 'auto' ? 520 : 415
      for (const w of [0, 0.19]) this.tone(f, f * 0.97, 0.14, l, w, 'square')
    }
  }
  count = (go: boolean) =>
    this.tone(go ? 880 : 440, go ? 880 : 440, go ? 0.6 : 0.18, 0.2, 0, 'triangle')
  click = () => this.tone(520, 560, 0.05, 0.08, 0, 'triangle')
}
interface Hiss {
  set(f: number, q: number, level: number, t: number): void
}
function hiss(c: AudioContext, to: AudioNode, noise: AudioBuffer, type: BiquadFilterType): Hiss {
  const s = c.createBufferSource()
  s.buffer = noise
  s.loop = true
  const b = c.createBiquadFilter()
  b.type = type
  const g = c.createGain()
  g.gain.value = 0
  s.connect(b).connect(g).connect(to)
  s.start(0, Math.random())
  return {
    set(f, q, level, t) {
      b.frequency.setTargetAtTime(f, t, 0.05)
      b.Q.setTargetAtTime(q, t, 0.05)
      g.gain.setTargetAtTime(level, t, 0.05)
    },
  }
}
