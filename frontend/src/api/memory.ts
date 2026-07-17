import client from './client'
import type { ApiResponse } from '../types/api'

export type MemoryCategory = 'preference' | 'fact' | 'experience'
export type MemorySource = 'user_stated' | 'ai_extracted' | 'manual'

export interface TravelProfile {
  user_id: string
  budget_level: string | null
  travel_pace: string | null
  extra: Record<string, unknown>
  updated_at: string
}

export interface Memory {
  id: string
  category: MemoryCategory
  content: string
  tags: string[]
  source: MemorySource
  confidence: number
  created_at: string
  updated_at: string
}

export const memoryApi = {
  getProfile: () => client.get<ApiResponse<TravelProfile | null>>('/memory/travel-profile'),

  updateProfile: (
    data: Partial<Pick<TravelProfile, 'budget_level' | 'travel_pace'>> & {
      extra?: Record<string, unknown>
    },
  ) => client.put<ApiResponse<TravelProfile>>('/memory/travel-profile', data),

  listMemories: (category?: MemoryCategory) =>
    client.get<ApiResponse<{ memories: Memory[] }>>('/memory/memories', {
      params: category ? { category } : {},
    }),

  createMemory: (data: { category: MemoryCategory; content: string; tags: string[] }) =>
    client.post<ApiResponse<Memory>>('/memory/memories', data),

  updateMemory: (id: string, data: { content: string; tags: string[] }) =>
    client.patch<ApiResponse<Memory>>(`/memory/memories/${id}`, data),

  deleteMemory: (id: string) => client.delete(`/memory/memories/${id}`),
}
