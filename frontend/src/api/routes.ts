import client from './client'
import type { ApiResponse } from '../types/api'
import type { RouteMode } from '../utils/constants'

export interface RouteStep {
  instruction: string
  distance_meters: number
  duration_seconds: number
}

export interface PlanRoute {
  id: string
  plan_id: string
  day_index: number
  mode: 'walking' | 'driving' | 'transit' | 'bicycling'
  provider: string
  distance_meters: number
  duration_seconds: number
  polyline: [number, number][] // [lng, lat][]
  steps: RouteStep[]
  created_at: string
}

export interface RouteCalculationResult {
  distance_meters: number
  duration_seconds: number
  polyline: [number, number][]
  steps: RouteStep[]
}

export const routesApi = {
  calculate: (planId: string, data: { day_index: number; mode: string }) =>
    client.post<ApiResponse<PlanRoute>>(`/plans/${planId}/routes/calculate`, data),
  get: (planId: string) => client.get<ApiResponse<PlanRoute[]>>(`/plans/${planId}/routes`),
  segment: (
    planId: string,
    data: { from_point_id: string; to_point_id: string; mode: RouteMode },
  ) => client.post<ApiResponse<RouteCalculationResult>>(`/plans/${planId}/routes/segment`, data),
}
