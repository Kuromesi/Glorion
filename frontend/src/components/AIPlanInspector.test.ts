import { describe, expect, it } from 'vitest'
import type { PendingAiPoint } from '../api/ai'
import { groupPlanPoints } from './ai-plan-inspector-utils'

function point(name: string, dayIndex: number, city = '上海'): PendingAiPoint {
  return {
    day_index: dayIndex,
    name,
    address: `${name}地址`,
    amap_poi_id: null,
    point_type: null,
    city,
    longitude: 121.48 + dayIndex * 0.01,
    latitude: 31.22 + dayIndex * 0.01,
    stay_minutes: 60,
    note: null,
  }
}

describe('groupPlanPoints', () => {
  const points = [point('外滩', 2), point('武康路', 1), point('西岸美术馆', 2)]

  it('sorts points into one-based day groups', () => {
    expect(groupPlanPoints(points, '')).toEqual([
      [1, [points[1]]],
      [2, [points[0], points[2]]],
    ])
  })

  it('filters by point name, address, or city without losing the day', () => {
    expect(groupPlanPoints(points, '西岸')).toEqual([[2, [points[2]]]])
    expect(groupPlanPoints(points, '上海')).toHaveLength(2)
    expect(groupPlanPoints(points, '北京')).toEqual([])
  })
})
