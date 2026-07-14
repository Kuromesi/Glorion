import { useState, useEffect, useRef } from 'react'
import type { TripPlan } from '../types/api'
import type { PlanPoint } from '../api/points'
import type { AiPlanOption, PendingAiPoint } from '../api/ai'
import { aiApi } from '../api/ai'
import { useAiModels, useAiSettings } from '../hooks/use-ai'
import ModelChip from './ModelChip'
import MarkdownMessage from './MarkdownMessage'
import PlanCard from './plan-card/PlanCard'
import AIProcessDisclosure from './AIProcessDisclosure'
import { appendCompletedProcessStep } from './ai-process-activity'
import { useToast } from './toast-context'
import './AIChatPanel.css'
import {
  PLAN_OPTIONS_FALLBACK_TEXT,
  initialAiMessage,
  toPanelMessages,
  type ChatPanelMessage,
} from './ai-chat-messages'

// A model-provided "catch-all" option (其他 / 其它 / 都行 / 自定义 / other …) means
// "let me type my own answer", not a concrete choice. The app always offers a
// free-text entry, so such options should open the input instead of sending a
// pre-baked value.
const isOtherOption = (label: string): boolean => {
  const s = label.trim()
  return /^其[他它]/.test(s) || /^以上都不/.test(s) || /^(都行|都可以|随便|自定义|other)$/i.test(s)
}

interface Props {
  plan: TripPlan
  points: PlanPoint[]
  onClose: () => void
  onRefreshPoints?: () => void
  onPendingPoints?: (points: PendingAiPoint[]) => void
  onPreviewPlanOption?: (option: AiPlanOption, locked: boolean) => void
  onAdoptPlanOption?: (option: AiPlanOption) => void
  activePreviewPlanOptionId?: string | null
  adoptedPlanOptionId?: string | null
  initialPrompt?: string
}

interface ProcessSummary {
  elapsedSeconds: number
}

