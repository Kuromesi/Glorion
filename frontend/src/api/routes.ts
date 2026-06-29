import client from './client'
import type { ApiResponse } from '../types/api'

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
  polyline: [number, number][]  // [lng, lat][]
  steps: RouteStep[]
  created_at: string
}

export const routesApi = {
  calculate: (planId: string, data: { day_index: number; mode: string }) =>
    client.post<ApiResponse<PlanRoute>>(`/plans/${planId}/routes/calculate`, data),
  get: (planId: string) =>
    client.get<ApiResponse<PlanRoute[]>>(`/plans/${planId}/routes`),
}
