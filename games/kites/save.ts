import type { QualityName } from '../../engine/stage'
import {
  LEVELS,
  type Level,
  MODES,
  type Mode,
  PLACE_IDS,
  PLACES,
  type PlaceId,
} from './sim/festival'
import type { Kind } from './sim/kite'

export interface Settings {
  volume: number
  muted: boolean
  quality: QualityName
}
export interface Pick {
  place: PlaceId
  mode: Mode
  level: Level
  who: number
  /** Which kite, and which paint, for each place */
  kite: Record<PlaceId, { kind: Kind; paint: number }>
}
export interface Best {
  score: number
  medal: number
}
export interface Save {
  settings: Settings
  pick: Pick
  best: Record<string, Best>
}
export const PAINTS: Record<Kind, number> = {
  patang: 6,
  swallow: 3,
  dragon: 2,
  bebean: 3,
  janggan: 2,
}
const KEY = 'high-strung'
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, lo: number, hi: number, or: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or
const one = <T>(v: unknown, from: readonly T[], or: T) => from.find((k) => k === v) ?? or
export const slot = (p: { place: PlaceId; level: Level }) => `${p.place}-${p.level}`

/** Takes only what makes sense from storage. */
export function clean(raw: unknown): Save {
  const o = isObject(raw) ? raw : {}
  const s = isObject(o.settings) ? o.settings : {}
  const p = isObject(o.pick) ? o.pick : {}
  const best: Record<string, Best> = {}
  const kite = {} as Pick['kite']
  for (const place of PLACE_IDS) {
    const k = isObject(p.kite) && isObject(p.kite[place]) ? p.kite[place] : {}
    const kind = one(k.kind, PLACES[place].kites, PLACES[place].kites[0])
    kite[place] = { kind, paint: Math.round(num(k.paint, 0, PAINTS[kind] - 1, 0)) }
    for (const level of LEVELS) {
      const b = isObject(o.best) ? o.best[slot({ place, level })] : null
      if (isObject(b))
        best[slot({ place, level })] = {
          score: Math.round(num(b.score, 0, 1e6, 0)),
          medal: Math.round(num(b.medal, 0, 3, 0)),
        }
    }
  }
  return {
    settings: {
      volume: num(s.volume, 0, 1, 0.7),
      muted: s.muted === true,
      quality: one<QualityName>(s.quality, ['auto', 'High', 'Medium', 'Low'], 'auto'),
    },
    pick: {
      place: one(p.place, PLACE_IDS, 'jaipur'),
      mode: one(p.mode, MODES, 'contest'),
      level: one(p.level, LEVELS, 'Fresh'),
      who: Math.round(num(p.who, 0, 5, 0)),
      kite,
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
