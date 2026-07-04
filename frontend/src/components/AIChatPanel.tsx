import { useState, useEffect, useRef } from 'react'
import type { TripPlan } from '../types/api'
import type { PlanPoint } from '../api/points'
import type { AiPlanOption, PendingAiPoint } from '../api/ai'
import type { AvailableModel } from '../types/settings'
import { aiApi } from '../api/ai'
import ModelChip from './ModelChip'
import MarkdownMessage from './MarkdownMessage'
import PoiRatingTag from './PoiRatingTag'
import { useToast } from './toast-context'
import { haversineDistance, formatDistance } from '../utils/geo-utils'
import {
  PLAN_OPTIONS_FALLBACK_TEXT,
  initialAiMessage,
  toPanelMessages,
  type ChatPanelMessage,
} from './ai-chat-messages'

const CJK_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const optionLabel = (index: number) => `方案${CJK_NUMERALS[index] ?? index + 1}`

// A model-provided "catch-all" option (其他 / 其它 / 都行 / 自定义 / other …) means
// "let me type my own answer", not a concrete choice. The app always offers a
// free-text entry, so such options should open the input instead of sending a
// pre-baked value.
const isOtherOption = (label: string): boolean => {
  const s = label.trim()
  return /^其[他它]/.test(s) || /^以上都不/.test(s) || /^(都行|都可以|随便|自定义|other)$/i.test(s)
}

