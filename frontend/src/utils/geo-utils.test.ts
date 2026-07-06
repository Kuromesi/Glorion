import { describe, expect, it } from 'vitest'
import type { PendingAiPoint } from '../api/ai'
import { formatDistance, planWalkingMeters } from './geo-utils'

function pt(longitude: number, latitude: number): PendingAiPoint {
  return {
    day_index: 1,
    name: 'p',
    address: null,
    amap_poi_id: null,
    city: null,
    longitude,
    latitude,
    stay_minutes: null,
    note: null,
  }
}

describe('formatDistance', () => {
  it('uses metres under 1km and km above', () => {
    expect(formatDistance(450)).toBe('450 m')
    expect(formatDistance(1500)).toBe('1.5 km')
  })
})

describe('planWalkingMeters', () => {
  it('returns 0 for fewer than two points', () => {
    expect(planWalkingMeters([])).toBe(0)
    expect(planWalkingMeters([pt(121.49, 31.23)])).toBe(0)
  })

  it('sums positive distance across ordered points', () => {
    const total = planWalkingMeters([pt(121.49, 31.23), pt(121.5, 31.24)])
    expect(total).toBeGreaterThan(0)
  })

  it('skips segments with a non-finite coordinate', () => {
    const total = planWalkingMeters([pt(121.49, 31.23), pt(NaN, 31.24), pt(121.5, 31.24)])
    expect(Number.isFinite(total)).toBe(true)
  })
})
