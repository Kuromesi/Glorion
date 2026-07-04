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

// ---- Shared type/day color system for map marker direction D and the drawer ----
export const TYPE_META = {
  scenic: { label: '景点', icon: '🏛', color: '#1A5C4C' },
  food: { label: '餐厅', icon: '🍽', color: '#E86F5A' },
  hotel: { label: '酒店', icon: '🏨', color: '#C99A3F' },
  transit: { label: '交通', icon: '🚉', color: '#4A7FB5' },
} as const

export type PointTypeKey = keyof typeof TYPE_META

export const DAY_COLORS = [
  '#7C3AED',
  '#0891B2',
  '#DB2777',
  '#16A34A',
  '#F59E0B',
  '#2563EB',
  '#DC2626',
  '#0D9488',
  '#9333EA',
  '#EA580C',
]

export function dayColor(dayIndex: number): string {
  return DAY_COLORS[(Math.max(1, dayIndex) - 1) % DAY_COLORS.length]
}

// Neutral presentation when no type is set.
export const TYPE_UNSET = { icon: '?', color: '#9B9890' } as const

export function typeMeta(key: string | null | undefined): { label: string; icon: string; color: string } | null {
  if (!key) return null
  return (TYPE_META as Record<string, { label: string; icon: string; color: string }>)[key] ?? null
}
