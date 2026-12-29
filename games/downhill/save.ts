import type { QualityName } from '../../engine/stage'
import type { Mode, Ride } from './sim/ride'
import { LEVELS, type Level } from './sim/rival'
import { MAP_IDS, type MapId } from './sim/roads'

export interface Settings {
  volume: number
  muted: boolean
  quality: QualityName
  shake: boolean
}
export interface Save {
  settings: Settings
  map: MapId
  who: number
  /** Places in the list of colours */
  helmet: number
  deck: number
  hat: number
  level: Level
  mode: Mode
  best: Record<string, { time: number; score: number }>
}
const PAINT = [0, 1, 2, 3, 4, 5, 6, 7, 8]
const KEY = 'no-brakes'
const fresh = (): Save => ({
  settings: { volume: 0.7, muted: false, quality: 'auto', shake: true },
  map: 'coast',
  who: 0,
  helmet: 0,
  deck: 1,
  hat: 0,
  level: 'Medium',
  mode: 'race',
  best: {},
})
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Takes only what makes sense from a stored save, and defaults for the rest. */
export function clean(raw: unknown): Save {
  const base = fresh()
  if (!isObject(raw)) return base
  const pick = <T>(v: unknown, list: readonly T[], or: T) => (list.includes(v as T) ? (v as T) : or)
  const s = isObject(raw.settings) ? raw.settings : {}
  const best: Save['best'] = {}
  for (const [k, v] of Object.entries(isObject(raw.best) ? raw.best : {})) {
    if (
      isObject(v) &&
      typeof v.time === 'number' &&
      v.time > 0 &&
      typeof v.score === 'number' &&
      v.score >= 0
    )
      best[k] = { time: v.time, score: v.score }
  }
  return {
    settings: {
      volume:
        typeof s.volume === 'number' && s.volume >= 0 && s.volume <= 1
          ? s.volume
          : base.settings.volume,
      muted: s.muted === true,
      quality: pick(s.quality, ['auto', 'High', 'Medium', 'Low'] as const, 'auto'),
      shake: s.shake !== false,
    },
    map: pick(raw.map, MAP_IDS, base.map),
    who: pick(raw.who, [0, 1, 2, 3, 4, 5], 0),
    helmet: pick(raw.helmet, PAINT, base.helmet),
    deck: pick(raw.deck, PAINT, base.deck),
    hat: pick(raw.hat, [0, 1, 2, 3, 4], base.hat),
    level: pick(raw.level, LEVELS, base.level),
    mode: pick(raw.mode, ['race', 'free'] as const, 'race'),
    best,
  }
}
export function load(): Save {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY) ?? '{}'))
  } catch {
    return fresh()
  }
}
export function write(s: Save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Storage is blocked: this visit is simply not remembered.
  }
}
/** Keeps a run. True if it beat the old time (race) or score (free ride). */
export function record(s: Save, r: Ride) {
  const key = `${s.map}/${s.mode}`
  const old = s.best[key]
  const { time } = r.player
  const better = !old || (s.mode === 'race' ? time < old.time : r.score > old.score)
  s.best[key] = {
    time: old ? Math.min(old.time, time) : time,
    score: Math.max(old?.score ?? 0, r.score),
  }
  return better
}
