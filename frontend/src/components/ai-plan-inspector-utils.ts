import type { PendingAiPoint } from '../api/ai'

export function groupPlanPoints(points: PendingAiPoint[], query: string): Array<[number, PendingAiPoint[]]> {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const grouped = new Map<number, PendingAiPoint[]>()

  for (const point of points) {
    if (
      normalizedQuery &&
      !`${point.name} ${point.address ?? ''} ${point.city ?? ''}`.toLocaleLowerCase().includes(normalizedQuery)
    ) {
      continue
    }

    const day = point.day_index + 1
    const dayPoints = grouped.get(day)
    if (dayPoints) dayPoints.push(point)
    else grouped.set(day, [point])
  }

  return [...grouped.entries()].sort(([left], [right]) => left - right)
}
