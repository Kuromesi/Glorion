export interface ChainablePoint {
  id: string
  day_index: number
  sort_order: number
}

export interface ConnectionCreateRequest {
  from_point_id: string
  to_point_id: string
  mode: string
}

/**
 * Build walking connections chaining each day's points in sort_order. Points are grouped by
 * day_index so no connection crosses a day boundary; days with a single point produce none.
 * Used when adopting an AI plan option to persist the previewed route line.
 */
export function buildDayChainConnections(points: ChainablePoint[]): ConnectionCreateRequest[] {
  const byDay = new Map<number, ChainablePoint[]>()
  for (const point of points) {
    const day = byDay.get(point.day_index) ?? []
    day.push(point)
    byDay.set(point.day_index, day)
  }
  const reqs: ConnectionCreateRequest[] = []
  for (const dayPoints of byDay.values()) {
    dayPoints.sort((a, b) => a.sort_order - b.sort_order)
    for (let i = 0; i < dayPoints.length - 1; i += 1) {
      reqs.push({ from_point_id: dayPoints[i].id, to_point_id: dayPoints[i + 1].id, mode: 'walking' })
    }
  }
  return reqs
}
