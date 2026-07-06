import type { PlanPoint } from '../api/points'

export function groupByDay(points: PlanPoint[], dayCount: number): PlanPoint[][] {
  const n = Math.max(dayCount, 1)
  const days: PlanPoint[][] = Array.from({ length: n }, () => [])
  for (const pt of points) {
    const idx = Math.min(Math.max(1, pt.day_index || 1), n) - 1
    days[idx].push(pt)
  }
  for (const d of days) d.sort((a, b) => a.sort_order - b.sort_order)
  return days
}

export function flattenOrder(days: PlanPoint[][]): string[] {
  return days.flat().map(p => p.id)
}
