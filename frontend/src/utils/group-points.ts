import type { PlanPoint } from '../api/points'
import { haversineDistance } from './geo-utils'

export interface CityGroup {
  /** 分组键：point.city，缺失时回退到 plan.destination_city，再缺则 '未知' */
  city: string
  points: PlanPoint[]
  centroid: { lng: number; lat: number }
  /** 最接近质心的点，聚合泡用它的天气作代表 */
  representative: PlanPoint
}

/**
 * 按 city 把点分组，供 zoom < 9 的城市聚合层使用。
 * point.city 为空时回退到 fallbackCity（通常是 plan.destination_city）。
 * 纯函数，无副作用。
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
