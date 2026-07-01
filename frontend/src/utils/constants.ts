export const PIN_COLORS = ['#E86F5A', '#1A5C4C', '#5BA4B5', '#F0C27F', '#9B59B6', '#3498DB']

export type RouteMode = 'walking' | 'driving' | 'transit' | 'bicycling'

export interface MapConnection {
  id: string
  fromId: string
  toId: string
  mode: RouteMode
}

export const MODE_OPTIONS = [
  { key: 'walking' as const, label: '步行', icon: '🚶' },
  { key: 'driving' as const, label: '驾车', icon: '🚗' },
  { key: 'bicycling' as const, label: '骑行', icon: '🚴' },
  { key: 'transit' as const, label: '公交', icon: '🚌' },
] as const

export const POINT_TYPES = [
  { key: 'scenic', label: '景点', icon: '🏛' },
  { key: 'food', label: '餐厅', icon: '🍽' },
  { key: 'hotel', label: '酒店', icon: '🏨' },
  { key: 'transit', label: '交通', icon: '🚉' },
] as const

export function getModeLabelWithIcon(mode: RouteMode): string {
  const opt = MODE_OPTIONS.find(m => m.key === mode)
  return opt ? `${opt.icon} ${opt.label}` : mode
}

export function getPointTypeLabel(typeKey: string): string {
  const t = POINT_TYPES.find(p => p.key === typeKey)
  return t ? `${t.icon} ${t.label}` : typeKey
}