export default function AIChatPanel({
  plan,
  points,
  onClose,
  onRefreshPoints,
  onPendingPoints,
  onPreviewPlanOption,
  onAdoptPlanOption,
  activePreviewPlanOptionId,
  adoptedPlanOptionId,
  initialPrompt,
}: Props) {
  const [messages, setMessages] = useState<ChatPanelMessage[]>([initialAiMessage])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [toolStatus, setToolStatus] = useState<string | null>(null)
  // Label for the "still working" row shown during model think-pauses (before
  // any text/tool). Overridable by a server `status` event; defaults to 思考.
  const [statusLabel, setStatusLabel] = useState('正在思考…')
  const [completedProcessSteps, setCompletedProcessSteps] = useState<string[]>([])
  const [processSummary, setProcessSummary] = useState<ProcessSummary | null>(null)
  const [processRunId, setProcessRunId] = useState(0)
  const activeProcessLabelRef = useRef<string | null>(null)
  const completedProcessStepsRef = useRef<string[]>([])
  const processStartedAtRef = useRef<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  // Synchronous re-entrancy lock: `loading` state updates asynchronously, so a
  // rapid double-click can pass the loading guard twice before React re-renders.
  const sendingRef = useRef(false)
  const initialSentRef = useRef(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const { showToast } = useToast()

  // Models and default model come from shared React Query caches (see use-ai),
  // so reopening the panel shows the real partner immediately instead of
  // flashing the hardcoded placeholder id.
  const { data: models = [] } = useAiModels()
  const { data: aiSettings, isSuccess: settingsOk, isError: settingsErr } = useAiSettings()
  const settingsLoaded = settingsOk || settingsErr
  const defaultModel = aiSettings?.default_model ?? 'claude-opus-4-6'
  // Per-session override chosen via the model chip; falls back to the default.
  const [modelOverride, setModelOverride] = useState<string | null>(null)
  const currentModel = modelOverride ?? defaultModel
  const contextLabel =
    points.length > 0 ? `${points.length} 个地点：${points.map(p => p.name).join('、')}` : '还没有地点'

  useEffect(() => {
    if (settingsErr) showToast('AI 设置加载失败，已使用默认模型', 'error')
  }, [settingsErr, showToast])

  useEffect(() => {
    if (!settingsLoaded) return

    let cancelled = false
    setHistoryLoading(true)
    aiApi
      .createConversation({
        conv_type: 'edit_assist',
        plan_id: plan.id,
        model: currentModel,
      })
      .then(({ data }) => {
        const id = data.data.id
        if (cancelled) return null
        setConversationId(id)
        return aiApi.getConversation(id)
      })
      .then(result => {
        if (!result || cancelled) return
        setMessages(toPanelMessages(result.data.data.messages))
      })
      .catch(() => {
        if (!cancelled) {
          setMessages([initialAiMessage])
          showToast('AI 对话历史加载失败，已开始新对话', 'error')
        }
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false)
      })

    return () => {
      cancelled = true
    }
    // Intentionally excludes currentModel: the conversation is one-per-plan and the
    // model is sent per-message (model_override), so switching models must NOT
    // reload history or recreate the conversation. currentModel here only stamps
    // the initial model at first creation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsLoaded, plan.id, showToast])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  useEffect(() => () => abortRef.current?.abort(), [])

  const ensureConversation = async (model: string): Promise<string> => {
    if (conversationId) return conversationId
    const { data } = await aiApi.createConversation({
      conv_type: 'edit_assist',
      plan_id: plan.id,
      model,
    })
    const id = data.data.id
    setConversationId(id)
    return id
  }

  const resetProcessActivity = () => {
    activeProcessLabelRef.current = '正在思考…'
    completedProcessStepsRef.current = []
    processStartedAtRef.current = Date.now()
    setCompletedProcessSteps([])
    setProcessSummary(null)
    setProcessRunId(value => value + 1)
  }

  const moveProcessActivity = (nextLabel: string) => {
    const label = nextLabel.trim()
    if (!label || activeProcessLabelRef.current === label) return

    const nextSteps = appendCompletedProcessStep(completedProcessStepsRef.current, activeProcessLabelRef.current)
    if (nextSteps !== completedProcessStepsRef.current) {
      completedProcessStepsRef.current = nextSteps
      setCompletedProcessSteps(nextSteps)
    }
    activeProcessLabelRef.current = label
  }

  const completeProcessActivity = () => {
    const nextSteps = appendCompletedProcessStep(completedProcessStepsRef.current, activeProcessLabelRef.current)
    completedProcessStepsRef.current = nextSteps
    activeProcessLabelRef.current = null
    setCompletedProcessSteps(nextSteps)

    const startedAt = processStartedAtRef.current
    setProcessSummary({
      elapsedSeconds: startedAt == null ? 0 : Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
    })
  }

  const sendText = async (text: string) => {
    const userMsg = text.trim()
    if (!userMsg || sendingRef.current || loading || historyLoading) return
    sendingRef.current = true
    setMessages(prev => [...prev, { role: 'user', text: userMsg }, { role: 'ai', text: '', streaming: true }])
    setInput('')
    setLoading(true)
    setToolStatus(null)
    setStatusLabel('正在思考…')
    resetProcessActivity()

    const appendToLastAi = (fn: (prevText: string) => string, clearStreaming = false) => {
      setMessages(prev => {
        const next = [...prev]
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].role === 'ai') {
            next[i] = {
              ...next[i],
              text: fn(next[i].text),
              streaming: clearStreaming ? false : next[i].streaming,
            }
            break
          }
        }
        return next
      })
    }

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    try {
      const convId = await ensureConversation(currentModel)
      let gotPending = false
      let gotQuestion = false
      await aiApi.sendMessageStream(
        convId,
        userMsg,
        currentModel,
        {
          onStatus: (_phase, label) => {
            if (label) {
              setStatusLabel(label)
              moveProcessActivity(label)
            }
          },
          onDelta: text => {
            setToolStatus(null)
            moveProcessActivity('正在生成…')
            appendToLastAi(prev => prev + text)
          },
          onTool: (_name, label) => {
            setToolStatus(label)
            moveProcessActivity(label)
          },
          onQuestion: question => {
            gotQuestion = true
            setToolStatus(null)
            completeProcessActivity()
            setMessages(prev => {
              const next = [...prev]
              const lastIndex = next.length - 1
              if (lastIndex >= 0 && next[lastIndex].role === 'ai' && next[lastIndex].streaming) {
                next[lastIndex] = {
                  ...next[lastIndex],
                  text: question.question,
                  question,
                  streaming: false,
                }
                return next
              }
              return [...next, { role: 'ai', text: question.question, question }]
            })
          },
          onPlanOptions: options => {
            setToolStatus(null)
            setMessages(prev => {
              const next = [...prev]
              const lastIndex = next.length - 1
              if (lastIndex >= 0 && next[lastIndex].role === 'ai' && next[lastIndex].streaming) {
                next[lastIndex] = {
                  ...next[lastIndex],
                  text: next[lastIndex].text || PLAN_OPTIONS_FALLBACK_TEXT,
                  planOptions: options,
                }
                return next
              }
              return [...next, { role: 'ai', text: PLAN_OPTIONS_FALLBACK_TEXT, planOptions: options }]
            })
          },
          onPendingPoints: points => {
            gotPending = true
            if (points.length > 0) onPendingPoints?.(points)
          },
          onDone: fullContent => {
            setToolStatus(null)
            completeProcessActivity()
            if (gotQuestion) {
              const text = fullContent.trim()
              if (text.length > 0) {
                setMessages(prev => {
                  const last = prev[prev.length - 1]
                  if (last?.role === 'ai' && last.question && last.text === text) return prev
                  return [...prev, { role: 'ai', text }]
                })
              }
            } else {
              const finalText =
                fullContent && fullContent.trim().length > 0 ? fullContent : '已处理，请查看地图上的候选标点。'
              appendToLastAi(() => finalText, true)
            }
            // Refresh saved points unless we already streamed pending candidates,
            // regardless of whether the turn also ended with a question.
            if (!gotPending) onRefreshPoints?.()
          },
          onError: message => {
            setToolStatus(null)
            completeProcessActivity()
            appendToLastAi(prev => (prev ? `${prev}\n\n⚠️ ${message}` : `⚠️ ${message}`), true)
          },
        },
        controller.signal,
      )
    } catch (err: any) {
      setToolStatus(null)
      completeProcessActivity()
      if (controller.signal.aborted) {
        // User-initiated stop: preserve partial text, append marker, close streaming
        setMessages(prev => {
          const next = [...prev]
          for (let i = next.length - 1; i >= 0; i--) {
            if (next[i].role === 'ai') {
              const text = next[i].text || ''
              next[i] = { ...next[i], text: text + '\n\n⏹ 已停止生成', streaming: false }
              break
            }
          }
          return next
        })
      } else {
        // Genuine error: append error message as before
        appendToLastAi(
          prev => (prev ? `${prev}\n\n⚠️ ${err.message ?? '请求失败'}` : `⚠️ ${err.message ?? '请求失败'}`),
          true,
        )
      }
    } finally {
      setLoading(false)
      sendingRef.current = false
      abortRef.current = null
    }
  }

  const handleStop = () => {
    abortRef.current?.abort()
  }

  // Auto-send the homepage agent prompt once, after the (new) conversation's history
  // has loaded. Guarded so re-renders / refreshes never re-send.
  useEffect(() => {
    if (initialSentRef.current) return
    if (historyLoading || !initialPrompt?.trim()) return
    initialSentRef.current = true
    void sendText(initialPrompt)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyLoading, initialPrompt])

  const handleSend = async () => {
    await sendText(input)
  }

  const handleQuestionOption = (messageIndex: number, value: string) => {
    if (loading || sendingRef.current || messages[messageIndex]?.answeredValue) return
    setMessages(prev => prev.map((msg, i) => (i === messageIndex ? { ...msg, answeredValue: value } : msg)))
    void sendText(value)
  }

  const handlePreviewPlanOption = (option: AiPlanOption, locked: boolean) => {
    onPreviewPlanOption?.(option, locked)
  }

  const openCustomQuestionAnswer = (messageIndex: number) => {
    if (loading) return
    setMessages(prev => prev.map((msg, i) => (i === messageIndex ? { ...msg, customAnswerOpen: true } : msg)))
  }

  const updateCustomQuestionAnswer = (messageIndex: number, value: string) => {
    setMessages(prev => prev.map((msg, i) => (i === messageIndex ? { ...msg, customAnswerDraft: value } : msg)))
  }

  const submitCustomQuestionAnswer = (messageIndex: number) => {
    if (loading || sendingRef.current || messages[messageIndex]?.answeredValue) return
    const answer = messages[messageIndex]?.customAnswerDraft?.trim() ?? ''
    if (!answer) return
    setMessages(prev => prev.map((msg, i) => (i === messageIndex ? { ...msg, answeredValue: answer } : msg)))
    void sendText(answer)
  }

  const handleModelChange = (modelId: string) => {
    abortRef.current?.abort()
    setToolStatus(null)
    setCompletedProcessSteps([])
    setProcessSummary(null)
    activeProcessLabelRef.current = null
    completedProcessStepsRef.current = []
    setLoading(false)
    setModelOverride(modelId)
    setMessages(prev => [
      ...prev,
      { role: 'ai', text: `已切换到 ${models.find(m => m.id === modelId)?.name ?? modelId}，后续回复会使用这个模型。` },
    ])
  }

  const handleClearConversation = async () => {
    if (!conversationId || loading || historyLoading) return
    const confirmed = window.confirm('清除当前计划的 AI 对话历史？此操作不可撤销。')
    if (!confirmed) return

    abortRef.current?.abort()
    setLoading(false)
    setToolStatus(null)
    setCompletedProcessSteps([])
    setProcessSummary(null)
    activeProcessLabelRef.current = null
    completedProcessStepsRef.current = []
    try {
      await aiApi.deleteConversation(conversationId)
      setConversationId(null)
      setMessages([initialAiMessage])
      const { data } = await aiApi.createConversation({
        conv_type: 'edit_assist',
        plan_id: plan.id,
        model: currentModel,
      })
      setConversationId(data.data.id)
    } catch {
      showToast('清除 AI 对话失败，请重试', 'error')
    }
  }

  const lastMsg = messages[messages.length - 1]
  // A progress row is shown for the ENTIRE streaming turn (gated on the AI
  // message's `streaming` flag, which onQuestion/onDone clear), so it never
  // disappears during a model think-pause between text and the next event.
  const turnStreaming = loading && lastMsg?.role === 'ai' && lastMsg.streaming === true
  // While tokens are arriving, "正在生成…"; before any text, the think label.
  const progressLabel = lastMsg?.role === 'ai' && lastMsg.text.length > 0 ? '正在生成…' : statusLabel

  return (
    <div
      style={{
        flex: 1,
        background: 'var(--surface)',
        borderRadius: '18px 18px 0 0',
        marginTop: -16,
        position: 'relative',
        zIndex: 15,
        boxShadow: '0 -8px 30px rgba(0,0,0,0.06)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <div style={{ width: 36, height: 4, background: 'var(--text-faint)', borderRadius: 2, margin: '10px auto 0' }} />

      <div
        style={{
          padding: '10px 16px 8px',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div
          style={{
            width: 24,
            height: 24,
            borderRadius: '50%',
            background: 'var(--primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth="2">
            <path d="M4 4h12v10H8l-4 3V4z" />
          </svg>
        </div>
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary)' }}>AI 旅行助手</div>
          <div style={{ fontSize: 9, color: 'var(--text-muted)' }}>{contextLabel}</div>
        </div>
        {models.length > 0 && (
          <ModelChip
            models={models}
            currentModel={currentModel}
            defaultModel={defaultModel}
            onChange={handleModelChange}
          />
        )}
        <button
          aria-label="清除 AI 对话历史"
          onClick={handleClearConversation}
          disabled={!conversationId || loading || historyLoading}
          style={{
            background: 'none',
            border: 'none',
            cursor: conversationId && !loading && !historyLoading ? 'pointer' : 'default',
            fontSize: 12,
            color: 'var(--text-muted)',
            padding: '0 6px',
            minHeight: 44,
            opacity: conversationId && !loading && !historyLoading ? 1 : 0.45,
          }}
        >
          清除
        </button>
        <button
          aria-label="收起 AI 助手"
          onClick={onClose}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            fontSize: 13,
            color: 'var(--text-muted)',
            padding: '0 10px',
            minHeight: 44,
          }}
        >
          收起 ↓
        </button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px' }}>
        {historyLoading && (
          <div style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: 8 }}>
            <div
              style={{
                padding: '8px 12px',
                borderRadius: '12px 12px 12px 2px',
                background: 'color-mix(in srgb, var(--primary) 7%, transparent)',
                fontSize: 12,
                color: 'var(--primary)',
              }}
            >
              正在加载对话历史…
            </div>
          </div>
        )}
        {messages.map((msg, i) => {
          // Hide empty AI message bubbles; loading and tool states are rendered separately below.
          // Keep bubbles that carry a question or plan options even when text is empty.
          if (msg.role === 'ai' && !msg.text && !msg.question && !msg.planOptions?.length) return null
          return (
            <div
              key={i}
              className={`ai-chat-message-row ai-chat-message-row--${msg.role === 'user' ? 'user' : 'assistant'}`}
            >
              <div className={`ai-chat-message ai-chat-message--${msg.role === 'user' ? 'user' : 'assistant'}`}>
                {msg.role === 'user' ? (
                  msg.text
                ) : (
                  <>
                    <MarkdownMessage content={msg.text} />
                    {msg.planOptions &&
                      msg.planOptions.length > 0 &&
                      (() => {
                        const options = msg.planOptions
                        // A plan group locks in two cases: (1) a plan was just adopted this session
                        // (adoptedPlanOptionId — ephemeral, lost on refresh), or (2) the conversation
                        // has moved on past this bubble (a later message exists). Case (2) is derived
                        // from the persisted history, so the lock survives a refresh — mirroring how
                        // ask_user options stay answered/locked (see ai-chat-messages.ts:59-63).
                        const hasLaterMessage = messages
                          .slice(i + 1)
                          .some(
                            m =>
                              (m.role === 'user' && !!m.text) ||
                              (m.role === 'ai' && (!!m.text || !!m.question || !!m.planOptions?.length)),
                          )
                        const groupLocked = options.some(o => o.id === adoptedPlanOptionId) || hasLaterMessage
                        return (
                          <PlanCard
                            options={options}
                            activePreviewId={activePreviewPlanOptionId}
                            adoptedId={adoptedPlanOptionId}
                            groupLocked={groupLocked}
                            onPreview={handlePreviewPlanOption}
                            onAdopt={option => onAdoptPlanOption?.(option)}
                          />
                        )
                      })()}
                    {msg.question && (
                      <>
                        <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                          {msg.question.options.map(option => {
                            const answered = Boolean(msg.answeredValue)
                            // A model catch-all option opens the free-text input instead of sending its canned value.
                            const asFreeText = isOtherOption(option.label)
                            // Match value OR label: restored answers come from the
                            // following user message, whose text may equal either.
                            const selected =
                              !asFreeText &&
                              !!msg.answeredValue &&
                              (msg.answeredValue === option.value || msg.answeredValue === option.label)
                            return (
                              <button
                                key={option.value}
                                type="button"
                                onClick={() =>
                                  asFreeText ? openCustomQuestionAnswer(i) : handleQuestionOption(i, option.value)
                                }
                                disabled={loading || answered}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 10,
                                  width: '100%',
                                  textAlign: 'left',
                                  minHeight: 44,
                                  padding: '10px 12px',
                                  borderRadius: 12,
                                  border: asFreeText
                                    ? '1.5px dashed var(--primary-20)'
                                    : selected
                                      ? '1.5px solid var(--primary)'
                                      : '1.5px solid var(--border)',
                                  background: selected ? 'var(--primary-10)' : 'var(--surface)',
                                  color: asFreeText ? 'var(--text-muted)' : 'var(--text)',
                                  fontSize: 12.5,
                                  fontWeight: 700,
                                  cursor: loading || answered ? 'default' : 'pointer',
                                  opacity: answered && !selected ? 0.5 : 1,
                                  transition: 'border-color .16s, background .16s, opacity .16s',
                                }}
                              >
                                <span style={{ flex: 1, minWidth: 0 }}>{option.label}</span>
                                {asFreeText ? (
                                  <span style={{ fontSize: 13, flexShrink: 0 }}>✎</span>
                                ) : (
                                  <span
                                    style={{
                                      width: 20,
                                      height: 20,
                                      borderRadius: '50%',
                                      flexShrink: 0,
                                      border: selected ? '2px solid var(--primary)' : '2px solid var(--text-faint)',
                                      background: selected ? 'var(--primary)' : 'transparent',
                                      display: 'grid',
                                      placeItems: 'center',
                                      transition: 'border-color .16s, background .16s',
                                    }}
                                  >
                                    {selected && (
                                      <span style={{ color: '#fff', fontSize: 11, fontWeight: 900, lineHeight: 1 }}>
                                        ✓
                                      </span>
                                    )}
                                  </span>
                                )}
                              </button>
                            )
                          })}
                          {msg.question.allowFreeText &&
                            !msg.answeredValue &&
                            !msg.question.options.some(o => isOtherOption(o.label)) && (
                              <button
                                type="button"
                                onClick={() => openCustomQuestionAnswer(i)}
                                disabled={loading}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 10,
                                  width: '100%',
                                  textAlign: 'left',
                                  minHeight: 44,
                                  padding: '10px 12px',
                                  borderRadius: 12,
                                  border: '1.5px dashed var(--primary-20)',
                                  background: 'var(--surface)',
                                  color: 'var(--text-muted)',
                                  fontSize: 12.5,
                                  fontWeight: 700,
                                  cursor: loading ? 'default' : 'pointer',
                                }}
                              >
                                <span style={{ flex: 1, minWidth: 0 }}>其他…</span>
                                <span style={{ fontSize: 13, flexShrink: 0 }}>✎</span>
                              </button>
                            )}
                        </div>
                        {msg.question.allowFreeText && msg.customAnswerOpen && !msg.answeredValue && (
                          <div style={{ display: 'flex', gap: 6, marginTop: 8, width: '100%' }}>
                            <input
                              value={msg.customAnswerDraft ?? ''}
                              onChange={e => updateCustomQuestionAnswer(i, e.target.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                  submitCustomQuestionAnswer(i)
                                }
                              }}
                              placeholder="输入你的答案"
                              autoFocus
                              style={{
                                minWidth: 0,
                                flex: 1,
                                background: 'var(--surface)',
                                border: '1.5px solid var(--primary-20)',
                                borderRadius: 10,
                                padding: '9px 11px',
                                fontSize: 12.5,
                                color: 'var(--text)',
                                outline: 'none',
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => submitCustomQuestionAnswer(i)}
                              disabled={!msg.customAnswerDraft?.trim()}
                              style={{
                                minHeight: 44,
                                padding: '0 15px',
                                borderRadius: 10,
                                border: 'none',
                                background: msg.customAnswerDraft?.trim() ? 'var(--primary)' : 'var(--border)',
                                color: '#fff',
                                fontSize: 12,
                                fontWeight: 800,
                                cursor: msg.customAnswerDraft?.trim() ? 'pointer' : 'default',
                                flexShrink: 0,
                              }}
                            >
                              发送
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          )
        })}
        <AIProcessDisclosure
          key={`${processRunId}-${processSummary ? 'complete' : 'live'}`}
          activeLabel={toolStatus || turnStreaming ? (toolStatus ?? progressLabel) : null}
          completedSteps={completedProcessSteps}
          elapsedSeconds={processSummary?.elapsedSeconds ?? null}
          isComplete={processSummary != null && !turnStreaming}
        />
        <div ref={messagesEndRef} />
      </div>

      <div
        style={{
          padding: '8px 12px 12px',
          borderTop: '1px solid var(--border)',
          display: 'flex',
          gap: 8,
          alignItems: 'center',
        }}
      >
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && !e.nativeEvent.isComposing && handleSend()}
          placeholder="问 AI 任何问题…"
          style={{
            flex: 1,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 16,
            padding: '8px 14px',
            fontSize: 12,
            outline: 'none',
            color: 'var(--text)',
          }}
        />
        {loading ? (
          <button
            onClick={handleStop}
            aria-label="停止生成"
            style={{
              width: 44,
              height: 44,
              borderRadius: '50%',
              background: 'var(--danger, #d9534f)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: 'none',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <div style={{ width: 8, height: 8, background: '#fff', borderRadius: 1 }} />
          </button>
        ) : (
          <button
            onClick={handleSend}
            disabled={historyLoading || !input.trim()}
            style={{
              width: 44,
              height: 44,
              borderRadius: '50%',
              background: input.trim() && !historyLoading ? 'var(--primary)' : 'var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: 'none',
              cursor: input.trim() && !historyLoading ? 'pointer' : 'default',
              flexShrink: 0,
              transition: 'background 0.2s',
            }}
            aria-label="发送消息"
          >
            <div
              style={{
                width: 0,
                height: 0,
                borderLeft: '7px solid #fff',
                borderTop: '5px solid transparent',
                borderBottom: '5px solid transparent',
                marginLeft: 2,
              }}
            />
          </button>
        )}
      </div>
    </div>
  )
}
