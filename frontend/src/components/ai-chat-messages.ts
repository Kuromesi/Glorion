import type { AiPlanOption, AiQuestion, ChatMessage } from '../api/ai'
import { parseAiStreamEvent } from '../api/ai'

export interface ChatPanelMessage {
  role: 'ai' | 'user'
  text: string
  streaming?: boolean
  question?: AiQuestion
  planOptions?: AiPlanOption[]
  answeredValue?: string
  customAnswerOpen?: boolean
  customAnswerDraft?: string
}

export const initialAiMessage: ChatPanelMessage = {
  role: 'ai',
  text: '你好！我是你的 AI 旅行助手。有什么可以帮你的吗？',
}

// Shown for a plan-options message when the model produced no accompanying text
// (used both live and when rebuilding history).
export const PLAN_OPTIONS_FALLBACK_TEXT =
  '我准备了几个可预览的方案。点击任意方案，地图会显示临时点位和路线。'

// The backend persists ask_user / preview_plan_options payloads into the
// assistant message's tool_calls (see backend assistant_tool_calls). Rebuild them
// through the same parser as the live SSE path so restored data is validated and
// shaped identically.
function reconstructQuestion(toolCalls: unknown): AiQuestion | undefined {
  const meta = toolCalls as { question?: unknown } | null
  if (!meta || typeof meta !== 'object' || meta.question == null) return undefined
  const event = parseAiStreamEvent('question', JSON.stringify(meta.question))
  return event?.type === 'question' ? event.question : undefined
}

function reconstructPlanOptions(toolCalls: unknown): AiPlanOption[] | undefined {
  const meta = toolCalls as { plan_options?: unknown } | null
  if (!meta || typeof meta !== 'object' || meta.plan_options == null) return undefined
  const event = parseAiStreamEvent('plan_options', JSON.stringify({ options: meta.plan_options }))
  return event?.type === 'plan_options' ? event.options : undefined
}

// Convert persisted conversation history into panel messages, restoring the
// question / plan-option buttons (and their answered state) so a page refresh
// shows the same interactive chat as the live stream.
export function toPanelMessages(history: ChatMessage[]): ChatPanelMessage[] {
  const relevant = history.filter(
    message => message.role === 'user' || message.role === 'assistant',
  )
  const messages = relevant.map<ChatPanelMessage>((message, index) => {
    if (message.role !== 'assistant') {
      return { role: 'user', text: message.content }
    }
    const panelMessage: ChatPanelMessage = { role: 'ai', text: message.content }

    const question = reconstructQuestion(message.tool_calls)
    if (question) {
      panelMessage.question = question
      // A question the user already answered is immediately followed by their
      // reply; mark it answered so the restored buttons render selected/disabled,
      // matching the live post-answer state (see handleQuestionOption).
      const next = relevant[index + 1]
      if (next?.role === 'user') panelMessage.answeredValue = next.content
    }

    const planOptions = reconstructPlanOptions(message.tool_calls)
    if (planOptions && planOptions.length > 0) {
      panelMessage.planOptions = planOptions
      if (!panelMessage.text) panelMessage.text = PLAN_OPTIONS_FALLBACK_TEXT
    }

    return panelMessage
  })
  return messages.length > 0 ? messages : [initialAiMessage]
}
