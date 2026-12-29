import type { QualityName } from '../../engine/stage'
import { CREW } from './sim/crew'
import { fresh, MOST, type Progress } from './sim/voyage'
import { EDGE, ISLANDS } from './sim/world'

export interface Settings {
  volume: number
  muted: boolean
  quality: QualityName
  shake: boolean
}
export interface Save {
  settings: Settings
  /** The voyage under way, or null before the first one */
  voyage: Progress | null
}
const KEY = 'loose-cannons'
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, lo: number, hi: number, or: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or
const list = (v: unknown, from: readonly string[]) =>
  Array.isArray(v) ? [...new Set(v.filter((k): k is string => from.includes(k)))] : []

/** Takes only what makes sense from a stored voyage. */
export function cleanVoyage(raw: unknown): Progress | null {
  if (!isObject(raw)) return null
  const ids = CREW.map((c) => c.id)
  const captain = ids.includes(raw.captain as string) ? (raw.captain as string) : 'crow'
  const base = fresh(captain)
  const whole = (v: unknown, hi: number) => Math.round(num(v, 0, hi, 0))
  return {
    captain,
    crew: Array.isArray(raw.crew) ? list(raw.crew, ids).filter((c) => c !== captain) : base.crew,
    ship: (['sloop', 'brig', 'galleon'] as const).find((k) => k === raw.ship) ?? 'sloop',
    gold: whole(raw.gold, 999999),
    hull: num(raw.hull, 0.05, 1, 1),
    hullLevel: whole(raw.hullLevel, MOST),
    gunLevel: whole(raw.gunLevel, MOST),
    sailLevel: whole(raw.sailLevel, MOST),
    pieces: list(raw.pieces, ['hog', 'vixen', 'salt', 'bone']),
    dug: list(
      raw.dug,
      ISLANDS.filter((i) => i.dig).map((i) => i.id),
    ),
    x: num(raw.x, -EDGE, EDGE, base.x),
    z: num(raw.z, -EDGE, EDGE, base.z),
    yaw: num(raw.yaw, -7, 7, base.yaw),
    sunk: whole(raw.sunk, 1e6),
    boarded: whole(raw.boarded, 1e6),
    won: raw.won === true,
  }
}
export function clean(raw: unknown): Save {
  const o = isObject(raw) ? raw : {}
  const s = isObject(o.settings) ? o.settings : {}
  return {
    settings: {
      volume: num(s.volume, 0, 1, 0.7),
      muted: s.muted === true,
      quality: (['High', 'Medium', 'Low'] as const).find((q) => q === s.quality) ?? 'auto',
      shake: s.shake !== false,
    },
    voyage: cleanVoyage(o.voyage),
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
