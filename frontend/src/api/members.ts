import client from './client'
import type { ApiResponse } from '../types/api'

export interface PlanMember {
  id: string
  plan_id: string
  user_id: string
  role: 'owner' | 'editor'
  status: 'pending' | 'accepted' | 'declined' | 'revoked'
  invited_by: string
  user_display_name?: string
  user_email?: string
  created_at: string
  updated_at: string
}

export const membersApi = {
  list: (planId: string) => client.get<ApiResponse<PlanMember[]>>(`/plans/${planId}/members`),
  invite: (planId: string, data: { user_id?: string; email?: string; role: 'editor' }) =>
    client.post<ApiResponse<PlanMember>>(`/plans/${planId}/members`, data),
  update: (planId: string, memberId: string, data: { status?: string; role?: string }) =>
    client.patch<ApiResponse<void>>(`/plans/${planId}/members/${memberId}`, data),
  remove: (planId: string, memberId: string) =>
    client.delete<ApiResponse<void>>(`/plans/${planId}/members/${memberId}`),
}
