import { describe, expect, it } from 'vitest'
import type { TripPlan } from '../types/api'
import { getPlanDayCount } from './plan-utils'

function plan(start: string | null, end: string | null): TripPlan {
  return { start_date: start, end_date: end } as TripPlan
}

describe('getPlanDayCount', () => {
  it('returns null when either date is missing', () => {
    expect(getPlanDayCount(plan(null, null))).toBeNull()
    expect(getPlanDayCount(plan('2026-07-01', null))).toBeNull()
  })

  it('counts inclusive days', () => {
    expect(getPlanDayCount(plan('2026-07-01', '2026-07-01'))).toBe(1)
    expect(getPlanDayCount(plan('2026-07-01', '2026-07-04'))).toBe(4)
  })

  it('never returns less than 1', () => {
    expect(getPlanDayCount(plan('2026-07-04', '2026-07-01'))).toBe(1)
  })
})
