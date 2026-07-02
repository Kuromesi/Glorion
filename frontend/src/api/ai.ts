import client from './client'
import type { ApiResponse } from '../types/api'
import type { AvailableModel, UserSettings } from '../types/settings'

export interface Conversation {
  id: string
  user_id: string
  plan_id: string | null
  conv_type: string
  title: string | null
  status: string
  model: string
  message_count: number
  created_at: string
  updated_at: string
}

export interface ChatMessage {
  id: string
  conversation_id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  tool_calls?: unknown
  tool_results?: unknown
  created_at: string
}

export interface PendingAiPoint {
  day_index: number
  name: string
  address: string | null
  amap_poi_id: string | null
  city: string | null
  longitude: number
  latitude: number
  stay_minutes: number | null
  note: string | null
}

export const aiApi = {
  getModels: () =>
    client.get<ApiResponse<{ models: AvailableModel[] }>>('/ai/models'),

  getSettings: () =>
    client.get<ApiResponse<UserSettings>>('/users/me/settings'),

  updateSettings: (data: { default_model: string }) =>
    client.patch<ApiResponse<UserSettings>>('/users/me/settings', data),

  createConversation: (data: { conv_type: string; plan_id?: string; model: string }) =>
    client.post<ApiResponse<Conversation>>('/ai/conversations', data),

  listConversations: () =>
    client.get<ApiResponse<Conversation[]>>('/ai/conversations'),

  getConversation: (id: string) =>
    client.get<ApiResponse<{ conversation: Conversation; messages: ChatMessage[] }>>(`/ai/conversations/${id}`),

  deleteConversation: (id: string) =>
    client.delete(`/ai/conversations/${id}`),

  sendMessage: (conversationId: string, content: string, modelOverride?: string) =>
    client.post<ApiResponse<{ role: string; content: string; pending_points: PendingAiPoint[] }>>(`/ai/conversations/${conversationId}/messages`, {
      content,
      model_override: modelOverride,
    }),
}