// Sum haversine distance along an option's ordered points (metres).
function planWalkingMeters(points: PendingAiPoint[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    if ([a.longitude, a.latitude, b.longitude, b.latitude].every(Number.isFinite)) {
      total += haversineDistance(a.latitude, a.longitude, b.latitude, b.longitude)
    }
  }
  return total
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
}: Props) {
  const [messages, setMessages] = useState<ChatPanelMessage[]>([initialAiMessage])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [toolStatus, setToolStatus] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  // Synchronous re-entrancy lock: `loading` state updates asynchronously, so a
  // rapid double-click can pass the loading guard twice before React re-renders.
  const sendingRef = useRef(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const { showToast } = useToast()

  const [models, setModels] = useState<AvailableModel[]>([])
  const [defaultModel, setDefaultModel] = useState('claude-opus-4-6')
  const [currentModel, setCurrentModel] = useState('claude-opus-4-6')
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  const contextLabel =
    points.length > 0 ? `${points.length} 个地点：${points.map(p => p.name).join('、')}` : '还没有地点'

  useEffect(() => {
    aiApi.getModels().then(({ data }) => setModels(data.data.models))
    aiApi
      .getSettings()
      .then(({ data }) => {
        setDefaultModel(data.data.default_model)
        setCurrentModel(data.data.default_model)
        setSettingsLoaded(true)
      })
      .catch(() => {
        showToast('AI 设置加载失败，已使用默认模型', 'error')
        setSettingsLoaded(true)
      })
  }, [showToast])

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

  const sendText = async (text: string) => {
    const userMsg = text.trim()
    if (!userMsg || sendingRef.current || loading || historyLoading) return
    sendingRef.current = true
    setMessages(prev => [...prev, { role: 'user', text: userMsg }, { role: 'ai', text: '', streaming: true }])
    setInput('')
    setLoading(true)
    setToolStatus(null)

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
          onDelta: text => {
            setToolStatus(null)
            appendToLastAi(prev => prev + text)
          },
          onTool: (_name, label) => setToolStatus(label),
          onQuestion: question => {
            gotQuestion = true
            setToolStatus(null)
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
            appendToLastAi(prev => (prev ? `${prev}\n\n⚠️ ${message}` : `⚠️ ${message}`), true)
          },
        },
        controller.signal,
      )
    } catch (err: any) {
      setToolStatus(null)
      appendToLastAi(
        prev => (prev ? `${prev}\n\n⚠️ ${err.message ?? '请求失败'}` : `⚠️ ${err.message ?? '请求失败'}`),
        true,
      )
    } finally {
      setLoading(false)
      sendingRef.current = false
      abortRef.current = null
    }
  }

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
    setLoading(false)
    setCurrentModel(modelId)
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
  const aiStreamingEmpty = lastMsg?.role === 'ai' && lastMsg.streaming === true && lastMsg.text.length === 0

  return (
    <div
      style={{
        flex: 1,
        background: 'var(--cream)',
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
      <div style={{ width: 36, height: 4, background: '#c4bfb4', borderRadius: 2, margin: '10px auto 0' }} />

      <div
        style={{
          padding: '10px 16px 8px',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          borderBottom: '1px solid #e8e4dc',
        }}
      >
        <div
          style={{
            width: 24,
            height: 24,
            borderRadius: '50%',
            background: 'var(--forest)',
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
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--forest)' }}>AI 旅行助手</div>
          <div style={{ fontSize: 9, color: 'var(--pencil)' }}>{contextLabel}</div>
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
            color: 'var(--pencil)',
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
            color: 'var(--pencil)',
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
                background: 'rgba(26,92,76,0.07)',
                fontSize: 12,
                color: 'var(--forest)',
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
              style={{
                marginBottom: 8,
                display: 'flex',
                justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
              }}
            >
              <div
                style={{
                  maxWidth: '82%',
                  padding: '8px 12px',
                  fontSize: 12,
                  lineHeight: 1.6,
                  whiteSpace: msg.role === 'user' ? 'pre-wrap' : 'normal',
                  borderRadius: msg.role === 'user' ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
                  background: msg.role === 'user' ? '#fff' : 'rgba(26,92,76,0.07)',
                  border: msg.role === 'user' ? '1px solid #e8e4dc' : 'none',
                  color: msg.role === 'user' ? 'var(--ink)' : 'var(--forest)',
                }}
              >
                {msg.role === 'user' ? (
                  msg.text
                ) : (
                  <>
                    <MarkdownMessage content={msg.text} />
                    {msg.planOptions &&
                      msg.planOptions.length > 0 &&
                      (() => {
                        const options = msg.planOptions
                        const selectedId =
                          activePreviewPlanOptionId && options.some(o => o.id === activePreviewPlanOptionId)
                            ? activePreviewPlanOptionId
                            : options[0].id
                        const option = options.find(o => o.id === selectedId) ?? options[0]
                        const previewing = activePreviewPlanOptionId === option.id
                        const meters = planWalkingMeters(option.points)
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
                        const optionAdopted = option.id === adoptedPlanOptionId
                        return (
                          <div style={{ display: 'grid', gap: 10, marginTop: 9 }}>
                            {/* Segmented tabs — switching previews that option on the map */}
                            <div
                              style={{
                                display: 'flex',
                                gap: 4,
                                padding: 4,
                                background: 'rgba(43,45,46,0.05)',
                                borderRadius: 12,
                              }}
                            >
                              {options.map((opt, idx) => {
                                const active = opt.id === selectedId
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => handlePreviewPlanOption(opt, groupLocked)}
                                    style={{
                                      flex: 1,
                                      minHeight: 34,
                                      border: 'none',
                                      borderRadius: 9,
                                      background: active ? 'var(--forest)' : 'transparent',
                                      color: active ? '#fff' : 'var(--pencil)',
                                      fontSize: 11.5,
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                      boxShadow: active ? '0 4px 12px rgba(26,92,76,0.24)' : 'none',
                                      transition: 'background .16s, color .16s',
                                    }}
                                  >
                                    {optionLabel(idx)}
                                  </button>
                                )
                              })}
                            </div>

                            {/* Active option detail */}
                            <div
                              style={{
                                background: '#fff',
                                border: '1px solid var(--border)',
                                borderRadius: 14,
                                padding: '13px 14px',
                              }}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  marginBottom: option.summary ? 5 : 9,
                                }}
                              >
                                <strong
                                  style={{
                                    flex: 1,
                                    minWidth: 0,
                                    fontFamily: 'var(--font-display)',
                                    fontSize: 15,
                                    fontWeight: 700,
                                    color: 'var(--ink)',
                                  }}
                                >
                                  {option.title}
                                </strong>
                                {optionAdopted ? (
                                  <span
                                    style={{
                                      flexShrink: 0,
                                      borderRadius: 999,
                                      padding: '2px 8px',
                                      fontSize: 10,
                                      fontWeight: 800,
                                      color: 'var(--forest)',
                                      background: 'rgba(26,92,76,0.12)',
                                    }}
                                  >
                                    ✓ 已采用
                                  </span>
                                ) : (
                                  previewing && (
                                    <span
                                      style={{
                                        flexShrink: 0,
                                        borderRadius: 999,
                                        padding: '2px 8px',
                                        fontSize: 10,
                                        fontWeight: 800,
                                        color: 'var(--coral)',
                                        background: 'rgba(232,111,90,0.12)',
                                      }}
                                    >
                                      地图预览中
                                    </span>
                                  )
                                )}
                              </div>
                              {option.summary && (
                                <div
                                  style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--pencil)', marginBottom: 11 }}
                                >
                                  {option.summary}
                                </div>
                              )}

                              {/* Numbered timeline of stops */}
                              <div style={{ position: 'relative', marginBottom: 12 }}>
                                {option.points.length > 1 && (
                                  <div
                                    style={{
                                      position: 'absolute',
                                      left: 10,
                                      top: 11,
                                      bottom: 11,
                                      width: 2,
                                      background: 'rgba(26,92,76,0.28)',
                                    }}
                                  />
                                )}
                                {option.points.map((point, pointIndex) => (
                                  <div
                                    key={`${option.id}-${pointIndex}-${point.name}`}
                                    style={{
                                      position: 'relative',
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 10,
                                      minHeight: 22,
                                      paddingBottom: pointIndex === option.points.length - 1 ? 0 : 10,
                                    }}
                                  >
                                    <span
                                      style={{
                                        width: 22,
                                        height: 22,
                                        borderRadius: '50%',
                                        flexShrink: 0,
                                        background: 'var(--forest)',
                                        color: '#fff',
                                        display: 'grid',
                                        placeItems: 'center',
                                        fontSize: 11,
                                        fontWeight: 800,
                                        boxShadow: '0 0 0 3px #fff',
                                        zIndex: 1,
                                      }}
                                    >
                                      {pointIndex + 1}
                                    </span>
                                    <span
                                      style={{
                                        fontSize: 12.5,
                                        fontWeight: 600,
                                        color: 'var(--ink)',
                                        flex: 1,
                                        minWidth: 0,
                                      }}
                                    >
                                      {point.name}
                                    </span>
                                    <PoiRatingTag poiId={point.amap_poi_id} />
                                  </div>
                                ))}
                              </div>

                              {/* Stats */}
                              <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                                <div
                                  style={{
                                    flex: 1,
                                    textAlign: 'center',
                                    background: 'var(--paper)',
                                    borderRadius: 10,
                                    padding: '7px 4px',
                                  }}
                                >
                                  <div
                                    style={{
                                      fontFamily: 'var(--font-display)',
                                      fontSize: 14,
                                      fontWeight: 800,
                                      color: 'var(--ink)',
                                    }}
                                  >
                                    {option.points.length}
                                  </div>
                                  <div style={{ fontSize: 9, color: 'var(--pencil)', marginTop: 1 }}>点位</div>
                                </div>
                                {option.points.length > 1 && (
                                  <div
                                    style={{
                                      flex: 1,
                                      textAlign: 'center',
                                      background: 'var(--paper)',
                                      borderRadius: 10,
                                      padding: '7px 4px',
                                    }}
                                  >
                                    <div
                                      style={{
                                        fontFamily: 'var(--font-display)',
                                        fontSize: 14,
                                        fontWeight: 800,
                                        color: 'var(--ink)',
                                      }}
                                    >
                                      {formatDistance(meters)}
                                    </div>
                                    <div style={{ fontSize: 9, color: 'var(--pencil)', marginTop: 1 }}>步行距离</div>
                                  </div>
                                )}
                              </div>

                              {/* Actions */}
                              <button
                                type="button"
                                disabled={groupLocked}
                                onClick={() => {
                                  if (!groupLocked) onAdoptPlanOption?.(option)
                                }}
                                style={{
                                  width: '100%',
                                  minHeight: 44,
                                  border: 'none',
                                  borderRadius: 11,
                                  background: optionAdopted
                                    ? 'rgba(26,92,76,0.12)'
                                    : groupLocked
                                      ? 'rgba(43,45,46,0.06)'
                                      : 'var(--forest)',
                                  color: optionAdopted ? 'var(--forest)' : groupLocked ? 'var(--pencil)' : '#fff',
                                  fontSize: 12.5,
                                  fontWeight: 800,
                                  cursor: groupLocked ? 'default' : 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: 6,
                                  boxShadow: optionAdopted || groupLocked ? 'none' : '0 6px 16px rgba(26,92,76,0.22)',
                                }}
                              >
                                {optionAdopted
                                  ? `✓ 已采用 · ${option.points.length} 个点已写入`
                                  : groupLocked
                                    ? '本组方案已锁定'
                                    : `✓ 采用整套 · 写入 ${option.points.length} 个点`}
                              </button>
                              <div style={{ fontSize: 10, color: 'var(--pencil)', textAlign: 'center', marginTop: 7 }}>
                                {groupLocked
                                  ? '已采用本组方案；如需更换请先删除已写入的点位'
                                  : '切换标签可在地图逐个预览；采用后写入行程'}
                              </div>
                            </div>
                          </div>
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
                                    ? '1.5px dashed rgba(26,92,76,0.32)'
                                    : selected
                                      ? '1.5px solid var(--forest)'
                                      : '1.5px solid var(--border)',
                                  background: selected ? 'rgba(26,92,76,0.08)' : '#fff',
                                  color: asFreeText ? 'var(--pencil)' : 'var(--ink)',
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
                                      border: selected ? '2px solid var(--forest)' : '2px solid var(--smoke)',
                                      background: selected ? 'var(--forest)' : 'transparent',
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
                                  border: '1.5px dashed rgba(26,92,76,0.32)',
                                  background: '#fff',
                                  color: 'var(--pencil)',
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
                                background: '#fff',
                                border: '1.5px solid rgba(26,92,76,0.2)',
                                borderRadius: 10,
                                padding: '9px 11px',
                                fontSize: 12.5,
                                color: 'var(--ink)',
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
                                background: msg.customAnswerDraft?.trim() ? 'var(--forest)' : '#d9d5cc',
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
        {(toolStatus || aiStreamingEmpty) && (
          <div style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: 8 }}>
            <div
              style={{
                padding: '8px 12px',
                borderRadius: '12px 12px 12px 2px',
                background: 'rgba(26,92,76,0.07)',
                fontSize: 12,
                color: 'var(--forest)',
              }}
            >
              {toolStatus ? (
                <span>🔧 {toolStatus}</span>
              ) : (
                <span style={{ display: 'inline-flex', gap: 3 }}>
                  <span style={{ animation: 'pulse 1s infinite' }}>·</span>
                  <span style={{ animation: 'pulse 1s infinite 0.2s' }}>·</span>
                  <span style={{ animation: 'pulse 1s infinite 0.4s' }}>·</span>
                </span>
              )}
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div
        style={{
          padding: '8px 12px 12px',
          borderTop: '1px solid #e8e4dc',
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
            background: '#fff',
            border: '1px solid #e8e4dc',
            borderRadius: 16,
            padding: '8px 14px',
            fontSize: 12,
            outline: 'none',
            color: 'var(--ink)',
          }}
        />
        <button
          onClick={handleSend}
          disabled={loading || historyLoading || !input.trim()}
          style={{
            width: 44,
            height: 44,
            borderRadius: '50%',
            background: input.trim() && !loading && !historyLoading ? 'var(--forest)' : '#e8e4dc',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: 'none',
            cursor: input.trim() && !loading && !historyLoading ? 'pointer' : 'default',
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
      </div>
    </div>
  )
}
