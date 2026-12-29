import type { QualityName } from '../../engine/stage'
import { LEVELS, type Level, MODES, type Mode } from './sim/chase'
import { CITY_IDS, type CityId } from './sim/city'

export interface Settings {
  volume: number
  muted: boolean
  quality: QualityName
  shake: boolean
  /** How fast the view follows the mouse, 1 is normal */
  look: number
  flip: boolean
}
export interface Pick {
  city: CityId
  mode: Mode
  level: Level
  who: number
}
/** Best run for one city and way of playing */
export interface Best {
  score: number
  /** Seconds, 0 if never finished */
  time: number
}
export interface Save {
  settings: Settings
  pick: Pick
  best: Record<string, Best>
}
const KEY = 'skrrt'
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, lo: number, hi: number, or: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or
const one = <T>(v: unknown, from: readonly T[], or: T) => from.find((k) => k === v) ?? or

export const slot = (p: Pick) => `${p.city}-${p.mode}-${p.level}`
/** Takes only what makes sense from storage. */
export function clean(raw: unknown): Save {
  const o = isObject(raw) ? raw : {}
  const s = isObject(o.settings) ? o.settings : {}
  const p = isObject(o.pick) ? o.pick : {}
  const best: Record<string, Best> = {}
  if (isObject(o.best))
    for (const city of CITY_IDS)
      for (const mode of MODES)
        for (const level of LEVELS) {
          const k = slot({ city, mode, level, who: 0 })
          const b = o.best[k]
          if (isObject(b))
            best[k] = { score: Math.round(num(b.score, 0, 1e7, 0)), time: num(b.time, 0, 1e5, 0) }
        }
  return {
    settings: {
      volume: num(s.volume, 0, 1, 0.7),
      muted: s.muted === true,
      quality: one<QualityName>(s.quality, ['auto', 'High', 'Medium', 'Low'], 'auto'),
      shake: s.shake !== false,
      look: num(s.look, 0.3, 2.5, 1),
      flip: s.flip === true,
    },
    pick: {
      city: one(p.city, CITY_IDS, 'delhi'),
      mode: one(p.mode, MODES, 'stick'),
      level: one(p.level, LEVELS, 'Normal'),
      who: Math.round(num(p.who, 0, 5, 0)),
    },
    best,
  }
}
export function load(): Save {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY) ?? '{}'))
  } catch {
    return clean({})
  }
}
export function write(s: Save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Storage is blocked: this visit is simply not remembered.
  }
}
