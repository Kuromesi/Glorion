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
  summary: string | null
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
  created_at: string
}

export interface PendingAiPoint {
  day_index: number
  name: string
  address: string | null
  amap_poi_id: string | null
  point_type: string | null
  city: string | null
  longitude: number
  latitude: number
  stay_minutes: number | null
  note: string | null
}

export interface AiPlanOption {
  id: string
  title: string
  summary: string | null
  points: PendingAiPoint[]
}

export interface AiQuestionOption {
  label: string
  value: string
}

export interface AiQuestion {
  question: string
  options: AiQuestionOption[]
  allowFreeText: boolean
}

export type AiStreamEvent =
  | { type: 'status'; phase: string; label: string }
  | { type: 'delta'; text: string }
  | { type: 'tool'; name: string; label: string }
  | { type: 'question'; question: AiQuestion }
  | { type: 'plan_options'; options: AiPlanOption[] }
  | { type: 'pending_points'; points: PendingAiPoint[] }
  | { type: 'done'; content: string }
  | { type: 'error'; message: string }

// Keep only points with a non-empty name and finite coordinates. Applied to both
// live stream events and (via reconstruction) persisted history, so malformed
// points from either source never reach the map layer.
function validPoints(raw: unknown): PendingAiPoint[] {
  if (!Array.isArray(raw)) return []
  return (raw as PendingAiPoint[]).filter(
    point =>
      typeof point?.name === 'string' &&
      point.name.trim().length > 0 &&
      Number.isFinite(point.longitude) &&
      Number.isFinite(point.latitude),
  )
}

export function parseAiStreamEvent(event: string, rawData: string): AiStreamEvent | null {
  let data: any = {}
  try {
    data = JSON.parse(rawData)
  } catch {
    return null
  }

  switch (event) {
    case 'status':
      return {
        type: 'status',
        phase: typeof data.phase === 'string' ? data.phase : '',
        label: typeof data.label === 'string' ? data.label : '',
      }
    case 'delta':
      return typeof data.text === 'string' ? { type: 'delta', text: data.text } : null
    case 'tool':
      return {
        type: 'tool',
        name: typeof data.name === 'string' ? data.name : '',
        label: typeof data.label === 'string' ? data.label : '',
      }
    case 'question': {
      const question = typeof data.question === 'string' ? data.question : ''
      const options = Array.isArray(data.options)
        ? data.options
            .map((option: any) => {
              const label = typeof option?.label === 'string' ? option.label : ''
              const value = typeof option?.value === 'string' ? option.value : label
              return { label, value }
            })
            .filter((option: AiQuestionOption) => option.label.trim().length > 0 && option.value.trim().length > 0)
        : []
      // Empty/malformed options are OK: the panel always shows a free-text entry,
      // so keep the question as a free-text prompt rather than dropping it (which
      // stranded the user on the intro sentence). Only drop when there is no question.
      if (!question.trim()) return null
      return {
        type: 'question',
        question: {
          question,
          options,
          allowFreeText: true,
        },
      }
    }
    case 'plan_options': {
      const options = Array.isArray(data.options)
        ? data.options
            .map((option: any) => ({
              id: typeof option?.id === 'string' ? option.id : '',
              title: typeof option?.title === 'string' ? option.title : '',
              summary: typeof option?.summary === 'string' ? option.summary : null,
              points: validPoints(option?.points),
            }))
            .filter(
              (option: AiPlanOption) =>
                option.id.trim().length > 0 && option.title.trim().length > 0 && option.points.length > 0,
            )
        : []
      return options.length > 0 ? { type: 'plan_options', options } : null
    }
    case 'pending_points':
      return { type: 'pending_points', points: validPoints(data.points) }
    case 'done':
      return { type: 'done', content: data.content ?? '' }
    case 'error':
      return { type: 'error', message: data.message ?? '请求失败，请重试' }
    default:
      return null
  }
}

export const aiApi = {
  getModels: () => client.get<ApiResponse<{ models: AvailableModel[] }>>('/ai/models'),

  generatePlanTitle: (prompt: string) =>
    client.post<ApiResponse<{ title: string }>>(
      '/ai/plan-title',
      { prompt },
      // Generous: this runs in the background (editor already open) and the
      // configured model can take ~30s; a short timeout would abort a good call.
      { timeout: 45000 },
    ),

  getSettings: () => client.get<ApiResponse<UserSettings>>('/users/me/settings'),

  updateSettings: (data: { default_model: string; ai_memory_enabled?: boolean }) =>
    client.patch<ApiResponse<UserSettings>>('/users/me/settings', data),

  createConversation: (data: { conv_type: string; plan_id?: string; model: string }) =>
    client.post<ApiResponse<Conversation>>('/ai/conversations', data),

  listConversations: () => client.get<ApiResponse<Conversation[]>>('/ai/conversations'),

  getConversation: (id: string) =>
    client.get<ApiResponse<{ conversation: Conversation; messages: ChatMessage[] }>>(`/ai/conversations/${id}`),

  deleteConversation: (id: string) => client.delete(`/ai/conversations/${id}`),

  sendMessageStream: async (
    conversationId: string,
    content: string,
    modelOverride: string | undefined,
    handlers: {
      onStatus?: (phase: string, label: string) => void
      onDelta: (text: string) => void
      onTool: (name: string, label: string) => void
      onQuestion: (question: AiQuestion) => void
      onPlanOptions: (options: AiPlanOption[]) => void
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
      const event = parseAiStreamEvent(msg.event, msg.data)
      if (!event) return
      switch (event.type) {
        case 'status':
          handlers.onStatus?.(event.phase, event.label)
          break
        case 'delta':
          handlers.onDelta(event.text)
          break
        case 'tool':
          handlers.onTool(event.name, event.label)
          break
        case 'question':
          handlers.onQuestion(event.question)
          break
        case 'plan_options':
          handlers.onPlanOptions(event.options)
          break
        case 'pending_points':
          handlers.onPendingPoints(event.points)
          break
        case 'done':
          handlers.onDone(event.content)
          break
        case 'error':
          handlers.onError(event.message)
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
