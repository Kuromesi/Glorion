import client from './client'
import type { ApiResponse } from '../types/api'
import type { RouteMode } from '../utils/constants'

export interface PlanConnectionDto {
  id: string
  plan_id: string
  from_point_id: string
  to_point_id: string
  mode: RouteMode
  resource_version: number
  created_by: string
  created_at: string
  updated_at: string
}

export const connectionsApi = {
  list: (planId: string) => client.get<ApiResponse<PlanConnectionDto[]>>(`/plans/${planId}/connections`),
  create: (planId: string, data: { from_point_id: string; to_point_id: string; mode?: string }) =>
    client.post<ApiResponse<PlanConnectionDto>>(`/plans/${planId}/connections`, data),
  update: (planId: string, connectionId: string, data: { mode: string }) =>
    client.patch<ApiResponse<PlanConnectionDto>>(`/plans/${planId}/connections/${connectionId}`, data),
  delete: (planId: string, connectionId: string) =>
    client.delete<ApiResponse<{ deleted: boolean }>>(`/plans/${planId}/connections/${connectionId}`),
}
