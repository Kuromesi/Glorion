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
  photos: string[]
  note: string | null
  resource_version: number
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
  name?: string
  point_type?: string | null
  day_index?: number
  note?: string
  photos?: string[]
}

export interface BatchCreatePointsResult {
  created: PlanPoint[]
  skipped_duplicates: number
}

export const pointsApi = {
  list: (planId: string) => client.get<ApiResponse<PlanPoint[]>>(`/plans/${planId}/points`),
  create: (planId: string, data: CreatePointRequest) =>
    client.post<ApiResponse<PlanPoint>>(`/plans/${planId}/points`, data),
  createBatch: (planId: string, points: CreatePointRequest[]) =>
    client.post<ApiResponse<BatchCreatePointsResult>>(`/plans/${planId}/points/batch`, { points }),
  update: (planId: string, pointId: string, data: UpdatePointRequest) =>
    client.patch<ApiResponse<PlanPoint>>(`/plans/${planId}/points/${pointId}`, data),
  delete: (planId: string, pointId: string) =>
    client.delete<ApiResponse<{ deleted: boolean }>>(`/plans/${planId}/points/${pointId}`),
  reorder: (planId: string, orderedPointIds: string[]) =>
    client.put<ApiResponse<{ reordered: boolean }>>(`/plans/${planId}/point-order`, {
      ordered_point_ids: orderedPointIds,
    }),
  uploadPhotos: (planId: string, pointId: string, files: File[]) => {
    const fd = new FormData()
    files.forEach(f => fd.append('file', f))
    return client.post<ApiResponse<string[]>>(`/plans/${planId}/points/${pointId}/photos`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
}
