import { useQuery, useQueryClient } from '@tanstack/react-query'
import { plansApi } from '../api/plans'
import type { TripPlan } from '../types/api'

export const plansQueryKey = ['plans'] as const

/**
 * Shared query for the current user's plans. Both the 规划 (PlansPage) and 我的
 * (SettingsPage) tabs read from this one cache, so switching tabs shows the
 * last-known list/count instantly instead of refetching from an empty array
 * and flashing the count from 0 to the real number.
 */
export function usePlans() {
  return useQuery({
    queryKey: plansQueryKey,
    queryFn: async () => (await plansApi.list()).data.data,
    staleTime: 60_000,
  })
}

/** Keep the shared plans cache in sync after create/delete without a refetch. */
export function usePlansCache() {
  const qc = useQueryClient()
  return {
    prepend: (plan: TripPlan) =>
      qc.setQueryData<TripPlan[]>(plansQueryKey, prev => [plan, ...(prev ?? [])]),
    remove: (id: string) =>
      qc.setQueryData<TripPlan[]>(plansQueryKey, prev =>
        (prev ?? []).filter(p => p.id !== id),
      ),
  }
}
