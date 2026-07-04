import type { TripPlan } from '../types/api'

const MS_PER_DAY = 86_400_000

// Inclusive day count between a plan's start and end date, or null when either
// date is missing. Minimum 1 day.
export function getPlanDayCount(plan: TripPlan): number | null {
  if (plan.start_date && plan.end_date) {
    const span = new Date(plan.end_date).getTime() - new Date(plan.start_date).getTime()
    return Math.max(1, Math.ceil(span / MS_PER_DAY) + 1)
  }
  return null
}
