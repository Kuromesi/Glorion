import type { PointTypeKey } from './constants'

// Maps AMap POI type names to app point types.
// Checks more specific transit/lodging/food categories first, then falls back to scenic. Returns null when users should choose manually.
export function amapTypeToPointType(typeName: string | null | undefined): PointTypeKey | null {
  if (!typeName) return null
  const s = typeName
  if (/交通|车站|机场|地铁|火车|高铁|港口|码头|客运/.test(s)) return 'transit'
  if (/住宿|酒店|宾馆|旅馆|民宿/.test(s)) return 'hotel'
  if (/餐饮|美食|餐厅|小吃/.test(s)) return 'food'
  if (/风景|名胜|旅游|景点|公园|广场|博物馆|寺|教堂|纪念|展览|文化/.test(s)) return 'scenic'
  return null
}
