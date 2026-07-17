import type { TripPlan } from '../../types/api'
import { getPlanDayCount } from '../../utils/plan-utils'

const DAY_MS = 24 * 60 * 60 * 1000

function isoDateValue(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return null
  const [, year = '', month = '', day = ''] = match
  // Anchor at LOCAL midnight, same frame as localDateValue(now). Using Date.UTC here
  // would skew the day-diff by the viewer's UTC offset (off-by-one at extreme zones).
  return new Date(Number(year), Number(month) - 1, Number(day)).getTime()
}

function localDateValue(value: Date): number {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
}

export interface JourneyPhase {
  label: string
  currentDay: number
  live: boolean
}

/** Decide whether a plan deserves the dark journey hero. */
export function journeyPhaseFor(plan: TripPlan, now = new Date()): JourneyPhase | null {
  if (!plan.start_date) return null
  const start = isoDateValue(plan.start_date)
  const end = isoDateValue(plan.end_date ?? plan.start_date)
  if (start == null || end == null) return null

  const today = localDateValue(now)
  const fromStart = Math.round((today - start) / DAY_MS)
  const untilStart = Math.round((start - today) / DAY_MS)
  const throughEnd = Math.round((end - today) / DAY_MS)
  const days = plan.day_count > 0 ? plan.day_count : getPlanDayCount(plan)

  if (fromStart >= 0 && throughEnd >= 0) {
    const currentDay = Math.min(fromStart + 1, days || fromStart + 1)
    return { label: `Live · 第 ${currentDay} 天`, currentDay, live: true }
  }
  if (untilStart > 0 && untilStart <= 30) {
    return {
      label: untilStart === 1 ? '明天出发' : `即将出发 · 还有 ${untilStart} 天`,
      currentDay: 0,
      live: false,
    }
  }
  return null
}
