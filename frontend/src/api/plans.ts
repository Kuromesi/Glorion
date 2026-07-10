import client from './client'
import type { ApiResponse, TripPlan } from '../types/api'

export const plansApi = {
  list: (page = 1) => client.get<ApiResponse<TripPlan[]>>('/plans', { params: { page } }),
  get: (id: string) => client.get<ApiResponse<TripPlan>>(`/plans/${id}`),
  create: (data: {
    title: string
    destination_city: string
    start_date?: string
    end_date?: string
    day_count?: number
  }) => client.post<ApiResponse<TripPlan>>('/plans', data),
  update: (
    id: string,
    data: { title?: string; destination_city?: string; visibility?: string; resource_version: number; day_count?: number },
  ) => client.patch<ApiResponse<TripPlan>>(`/plans/${id}`, data),
  delete: (id: string) => client.delete<ApiResponse<{ deleted: boolean }>>(`/plans/${id}`),
}
