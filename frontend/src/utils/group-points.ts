import type { PlanPoint } from '../api/points'
import { haversineDistance } from './geo-utils'

export interface CityGroup {
  /** Group key: point.city, then the plan's primary city, then "unknown". */
  city: string
  points: PlanPoint[]
  centroid: { lng: number; lat: number }
  /** Point closest to the centroid; its weather represents the cluster bubble. */
  representative: PlanPoint
}

/**
 * Groups points by city for the zoom < 9 city aggregation layer.
 * Falls back to fallbackCity, usually the plan's primary city, when point.city is empty.
 * Pure function with no side effects.
 */
export function groupPointsByCity(points: PlanPoint[], fallbackCity: string): CityGroup[] {
  const buckets = new Map<string, PlanPoint[]>()
  for (const pt of points) {
    const city = (pt.city && pt.city.trim()) || fallbackCity.trim() || '未知'
    const arr = buckets.get(city)
    if (arr) arr.push(pt)
    else buckets.set(city, [pt])
  }

  const groups: CityGroup[] = []
  for (const [city, pts] of buckets) {
    const lng = pts.reduce((s, p) => s + Number(p.longitude), 0) / pts.length
    const lat = pts.reduce((s, p) => s + Number(p.latitude), 0) / pts.length

    let representative = pts[0]
    let best = Infinity
    for (const p of pts) {
      const d = haversineDistance(lat, lng, Number(p.latitude), Number(p.longitude))
      if (d < best) {
        best = d
        representative = p
      }
    }

    groups.push({ city, points: pts, centroid: { lng, lat }, representative })
  }
  return groups
}
