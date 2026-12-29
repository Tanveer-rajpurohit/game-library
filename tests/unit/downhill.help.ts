import { Land } from '../../engine/sim/land'
import { Solids, scatter, type Things } from '../../engine/sim/scatter'
import { type MapId, PLACES } from '../../games/downhill/sim/roads'

const kept = new Map<MapId, { land: Land; things: Things; solids: Solids }>()
export function world(map: MapId) {
  const place = PLACES[map]
  if (!kept.has(map)) {
    const land = Land.now(place)
    const things = scatter(land, place.rules)
    kept.set(map, { land, things, solids: new Solids(land, things, place.trunk) })
  }
  return { ...kept.get(map)!, place, route: kept.get(map)!.land.routes[0] }
}
