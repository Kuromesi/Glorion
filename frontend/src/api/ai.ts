import client from './client'
import { createSseParser } from './sse'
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

  sendMessageStream: async (
    conversationId: string,
    content: string,
    modelOverride: string | undefined,
    handlers: {
      onDelta: (text: string) => void
      onTool: (name: string, label: string) => void
      onPendingPoints: (points: PendingAiPoint[]) => void
      onDone: (fullContent: string) => void
      onError: (message: string) => void
    },
    signal?: AbortSignal,
  ): Promise<void> => {
    const token = localStorage.getItem('access_token')
    const res = await fetch(`/api/v1/ai/conversations/${conversationId}/messages/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ content, model_override: modelOverride }),
      signal,
    })

    if (res.status === 401) {
      localStorage.removeItem('access_token')
      window.location.href = '/login'
      return
    }
    if (!res.ok || !res.body) {
      handlers.onError(`请求失败 (${res.status})`)
      return
    }

    const parser = createSseParser(msg => {
      let data: any = {}
      try {
        data = JSON.parse(msg.data)
      } catch {
        return
      }
      switch (msg.event) {
        case 'delta':
          if (typeof data.text === 'string') handlers.onDelta(data.text)
          break
        case 'tool':
          handlers.onTool(data.name ?? '', data.label ?? '')
          break
        case 'pending_points':
          handlers.onPendingPoints((data.points ?? []) as PendingAiPoint[])
          break
        case 'done':
          handlers.onDone(data.content ?? '')
          break
        case 'error':
          handlers.onError(data.message ?? '请求失败，请重试')
          break
      }
    })

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        parser(decoder.decode(value, { stream: true }))
      }
      parser(decoder.decode())
    } catch (err: any) {
      if (!signal?.aborted && err?.name !== 'AbortError') {
        handlers.onError(err?.message ?? '连接中断')
      }
    } finally {
      reader.releaseLock()
    }
  },
}
