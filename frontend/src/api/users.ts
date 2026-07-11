import client from './client'
import type { FriendStatus, FriendshipDirection } from './friends'
import type { ApiResponse } from '../types/api'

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
}
