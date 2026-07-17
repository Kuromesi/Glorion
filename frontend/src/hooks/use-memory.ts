import { useQuery } from '@tanstack/react-query'
import { memoryApi, type MemoryCategory } from '../api/memory'

export const travelProfileKey = ['memory', 'profile'] as const
export const memoriesKey = (category?: MemoryCategory) => ['memory', 'list', category ?? 'all'] as const

export function useTravelProfile() {
  return useQuery({
    queryKey: travelProfileKey,
    queryFn: async () => (await memoryApi.getProfile()).data.data,
    staleTime: 60_000,
  })
}

export function useMemories(category?: MemoryCategory) {
  return useQuery({
    queryKey: memoriesKey(category),
    queryFn: async () => (await memoryApi.listMemories(category)).data.data.memories,
    staleTime: 30_000,
  })
}
