import client from './client'
import type { FriendStatus, FriendshipDirection } from './friends'
import type { ApiResponse, TripPlan, UserProfile, UserProfileView } from '../types/api'

export interface PublicUserSearchResult {
  user_id: string
  display_name: string
  avatar_url: string | null
  friendship_id: string | null
  status: FriendStatus | null
  direction: FriendshipDirection | null
}

export const usersApi = {
  search: (term: string, limit = 20, offset = 0) =>
    client.get<ApiResponse<PublicUserSearchResult[]>>('/users/search', {
      params: { q: term, limit, offset },
    }),

  getProfile: (id: string) => client.get<ApiResponse<UserProfileView>>(`/users/${id}/profile`),

  listPlans: (id: string) => client.get<ApiResponse<TripPlan[]>>(`/users/${id}/plans`),

  updateMe: (data: { display_name?: string; bio?: string; home_city?: string }) =>
    client.patch<ApiResponse<UserProfile>>('/users/me', data),

  uploadAvatar: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return client.post<ApiResponse<UserProfile>>('/users/me/avatar', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
}
