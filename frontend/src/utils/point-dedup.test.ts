import { describe, expect, it } from 'vitest'
import { isDuplicateSavedPoint, normalizePointName } from './point-dedup'
import type { PendingAiPoint } from '../api/ai'
import type { PlanPoint } from '../api/points'

function candidate(overrides: Partial<PendingAiPoint> = {}): PendingAiPoint {
  return {
    day_index: 1,
    name: '西湖',
    address: null,
    amap_poi_id: null,
    point_type: null,
    city: null,
    longitude: 120.13,
    latitude: 30.25,
    stay_minutes: null,
    note: null,
    ...overrides,
  }
}

function saved(overrides: Partial<PlanPoint> = {}): PlanPoint {
  return {
    id: '1',
    plan_id: 'p1',
    name: '西湖',
    address: null,
    amap_poi_id: null,
    city: null,
    longitude: 120.13,
    latitude: 30.25,
    stay_minutes: null,
    point_type: null,
    tags: [],
    note: null,
    photos: [],
    day_index: 1,
    sort_order: 0,
    resource_version: 1,
    created_at: '',
    updated_at: '',
    created_by: 'test',
    ...overrides,
  }
}

describe('normalizePointName', () => {
  it('collapses whitespace and lowercases', () => {
    expect(normalizePointName('西 湖')).toBe('西湖')
    expect(normalizePointName('West Lake')).toBe('westlake')
    expect(normalizePointName('  foo  ')).toBe('foo')
  })
})

describe('isDuplicateSavedPoint', () => {
  it('detects duplicate by matching POI ID', () => {
    expect(isDuplicateSavedPoint(candidate({ amap_poi_id: 'abc' }), saved({ amap_poi_id: 'abc' }))).toBe(true)
    expect(isDuplicateSavedPoint(candidate({ amap_poi_id: 'abc', name: 'A' }), saved({ amap_poi_id: 'xyz', name: 'B' }))).toBe(false)
  })

  it('detects duplicate by normalized name when POI IDs are missing', () => {
    expect(isDuplicateSavedPoint(candidate({ name: '西 湖' }), saved({ name: '西湖' }))).toBe(true)
    expect(isDuplicateSavedPoint(candidate({ name: '西湖' }), saved({ name: '东方明珠' }))).toBe(false)
  })

  it('ignores empty POI IDs', () => {
    expect(isDuplicateSavedPoint(candidate({ amap_poi_id: '  ' }), saved({ amap_poi_id: '' }))).toBe(true) // falls through to name match
  })
})
