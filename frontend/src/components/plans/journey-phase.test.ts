import { describe, expect, it } from 'vitest'
import type { TripPlan } from '../../types/api'
import { journeyPhaseFor } from './journey-phase'

const plan: TripPlan = {
  id: 'plan-1',
  owner_id: 'owner-1',
  title: '京都红叶五日',
  cities: ['京都'],
  start_date: '2026-07-14',
  end_date: '2026-07-18',
  description: null,
  visibility: 'private',
  resource_version: 1,
  day_count: 5,
  created_at: '2026-07-01T00:00:00Z',
  updated_at: '2026-07-01T00:00:00Z',
}

describe('journeyPhaseFor', () => {
  it('frames an active journey as a Live product surface', () => {
    expect(journeyPhaseFor(plan, new Date('2026-07-15T12:00:00+08:00'))).toEqual({
      label: 'Live · 第 2 天',
      currentDay: 2,
      live: true,
    })
  })

  it('promotes a journey that starts in the next 30 days', () => {
    expect(
      journeyPhaseFor(
        { ...plan, start_date: '2026-07-25', end_date: '2026-07-29' },
        new Date('2026-07-15T12:00:00+08:00'),
      ),
    ).toEqual({ label: '即将出发 · 还有 10 天', currentDay: 0, live: false })
  })

  it('leaves distant plans in the ordinary editorial list', () => {
    expect(
      journeyPhaseFor(
        { ...plan, start_date: '2026-10-25', end_date: '2026-10-29' },
        new Date('2026-07-15T12:00:00+08:00'),
      ),
    ).toBeNull()
  })
})
