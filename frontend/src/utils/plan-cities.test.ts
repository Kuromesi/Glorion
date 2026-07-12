// frontend/src/utils/plan-cities.test.ts
import { describe, it, expect } from 'vitest'
import { formatPlanCities } from './plan-cities'

describe('formatPlanCities', () => {
  it('returns empty string for no cities', () => {
    expect(formatPlanCities([])).toBe('')
  })
  it('returns the single city', () => {
    expect(formatPlanCities(['上海'])).toBe('上海')
  })
  it('shows primary + extra count for multi-city', () => {
    expect(formatPlanCities(['上海', '杭州', '苏州'])).toBe('上海 +2')
  })
})
