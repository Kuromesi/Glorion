import client from './client'
import type { ApiResponse } from '../types/api'

export interface PlanPoint {
  id: string
  plan_id: string
  day_index: number
  sort_order: number
  name: string
  address: string | null
  amap_poi_id: string | null
  city: string | null
  point_type: string | null
  longitude: number
  latitude: number
  stay_minutes: number | null
  tags: string[]
  note: string | null
  created_by: string
  created_at: string
  updated_at: string
}

export interface CreatePointRequest {
  day_index: number
  name: string
  address?: string
  amap_poi_id?: string
  city?: string
  point_type?: string | null
  longitude: number
  latitude: number
  stay_minutes?: number
  tags?: string[]
  note?: string
}

export interface UpdatePointRequest {
  point_type?: string | null
}

export const pointsApi = {
  list: (planId: string) =>
    client.get<ApiResponse<PlanPoint[]>>(`/plans/${planId}/points`),
  create: (planId: string, data: CreatePointRequest) =>
    client.post<ApiResponse<PlanPoint>>(`/plans/${planId}/points`, data),
  update: (planId: string, pointId: string, data: UpdatePointRequest) =>
    client.patch<ApiResponse<PlanPoint>>(`/plans/${planId}/points/${pointId}`, data),
  delete: (planId: string, pointId: string) =>
    client.delete<ApiResponse<{ deleted: boolean }>>(`/plans/${planId}/points/${pointId}`),
  reorder: (planId: string, orderedPointIds: string[]) =>
    client.put<ApiResponse<{ reordered: boolean }>>(`/plans/${planId}/point-order`, {
      ordered_point_ids: orderedPointIds,
    }),
}
