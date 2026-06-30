import client from './client'
import type { ApiResponse, TripPlan, PaginationInfo } from '../types/api'

export interface PublicPlanResponse {
  data: TripPlan[]
  pagination: PaginationInfo
}

export interface Comment {
  id: string
  plan_id: string
  user_id: string | null
  content: string
  status: string
  user_display_name?: string
  created_at: string
}

export interface Rating {
  id: string
  plan_id: string
  user_id: string | null
  score: number
}

export const publicApi = {
  listPlans: (params?: { page?: number; city?: string }) =>
    client.get<ApiResponse<TripPlan[]>>('/public/plans', { params }),
  getPlan: (id: string) =>
    client.get<ApiResponse<TripPlan>>(`/public/plans/${id}`),
  listComments: (planId: string, page = 1) =>
    client.get<ApiResponse<Comment[]>>(`/public/plans/${planId}/comments`, { params: { page } }),
  ratePlan: (planId: string, score: number) =>
    client.post<ApiResponse<Rating>>(`/plans/${planId}/ratings`, { score }),
  addComment: (planId: string, content: string) =>
    client.post<ApiResponse<Comment>>(`/plans/${planId}/comments`, { content }),
  deleteComment: (planId: string, commentId: string) =>
    client.delete<ApiResponse<void>>(`/plans/${planId}/comments/${commentId}`),
}
