import { useState, useEffect, useRef } from 'react'
import type { TripPlan } from '../types/api'
import type { PlanPoint } from '../api/points'
import type { PendingAiPoint } from '../api/ai'
import type { AvailableModel } from '../types/settings'
import { aiApi } from '../api/ai'
import type { AiQuestion } from '../api/ai'
import ModelChip from './ModelChip'
import MarkdownMessage from './MarkdownMessage'
import { useToast } from './toast-context'

interface Props {
  plan: TripPlan
  points: PlanPoint[]
  onClose: () => void
  onRefreshPoints?: () => void
  onPendingPoints?: (points: PendingAiPoint[]) => void
}

interface ChatPanelMessage {
  role: 'ai' | 'user'
  text: string
  streaming?: boolean
  question?: AiQuestion
  answeredValue?: string
  customAnswerOpen?: boolean
  customAnswerDraft?: string
}

export default function AIChatPanel({ plan, points, onClose, onRefreshPoints, onPendingPoints }: Props) {
  const [messages, setMessages] = useState<ChatPanelMessage[]>([
    { role: 'ai', text: '你好！我是你的 AI 旅行助手。有什么可以帮你的吗？' },
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [toolStatus, setToolStatus] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const { showToast } = useToast()

  const [models, setModels] = useState<AvailableModel[]>([])
  const [defaultModel, setDefaultModel] = useState('claude-opus-4-6')
  const [currentModel, setCurrentModel] = useState('claude-opus-4-6')
  const contextLabel = points.length > 0
    ? `${points.length} 个地点：${points.map(p => p.name).join('、')}`
    : '还没有地点'

  useEffect(() => {
    aiApi.getModels().then(({ data }) => setModels(data.data.models))
    aiApi.getSettings()
      .then(({ data }) => {
        setDefaultModel(data.data.default_model)
        setCurrentModel(data.data.default_model)
      })
      .catch(() => {
        showToast('AI 设置加载失败，已使用默认模型', 'error')
      })
  }, [showToast])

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
    if (!userMsg || loading) return
    setMessages(prev => [
      ...prev,
      { role: 'user', text: userMsg },
      { role: 'ai', text: '', streaming: true },
    ])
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
          onDelta: (text) => {
            setToolStatus(null)
            appendToLastAi(prev => prev + text)
          },
          onTool: (_name, label) => setToolStatus(label),
          onQuestion: (question) => {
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
          onPendingPoints: (points) => {
            gotPending = true
            if (points.length > 0) onPendingPoints?.(points)
          },
          onDone: (fullContent) => {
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
              return
            }
            const finalText = fullContent && fullContent.trim().length > 0
              ? fullContent
              : '已处理，请查看地图上的候选标点。'
            appendToLastAi(() => finalText, true)
            if (!gotPending) onRefreshPoints?.()
          },
          onError: (message) => {
            setToolStatus(null)
            appendToLastAi(prev => (prev ? `${prev}\n\n⚠️ ${message}` : `⚠️ ${message}`), true)
          },
        },
        controller.signal,
      )
    } catch (err: any) {
      setToolStatus(null)
      appendToLastAi(prev => (prev ? `${prev}\n\n⚠️ ${err.message ?? '请求失败'}` : `⚠️ ${err.message ?? '请求失败'}`), true)
    } finally {
      setLoading(false)
      abortRef.current = null
    }
  }

  const handleSend = async () => {
    await sendText(input)
  }

  const handleQuestionOption = (messageIndex: number, value: string) => {
    if (loading) return
    setMessages(prev => prev.map((msg, i) => (
      i === messageIndex ? { ...msg, answeredValue: value } : msg
    )))
    void sendText(value)
  }

  const openCustomQuestionAnswer = (messageIndex: number) => {
    if (loading) return
    setMessages(prev => prev.map((msg, i) => (
      i === messageIndex ? { ...msg, customAnswerOpen: true } : msg
    )))
  }

  const updateCustomQuestionAnswer = (messageIndex: number, value: string) => {
    setMessages(prev => prev.map((msg, i) => (
      i === messageIndex ? { ...msg, customAnswerDraft: value } : msg
    )))
  }

  const submitCustomQuestionAnswer = (messageIndex: number) => {
    if (loading) return
    const answer = messages[messageIndex]?.customAnswerDraft?.trim() ?? ''
    if (!answer) return
    setMessages(prev => prev.map((msg, i) => (
      i === messageIndex ? { ...msg, answeredValue: answer } : msg
    )))
    void sendText(answer)
  }

  const handleModelChange = (modelId: string) => {
    abortRef.current?.abort()
    setToolStatus(null)
    setLoading(false)
    setCurrentModel(modelId)
    setConversationId(null)
    setMessages([{ role: 'ai', text: `已切换到 ${models.find(m => m.id === modelId)?.name ?? modelId}，开始新对话。` }])
  }

  const lastMsg = messages[messages.length - 1]
  const aiStreamingEmpty = lastMsg?.role === 'ai' && lastMsg.streaming === true && lastMsg.text.length === 0

  return (
    <div style={{
      flex: 1, background: 'var(--cream)',
      borderRadius: '18px 18px 0 0', marginTop: -16,
      position: 'relative', zIndex: 15,
      boxShadow: '0 -8px 30px rgba(0,0,0,0.06)',
      display: 'flex', flexDirection: 'column',
      overflow: 'hidden',
    }}>
      <div style={{ width: 36, height: 4, background: '#c4bfb4', borderRadius: 2, margin: '10px auto 0' }} />

      <div style={{ padding: '10px 16px 8px', display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid #e8e4dc' }}>
        <div style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--forest)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth="2"><path d="M4 4h12v10H8l-4 3V4z"/></svg>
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
        <button aria-label="收起 AI 助手" onClick={onClose} style={{
          background: 'none', border: 'none', cursor: 'pointer',
          fontSize: 13, color: 'var(--pencil)', padding: '0 10px',
          minHeight: 44,
        }}>收起 ↓</button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px' }}>
        {messages.map((msg, i) => {
          // Hide empty AI message bubbles; loading and tool states are rendered separately below.
          if (msg.role === 'ai' && !msg.text) return null
          return (
          <div key={i} style={{
            marginBottom: 8, display: 'flex',
            justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
          }}>
            <div style={{
              maxWidth: '82%', padding: '8px 12px',
              fontSize: 12, lineHeight: 1.6, whiteSpace: msg.role === 'user' ? 'pre-wrap' : 'normal',
              borderRadius: msg.role === 'user' ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
              background: msg.role === 'user' ? '#fff' : 'rgba(26,92,76,0.07)',
              border: msg.role === 'user' ? '1px solid #e8e4dc' : 'none',
              color: msg.role === 'user' ? 'var(--ink)' : 'var(--forest)',
            }}>
              {msg.role === 'user'
                ? msg.text
                : (
                  <>
                    <MarkdownMessage content={msg.text} />
                    {msg.question && (
                      <>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                          {msg.question.options.map(option => {
                            const selected = msg.answeredValue === option.value
                            return (
                              <button
                                key={option.value}
                                type="button"
                                onClick={() => handleQuestionOption(i, option.value)}
                                disabled={loading || Boolean(msg.answeredValue)}
                                style={{
                                  minHeight: 32,
                                  padding: '6px 10px',
                                  borderRadius: 8,
                                  border: selected ? '1px solid var(--forest)' : '1px solid rgba(26,92,76,0.18)',
                                  background: selected ? 'rgba(26,92,76,0.12)' : '#fff',
                                  color: 'var(--forest)',
                                  fontSize: 12,
                                  fontWeight: 700,
                                  cursor: loading || msg.answeredValue ? 'default' : 'pointer',
                                  opacity: msg.answeredValue && !selected ? 0.55 : 1,
                                }}
                              >
                                {option.label}
                              </button>
                            )
                          })}
                          {msg.question.allowFreeText && (
                            <button
                              type="button"
                              onClick={() => openCustomQuestionAnswer(i)}
                              disabled={loading || Boolean(msg.answeredValue)}
                              style={{
                                minHeight: 32,
                                padding: '6px 10px',
                                borderRadius: 8,
                                border: '1px dashed rgba(26,92,76,0.34)',
                                background: '#fff',
                                color: 'var(--forest)',
                                fontSize: 12,
                                fontWeight: 700,
                                cursor: loading || msg.answeredValue ? 'default' : 'pointer',
                                opacity: msg.answeredValue ? 0.55 : 1,
                              }}
                            >
                              其他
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
                              style={{
                                minWidth: 0,
                                flex: 1,
                                background: '#fff',
                                border: '1px solid rgba(26,92,76,0.18)',
                                borderRadius: 8,
                                padding: '6px 9px',
                                fontSize: 12,
                                color: 'var(--ink)',
                                outline: 'none',
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => submitCustomQuestionAnswer(i)}
                              disabled={!msg.customAnswerDraft?.trim()}
                              style={{
                                minHeight: 32,
                                padding: '6px 10px',
                                borderRadius: 8,
                                border: 'none',
                                background: msg.customAnswerDraft?.trim() ? 'var(--forest)' : '#d9d5cc',
                                color: '#fff',
                                fontSize: 12,
                                fontWeight: 700,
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
            <div style={{
              padding: '8px 12px', borderRadius: '12px 12px 12px 2px',
              background: 'rgba(26,92,76,0.07)', fontSize: 12, color: 'var(--forest)',
            }}>
              {toolStatus
                ? <span>🔧 {toolStatus}</span>
                : (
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

      <div style={{ padding: '8px 12px 12px', borderTop: '1px solid #e8e4dc', display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && !e.nativeEvent.isComposing && handleSend()}
          placeholder="问 AI 任何问题…"
          style={{
            flex: 1, background: '#fff', border: '1px solid #e8e4dc',
            borderRadius: 16, padding: '8px 14px', fontSize: 12,
            outline: 'none', color: 'var(--ink)',
          }}
        />
        <button onClick={handleSend} disabled={loading || !input.trim()} style={{
          width: 44, height: 44, borderRadius: '50%',
          background: input.trim() && !loading ? 'var(--forest)' : '#e8e4dc',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          border: 'none', cursor: input.trim() && !loading ? 'pointer' : 'default',
          flexShrink: 0, transition: 'background 0.2s',
        }} aria-label="发送消息">
          <div style={{ width: 0, height: 0, borderLeft: '7px solid #fff', borderTop: '5px solid transparent', borderBottom: '5px solid transparent', marginLeft: 2 }} />
        </button>
      </div>
    </div>
  )
}
