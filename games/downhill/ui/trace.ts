import { type Route, STEP } from '../../../engine/sim/route'

/** A road drawn as a line that fits a box, travelling downwards like the hill. */
export interface Trace {
  path: string
  at(i: number): [number, number]
}
export function trace(route: Route, w: number, h: number, pad = 6): Trace {
  const a = Math.max(0, Math.round(route.start / STEP))
  const b = Math.min(route.n - 1, Math.round(route.finish / STEP))
  let [x0, x1, z0, z1] = [1e9, -1e9, 1e9, -1e9]
  for (let i = a; i <= b; i++) {
    x0 = Math.min(x0, route.x[i])
    x1 = Math.max(x1, route.x[i])
    z0 = Math.min(z0, route.z[i])
    z1 = Math.max(z1, route.z[i])
  }
  const kx = (w - pad * 2) / (x1 - x0)
  const kz = (h - pad * 2) / (z1 - z0)
  const at = (i: number): [number, number] => {
    const j = Math.max(a, Math.min(b, Math.round(i)))
    return [w / 2 + (route.x[j] - (x0 + x1) / 2) * kx, pad + (route.z[j] - z0) * kz]
  }
  const pts: string[] = []
  for (let i = a; i <= b; i += 4) {
    const [x, y] = at(i)
    pts.push(`${x.toFixed(1)} ${y.toFixed(1)}`)
  }
  return { path: `M${pts.join('L')}`, at }
}
