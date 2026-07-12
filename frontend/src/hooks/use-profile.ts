import { useQuery } from '@tanstack/react-query'
import { usersApi } from '../api/users'

export const userProfileKey = (id: string) => ['user-profile', id] as const
export const userPlansKey = (id: string) => ['user-plans', id] as const

export function useUserProfile(id: string) {
  return useQuery({
    queryKey: userProfileKey(id),
    queryFn: async () => (await usersApi.getProfile(id)).data.data,
    staleTime: 60_000,
    enabled: !!id,
  })
}

export function useUserPlans(id: string) {
  return useQuery({
    queryKey: userPlansKey(id),
    queryFn: async () => (await usersApi.listPlans(id)).data.data,
    staleTime: 60_000,
    enabled: !!id,
  })
}
