import client from './client'
import type { ApiResponse } from '../types/api'

export type FriendStatus = 'pending' | 'accepted' | 'declined' | 'blocked'
export type FriendshipDirection = 'incoming' | 'outgoing'

export interface Friendship {
  id: string
  requester_id: string
  addressee_id: string
  status: FriendStatus
  source: string
  created_at: string
  updated_at: string
  friend_id: string
  friend_display_name: string
  friend_avatar_url: string | null
  shared_trips: number
  online: boolean
  last_seen_at: string | null
  is_editing: boolean
}

export type FriendRequest = Friendship

export interface FriendSuggestion {
  user_id: string
  display_name: string
  avatar_url: string | null
  shared_trips: number
  friendship_id: string | null
  status: FriendStatus | null
  direction: FriendshipDirection | null
}

export interface FriendCode {
  friend_code: string
  share_url: string
}

export interface SendFriendRequest {
  email?: string
  phone?: string
  friend_code?: string
  user_id?: string
}

export interface FeedActor {
  id: string
  name: string
  avatar_url: string | null
}

export interface FeedTrip {
  id: string
  title: string
  meta?: string | null
}

export interface FeedAction {
  type: string
  target_id?: string | null
  plan_id?: string | null
}

export interface FeedEvent {
  id: string
  type: string
  actor: FeedActor
  time: string
  trip?: FeedTrip | null
  action?: FeedAction | null
  online?: boolean
  is_editing?: boolean
}

export const friendsApi = {
  list: () => client.get<ApiResponse<Friendship[]>>('/friends'),
  requests: () => client.get<ApiResponse<FriendRequest[]>>('/friends/requests'),
  send: (data: SendFriendRequest) => client.post<ApiResponse<Friendship>>('/friends', data),
  respond: (id: string, status: 'accepted' | 'declined') =>
    client.patch<ApiResponse<Friendship>>(`/friends/${id}`, { status }),
  remove: (id: string) => client.delete<ApiResponse<void>>(`/friends/${id}`),
  suggestions: () => client.get<ApiResponse<FriendSuggestion[]>>('/friends/suggestions'),
  feed: () => client.get<ApiResponse<FeedEvent[]>>('/friends/feed'),
  friendCode: () => client.get<ApiResponse<FriendCode>>('/me/friend-code'),
  rotateFriendCode: () => client.post<ApiResponse<FriendCode>>('/me/friend-code/rotate'),
}
